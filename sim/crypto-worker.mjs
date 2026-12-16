// One crypto thread. Owns a shard of the sensors (idx % threads): builds each sensor's signed message, applies a queued forgery,
// then verifies it like the ingest server does: identity, signature, sequence, location, segment (Ed25519, native OpenSSL).
import { parentPort, workerData } from 'node:worker_threads';
import crypto from 'node:crypto';

const { reg, keys } = workerData;
const SPKI = Buffer.from('302a300506032b6570032100', 'hex'), PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');   // DER prefixes for raw Ed25519 keys
const priv = {}, pub = {}, byId = Object.fromEntries(reg.map(r => [r.sid, r]));
for (const r of reg) {
  priv[r.sid] = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(keys[r.sid], 'hex').subarray(0, 32)]), format: 'der', type: 'pkcs8' });   // secret = seed (32) + public (32)
  pub[r.sid] = crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(r.pub, 'hex')]), format: 'der', type: 'spki' });                        // the registry's public key is what verification uses
}
const attacker = crypto.generateKeyPairSync('ed25519');
const seq = {}, last = {}, prev = {}; let thr = 25; const attacks = [];   // attacks: [{ atk, idx }]
reg.forEach(r => { seq[r.sid] = 0; last[r.sid] = 0; });

const canon = m => [m.sid, m.seg, m.seq, m.lon.toFixed(6), m.lat.toFixed(6), m.v.toFixed(3), m.vol, m.spd].join('|');
const meters = (lon1, lat1, lon2, lat2) => Math.hypot((lon1 - lon2) * 111320 * Math.cos((lat1 + lat2) * Math.PI / 360), (lat1 - lat2) * 110574);
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const sign = (m, key) => crypto.sign(null, Buffer.from(canon(m)), key);

function verify(m) {
  const r = byId[m.sid]; if (!r) return 1;                                                                    // unregistered identity
  if (!crypto.verify(null, Buffer.from(canon(m)), pub[m.sid], m.sig)) return 2;                                // bad signature
  if (m.seq <= last[m.sid]) return 3;                                                                          // replayed or stale
  if (meters(m.lon, m.lat, r.lon, r.lat) > thr) return 4;                                                      // off registered location
  if (m.seg !== r.seg) return 5;                                                                               // wrong segment
  last[m.sid] = m.seq; return 0;
}
function forge(m, atk, r) {
  if (atk === 1) { m.lat += .002; m.v = 1.8; return m; }                                                       // edited after signing
  if (atk === 4) return prev[m.sid] ?? (m.lat += .002, m.v = 1.8, m);                                          // old valid message sent again
  if (atk === 2) { const d = 15 + Math.random() * 105, a = Math.random() * 6.283; m.lat += d * Math.sin(a) / 110574; m.lon += d * Math.cos(a) / 111320; }   // valid key, 15-120 m away
  if (atk === 3) m.sid = 'X-901';
  if (atk === 5) m.seg = reg[(r.i + 7) % reg.length].seg;
  m.v = 1.8; m.sig = sign(m, atk === 3 ? attacker.privateKey : priv[r.sid]);                                   // P2, P3, P5, P6 are validly signed (P6 = stolen key, meant to pass)
  return m;
}

function processBatch(readings) {   // readings: [idx, vibration, vehicles, 0, speed]
  const t0 = process.hrtime.bigint(), rows = [];
  for (const [i, v, vol, , spd] of readings) {
    const r = reg[i], sid = r.sid, m = { sid, seg: r.seg, seq: ++seq[sid], lon: r.lon + gauss() * 6 / 111320, lat: r.lat + gauss() * 6 / 110574, v, vol, spd };
    m.sig = sign(m, priv[sid]);
    const q = attacks.findIndex(a => a.idx === i); let atk = 0, msg = m;
    if (q >= 0) { atk = attacks[q].atk; attacks.splice(q, 1); msg = forge({ ...m }, atk, r); } else prev[sid] = { ...m };
    const code = verify(msg), reg2 = byId[msg.sid], dist = reg2 ? Math.round(meters(msg.lon, msg.lat, reg2.lon, reg2.lat)) : 0, row = [i, +msg.v.toFixed(3), msg.vol, code, msg.spd, dist, atk];
    if (code || atk) row.push(+msg.lon.toFixed(6), +msg.lat.toFixed(6));
    rows.push(row);
  }
  return { rows, ms: Number(process.hrtime.bigint() - t0) / 1e6, n: readings.length };
}
function bench(count) {   // full sign + verify cycles, as fast as this thread can go
  let ok = 0;
  for (let k = 0; k < count; k++) { const r = reg[k % reg.length], m = { sid: r.sid, seg: r.seg, seq: ++seq[r.sid], lon: r.lon, lat: r.lat, v: .4, vol: 3, spd: 20 }; m.sig = sign(m, priv[r.sid]); if (verify(m) === 0) ok++; }
  return ok;
}

parentPort.on('message', m => {
  if (m.type === 'process') parentPort.postMessage({ id: m.id, ...processBatch(m.readings) });
  else if (m.type === 'bench') parentPort.postMessage({ id: m.id, ok: bench(m.count) });
  else if (m.type === 'thr') thr = m.thr;
  else if (m.type === 'attack') attacks.push({ atk: +m.attack.slice(1), idx: m.idx });
});
parentPort.postMessage({ id: 0, type: 'ready' });
