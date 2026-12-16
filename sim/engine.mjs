// The simulation engine: traffic, 40-segment LTPP synthetic/secondary sensors, procedural roadworks, and the crypto thread pool.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Net, decodeSegments } from '../shared/net.js';
import { LocalSim } from '../shared/localsim.js';
import { CryptoPool } from './crypto-pool.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, +x || 0));

export async function createEngine({ dataDir, keysFile, vehicles = 300, hz = 4, workers, emit }) {
  const net = new Net(decodeSegments(JSON.parse(fs.readFileSync(path.join(dataDir, 'segments.min.json'), 'utf8'))));
  const reg = JSON.parse(fs.readFileSync(path.join(dataDir, 'sensors.json'), 'utf8')), keys = JSON.parse(fs.readFileSync(keysFile, 'utf8'));
  const sim = new LocalSim(net, vehicles, reg), cores = os.availableParallelism();
  const nWorkers = workers ?? ((+process.env.ROADTWIN_WORKERS || 0) || Math.max(1, Math.min(cores - 2, 16)));
  const pool = new CryptoPool({ workers: nWorkers, reg, keys }); await pool.ready;
  let simSpeed = 1, tick = 0, busy = false, benchmarking = false, stepMs = 0;
  const dt = 1 / hz;

  const hello = () => emit({ kind: 'info', workers: nWorkers, cores, sensors: reg.length, roadworks: sim.getRoadworkSnapshot() });
  function frame() {   // compact binary vehicle frame: Int32 [id, seg, metres*10, dir, state] per vehicle
    const a = new Int32Array(sim.veh.length * 5);
    for (let i = 0, o = 0; i < sim.veh.length; i++, o += 5) { const v = sim.veh[i]; a[o] = v.id; a[o + 1] = v.seg; a[o + 2] = Math.round(v.s * 10); a[o + 3] = v.dir; a[o + 4] = v.st; }
    return a;
  }
  async function loop() {
    const t0 = performance.now(); if (simSpeed > 0) sim.step(dt * simSpeed); stepMs = performance.now() - t0;
    emit({ kind: 'veh', data: frame(), t0: Date.now(), n: sim.veh.length, sim: sim.t, k: simSpeed, stepMs });
    if (tick++ % hz === 0 && !busy && !benchmarking) {   // sensors & procedural roadworks tick once a second
      busy = true;
      try {
        const { rows, vms } = await pool.process(sim.sensorRows(reg));
        emit({ kind: 'sen', data: rows, roadworks: sim.getRoadworkSnapshot(), t0: Date.now(), vms });
      } finally { busy = false; }
    }
  }
  async function runBench() {
    benchmarking = true; const rows = [], total = 24000, counts = [...new Set([...Array.from({ length: Math.floor(Math.log2(nWorkers)) + 1 }, (_, i) => 2 ** i), nWorkers])];
    try { for (const t of counts) rows.push({ threads: t, perSec: await pool.bench(t, total) }); emit({ kind: 'bench', rows, total }); } finally { benchmarking = false; }
  }
  function control(m) {
    if ('rain' in m) sim.rain = clamp(m.rain, 0, 1);
    if ('speed' in m) simSpeed = clamp(m.speed, 0, 8);
    if ('n' in m) sim.setCount(clamp(m.n, 0, 6000));
    if ('thr' in m) pool.setThreshold(clamp(m.thr, 5, 60));
    if ('attack' in m && /^P[1-6]$/.test(m.attack)) pool.attack(m.attack, clamp(m.sensor, 0, reg.length - 1));
    if (m.triggerRoadwork !== undefined) {
      const idx = clamp(m.triggerRoadwork, 0, reg.length - 1);
      const r = reg[idx];
      if (r) {
        if (sim.roadworks.has(r.seg_idx)) sim.roadworks.delete(r.seg_idx);
        else sim.activateRoadwork(r.seg_idx, r, 60);
        emit({ kind: 'sen', data: [], roadworks: sim.getRoadworkSnapshot(), t0: Date.now(), vms: 0 });
      }
    }
    if (m.benchmark && !benchmarking) runBench();
  }
  const timer = setInterval(loop, 1000 / hz);
  return { control, hello, workers: nWorkers, cores, stepMs: () => stepMs, async stop() { clearInterval(timer); await pool.close(); } };
}
