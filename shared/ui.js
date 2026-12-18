export const $ = s => document.querySelector(s);
export const kv = (l, t, f = '') => `<div class="kv"><span>${l}</span><b ${f ? `data-f="${f}"` : ''}>${t}</b></div>`;

let _liveTotalPackets = 0;

export function mountUI() {
  const style = document.createElement('style');
  style.textContent = `
    #ui { position:fixed; inset:0; pointer-events:none; font-family:'Google Sans', system-ui, -apple-system, sans-serif; color:#202124; z-index:100; }
    #ui button, #ui input, #ui select { pointer-events:auto; font-family:inherit; }

    /* Search Bar & Category Chips (GMap Top Left) */
    .gmap-top { position:absolute; top:16px; left:16px; display:flex; align-items:center; gap:10px; flex-wrap:wrap; max-width:calc(100vw - 32px); }
    .gmap-search { pointer-events:auto; display:flex; align-items:center; background:#fff; border-radius:24px; padding:8px 16px; box-shadow:0 2px 6px rgba(60,64,67,.3); width:270px; gap:10px; }
    .gmap-search input { border:none; outline:none; font-size:14px; width:100%; color:#202124; background:transparent; }
    .gmap-search .logo { font-weight:700; color:#1a73e8; font-size:14px; white-space:nowrap; }
    .gmap-chips { display:flex; gap:6px; flex-wrap:wrap; }
    .gmap-chip { background:#fff; border:1px solid #dadce0; color:#3c4043; border-radius:18px; padding:6px 13px; font-size:13px; font-weight:500; cursor:pointer; box-shadow:0 1px 3px rgba(60,64,67,.2); display:flex; align-items:center; gap:6px; transition:all .15s; }
    .gmap-chip:hover { background:#f8f9fa; }
    .gmap-chip.on { background:#e8f0fe; color:#1a73e8; border-color:#d2e3fc; }
    .gmap-chip .badge { background:#ea4335; color:#fff; border-radius:10px; font-size:10px; padding:1px 6px; }
    .g-pill-status { background:#fff; border-radius:16px; padding:5px 12px; font-size:12px; font-weight:500; color:#137333; box-shadow:0 1px 3px rgba(60,64,67,.2); }
    .g-pill-status.local { color:#1a73e8; }

    /* Side Drawer (GMap Left Sheet) */
    .gmap-drawer { pointer-events:auto; position:absolute; top:68px; left:16px; width:330px; max-height:calc(100vh - 150px); overflow-y:auto; background:#fff; border-radius:16px; box-shadow:0 4px 16px rgba(60,64,67,.28); padding:14px; }
    .gmap-drawer[hidden] { display:none; }
    .gmap-drawer h3 { margin:0 0 10px; font-size:14px; color:#202124; display:flex; justify-content:space-between; align-items:center; }
    .gmap-drawer .sec { margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid #e8eaed; }
    .gmap-drawer .sec:last-child { border:none; margin:0; padding:0; }
    .gmap-drawer label { display:flex; justify-content:space-between; align-items:center; font-size:12px; color:#3c4043; margin:6px 0; }
    .row-btns { display:flex; gap:6px; flex-wrap:wrap; margin-top:6px; }
    .row-btns button, .acts button { background:#f1f3f4; border:none; border-radius:8px; padding:6px 10px; font-size:12px; font-weight:500; color:#3c4043; cursor:pointer; }
    .row-btns button:hover, .acts button:hover { background:#e8eaed; }
    .row-btns button.on, .acts button.on { background:#1a73e8; color:#fff; }
    .acts button.primary, .row-btns button.primary { background:#1a73e8; color:#fff; }
    .acts button.danger { background:#fce8e6; color:#c5221f; }
    .kv { display:flex; justify-content:space-between; font-size:12px; padding:3px 0; gap:8px; }
    .kv span { color:#5f6368; }
    .kv b { color:#202124; text-align:right; font-weight:500; }

    /* Progress Bar untuk Pengambilan Data */
    .pbar { height:6px; background:#e8eaed; border-radius:4px; overflow:hidden; margin:6px 0 8px; }
    .pbar i { display:block; height:100%; background:#1a73e8; width:0%; transition:width .25s ease; }

    /* Info Card (GMap Selected Place Card) */
    #card { pointer-events:auto; position:absolute; top:68px; right:16px; width:300px; background:#fff; border-radius:16px; box-shadow:0 4px 16px rgba(60,64,67,.28); overflow:hidden; }
    .chead { padding:14px 16px; background:#fff; border-bottom:1px solid #e8eaed; display:flex; justify-content:space-between; align-items:flex-start; gap:8px; }
    .chead h4 { margin:0; font-size:15px; color:#202124; }
    .chead small { color:#5f6368; font-size:12px; }
    .chead .x { background:transparent; border:none; font-size:16px; color:#5f6368; cursor:pointer; padding:2px 6px; border-radius:50%; }
    .chead .x:hover { background:#f1f3f4; }
    .cbody { padding:10px 16px; max-height:260px; overflow-y:auto; }
    .acts { padding:10px 16px 14px; display:flex; gap:6px; flex-wrap:wrap; border-top:1px solid #e8eaed; }
    .st { font-style:normal; font-size:11px; font-weight:600; padding:2px 8px; border-radius:10px; background:#e6f4ea; color:#137333; white-space:nowrap; }
    .st.slow { background:#fef7e0; color:#b06000; }
    .st.bad { background:#fce8e6; color:#c5221f; }
    .dot { width:10px; height:10px; border-radius:50%; margin-top:5px; flex-shrink:0; }
    .big { padding:10px 16px 4px; display:flex; align-items:baseline; gap:6px; }
    .big b { font-size:26px; color:#202124; }
    .meter { height:4px; background:#e8eaed; margin:0 16px 8px; border-radius:2px; overflow:hidden; position:relative; }
    .meter i { display:block; height:100%; background:#1a73e8; }

    /* Bottom KPI Strip (Minimal GMap Pill Bar) */
    .gmap-kpi { pointer-events:auto; position:absolute; bottom:16px; left:16px; display:flex; gap:8px; background:rgba(255,255,255,.94); padding:6px 14px; border-radius:20px; box-shadow:0 2px 8px rgba(60,64,67,.25); font-size:12px; color:#3c4043; align-items:center; backdrop-filter:blur(6px); }
    .gmap-kpi b { color:#202124; }

    /* Right Bottom Controls (GMap Zoom/Compass FABs) */
    .gmap-fabs { pointer-events:auto; position:absolute; bottom:24px; right:16px; display:flex; flex-direction:column; gap:8px; align-items:flex-end; }
    .fab-group { background:#fff; border-radius:12px; box-shadow:0 2px 6px rgba(60,64,67,.3); overflow:hidden; display:flex; flex-direction:column; }
    .fab { width:36px; height:36px; background:#fff; border:none; border-bottom:1px solid #e8eaed; font-size:16px; color:#3c4043; cursor:pointer; display:flex; align-items:center; justify-content:center; }
    .fab:last-child { border-bottom:none; }
    .fab:hover { background:#f1f3f4; color:#1a73e8; }
    .fab-pill { background:#fff; border:none; border-radius:18px; padding:7px 12px; font-size:12px; font-weight:500; color:#3c4043; box-shadow:0 2px 6px rgba(60,64,67,.25); cursor:pointer; }
    .fab-pill:hover { background:#f8f9fa; color:#1a73e8; }

    #events, #sgAlerts { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
    .ev { padding:6px 8px; border-radius:8px; background:#f8f9fa; font-size:11px; cursor:pointer; display:flex; flex-direction:column; gap:2px; border-left:3px solid #1a73e8; }
    .ev.warn { border-left-color:#fbbc04; background:#fef7e0; }
    .ev.alert { border-left-color:#ea4335; background:#fce8e6; }
    .ev time { color:#5f6368; font-size:10px; }
    #toast { pointer-events:none; position:fixed; bottom:66px; left:50%; transform:translateX(-50%); background:#323232; color:#fff; padding:9px 18px; border-radius:20px; font-size:13px; box-shadow:0 3px 10px rgba(0,0,0,.3); z-index:9999; }
    .mut { color:#5f6368; }
    .small { font-size:11px; }
    .btbl { width:100%; border-collapse:collapse; margin-top:6px; font-size:11px; }
    .btbl th { text-align:left; color:#5f6368; font-weight:600; border-bottom:1px solid #dadce0; padding:3px 2px; }
    .btbl td { padding:3px 2px; border-bottom:1px solid #f1f3f4; }
    .btbl .num { text-align:right; font-variant-numeric:tabular-nums; }
    .btbl tr.active td { background:#e8f0fe; font-weight:600; }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'ui';
  root.innerHTML = `
    <div class="gmap-top">
      <div class="gmap-search">
        <span class="logo">Road Twin</span>
        <input id="gmapSearch" type="text" placeholder="Cari RSU, LTPP, atau BB-01…" />
      </div>
      <div class="gmap-chips">
        <button class="gmap-chip on" data-tab="game">Mission</button>
        <button class="gmap-chip" data-tab="traffic">Traffic</button>
        <button class="gmap-chip" data-tab="crypto">Crypto</button>
        <button class="gmap-chip" data-tab="layers">Layers</button>
        <button class="gmap-chip" data-tab="events">Alerts <span id="bd" class="badge" hidden>0</span></button>
        <button class="gmap-chip" data-tab="settings">Settings</button>
      </div>
      <span id="srcChip" class="g-pill-status local">Loading…</span>
    </div>

    <div id="drawer" class="gmap-drawer">
      <div data-pane="game">
        <h3>Serious Game Mission</h3>
        <div class="sec">
          <div id="gameHud" class="small mut">Initializing…</div>
          <label>Random Events P1–P6 <input id="swRandAtk" type="checkbox" checked></label>
          <label>Seed <input id="sgSeed" type="number" value="42" style="width:70px;border:1px solid #dadce0;border-radius:6px;padding:3px 6px;"></label>
          <div class="row-btns">
            <button id="btnIsolateTarget">Isolate Target</button>
            <button id="btnExportDataset">Export CSV</button>
            <button id="btnResetMission">Reset</button>
          </div>
        </div>
        <div class="sec"><ul id="sgAlerts"></ul></div>
      </div>

      <div data-pane="traffic" hidden>
        <h3>Traffic & Simulation</h3>
        <div class="sec">
          <div class="row-btns">
            <button data-l="iri" class="on">IRI</button>
            <button data-l="den">Density</button>
            <button data-l="spd">Speed</button>
          </div>
          <div id="lgt" class="small mut" style="margin-top:4px;"></div>
        </div>
        <div class="sec">
          <label>Vehicles: <b id="nvehv">300</b></label>
          <input id="nveh" type="range" min="50" max="1000" value="300" style="width:100%;">
          <label>Daily profile <input id="swProfile" type="checkbox"></label>
          <label>Speed</label>
          <div class="row-btns">
            <button data-spd="0">Pause</button>
            <button data-spd="1" class="on">1×</button>
            <button data-spd="2">2×</button>
            <button data-spd="4">4×</button>
          </div>
          <label>Time: <b id="hourv">12:00</b></label>
          <input id="hour" type="range" min="0" max="24" step="0.1" value="12" style="width:100%;">
          <div class="row-btns"><button id="play">Play day</button></div>
          <label>Rain: <b id="rainv">0%</b></label>
          <input id="rain" type="range" min="0" max="100" value="0" style="width:100%;">
          <div class="row-btns">
            <button data-rain="0">Clear</button>
            <button data-rain="0.5">Moderate</button>
            <button data-rain="1">Heavy</button>
          </div>
        </div>
        <div class="sec" id="tfacts"></div>
      </div>

      <div data-pane="crypto" hidden>
        <h3>Cryptospatial Security</h3>
        <div class="sec" id="cryptoHud"></div>
        <div class="sec">
          <label>Threshold (m)</label>
          <input id="thr" type="range" min="5" max="80" value="25" style="width:100%;">
          <div class="row-btns" id="catk">
            <button data-atk="P1">P1</button><button data-atk="P2">P2</button><button data-atk="P3">P3</button>
            <button data-atk="P4">P4</button><button data-atk="P5">P5</button><button data-atk="P6">P6</button>
          </div>
        </div>
      </div>

      <div data-pane="layers" hidden>
        <h3>Map & Layers</h3>
        <div class="sec">
          <div class="row-btns">
            <button data-base="osm">OSM</button>
            <button data-base="voyager">Light</button>
            <button data-base="dark">Dark</button>
          </div>
          <label>Satellite overlay <b id="satv">0%</b></label>
          <input id="sat" type="range" min="0" max="100" value="0" style="width:100%;">
          <div class="row-btns">
            <button data-sat="0">Off</button>
            <button data-sat="60">60%</button>
            <button data-sat="100">Full</button>
          </div>
          <label>Building offset <b id="boffv">0 m</b></label>
          <input id="boff" type="range" min="-20" max="40" value="0" style="width:100%;">
        </div>
        <div class="sec">
          <label>Virtual Sensors (RSU) <input id="swSen" type="checkbox" checked></label>
          <label>Coverage Circles <input id="swCov" type="checkbox" checked></label>
          <label>3D Roadworks <input id="swProcRw" type="checkbox" checked></label>
          <label>3D Billboards <input id="swProcBb" type="checkbox" checked></label>
          <label>Traffic Signals <input id="swSig" type="checkbox" checked></label>
          <label>3D Buildings <input id="swBld" type="checkbox"></label>
          <label>3D Vehicle Models <input id="swModels" type="checkbox" checked></label>
          <label>Vehicle Scale</label>
          <input id="size" type="range" min="1" max="8" value="4" style="width:100%;">
          <div class="row-btns">
            <label><input id="fBike" type="checkbox" checked> Motor</label>
            <label><input id="fCar" type="checkbox" checked> Mobil</label>
            <label><input id="fBus" type="checkbox" checked> Bus</label>
          </div>
        </div>
      </div>

      <div data-pane="events" hidden>
        <h3>Alerts & Events</h3>
        <div class="row-btns" style="margin-bottom:8px;">
          <button id="evClear">Clear</button>
          <button id="evCsv">Export CSV</button>
        </div>
        <ul id="events"></ul>
      </div>

      <div data-pane="settings" hidden>
        <h3>Settings & Performance</h3>
        <div class="sec">
          <label>Render Quality (LoD)</label>
          <div class="row-btns">
            <button data-q="auto" class="on">Auto</button>
            <button data-q="eco">Eco</button>
            <button data-q="low">Low</button>
            <button data-q="medium">Medium</button>
            <button data-q="high">High</button>
            <button data-q="ultra">Ultra</button>
          </div>
          <div id="perf" class="small mut" style="margin-top:6px;"></div>
        </div>

        <div class="sec">
          <label><b>Live Sync & LoD Benchmark</b></label>
          <div class="row-btns">
            <button id="syncBenchBtn" class="primary">Run Live Sync Bench</button>
            <button id="syncBenchCsv">Export CSV</button>
          </div>
          <div id="syncBenchStatus" class="small mut" style="margin-top:4px;">Klik untuk membandingkan REST Polling vs Push Stream secara real-time.</div>
          <table class="btbl" id="syncBenchOut">
            <thead><tr><th>Metode</th><th class="num">p50</th><th class="num">p95</th><th class="num">Avg</th><th class="num">kbps</th></tr></thead>
            <tbody><tr><td colspan="5" class="mut">Belum ada data uji</td></tr></tbody>
          </table>
          <table class="btbl" id="lodBenchOut" style="margin-top:8px;">
            <thead><tr><th>LoD</th><th class="num">FPS</th><th class="num">GLB/Box</th><th class="num">Mode</th><th class="num">Acc</th></tr></thead>
            <tbody><tr><td colspan="5" class="mut">Berjalan real-time…</td></tr></tbody>
          </table>
        </div>

        <div class="sec">
          <label>CARTO API Key (Map Style)</label>
          <input id="cartoKey" type="text" placeholder="Paste CARTO key…" style="width:100%;box-sizing:border-box;border:1px solid #dadce0;border-radius:6px;padding:6px 8px;font-size:12px;">
          <div class="row-btns"><button id="cartoSave">Save Key</button><span id="cartoState" class="small mut"></span></div>
        </div>
        <div class="sec">
          <label>Hardware & Engine</label>
          <div id="hwInfo" class="small mut">–</div>
        </div>
        <div class="sec">
          <div class="row-btns"><button id="benchBtn">Run Crypto Benchmark</button></div>
          <table id="benchOut" class="btbl"></table>
        </div>
      </div>
    </div>

    <div id="card" hidden></div>

    <div class="gmap-kpi">
      <span>Veh <b id="kVeh">0</b></span> ·
      <span>Avg <b id="kAvg">–</b></span> ·
      <span>Cong <b id="kCong">0%</b></span> ·
      <span>OK <b id="kOk">0</b></span> ·
      <span>Rej <b id="kRej">0</b></span> ·
      <span id="clockChip">12:00</span> ·
      <span id="spdChip">1×</span> ·
      <span id="fpsChip">–</span>
      <span id="p50" hidden></span><span id="p95" hidden></span>
    </div>

    <div class="gmap-fabs">
      <button id="snap" class="fab-pill">Snapshot</button>
      <div class="fab-group">
        <button id="zIn" class="fab" title="Zoom in">+</button>
        <button id="zOut" class="fab" title="Zoom out">−</button>
      </div>
      <div class="fab-group">
        <button id="reset" class="fab" title="Center ITS">⌖</button>
        <button id="overview" class="fab" title="Overview">⊞</button>
      </div>
    </div>

    <div id="toast" hidden></div>
  `;
  document.body.appendChild(root);

  const drawer = $('#drawer');
  let activeTab = 'game';
  document.querySelectorAll('.gmap-chip[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tab;
      if (t === activeTab && !drawer.hidden) { drawer.hidden = true; btn.classList.remove('on'); return; }
      activeTab = t;
      drawer.hidden = false;
      document.querySelectorAll('.gmap-chip[data-tab]').forEach(x => x.classList.toggle('on', x === btn));
      document.querySelectorAll('#drawer [data-pane]').forEach(p => { p.hidden = p.dataset.pane !== t; });
      document.dispatchEvent(new CustomEvent('twin:tab', { detail: t }));
    });
  });
}

export function setKpi({ vehicles, avg, cong, ok, rej }) {
  _liveTotalPackets = (Number(ok) || 0) + (Number(rej) || 0);
  if ($('#kVeh')) $('#kVeh').textContent = vehicles;
  if ($('#kAvg')) $('#kAvg').textContent = avg !== null ? `${avg.toFixed(0)} km/h` : '–';
  if ($('#kCong')) $('#kCong').textContent = `${cong}%`;
  if ($('#kOk')) $('#kOk').textContent = ok;
  if ($('#kRej')) $('#kRej').textContent = rej;
}

export function setCrypto({ acc, rej, target, thr }) {
  const el = $('#cryptoHud'); if (!el) return;
  el.innerHTML = kv('Target RSU', target) + kv('Accepted', acc) + kv('Rejected', rej) + kv('Threshold', `${thr} m`);
}

export function setGameHud(s) {
  const el = $('#gameHud'); if (!el || !s) return;
  const rawCollected = Number(
    s.samples ?? s.collected ?? s.datasetCount ?? s.totalSamples ??
    s.logged ?? s.count ?? s.total ?? s.done ?? s.rows ?? s.records ?? 0
  );
  const target = Number(s.target ?? s.targetSamples ?? s.maxSamples ?? s.goal ?? 2000) || 2000;
  const collected = rawCollected > 0 ? rawCollected : Math.min(target, _liveTotalPackets);
  const pct = target > 0 ? Math.min(100, Math.round((collected / target) * 100)) : 0;
  const integrity = s.integrity ?? s.integrityPct ?? 100;
  el.innerHTML =
    kv('Integrity', `${integrity}%`) +
    kv('Dataset', `${pct}% (${collected}/${target})`) +
    `<div class="pbar"><i style="width:${pct}%"></i></div>` +
    kv('Target RSU', s.targetSid ?? '-');
}

export function setHardware(info) {
  const el = $('#hwInfo'); if (!el || !info) return;
  el.innerHTML =
    kv('CPU Threads', info.workers ?? info.cpus ?? '–') +
    kv('Platform', info.platform ?? 'Desktop') +
    kv('CARTO Key', info.hasCartoKey ? 'Configured' : 'Not set');
}

export function setBench(rows) {
  const el = $('#benchOut'); if (!el) return;
  const defaultLabels = ['Keygen', 'Sign', 'Verify', 'Hash/Anchor', 'Batch Verify'];
  const list = Array.isArray(rows) ? rows : (rows && typeof rows === 'object' ? Object.entries(rows).map(([k, v]) => ({ name: k, ms: v })) : []);
  if (!list.length) { el.innerHTML = '<tr><td class="mut">No benchmark data</td></tr>'; return; }
  el.innerHTML = list.map((r, i) => {
    let label = defaultLabels[i] ?? `Step ${i + 1}`, val = '–';
    if (Array.isArray(r)) { label = r[0] ?? label; val = r[1] ?? '–'; }
    else if (r && typeof r === 'object') {
      label = r.name ?? r.op ?? r.label ?? r.task ?? r.test ?? r.step ?? label;
      val = r.ms ?? r.avg ?? r.p50 ?? r.time ?? r.duration ?? r.total ?? r.value ?? '–';
    } else if (typeof r === 'number' || typeof r === 'string') val = r;
    const formatted = typeof val === 'number' ? `${val.toFixed(2)} ms` : (String(val).includes('ms') ? val : `${val} ms`);
    return `<tr><td>${label}</td><td class="num"><b>${formatted}</b></td></tr>`;
  }).join('');
}

export function setSyncBench(syncRows, statusText = '') {
  if (statusText && $('#syncBenchStatus')) $('#syncBenchStatus').textContent = statusText;
  const tbody = $('#syncBenchOut tbody'); if (!tbody || !Array.isArray(syncRows)) return;
  if (!syncRows.length) return;
  tbody.innerHTML = syncRows.map(r =>
    `<tr class="${r.live ? 'active' : ''}">
      <td>${r.method}</td>
      <td class="num">${r.p50_ms} ms</td>
      <td class="num">${r.p95_ms} ms</td>
      <td class="num">${r.avg_ms} ms</td>
      <td class="num">${r.throughput_kbps}</td>
    </tr>`
  ).join('');
}

export function setLodBench(lodRows, activeProfile = '') {
  const tbody = $('#lodBenchOut tbody'); if (!tbody || !Array.isArray(lodRows)) return;
  tbody.innerHTML = lodRows.map(r =>
    `<tr class="${r.profile === activeProfile ? 'active' : ''}">
      <td>${r.profile}</td>
      <td class="num">${r.fps !== null ? `${r.fps}` : '–'}</td>
      <td class="num">${r.glb}/${r.box}</td>
      <td class="num">${r.mode}</td>
      <td class="num">${r.acc}%</td>
    </tr>`
  ).join('');
}