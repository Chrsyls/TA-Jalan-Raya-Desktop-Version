// One crypto thread. Owns a shard of the 40 LTPP virtual sensors (idx % threads): builds each sensor's signed message, applies a queued forgery,
// then verifies it like the ingest server does: identity, signature, sequence, location, segment (Ed25519, native OpenSSL).
import { parentPort, workerData } from 'node:worker_threads';
import crypto from 'node:crypto';

const { reg, keys = {} } = workerData || { reg: [], keys: {} };
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');

const priv = {};
const pub = {};
const byId = Object.fromEntries(reg.map(r => [r.sid, r]));

for (const r of reg) {
  const privHex = keys[r.sid];
  const pubHex = r.pub;

  if (typeof privHex === 'string' && privHex.length >= 64 && typeof pubHex === 'string' && pubHex.length >= 64) {
    priv[r.sid] = crypto.createPrivateKey({
      key: Buffer.concat([PKCS8, Buffer.from(privHex, 'hex').subarray(0, 32)]),
      format: 'der',
      type: 'pkcs8'
    });
    pub[r.sid] = crypto.createPublicKey({
      key: Buffer.concat([SPKI, Buffer.from(pubHex, 'hex').subarray(0, 32)]),
      format: 'der',
      type: 'spki'
    });
  } else {
    // Fallback deterministik agar worker TIDAK crash jika sensors.json baru belum di-gen-keys
    const seed = crypto.createHash('sha256').update(`road-twin-ed25519:${r.sid}`).digest();
    const fallbackPriv = crypto.createPrivateKey({
      key: Buffer.concat([PKCS8, seed.subarray(0, 32)]),
      format: 'der',
      type: 'pkcs8'
    });
    priv[r.sid] = fallbackPriv;
    pub[r.sid] = crypto.createPublicKey(fallbackPriv);
  }
}

const attacker = crypto.generateKeyPairSync('ed25519');
const seq = {};
const last = {};
const prev = {};
let thr = 25;
const attacks = [];
const isolated = new Set();

reg.forEach(r => {
  seq[r.sid] = 0;
  last[r.sid] = 0;
});

const canon = m => [
  m.sid,
  m.seg,
  m.seq,
  m.lon.toFixed(6),
  m.lat.toFixed(6),
  m.v.toFixed(3),
  m.vol,
  m.spd,
  m.iri.toFixed(2)
].join('|');

const meters = (lon1, lat1, lon2, lat2) =>
  Math.hypot(
    (lon1 - lon2) * 111320 * Math.cos(((lat1 + lat2) * Math.PI) / 360),
    (lat1 - lat2) * 110574
  );

const gauss = () =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, 1 - Math.random()))) *
  Math.cos(2 * Math.PI * Math.random());

const sign = (m, key) => crypto.sign(null, Buffer.from(canon(m)), key);

function verify(m, idx) {
  if (isolated.has(idx)) return 6; // Quarantined by operator / Agentic AI
  const r = byId[m.sid];
  if (!r) return 1;
  if (!crypto.verify(null, Buffer.from(canon(m)), pub[m.sid], m.sig)) return 2;
  if (m.seq <= last[m.sid]) return 3;
  if (meters(m.lon, m.lat, r.lon, r.lat) > thr) return 4;
  if (m.seg !== r.seg) return 5;
  last[m.sid] = m.seq;
  return 0;
}

function forge(m, atk, r) {
  // P1: Unsigned / tampered payload without re-signing
  if (atk === 1) { m.lat += 0.002; m.v = 1.85; return m; }
  // P4: Replay old signed packet
  if (atk === 4) return prev[m.sid] ?? ((m.lat += 0.002), (m.v = 1.85), m);
  // P2: GPS Spoofing / Location shift with valid key
  if (atk === 2) {
    const d = 15 + Math.random() * 105;
    const a = Math.random() * 6.283;
    m.lat += (d * Math.sin(a)) / 110574;
    m.lon += (d * Math.cos(a)) / 111320;
  }
  // P3: Rogue / Unknown Node ID signed by attacker key
  if (atk === 3) m.sid = 'X-901';
  // P5: Cross-segment splice
  if (atk === 5) m.seg = reg[(r.i + 7) % reg.length].seg;
  // P6: Insider Telemetry Poisoning
  if (atk === 6) {
    m.v = +(1.65 + Math.random() * 0.75).toFixed(3);
    m.iri = +Math.min(4.8, m.iri + 1.45).toFixed(2);
    m.spd = Math.max(4, Math.round(m.spd * 0.25));
    m.sig = sign(m, priv[r.sid]);
    return m;
  }
  m.v = 1.8;
  m.sig = sign(m, atk === 3 ? attacker.privateKey : priv[r.sid]);
  return m;
}

function processBatch(readings) {
  const t0 = process.hrtime.bigint();
  const rows = [];
  for (const item of readings) {
    const [i, v, vol, , spd, iri = 1.2, nhpci = 7.0, skorR = 0.3, isRw = 0] = item;
    const r = reg[i];
    if (!r) continue;
    const sid = r.sid;
    const m = {
      sid,
      seg: r.seg,
      seq: ++seq[sid],
      lon: r.lon + (gauss() * 6) / 111320,
      lat: r.lat + (gauss() * 6) / 110574,
      v,
      vol,
      spd,
      iri
    };
    m.sig = sign(m, priv[sid]);

    const q = attacks.findIndex(a => a.idx === i);
    let atk = 0;
    let msg = m;
    if (q >= 0) {
      atk = attacks[q].atk;
      attacks.splice(q, 1);
      msg = forge({ ...m }, atk, r);
    } else {
      prev[sid] = { ...m };
    }

    const code = verify(msg, i);
    const reg2 = byId[msg.sid];
    const dist = reg2 ? Math.round(meters(msg.lon, msg.lat, reg2.lon, reg2.lat)) : 0;
    const row = [i, +msg.v.toFixed(3), msg.vol, code, msg.spd, dist, atk, +msg.iri.toFixed(2), nhpci, skorR, isRw];
    if (code || atk) row.push(+msg.lon.toFixed(6), +msg.lat.toFixed(6));
    rows.push(row);
  }
  return { rows, ms: Number(process.hrtime.bigint() - t0) / 1e6, n: readings.length };
}

function bench(count) {
  let ok = 0;
  for (let k = 0; k < count; k++) {
    const r = reg[k % reg.length];
    const m = {
      sid: r.sid,
      seg: r.seg,
      seq: ++seq[r.sid],
      lon: r.lon,
      lat: r.lat,
      v: 0.4,
      vol: 3,
      spd: 20,
      iri: r.ltpp?.iri ?? 1.2
    };
    m.sig = sign(m, priv[r.sid]);
    if (verify(m, r.i) === 0) ok++;
  }
  return ok;
}

parentPort.on('message', m => {
  if (m.type === 'process') parentPort.postMessage({ id: m.id, ...processBatch(m.readings) });
  else if (m.type === 'bench') parentPort.postMessage({ id: m.id, ok: bench(m.count) });
  else if (m.type === 'thr') thr = m.thr;
  else if (m.type === 'attack') attacks.push({ atk: +m.attack.slice(1), idx: m.idx });
  else if (m.type === 'isolate') {
    if (m.isolated) isolated.add(m.idx);
    else isolated.delete(m.idx);
  } else if (m.type === 'reset') {
    attacks.length = 0;
    isolated.clear();
    reg.forEach(r => {
      seq[r.sid] = 0;
      last[r.sid] = 0;
      delete prev[r.sid];
    });
  }
});

parentPort.postMessage({ id: 0, type: 'ready' });