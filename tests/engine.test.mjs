// Runs the simulation engine on its own (no Electron) and checks traffic frames, signed sensor rows, attacks, controls and the thread pool.
import fs from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict';
import { createEngine } from '../sim/engine.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), wait = ms => new Promise(r => setTimeout(r, ms));
const sensors = JSON.parse(await fs.readFile(path.join(root, 'data', 'sensors.json'), 'utf8'));
const sensorCount = sensors.length;
const p5Sensor = sensors.findIndex(sensor =>
  ![0, 1, 2, 4].includes(sensor.i) &&
  sensor.seg !== sensors[(sensor.i + 7) % sensorCount]?.seg
);
assert.notEqual(p5Sensor, -1, 'P5 test requires a sensor mapped to a different segment label');
const got = { veh: [], sen: [], bench: null, info: null };
const engine = await createEngine({ dataDir: path.join(root, 'data'), keysFile: path.join(root, 'private', 'keys.json'), vehicles: 300, workers: +process.env.WORKERS || undefined, envPort: 0, emit: m => { if (m.kind === 'veh') got.veh.push(m); else if (m.kind === 'sen') got.sen.push(m); else if (m.kind === 'bench') got.bench = m; else if (m.kind === 'info') got.info = m; } });
engine.hello(); const ok = (c, msg) => { assert.ok(c, msg); console.log('  ok  ' + msg); };
console.log(`engine up: ${engine.workers} crypto thread(s) on ${engine.cores} core(s)`);
engine.control({ thr: 60 });   // loose location limit: this test is about signatures; simulated GPS noise (about 6 m) would otherwise reject roughly 1 in 6000 genuine messages
await wait(2600);
const f = got.veh.at(-1); ok(f.data instanceof Int32Array && f.data.length === f.n * 5 && f.n === 300, `vehicle frames are binary Int32Array, 300 vehicles x 5 fields (${got.veh.length} frames in 2.6 s)`);
ok(got.sen.length >= 2 && got.sen[0].data.length === sensorCount, `sensor batches of ${sensorCount} rows arrive once a second (${got.sen.length} so far)`);
ok(got.sen.every(b => b.data.every(r => r[3] === 0 && r[6] === 0)), 'all genuine messages verify with the registry public keys (Ed25519)');
ok(got.info.workers === engine.workers, 'info message reports the thread count');
// Attacks. The location check runs before the segment check and GPS noise is about 6 m, so: loose limit (60 m) for every attack that is not about
// location (otherwise a genuine-looking P5 or P6 is sometimes rejected for noise), tight limit (10 m) for P2, whose clones are 15-120 m away.
const expect = { P1: 2, P3: 1, P4: 3, P5: 5, P6: 0 };
engine.control({ thr: 60 }); await wait(100);
for (const [attack, sensor] of [['P1', 0], ['P3', 1], ['P4', 2], ['P5', p5Sensor], ['P6', 4]]) {
  engine.control({ attack, sensor });
}
let before = got.sen.length; await wait(2300);
let rows = got.sen.slice(before).flatMap(b => b.data).filter(r => r[6]);
for (const [p, code] of Object.entries(expect)) { const r = rows.find(x => x[6] === +p.slice(1)); ok(r && r[3] === code, `${p} -> verdict code ${r?.[3]} (expected ${code})`); }
engine.control({ thr: 10 }); await wait(100); engine.control({ attack: 'P2', sensor: 5 });
before = got.sen.length; await wait(2300); rows = got.sen.slice(before).flatMap(b => b.data).filter(r => r[6] === 2);
ok(rows[0] && rows[0][3] === 4 && rows[0][5] >= 10, `P2 -> verdict code ${rows[0]?.[3]} (expected 4), clone ${rows[0]?.[5]} m from its registered position`);
engine.control({ speed: 0 }); await wait(400); const t0 = got.veh.at(-1).sim; await wait(600); ok(got.veh.at(-1).sim === t0, 'speed 0 pauses simulated time');
engine.control({ speed: 4 }); await wait(1200); ok(got.veh.at(-1).sim > t0 + 3, 'speed 4 runs simulated time faster');
engine.control({ n: 2000 }); await wait(600); ok(got.veh.at(-1).n === 2000 && got.veh.at(-1).data.length === 10000, 'vehicle count changes at run time (2000)');
const ms = engine.stepMs(); ok(ms < 20, `simulation step with 2000 vehicles takes ${ms.toFixed(2)} ms (budget 250 ms)`);
engine.control({ benchmark: true }); for (let i = 0; i < 100 && !got.bench; i++) await wait(300);
ok(got.bench && got.bench.rows.length >= 1, 'multi-core benchmark finished');
console.log('  benchmark (sign + verify, ' + got.bench.total + ' messages): ' + got.bench.rows.map(r => `${r.threads} thread${r.threads > 1 ? 's' : ''}: ${Math.round(r.perSec).toLocaleString()}/s`).join(' | '));
await engine.stop(); console.log('ALL ENGINE TESTS PASSED'); process.exit(0);
