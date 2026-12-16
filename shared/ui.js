// Dashboard UI + Separated Serious Game Data Collection HUD & Crypto Verification Panel
export const $ = s => document.querySelector(s) ?? { style: {}, click() {}, classList: { add() {}, remove() {}, toggle() {} }, dataset: {} };
export const kv = (k, v, f) => `<div class="kv"><span>${k}</span><b${f ? ` data-f="${f}"` : ''}>${v}</b></div>`;
export function spark(cv, arr, color, minSpan = 10) {
  const c = cv.getContext?.('2d'); if (!c) return; const w = cv.width, h = cv.height; c.clearRect(0, 0, w, h); if (arr.length < 2) return;
  let lo = Math.min(...arr), hi = Math.max(...arr); const span = Math.max(hi - lo, minSpan), mid = (lo + hi) / 2; lo = mid - span / 2; hi = mid + span / 2;
  const pt = i => [i / (arr.length - 1) * (w - 6) + 1, h - 5 - ((arr[i] - lo) / (hi - lo)) * (h - 12)];
  c.beginPath(); arr.forEach((v, i) => { const [x, y] = pt(i); i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.strokeStyle = color; c.lineWidth = 2.4; c.lineJoin = 'round'; c.stroke();
  c.lineTo(w - 5, h); c.lineTo(1, h); c.closePath(); c.globalAlpha = .16; c.fillStyle = color; c.fill(); c.globalAlpha = 1;
  const [ex, ey] = pt(arr.length - 1); c.beginPath(); c.arc(ex, ey, 3.2, 0, 6.3); c.fillStyle = color; c.fill();
}
const ATK_NAMES = { P1: 'Edited after signing', P2: 'Cloned sensor, wrong place', P3: 'Unregistered identity', P4: 'Replayed message', P5: 'Wrong segment id', P6: 'Stolen key (known limit)' };

export function setCrypto(d) {
  put('#cAcc', String(d.acc)); put('#cRej', String(d.rej)); put('#cFpr', d.genuine ? `${d.genuineRej} of ${d.genuine} (${(d.genuineRej / d.genuine * 100).toFixed(1)}%)` : '–');
  put('#cVms', d.vms === null ? 'on server' : `${d.vms.toFixed(2)} ms`); put('#cTarget', d.target); put('#thrv', `${d.thr} m`);
  for (const p of Object.keys(ATK_NAMES)) {
    const a = d.atk[p], e = $('#cr' + p); if (!a.sent) { put('#cr' + p, '–'); continue; }
    const txt = p === 'P6' ? `${a.sent - a.det} of ${a.sent} passed` : `${a.det} of ${a.sent} caught`; put('#cr' + p, txt);
    const c = (p === 'P6' ? a.det === 0 : a.det === a.sent) ? 'r good' : 'r miss';
    if (e._c !== c) { e._c = c; e.className = c; }
  }
}

/**
 * Memperbarui HUD Serious Game & Pengambilan Dataset (Tab terpisah: Data / Game)
 */
export function setGameHud(g) {
  if (!g) return;
  const pct = g.progressPct ?? 0;
  const valid = g.validSamples ?? 0;
  const target = g.targetSamples ?? 2000;
  const integrity = g.integrityPct ?? 100;

  put('#sgProg', `${pct}%`);
  put('#sgSamples', `${valid}/${target}`);
  put('#sgInt', `${integrity}%`);
  put('#sgProgPanel', `${pct}% (${valid}/${target})`);
  put('#sgIntPanel', `${integrity}%`);
  put('#sgMit', String(g.threatsMitigated ?? 0));
  put('#sgIso', String(g.isolatedCount ?? 0));
  if (g.targetSid) put('#sgTarget', g.targetSid);

  const bar = $('#sgBarFill');
  if (bar && bar.style) bar.style.width = `${pct}%`;

  const barPanel = $('#sgBarFillPanel');
  if (barPanel && barPanel.style) barPanel.style.width = `${pct}%`;

  const feed = $('#sgAlerts');
  if (feed && Array.isArray(g.activeAlerts)) {
    feed.innerHTML = g.activeAlerts.length
      ? g.activeAlerts.map(a => `<li class="ev ${a.code === 'P6' ? 'alert' : 'warn'}" data-sid="${a.sid}" data-idx="${a.sensorIdx}">
          <time>t=${a.time}s</time>
          <div><b>[${a.code}] ${a.sid}</b><br><span class="mut small">${a.name}</span></div>
        </li>`).join('')
      : '<li class="mut small" style="padding:4px 0">Monitoring 40 LTPP segments…</li>';
  }
}

export function setHardware(d) {
  $('#hw').hidden = false; $('#cartoBox').hidden = false; put('#cartoState', d.hasCartoKey ? 'Key saved' : 'No key'); put('#cartoPath', d.settingsPath ?? 'settings.json'); document.querySelectorAll('[data-q="ultra"]').forEach(b => { b.hidden = false; });
  put('#hwCores', String(d.cores)); put('#hwWorkers', d.workers ? `${d.workers} crypto + sim + UI` : '…'); put('#hwInfo', [d.cpuModel, d.memGB && `${d.memGB} GB RAM`, d.gpu, d.platform].filter(Boolean).join(' · '));
}

export function setBench(rows) {
  const base = rows[0].perSec; $('#benchOut').innerHTML = '<tr><td class="mut">Threads</td><td class="r">messages/s</td><td class="r">speed-up</td></tr>' + rows.map(r => `<tr><td>${r.threads}</td><td class="r">${Math.round(r.perSec).toLocaleString()}</td><td class="r">${(r.perSec / base).toFixed(2)}×</td></tr>`).join('');
}

const put = (id, t) => { const e = $(id); if (e._t !== t) { e._t = t; e.textContent = t; } };
const pill = (id, t, cls) => { const e = $(id); put(id, t); if (e._c !== cls) { e._c = cls; e.className = 'pill ' + cls; } };

export function setKpi(d) {
  put('#kV', String(d.vehicles)); put('#kVsub', `${d.moving} moving · ${d.stopped} stopped`);
  put('#kS', d.avg === null ? '–' : `${d.avg.toFixed(0)} km/h`); put('#kSsub', d.paused ? 'simulation paused' : 'moving vehicles'); spark($('#spS'), d.spdHist, '#3ee0c4', 12);
  put('#kC', d.paused ? '–' : `${d.cong}%`); if (d.paused) pill('#kCchip', 'paused', ''); else pill('#kCchip', d.cong < 15 ? 'Smooth' : d.cong < 35 ? 'Busy' : 'Heavy', d.cong < 15 ? 'ok' : d.cong < 35 ? 'warn' : 'bad'); spark($('#spC'), d.conHist, d.cong < 15 ? '#4ade80' : d.cong < 35 ? '#ffb020' : '#ff5d6c', 20);
  put('#kN', `${d.ok} ok`); pill('#kNchip', `${d.rej} rejected`, d.recentRej ? 'bad' : d.rej ? 'warn' : 'ok');
  if (d.p95 === null) { put('#kL', '–'); pill('#kLchip', d.local ? 'local simulation' : 'waiting', ''); }
  else { put('#kL', d.p95 >= 1000 ? `${(d.p95 / 1000).toFixed(2)} s` : `${d.p95} ms`); pill('#kLchip', d.p95 < 1000 ? 'within 2 s target' : d.p95 < 2000 ? 'near 2 s target' : 'over 2 s target', d.p95 < 1000 ? 'ok' : d.p95 < 2000 ? 'warn' : 'bad'); }
  put('#kE', d.clock); put('#kEsub', `${d.rain > 0 ? `Rain ${Math.round(d.rain * 100)}%` : 'Clear'} · ${d.speed}`);
}

const I = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICON = {
  layers: I('<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>'),
  weather: I('<path d="M7 17a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.2 4.2 0 0 1-.5 8H7Z"/><path d="m9 20 1-2m4 2 1-2"/>'),
  traffic: I('<path d="M4 16h16M6 16l1.6-6h8.8L18 16M7.5 16v2.5M16.5 16v2.5"/>'),
  crypto: I('<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>'),
  game: I('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/>'),
  events: I('<path d="M6 17v-6a6 6 0 1 1 12 0v6l2 2H4l2-2Z"/><path d="M10 21h4"/>'),
  system: I('<circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1"/>'),
};
const TAB_TITLES = {
  layers: 'Layers & 3D Map',
  weather: 'Weather & Time',
  traffic: 'Traffic Flow',
  crypto: 'Cryptospatial Verification',
  game: 'Data Collection & Serious Game',
  events: 'Events Log',
  system: 'System & Quality',
};
const sw = (id, label, on) => `<label class="sw"><input type="checkbox" id="${id}"${on ? ' checked' : ''}><i></i><span>${label}</span></label>`;

const CSS = `
:root{--bg:rgba(11,17,24,.9);--bg2:rgba(255,255,255,.06);--line:rgba(255,255,255,.1);--ink:#e8eef5;--mut:#8b9bb0;--acc:#3ee0c4;--warn:#ffb020;--bad:#ff5d6c;--ok:#4ade80}
#ui{position:fixed;inset:0;pointer-events:none;z-index:10;font:13px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--ink)}
#ui>*{pointer-events:auto}#ui [hidden]{display:none!important}
#ui button{font:inherit;color:inherit;cursor:pointer;border:0;background:var(--bg2);border-radius:9px;padding:6px 10px;transition:background .15s,transform .1s}
#ui button:hover{background:rgba(255,255,255,.12)}#ui button:active{transform:scale(.97)}#ui button:focus-visible,#ui input:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
#ui button.primary{background:var(--acc);color:#04211c;font-weight:600}
#ui button.danger{background:rgba(255,93,108,.22);color:#ff8a96;border:1px solid rgba(255,93,108,.4)}
.glass{background:var(--bg);border:1px solid var(--line);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.35)}
#top{position:absolute;top:12px;left:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:calc(100% - 24px)}
.brand{display:flex;align-items:center;gap:9px;padding:8px 14px 8px 10px}.brand b{font-weight:650;letter-spacing:.2px}.brand small{color:var(--mut)}
.logo{width:22px;height:22px;border-radius:7px;background:conic-gradient(from 210deg,#3ee0c4,#2d9cff,#a78bfa,#3ee0c4);box-shadow:0 0 14px #3ee0c455}
.chip{padding:6px 11px;border-radius:99px;background:var(--bg);border:1px solid var(--line);font-size:12px;color:var(--mut);white-space:nowrap;font-variant-numeric:tabular-nums}
.chip.live{color:var(--ok)}.chip.local{color:var(--warn)}.chip b{color:var(--ink);font-weight:600}
.sg-bar{display:inline-block;width:64px;height:6px;background:rgba(255,255,255,.15);border-radius:99px;vertical-align:middle;margin:0 5px;overflow:hidden}
.sg-bar i{display:block;height:100%;width:0%;background:var(--acc);transition:width .25s}
.sg-bar-wide{display:block;width:100%;height:8px;background:rgba(255,255,255,.12);border-radius:99px;margin:6px 0 10px;overflow:hidden}
.sg-bar-wide i{display:block;height:100%;width:0%;background:var(--acc);transition:width .25s}
#rail{position:absolute;left:12px;top:64px;display:flex;flex-direction:column;gap:4px;padding:6px}
#rail button{position:relative;width:40px;height:40px;padding:0;display:grid;place-items:center;background:transparent;color:var(--mut)}
#rail button svg{width:21px;height:21px}#rail button.on{background:var(--acc);color:#04211c}
#rail .bd{position:absolute;top:2px;right:2px;min-width:16px;height:16px;border-radius:8px;background:var(--bad);color:#fff;font-size:10px;line-height:16px;text-align:center;padding:0 4px}
#panel{position:absolute;left:72px;top:64px;width:325px;max-height:calc(100% - var(--foot,110px) - 112px);overflow:auto;padding:14px 16px}
#panel h3{margin:14px 0 8px;font-size:11px;font-weight:600;color:var(--mut);letter-spacing:.8px;text-transform:uppercase}#panel h3:first-child{margin-top:0}
.seg{display:flex;gap:2px;padding:3px;background:var(--bg2);border-radius:11px}.seg button{flex:1;background:transparent;padding:6px 4px;font-size:12px}.seg button.on{background:var(--acc);color:#04211c;font-weight:600}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 0}.row span{color:var(--mut)}.row b{font-variant-numeric:tabular-nums;font-weight:600}
input[type=range]{width:100%;accent-color:var(--acc);margin:2px 0 6px}
.sw{display:flex;align-items:center;gap:10px;margin:8px 0;cursor:pointer}.sw input{position:absolute;opacity:0}.sw i{width:34px;height:20px;border-radius:10px;background:rgba(255,255,255,.14);position:relative;transition:background .15s;flex:none}
.sw i:after{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform .15s}.sw input:checked+i{background:var(--acc)}.sw input:checked+i:after{transform:translateX(14px)}.sw input:focus-visible+i{outline:2px solid var(--acc);outline-offset:2px}
.legend{display:flex;align-items:center;gap:8px;margin-top:8px;color:var(--mut);font-size:12px}.rp{display:block;width:80px;height:8px;border-radius:4px;flex:none;background:linear-gradient(90deg,hsl(119 70% 45%),hsl(60 70% 45%),hsl(0 70% 45%))}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px}.mut{color:var(--mut)}.small{font-size:12px}
#events,#sgAlerts{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}.ev{display:grid;grid-template-columns:54px 1fr;gap:8px;padding:8px 10px;border-radius:10px;background:var(--bg2);border-left:3px solid var(--mut);cursor:pointer}
.ev time{color:var(--mut);font-variant-numeric:tabular-nums}.ev.warn{border-color:var(--warn)}.ev.alert{border-color:var(--bad)}.ev.ok{border-color:var(--ok)}
#card{position:absolute;right:12px;top:12px;width:320px;padding:14px 16px;max-height:calc(100% - var(--foot,110px) - 28px);overflow:auto}
.chead{display:flex;align-items:center;gap:10px}.chead h4{margin:0;font-size:15px;font-weight:650}.chead small{color:var(--mut)}.chead>div{flex:1;min-width:0}.chead .dot{width:14px;height:14px;margin:0}
.chead button{padding:4px 8px}
.big{display:flex;align-items:baseline;gap:6px;margin:12px 0 6px}.big b{font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}.big span{color:var(--mut)}
.st{margin-left:auto;font-style:normal;font-size:11px;font-weight:600;padding:3px 9px;border-radius:99px;background:rgba(74,222,128,.15);color:var(--ok)}.st.slow{background:rgba(255,176,32,.15);color:var(--warn)}.st.bad{background:rgba(255,93,108,.16);color:var(--bad)}
.meter{position:relative;height:6px;border-radius:3px;background:var(--bg2);margin-bottom:10px}.meter i{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:var(--acc);transition:width .25s}.meter u{position:absolute;top:-3px;bottom:-3px;width:2px;background:#fff9}
.kv{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-top:1px solid var(--line)}.kv span{color:var(--mut)}.kv b{font-weight:550;text-align:right;font-variant-numeric:tabular-nums}
.acts{display:flex;gap:6px;margin-top:12px;flex-wrap:wrap}.acts button.on{background:var(--acc);color:#04211c}
#toast{position:absolute;left:50%;top:14px;transform:translateX(-50%);padding:9px 16px;border-radius:10px;background:var(--bad);color:#fff;font-weight:500;max-width:90%}
@media(max-width:800px){#panel{left:12px;right:12px;top:auto;bottom:calc(var(--foot,110px) + 68px);width:auto;max-height:42%}#rail{top:auto;bottom:calc(var(--foot,110px) + 8px);flex-direction:row}#card{left:12px;right:12px;top:58px;width:auto;max-height:40%}.brand small{display:none}}
.cesium-viewer-bottom{bottom:calc(var(--foot,110px) - 6px)!important}
#kpi{position:absolute;left:12px;right:12px;bottom:12px;display:flex;gap:8px;align-items:stretch;padding:8px}
#kpi .tiles{flex:1;min-width:0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.tile{display:flex;flex-direction:column;gap:3px;min-width:0;padding:9px 13px 8px;border-radius:11px;background:rgba(255,255,255,.07)}
.tile small{font-size:12px;color:#aab8c8}.tile b{font-size:27px;line-height:1.05;font-weight:700;font-variant-numeric:tabular-nums;color:#fff;white-space:nowrap}
.tile>span{font-size:12px;color:#aab8c8;min-height:20px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.tile canvas{display:block;width:100%;height:34px;margin-top:2px}
.cg{display:grid;grid-template-columns:1fr 1fr;gap:6px}.cg>div{background:var(--bg2);border-radius:10px;padding:8px 10px}.cg small{display:block;color:var(--mut);font-size:11.5px}.cg b{font-size:18px;font-variant-numeric:tabular-nums}
.atk{width:100%;border-collapse:collapse;font-size:12.5px}.atk td{padding:5px 4px;border-top:1px solid var(--line);vertical-align:middle}.atk td:first-child b{color:var(--acc)}.atk button{padding:3px 9px}.atk .r{text-align:right;color:var(--mut);font-variant-numeric:tabular-nums;white-space:nowrap}.atk .r.good{color:var(--ok)}.atk .r.miss{color:var(--warn)}
.pill{font-style:normal;font-size:11.5px;font-weight:650;padding:2px 9px;border-radius:99px;background:rgba(255,255,255,.12);color:#dbe5f0}
.pill.ok{background:rgba(74,222,128,.18);color:var(--ok)}.pill.warn{background:rgba(255,176,32,.2);color:var(--warn)}.pill.bad{background:rgba(255,93,108,.22);color:#ff8a96}
#kpiToggle{align-self:flex-start;padding:4px 9px}
#kpi.compact .tile canvas,#kpi.compact .tile>span{display:none}#kpi.compact .tile{padding:6px 12px;gap:1px}#kpi.compact .tile b{font-size:20px}#kpi.compact .tile small{font-size:11px}
@media(max-width:1100px){#kpi .tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:560px){#kpi .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}#kpi.compact .tiles{grid-template-columns:repeat(3,minmax(0,1fr))}#kpi.compact .tile b{font-size:17px}.tile b{font-size:21px}.tile canvas{display:none}.tile{padding:7px 10px}}
@media(prefers-reduced-motion:reduce){#ui *{transition:none!important}}`;

export function mountUI() {
  document.querySelector('#hud')?.remove();
  if (!document.getElementById('cesium')) document.body.insertAdjacentHTML('afterbegin', '<div id="cesium"></div>');
  document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
  const rail = ['layers', 'weather', 'traffic', 'crypto', 'game', 'events', 'system']
    .map(t => `<button data-tab="${t}" title="${TAB_TITLES[t]}" aria-label="${TAB_TITLES[t]}">${ICON[t]}${t === 'events' ? '<span class="bd" id="bd" hidden></span>' : ''}</button>`)
    .join('');

  document.body.insertAdjacentHTML('beforeend', `<div id="ui">
<div id="top"><div class="brand glass"><span class="logo"></span><b>Road Twin</b><small>Serious Game · 40-Segment LTPP</small></div>
 <span class="chip" id="srcChip">starting…</span>
 <span class="chip">Dataset: <b id="sgProg">0%</b><span class="sg-bar"><i id="sgBarFill"></i></span>(<span id="sgSamples">0/2000</span>)</span>
 <span class="chip">Integrity: <b id="sgInt" style="color:var(--ok)">100%</b></span>
 <span class="chip" id="spdChip">1×</span><span class="chip" id="fpsChip">– fps</span><span class="chip" id="clockChip">12:00</span></div>
<nav id="rail" class="glass" aria-label="Panels">${rail}</nav>
<aside id="panel" class="glass" hidden>
 <section data-sec="layers" hidden><h3>Road layer</h3>
  <div class="seg"><button data-l="iri" class="on">Condition (IRI)</button><button data-l="den">Density</button><button data-l="spd">Speed</button></div>
  <div class="legend"><i class="rp"></i><span id="lgt"></span></div>
  <h3>Map style</h3><div class="seg"><button data-base="voyager">Light</button><button data-base="dark">Dark</button><button data-base="osm">OpenStreetMap</button></div>
  <div id="cartoBox" hidden><label class="row"><span>CARTO API key</span><b id="cartoState">No key</b></label>
   <div class="acts" style="margin:0"><input id="cartoKey" type="password" autocomplete="off" placeholder="paste your key" style="flex:1;min-width:0;background:var(--bg2);border:1px solid var(--line);border-radius:9px;padding:6px 8px;color:inherit"><button id="cartoSave">Save</button></div>
   <p class="mut small">Needed for Light & Dark styles. Stored in <span id="cartoPath">settings.json</span>.</p></div>
  <h3>Imagery</h3><div class="seg"><button data-sat="0" class="on">Map</button><button data-sat="55">Blend</button><button data-sat="100">Satellite</button></div>
  <label class="row"><span>Satellite opacity</span><b id="satv">0%</b></label><input id="sat" type="range" min="0" max="100" value="0">
  <h3>Show (3D Procedural & Layers)</h3>
  ${sw('swModels', '3D vehicle models (GLB)', true)}
  ${sw('swSen', '40 LTPP sensor poles', true)}
  ${sw('swCov', 'Sensor coverage radius', true)}
  ${sw('swProcRw', '3D Roadwork zones (animated)', true)}
  ${sw('swProcBb', '3D Billboards & street ads', true)}
  ${sw('swSig', 'Traffic signals', true)}
  ${sw('swBld', 'Buildings (3D, loads terrain)', false)}
  <div class="row"><span><i class="dot" style="background:#ffb020"></i>Motorbikes</span>${sw('fBike', '', true)}</div>
  <div class="row"><span><i class="dot" style="background:#2d9cff"></i>Cars</span>${sw('fCar', '', true)}</div>
  <div class="row"><span><i class="dot" style="background:#ff5a5f"></i>Buses</span>${sw('fBus', '', true)}</div>
  <h3>Scale</h3><label class="row"><span>Vehicle enlargement</span></label><input id="size" type="range" min="1" max="10" value="4">
  <label class="row"><span>Model facing</span></label><div class="seg"><button data-face="0" class="on">0°</button><button data-face="90">90°</button><button data-face="180">180°</button><button data-face="270">270°</button></div>
  <label class="row"><span>Building height offset</span><b id="boffv">0 m</b></label><input id="boff" type="range" min="-80" max="80" value="0"></section>

 <section data-sec="weather" hidden><h3>Rain</h3>
  <div class="seg"><button data-rain="0" class="on">Clear</button><button data-rain="0.25">Light</button><button data-rain="0.6">Heavy</button><button data-rain="1">Storm</button></div>
  <label class="row"><span>Intensity</span><b id="rainv">0% · traffic ×1.00</b></label><input id="rain" type="range" min="0" max="100" value="0">
  <h3>Time of day</h3><label class="row"><span>Clock</span><b id="hourv">12:00</b></label><input id="hour" type="range" min="0" max="24" step="0.25" value="12">
  ${sw('swProfile', 'Traffic follows a daily profile', false)}<button id="play">Play day</button></section>

 <section data-sec="traffic" hidden><h3>Synthetic Traffic Volume</h3><label class="row"><span>Vehicles</span><b id="nvehv">300</b></label><input id="nveh" type="range" min="50" max="1000" step="50" value="300">
  <h3>Simulation speed</h3><div class="seg"><button data-spd="0">Pause</button><button data-spd="0.5">0.5×</button><button data-spd="1" class="on">1×</button><button data-spd="2">2×</button><button data-spd="4">4×</button><button data-spd="8">8×</button></div>
  <h3>Right now</h3><div id="tfacts" class="small"></div></section>

 <section data-sec="crypto" hidden>
  <h3>Cryptospatial Verification (40 Segments)</h3>
  <div class="cg">
    <div><small>Accepted</small><b id="cAcc">0</b></div>
    <div><small>Rejected</small><b id="cRej">0</b></div>
    <div><small>Genuine wrongly rejected</small><b id="cFpr">–</b></div>
    <div><small>Verify time per message</small><b id="cVms">–</b></div>
  </div>
  <h3>Attack lab (Manual Injection)</h3>
  <p class="small mut" style="margin:0 0 6px">Target sensor: <b id="cTarget" style="color:var(--ink)">N-001</b>. Click a sensor pole on the map to change it.</p>
  <table class="atk"><tbody id="catk"></tbody></table>
  <h3>Location threshold</h3>
  <label class="row"><span>Max distance from registered position</span><b id="thrv">25 m</b></label>
  <input id="thr" type="range" min="5" max="60" value="25">
 </section>

 <section data-sec="game" hidden>
  <h3>Data Collection &amp; Serious Game</h3>
  <div class="row"><span>Dataset Progress</span><b id="sgProgPanel">0% (0/2000)</b></div>
  <div class="sg-bar-wide"><i id="sgBarFillPanel"></i></div>
  <div class="cg" style="margin-bottom:8px">
    <div><small>Data Integrity</small><b id="sgIntPanel" style="color:var(--ok)">100%</b></div>
    <div><small>Threats Mitigated</small><b id="sgMit" style="color:var(--ok)">0</b></div>
    <div><small>Isolated Sensors</small><b id="sgIso" style="color:var(--warn)">0</b></div>
    <div><small>Selected Node</small><b id="sgTarget" style="color:var(--ink)">N-001</b></div>
  </div>
  <h3>Scenario &amp; Stochastic Events</h3>
  ${sw('swRandAtk', 'Random Events P1–P6 (Poisson)', true)}
  <div class="row"><span>Scenario Seed</span><input id="sgSeed" type="number" value="42" min="1" style="width:80px;background:var(--bg2);border:1px solid var(--line);border-radius:7px;padding:4px 7px;color:inherit;text-align:right"></div>
  <div class="acts" style="margin:8px 0 10px">
    <button id="btnIsolateTarget" class="danger">Isolate / Recover Node</button>
    <button id="btnExportDataset" class="primary">Export Dataset CSV</button>
    <button id="btnResetMission">Reset Mission</button>
  </div>
  <h3>Live Threat Alerts (Click to Zoom)</h3>
  <ul id="sgAlerts"></ul>
 </section>

 <section data-sec="events" hidden><h3>Event feed</h3><div class="acts" style="margin:0"><button id="evClear">Clear</button><button id="evCsv">Export CSV</button></div><ul id="events"></ul></section>

 <section data-sec="system" hidden><h3>Quality</h3><div class="seg"><button data-q="auto" class="on">Auto</button><button data-q="eco">Eco</button><button data-q="low">Low</button><button data-q="medium">Medium</button><button data-q="high">High</button><button data-q="ultra" hidden>Ultra</button></div>
  <p id="perf" class="mut small">–</p><h3>Latency, engine to render</h3><div class="row"><span>p50</span><b id="p50">–</b></div><div class="row"><span>p95</span><b id="p95">–</b></div>
  <div id="hw" hidden><h3>Hardware</h3><div class="cg"><div><small>CPU threads</small><b id="hwCores">–</b></div><div><small>Engine threads</small><b id="hwWorkers">–</b></div></div><p id="hwInfo" class="mut small"></p>
   <div class="acts" style="margin:0"><button id="benchBtn">Run multi-core benchmark</button></div><table class="atk"><tbody id="benchOut"></tbody></table></div>
  <h3>Tools</h3><div class="acts" style="margin:0"><button id="reset">Street view</button><button id="overview">Overview</button><button id="snap">Snapshot</button></div></section>
</aside>
<aside id="card" class="glass" hidden></aside>
<footer id="kpi" class="glass" aria-label="Live indicators"><div class="tiles">
 <div class="tile"><small>Synthetic Vehicles</small><b id="kV">0</b><span id="kVsub">–</span></div>
 <div class="tile"><small>Average speed</small><b id="kS">–</b><span id="kSsub">moving vehicles</span><canvas id="spS" width="200" height="44"></canvas></div>
 <div class="tile"><small>Congestion</small><b id="kC">0%</b><span><em id="kCchip" class="pill">Smooth</em><em id="kCsub"></em></span><canvas id="spC" width="200" height="44"></canvas></div>
 <div class="tile"><small>40 LTPP Sensors</small><b id="kN">0 ok</b><span><em id="kNchip" class="pill">0 rejected</em></span></div>
 <div class="tile"><small>Latency p95</small><b id="kL">–</b><span><em id="kLchip" class="pill">waiting</em></span></div>
 <div class="tile"><small>Time and weather</small><b id="kE">12:00</b><span id="kEsub">Clear · 1×</span></div></div>
 <button id="kpiToggle" aria-label="Collapse indicators" title="Collapse or expand">▾</button></footer>
<div id="toast" hidden></div></div>`);
  const panel = $('#panel'); let tab = null;
  document.querySelectorAll('#rail [data-tab]').forEach(b => b.onclick = () => {
    tab = tab === b.dataset.tab ? null : b.dataset.tab; panel.hidden = !tab;
    document.querySelectorAll('#rail [data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    document.querySelectorAll('#panel [data-sec]').forEach(s => { s.hidden = s.dataset.sec !== tab; });
    document.dispatchEvent(new CustomEvent('twin:tab', { detail: tab }));
  });
  document.querySelectorAll('#ui .seg').forEach(g => g.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); } }));
  $('#catk').innerHTML = Object.entries(ATK_NAMES).map(([p, n]) => `<tr><td><b>${p}</b> ${n}</td><td class="r" id="cr${p}">–</td><td><button data-atk="${p}">Inject</button></td></tr>`).join('');
  const kpi = $('#kpi'), setFoot = () => document.documentElement.style.setProperty('--foot', (kpi.offsetHeight + 12) + 'px');
  let compact = innerWidth < 560; try { const k = localStorage.getItem('twin.kpi'); if (k) compact = k === 'compact'; } catch (e) {}
  const applyCompact = () => { kpi.classList.toggle('compact', compact); $('#kpiToggle').textContent = compact ? '▴' : '▾'; setFoot(); };
  $('#kpiToggle').onclick = () => { compact = !compact; try { localStorage.setItem('twin.kpi', compact ? 'compact' : 'full'); } catch (e) {} applyCompact(); };
  applyCompact(); if (window.ResizeObserver) new ResizeObserver(setFoot).observe(kpi);
  $('#rail [data-tab="game"]').click();
}