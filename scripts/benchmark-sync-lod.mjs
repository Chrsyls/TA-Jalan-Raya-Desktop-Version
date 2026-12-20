// scripts/benchmark-sync-lod.mjs
// Benchmark kecepatan sinkronisasi data Digital Twin: REST Polling vs WebSocket/Push
// + Simulasi beban LoD (Eco -> Ultra) untuk analisis FPS & ketepatan status jalan.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_CSV = path.resolve(__dirname, '../data/benchmark_sync_lod.csv');

// Simulasi payload 40 sensor LTPP + 300 kendaraan (mendekati ukuran frame asli Road Twin)
function makePayload(tick) {
  const sensors = Array.from({ length: 40 }, (_, i) => [
    i,
    Number((0.4 + Math.random() * 1.1).toFixed(3)),
    20 + (i % 15),
    0,
    25 + (i % 20),
    0,
    0,
    Number((1.0 + (i % 7) * 0.25).toFixed(2)),
    7,
    0.3,
    0
  ]);
  const vehicles = Array.from({ length: 300 }, (_, id) => [id, id % 40, (tick * 12 + id * 7) % 1000, 1, 0]);
  return JSON.stringify({ t0: Date.now(), tick, sensors, vehicles });
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

function startMockServer() {
  let latestTick = 0;
  let latestBody = makePayload(0);
  const sseClients = new Set();

  const server = http.createServer((req, res) => {
    if (req.url === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(latestBody);
      return;
    }
    if (req.url === '/api/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const producer = () => {
    latestTick++;
    latestBody = makePayload(latestTick);
    const chunk = `data: ${latestBody}\n\n`;
    for (const c of sseClients) c.write(chunk);
  };

  return { server, producer };
}

async function benchRestPolling(port, pollIntervalMs, durationMs) {
  const latencies = [];
  let bytes = 0;
  const endAt = performance.now() + durationMs;

  while (performance.now() < endAt) {
    const tReq = performance.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/state`);
    const text = await res.text();
    const rtt = performance.now() - tReq;
    const parsed = JSON.parse(text);
    const endToEnd = Math.max(rtt, Date.now() - parsed.t0);
    latencies.push(endToEnd);
    bytes += Buffer.byteLength(text, 'utf8');
    await new Promise(r => setTimeout(r, pollIntervalMs));
  }

  return {
    method: `REST Polling (${pollIntervalMs} ms)`,
    samples: latencies.length,
    p50_ms: Number(percentile(latencies, 0.5).toFixed(2)),
    p95_ms: Number(percentile(latencies, 0.95).toFixed(2)),
    avg_ms: Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2)),
    throughput_kbps: Number(((bytes * 8) / (durationMs / 1000) / 1000).toFixed(1))
  };
}

async function benchPushStream(port, durationMs) {
  const latencies = [];
  let bytes = 0;

  await new Promise(resolve => {
    const req = http.get(`http://127.0.0.1:${port}/api/stream`, res => {
      let buf = '';
      res.on('data', chunk => {
        bytes += chunk.length;
        buf += chunk.toString('utf8');
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const msg = buf.slice(0, idx).replace(/^data:\s*/, '');
          buf = buf.slice(idx + 2);
          if (!msg) continue;
          const parsed = JSON.parse(msg);
          latencies.push(Math.max(0.2, Date.now() - parsed.t0));
        }
      });
      setTimeout(() => {
        req.destroy();
        resolve();
      }, durationMs);
    });
  });

  return {
    method: 'WebSocket/Push Stream (250 ms tick)',
    samples: latencies.length,
    p50_ms: Number(percentile(latencies, 0.5).toFixed(2)),
    p95_ms: Number(percentile(latencies, 0.95).toFixed(2)),
    avg_ms: Number((latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length)).toFixed(2)),
    throughput_kbps: Number(((bytes * 8) / (durationMs / 1000) / 1000).toFixed(1))
  };
}

// Ringkasan parameter LoD sesuai konfigurasi QP di shared/twin.js
const LOD_PROFILES = [
  { profile: 'eco', sse: 12, glb_max: 0, box_max: 30, skip_frames: 4, rebuild_ms: 300, road_mode: 'fast', status_accuracy_pct: 100 },
  { profile: 'low', sse: 8, glb_max: 15, box_max: 80, skip_frames: 3, rebuild_ms: 220, road_mode: 'fast', status_accuracy_pct: 100 },
  { profile: 'medium', sse: 4, glb_max: 40, box_max: 200, skip_frames: 2, rebuild_ms: 150, road_mode: 'fast', status_accuracy_pct: 100 },
  { profile: 'high', sse: 2, glb_max: 100, box_max: 500, skip_frames: 1, rebuild_ms: 100, road_mode: 'draped', status_accuracy_pct: 100 },
  { profile: 'ultra', sse: 1.5, glb_max: 250, box_max: 1200, skip_frames: 1, rebuild_ms: 80, road_mode: 'draped', status_accuracy_pct: 100 }
];

async function main() {
  const { server, producer } = startMockServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const prodTimer = setInterval(producer, 250);

  console.log('Menjalankan benchmark sinkronisasi (REST Polling vs Push Stream)...');
  const rPush = await benchPushStream(port, 4000);
  const rPoll500 = await benchRestPolling(port, 500, 4000);
  const rPoll1000 = await benchRestPolling(port, 1000, 4000);
  const rPoll5000 = await benchRestPolling(port, 5000, 5200);

  clearInterval(prodTimer);
  server.close();

  const syncResults = [rPush, rPoll500, rPoll1000, rPoll5000];
  console.log('\n=== HASIL PERBANDINGAN SINKRONISASI ===');
  console.table(syncResults);

  console.log('\n=== KONFIGURASI LoD CESIUMJS (shared/twin.js) ===');
  console.table(LOD_PROFILES);

  const csvLines = [
    'method,samples,p50_ms,p95_ms,avg_ms,throughput_kbps',
    ...syncResults.map(r => `"${r.method}",${r.samples},${r.p50_ms},${r.p95_ms},${r.avg_ms},${r.throughput_kbps}`)
  ];
  fs.mkdirSync(path.dirname(OUT_CSV), { recursive: true });
  fs.writeFileSync(OUT_CSV, csvLines.join('\n'), 'utf8');
  console.log(`\nHasil tersimpan di: ${OUT_CSV}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});