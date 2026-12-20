// The simulation engine: traffic, 40-segment LTPP synthetic/secondary sensors, procedural roadworks,
// Serious Game dataset collection orchestrator, and Agentic AI Gym-like HTTP bridge.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Net, decodeSegments } from '../shared/net.js';
import { LocalSim } from '../shared/localsim.js';
import { RandomAttackOrchestrator } from '../shared/attack_orchestrator.js';
import { CryptoPool } from './crypto-pool.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, +x || 0));

export async function createEngine({ dataDir, keysFile, vehicles = 300, hz = 4, workers, emit, envPort = 8787 }) {
  const net = new Net(decodeSegments(JSON.parse(fs.readFileSync(path.join(dataDir, 'segments.min.json'), 'utf8'))));
  const rawReg = JSON.parse(fs.readFileSync(path.join(dataDir, 'sensors.json'), 'utf8'));
  let keys;
  try {
    keys = JSON.parse(fs.readFileSync(keysFile, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    keys = {};
    console.warn('Sensor key file not found; using deterministic simulation-only keys.');
  }

  // --- VALIDASI KETAT: Pastikan hanya sensor yang berada di segmen jalan valid ---
  const validSegCount = net.segs ? net.segs.length : 0;
  const reg = rawReg.filter(r =>
    r &&
    typeof r.seg_idx === 'number' &&
    r.seg_idx >= 0 &&
    (validSegCount === 0 || r.seg_idx < validSegCount)
  );
  // Set indeks segmen yang secara resmi digunakan oleh sensor
  const activeSensorSegs = new Set(reg.map(r => r.seg_idx));
  const validSensorIndices = new Set(reg.map(r => r.i));

  const sim = new LocalSim(net, vehicles, reg);
  const cores = os.availableParallelism();
  const nWorkers = workers ?? ((+process.env.ROADTWIN_WORKERS || 0) || Math.max(1, Math.min(cores - 2, 16)));
  const pool = new CryptoPool({ workers: nWorkers, reg, keys });
  await pool.ready;

  // Serious Game Random Event & Dataset Collection Orchestrator
  let datasetCap = 2000; // Default batasan maksimal sampel dataset
  const orchestrator = new RandomAttackOrchestrator(reg, { seed: 42, lambda: 0.22, targetSamples: datasetCap });
  const trajectories = [];
  let latestRows = [];
  let simSpeed = 1;
  let tick = 0;
  let busy = false;
  let benchmarking = false;
  let stepMs = 0;
  let currentThr = 25;
  let datasetCapReachedNotified = false;
  const dt = 1 / hz;

  const isCapReached = () => orchestrator.datasetLogs.length >= datasetCap;

  const hello = () => emit({
    kind: 'info',
    workers: nWorkers,
    cores,
    sensors: reg.length,
    allowedSegs: [...activeSensorSegs],
    datasetCap,
    roadworks: sim.getRoadworkSnapshot().filter(rw => activeSensorSegs.has(rw.seg_idx)),
    gameState: orchestrator.getGameState()
  });

  function frame() {
    // compact binary vehicle frame: Int32 [id, seg, metres*10, dir, state] per vehicle
    const a = new Int32Array(sim.veh.length * 5);
    for (let i = 0, o = 0; i < sim.veh.length; i++, o += 5) {
      const v = sim.veh[i];
      a[o] = v.id;
      a[o + 1] = v.seg;
      a[o + 2] = Math.round(v.s * 10);
      a[o + 3] = v.dir;
      a[o + 4] = v.st;
    }
    return a;
  }

  function buildObservation() {
    const gs = orchestrator.getGameState();
    const rowByIdx = new Map(latestRows.map(r => [r[0], r]));
    const activeRws = new Set(
      sim.getRoadworkSnapshot()
        .filter(x => activeSensorSegs.has(x.seg_idx))
        .map(x => x.seg_idx)
    );

    const sensors = reg.map(r => {
      const row = rowByIdx.get(r.i);
      const baselineIri = r.ltpp?.iri ?? 1.2;
      const obsIri = row ? row[7] : baselineIri;
      const obsVib = row ? row[1] : 0.25;
      const obsSpd = row ? row[4] : 40;
      const code = row ? row[3] : 0;
      const isIsolated = orchestrator.isolatedSensors.has(r.i);
      return {
        sensor_id: r.sid,
        sensor_idx: r.i,
        ltpp_id: r.ltpp_id,
        segment: r.seg,
        seg_idx: r.seg_idx,
        isolated: isIsolated,
        roadwork_active: activeRws.has(r.seg_idx),
        telemetry: {
          vibration_g: obsVib,
          traffic_vol: row ? row[2] : 0,
          speed_kmh: obsSpd,
          iri: obsIri,
          baseline_iri: baselineIri,
          iri_delta: +(obsIri - baselineIri).toFixed(2),
          geo_offset_m: row ? row[5] : 0
        },
        crypto_verdict_code: code,
        anomaly_flag: !isIsolated && code === 0 && (obsVib > 1.45 || Math.abs(obsIri - baselineIri) > 0.9)
      };
    });

    return {
      sim_time_s: +sim.t.toFixed(2),
      sim_speed: simSpeed,
      rain_intensity: sim.rain,
      geo_threshold_m: currentThr,
      mission: {
        seed: gs.seed,
        random_events_enabled: gs.enabled,
        integrity_score: gs.integrityScore,
        collected_samples: Math.min(gs.collectedSamples, datasetCap),
        target_samples: datasetCap,
        cap_reached: isCapReached(),
        progress_pct: +Math.min(100, (gs.collectedSamples / Math.max(1, datasetCap)) * 100).toFixed(1),
        completed: isCapReached() || gs.integrityScore <= 0,
        active_threats: gs.activeAlerts
      },
      sensors
    };
  }

  function exportFiles() {
    const outDir = path.join(dataDir, 'exports');
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = `${orchestrator.seed}-${Date.now()}`;
    const csvPath = path.join(outDir, `ltpp-dataset-seed${stamp}.csv`);
    const trajPath = path.join(outDir, `agent-trajectory-seed${stamp}.jsonl`);

    // Pastikan ekspor CSV tidak melebihi batas datasetCap
    const originalLogs = orchestrator.datasetLogs;
    if (originalLogs.length > datasetCap) {
      orchestrator.datasetLogs = originalLogs.slice(0, datasetCap);
    }
    fs.writeFileSync(csvPath, orchestrator.exportDatasetCSV() || '', 'utf8');
    orchestrator.datasetLogs = originalLogs;

    fs.writeFileSync(trajPath, trajectories.map(t => JSON.stringify(t)).join('\n'), 'utf8');
    return {
      csvPath,
      trajPath,
      rows: Math.min(orchestrator.datasetLogs.length, datasetCap),
      cap: datasetCap,
      steps: trajectories.length
    };
  }

  async function loop() {
    const t0 = performance.now();
    if (simSpeed > 0) sim.step(dt * simSpeed);
    stepMs = performance.now() - t0;
    emit({ kind: 'veh', data: frame(), t0: Date.now(), n: sim.veh.length, sim: sim.t, k: simSpeed, stepMs });

    if (tick++ % hz === 0 && !busy && !benchmarking) {
      busy = true;
      try {
        const readings = sim.sensorRows(reg);

        // 1. Injeksi serangan P1-P6 HANYA pada sensor valid yang ada di segmen jalan aktif
        let triggeredEvent = null;
        if (!isCapReached()) {
          triggeredEvent = orchestrator.step(simSpeed > 0 ? 1.0 : 0, (type, idx) => {
            if (validSensorIndices.has(idx)) {
              pool.attack(type, idx);
            }
          });
        }

        // 2. Multi-threaded Ed25519 signing + verification
        const { rows, vms } = await pool.process(readings);

        // 3. Rekam ke dataset hanya jika belum mencapai cap batasan
        if (!isCapReached()) {
          orchestrator.recordBatch(rows, vms);
          if (orchestrator.datasetLogs.length > datasetCap) {
            orchestrator.datasetLogs.length = datasetCap;
          }
        } else if (!datasetCapReachedNotified) {
          datasetCapReachedNotified = true;
          emit({
            kind: 'dataset_cap_reached',
            cap: datasetCap,
            collected: orchestrator.datasetLogs.length
          });
        }

        latestRows = rows;

        // 4. Kirim event threat khusus sebagai popup (tanpa flag garis peta)
        let threatPopup = null;
        if (triggeredEvent && validSensorIndices.has(triggeredEvent.sensor_idx ?? triggeredEvent.idx)) {
          const sIdx = triggeredEvent.sensor_idx ?? triggeredEvent.idx;
          const sObj = reg.find(x => x.i === sIdx);
          threatPopup = {
            id: `${triggeredEvent.type}-${sIdx}-${Date.now()}`,
            type: triggeredEvent.type,
            sensor_idx: sIdx,
            sensor_id: sObj?.sid ?? `N-${String(sIdx).padStart(3, '0')}`,
            seg_idx: sObj?.seg_idx ?? null,
            label: triggeredEvent.label ?? triggeredEvent.message ?? `Threat ${triggeredEvent.type}`,
            drawLine: false, // Instruksi eksplisit untuk UI: jangan gambar garis threat
            mode: 'popup',
            durationMs: 6000
          };
        }

        emit({
          kind: 'sen',
          data: rows,
          roadworks: sim.getRoadworkSnapshot().filter(rw => activeSensorSegs.has(rw.seg_idx)),
          gameState: orchestrator.getGameState(),
          datasetCap,
          capReached: isCapReached(),
          triggeredEvent: threatPopup,
          threatPopup,
          t0: Date.now(),
          vms
        });
      } catch (err) {
        console.error('[EngineLoop] Error during sensor tick:', err);
      } finally {
        busy = false;
      }
    }
  }

  async function runBench() {
    benchmarking = true;
    const rows = [];
    const total = 24000;
    const counts = [...new Set([...Array.from({ length: Math.floor(Math.log2(nWorkers)) + 1 }, (_, i) => 2 ** i), nWorkers])];
    try {
      for (const t of counts) {
        rows.push({ threads: t, perSec: await pool.bench(t, total) });
      }
      emit({ kind: 'bench', rows, total });
    } finally {
      benchmarking = false;
    }
  }

  function control(m) {
    if (!m || typeof m !== 'object') {
      return { ok: false, error: 'Invalid control message', gameState: orchestrator.getGameState() };
    }

    const prevScore = orchestrator.integrityScore;
    let actionSummary = null;

    if ('rain' in m) sim.rain = clamp(m.rain, 0, 1);
    if ('speed' in m) simSpeed = clamp(m.speed, 0, 8);
    if ('n' in m) sim.setCount(clamp(m.n, 0, 6000));

    // Pengaturan batasan (cap) jumlah dataset yang ingin diambil
    if ('datasetCap' in m || 'targetSamples' in m) {
      const nextCap = clamp(m.datasetCap ?? m.targetSamples, 100, 100000);
      datasetCap = nextCap;
      orchestrator.targetSamples = nextCap;
      if (orchestrator.datasetLogs.length < nextCap) {
        datasetCapReachedNotified = false;
      }
      actionSummary = { type: 'SET_DATASET_CAP', datasetCap };
    }

    if ('thr' in m) {
      currentThr = clamp(m.thr, 5, 60);
      pool.setThreshold(currentThr);
      actionSummary = { type: 'SET_THRESHOLD', thr: currentThr };
    }

    if ('attack' in m && /^P[1-6]$/.test(m.attack)) {
      const idx = clamp(m.sensor, 0, reg.length - 1);
      if (validSensorIndices.has(idx)) {
        const sObj = reg.find(x => x.i === idx);
        pool.attack(m.attack, idx);
        orchestrator.activeThreats.set(idx, { type: m.attack, expiresAt: Date.now() + 8000 });
        actionSummary = { type: 'MANUAL_ATTACK', attack: m.attack, sensor_idx: idx, sensor_id: sObj?.sid };
        emit({
          kind: 'threat_popup',
          threatPopup: {
            id: `${m.attack}-${idx}-${Date.now()}`,
            type: m.attack,
            sensor_idx: idx,
            sensor_id: sObj?.sid ?? `N-${String(idx).padStart(3, '0')}`,
            seg_idx: sObj?.seg_idx ?? null,
            label: `Manual Threat [${m.attack}] on ${sObj?.sid ?? idx}`,
            drawLine: false,
            mode: 'popup',
            durationMs: 6000
          }
        });
      }
    }

    if ('randomAttacks' in m) {
      orchestrator.enabled = !!m.randomAttacks;
    }

    if (m.toggleIsolate !== undefined) {
      const idx = clamp(m.toggleIsolate, 0, reg.length - 1);
      if (validSensorIndices.has(idx)) {
        const nowIso = orchestrator.toggleIsolateSensor(idx);
        pool.setIsolated(idx, nowIso);
        actionSummary = { type: nowIso ? 'ISOLATE_SENSOR' : 'RESTORE_SENSOR', sensor_idx: idx, sensor_id: reg.find(x => x.i === idx)?.sid };
      }
    }

    if (m.setIsolate !== undefined) {
      const idx = clamp(m.setIsolate.idx, 0, reg.length - 1);
      if (validSensorIndices.has(idx)) {
        const wantIso = !!m.setIsolate.isolated;
        if (orchestrator.isolatedSensors.has(idx) !== wantIso) {
          orchestrator.toggleIsolateSensor(idx);
          pool.setIsolated(idx, wantIso);
        }
        actionSummary = { type: wantIso ? 'ISOLATE_SENSOR' : 'RESTORE_SENSOR', sensor_idx: idx, sensor_id: reg.find(x => x.i === idx)?.sid };
      }
    }

    if (m.resetMission !== undefined) {
      const rm = m.resetMission || {};
      const seed = Math.max(1, Number(rm.seed) || 42);
      const lambda = rm.lambda !== undefined ? clamp(rm.lambda, 0.01, 2.0) : orchestrator.lambda;
      const targetSamples = rm.targetSamples !== undefined
        ? clamp(rm.targetSamples, 100, 100000)
        : datasetCap;

      datasetCap = targetSamples;
      datasetCapReachedNotified = false;
      pool.reset();
      orchestrator.reset(seed);
      orchestrator.lambda = lambda;
      orchestrator.targetSamples = targetSamples;
      trajectories.length = 0;
      latestRows = [];
      actionSummary = { type: 'RESET_MISSION', seed, lambda, targetSamples };
    }

    if (m.exportDataset) {
      const saved = exportFiles();
      emit({ kind: 'exported', ...saved });
    }

    if (m.triggerRoadwork !== undefined) {
      const idx = clamp(m.triggerRoadwork, 0, reg.length - 1);
      const r = reg.find(x => x.i === idx);
      if (r && activeSensorSegs.has(r.seg_idx)) {
        if (sim.roadworks.has(r.seg_idx)) sim.roadworks.delete(r.seg_idx);
        else sim.activateRoadwork(r.seg_idx, r, 60);
        actionSummary = { type: 'TRIGGER_ROADWORK', sensor_idx: idx, seg_idx: r.seg_idx };
        emit({
          kind: 'sen',
          data: latestRows,
          roadworks: sim.getRoadworkSnapshot().filter(rw => activeSensorSegs.has(rw.seg_idx)),
          gameState: orchestrator.getGameState(),
          datasetCap,
          capReached: isCapReached(),
          t0: Date.now(),
          vms: 0
        });
      }
    }

    if (m.benchmark && !benchmarking) runBench();

    const reward = +(orchestrator.integrityScore - prevScore).toFixed(2);
    if (actionSummary) {
      trajectories.push({
        t: +sim.t.toFixed(2),
        action: actionSummary,
        reward,
        integrity: orchestrator.integrityScore
      });
      emit({ kind: 'game', gameState: orchestrator.getGameState(), datasetCap, capReached: isCapReached() });
    }

    return { ok: true, reward, datasetCap, capReached: isCapReached(), gameState: orchestrator.getGameState() };
  }

  // Local HTTP Gym-like Bridge
  const apiServer = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const url = new URL(req.url, `http://127.0.0.1:${envPort}`);
    if (req.method === 'GET' && url.pathname === '/api/env/observe') {
      res.writeHead(200);
      return res.end(JSON.stringify(buildObservation()));
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
      });
      req.on('end', () => {
        let payload = {};
        try {
          payload = body ? JSON.parse(body) : {};
        } catch {
          res.writeHead(400);
          return res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
        }

        if (url.pathname === '/api/env/reset') {
          const out = control({ resetMission: payload });
          res.writeHead(200);
          return res.end(JSON.stringify({ ...out, observation: buildObservation() }));
        }

        if (url.pathname === '/api/env/act') {
          const resolveIdx = () => {
            if (typeof payload.sensor_idx === 'number' && validSensorIndices.has(payload.sensor_idx)) {
              return payload.sensor_idx;
            }
            if (typeof payload.sensor_id === 'string') {
              const found = reg.find(r => r.sid === payload.sensor_id);
              return found ? found.i : -1;
            }
            return -1;
          };

          let result = { ok: true, reward: 0 };
          const act = String(payload.action || 'NOOP').toUpperCase();

          if (act === 'ISOLATE_SENSOR') {
            const idx = resolveIdx();
            if (idx < 0) {
              res.writeHead(400);
              return res.end(JSON.stringify({ ok: false, error: 'Invalid or out-of-road sensor_idx / sensor_id' }));
            }
            result = control({ setIsolate: { idx, isolated: true } });
          } else if (act === 'RESTORE_SENSOR') {
            const idx = resolveIdx();
            if (idx < 0) {
              res.writeHead(400);
              return res.end(JSON.stringify({ ok: false, error: 'Invalid or out-of-road sensor_idx / sensor_id' }));
            }
            result = control({ setIsolate: { idx, isolated: false } });
          } else if (act === 'TRIGGER_ROADWORK') {
            const idx = resolveIdx();
            if (idx < 0) {
              res.writeHead(400);
              return res.end(JSON.stringify({ ok: false, error: 'Invalid or out-of-road sensor_idx / sensor_id' }));
            }
            result = control({ triggerRoadwork: idx });
          } else if (act === 'SET_THRESHOLD') {
            result = control({ thr: payload.threshold_m ?? 25 });
          } else if (act === 'SET_DATASET_CAP') {
            result = control({ datasetCap: payload.datasetCap ?? payload.targetSamples ?? 2000 });
          } else if (act !== 'NOOP') {
            res.writeHead(400);
            return res.end(JSON.stringify({ ok: false, error: `Unknown action: ${act}` }));
          }

          res.writeHead(200);
          return res.end(JSON.stringify({ ...result, observation: buildObservation() }));
        }

        if (url.pathname === '/api/env/export') {
          try {
            const saved = exportFiles();
            res.writeHead(200);
            return res.end(JSON.stringify({ ok: true, ...saved }));
          } catch (err) {
            res.writeHead(500);
            return res.end(JSON.stringify({ ok: false, error: err.message }));
          }
        }

        res.writeHead(404);
        res.end(JSON.stringify({ ok: false, error: 'Unknown endpoint' }));
      });
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });

  apiServer.on('error', err => console.warn('[AgentEnvBridge] Port unavailable:', err.message));
  apiServer.listen(envPort, '127.0.0.1');

  const timer = setInterval(loop, 1000 / hz);
  return {
    control,
    hello,
    workers: nWorkers,
    cores,
    stepMs: () => stepMs,
    async stop() {
      clearInterval(timer);
      await new Promise(resolve => apiServer.close(() => resolve()));
      await pool.close();
    }
  };
}