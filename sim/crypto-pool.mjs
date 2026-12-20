// A pool of crypto threads. Sensors are sharded over the threads (idx % threads), so each thread owns its sensors' sequence numbers.
import { Worker } from 'node:worker_threads';

export class CryptoPool {
  constructor({ workers, reg, keys }) {
    this.n = workers; this.pending = new Map(); this.nextId = 1; this.ws = [];
    this.ready = Promise.all(Array.from({ length: workers }, (_, i) => new Promise((resolve, reject) => {
      const w = new Worker(new URL('./crypto-worker.mjs', import.meta.url), { workerData: { reg, keys } });
      w.on('message', m => { if (m.id === 0) return resolve(); const p = this.pending.get(m.id); if (p) { this.pending.delete(m.id); p(m); } });
      w.on('error', e => { console.error('crypto thread', i, e); reject(e); });
      this.ws[i] = w;
    })));
  }
  call(i, msg) { return new Promise(res => { const id = this.nextId++; this.pending.set(id, res); this.ws[i].postMessage({ ...msg, id }); }); }
  /** readings -> { rows, vms }: every thread handles its own sensors at the same time. */
  async process(readings) {
    const shards = Array.from({ length: this.n }, () => []); for (const r of readings) shards[r[0] % this.n].push(r);
    const res = await Promise.all(shards.map((s, i) => s.length ? this.call(i, { type: 'process', readings: s }) : { rows: [], ms: 0, n: 0 }));
    const n = res.reduce((a, x) => a + x.n, 0);
    return { rows: res.flatMap(x => x.rows), vms: n ? res.reduce((a, x) => a + x.ms, 0) / n : 0 };   // vms: mean sign + verify time per message on one thread
  }
  setThreshold(thr) { this.ws.forEach(w => w.postMessage({ type: 'thr', thr })); }
  attack(type, idx) { this.ws[idx % this.n].postMessage({ type: 'attack', attack: type, idx }); }
  setIsolated(idx, isolated) { this.ws[idx % this.n].postMessage({ type: 'isolate', idx, isolated }); }
  reset() { this.ws.forEach(w => w.postMessage({ type: 'reset' })); }
  /** total sign+verify cycles split evenly over the first `threads` threads; resolves with messages per second */
  async bench(threads, total) {
    const per = Math.ceil(total / threads), t0 = performance.now();
    await Promise.all(Array.from({ length: threads }, (_, i) => this.call(i, { type: 'bench', count: per })));
    return per * threads / ((performance.now() - t0) / 1000);
  }
  close() { return Promise.all(this.ws.map(w => w.terminate())); }
}