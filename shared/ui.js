export const $ = s => document.querySelector(s);
export const kv = (l, t, f = '') => `<div class="kv"><span>${l}</span><b ${f ? `data-f="${f}"` : ''}>${t}</b></div>`;

let _liveTotalPackets = 0;
let _threatTimer = null;
let _lastTargetSid = 'N-001';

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
    .gmap-drawer { pointer-events:auto; position:absolute; top:68px; left:16px; width:360px; max-height:calc(100vh - 150px); overflow-y:auto; background:#fff; border-radius:16px; box-shadow:0 4px 16px rgba(60,64,67,.28); padding:14px; }
    .gmap-drawer[hidden] { display:none; }
    .gmap-drawer h3 { margin:0 0 10px; font-size:14px; color:#202124; display:flex; justify-content:space-between; align-items:center; }
    .gmap-drawer h4 { margin:0 0 6px; font-size:12px; font-weight:700; color:#1a73e8; text-transform:uppercase; letter-spacing:.3px; }
    .gmap-drawer .sec { margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid #e8eaed; }
    .gmap-drawer .sec:last-child { border:none; margin:0; padding:0; }
    .gmap-drawer label { display:flex; justify-content:space-between; align-items:center; font-size:12px; color:#3c4043; margin:6px 0; }
    .gmap-drawer select { border:1px solid #dadce0; border-radius:8px; padding:4px 8px; font-size:12px; background:#fff; color:#202124; cursor:pointer; }
    .row-btns { display:flex; gap:6px; flex-wrap:wrap; margin-top:6px; }
    .row-btns button, .acts button { background:#f1f3f4; border:none; border-radius:8px; padding:6px 10px; font-size:12px; font-weight:500; color:#3c4043; cursor:pointer; }
    .row-btns button:hover, .acts button:hover { background:#e8eaed; }
    .row-btns button.on, .acts button.on { background:#1a73e8; color:#fff; }
    .acts button.primary, .row-btns button.primary { background:#1a73e8; color:#fff; }
    .acts button.danger { background:#fce8e6; color:#c5221f; }
    .kv { display:flex; justify-content:space-between; font-size:12px; padding:3px 0; gap:8px; }
    .kv span { color:#5f6368; }
    .kv b { color:#202124; text-align:right; font-weight:500; }

    /* IoT Unit & Threshold Arrow Slide Navigator */
    .iot-nav-wrap { display:flex; justify-content:space-between; align-items:center; margin:8px 0 6px; gap:8px; }
    .iot-nav-wrap .lbl { font-size:12px; color:#3c4043; font-weight:500; }
    .iot-nav { display:flex; align-items:center; gap:4px; background:#f1f3f4; border-radius:10px; padding:2px; }
    .iot-arr { width:28px; height:26px; border:none; border-radius:8px; background:#fff; color:#1a73e8; font-size:12px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center; box-shadow:0 1px 2px rgba(60,64,67,.15); }
    .iot-arr:hover { background:#e8f0fe; }
    .iot-cur { border:none; background:transparent; padding:4px 10px; font-size:12px; color:#202124; cursor:pointer; border-radius:8px; display:flex; align-items:center; gap:5px; }
    .iot-cur:hover { background:#e8eaed; }
    .iot-cur b { color:#1a73e8; font-weight:700; }

    /* Subjudul & Grid Tombol Attack P1-P5 */
    .atk-sub { margin:10px 0 6px; font-size:11px; font-weight:700; color:#3c4043; display:flex; justify-content:space-between; align-items:center; }
    .atk-sub small { font-weight:400; color:#5f6368; }
    .atk-grid { display:grid; grid-template-columns:repeat(2, 1fr); gap:6px; }
    .atk-grid button { display:flex; flex-direction:column; align-items:flex-start; gap:2px; background:#f8f9fa; border:1px solid #e8eaed; border-radius:8px; padding:6px 8px; text-align:left; cursor:pointer; transition:all .15s; }
    .atk-grid button:hover { background:#fce8e6; border-color:#f6aea9; }
    .atk-grid button b { font-size:11px; color:#c5221f; }
    .atk-grid button span { font-size:10px; color:#3c4043; line-height:1.25; }
    .rand-atk-row { margin-top:10px !important; padding-top:8px; border-top:1px dashed #e8eaed; }

    /* Weather Card */
    .wx-box { background:#f8f9fa; border:1px solid #e8eaed; border-radius:10px; padding:8px 10px; margin:6px 0; }
    .wx-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; }
    .wx-temp { font-size:20px; font-weight:700; color:#1a73e8; }
    .wx-cond { font-size:12px; font-weight:600; color:#202124; }

    /* Helper Hint Box */
    .hint-box { background:#f8f9fa; border:1px solid #e8eaed; border-radius:8px; padding:6px 8px; margin:4px 0 6px; font-size:11px; color:#5f6368; line-height:1.35; }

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

    /* Threat Alert Popup Card */
    #threatPop { pointer-events:auto; position:fixed; bottom:66px; left:50%; transform:translateX(-50%); min-width:310px; max-width:440px; background:#fff; border-radius:14px; border-left:5px solid #ea4335; box-shadow:0 6px 20px rgba(60,64,67,.35); padding:10px 14px; display:flex; align-items:center; justify-content:space-between; gap:12px; z-index:9998; }
    #threatPop[hidden] { display:none; }
    #threatPop.warn { border-left-color:#fbbc04; }
    .tp-info { display:flex; flex-direction:column; gap:2px; }
    .tp-title { font-size:13px; font-weight:700; color:#c5221f; display:flex; align-items:center; gap:6px; }
    #threatPop.warn .tp-title { color:#b06000; }
    .tp-sub { font-size:11px; color:#3c4043; }
    .tp-acts { display:flex; align-items:center; gap:6px; flex-shrink:0; }
    .tp-acts button { border:none; border-radius:8px; padding:5px 10px; font-size:11px; font-weight:600; cursor:pointer; }
    .tp-focus { background:#e8f0fe; color:#1a73e8; }
    .tp-focus:hover { background:#d2e3fc; }
    .tp-close { background:transparent; color:#5f6368; font-size:14px; padding:4px 6px !important; }
    .tp-close:hover { background:#f1f3f4; }

    /* Bottom KPI Strip */
    .gmap-kpi { pointer-events:auto; position:absolute; bottom:16px; left:16px; display:flex; gap:8px; background:rgba(255,255,255,.94); padding:6px 14px; border-radius:20px; box-shadow:0 2px 8px rgba(60,64,67,.25); font-size:12px; color:#3c4043; align-items:center; backdrop-filter:blur(6px); }
    .gmap-kpi b { color:#202124; }

    /* Right Bottom Controls */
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
    .btbl th { text-align:left; color:#5f6368; font-weight:600; border-bottom:1px solid #dadce0; padding:4px 2px; }
    .btbl td { padding:4px 2px; border-bottom:1px solid #f1f3f4; }
    .btbl .num { text-align:right; font-variant-numeric:tabular-nums; }
    .btbl tr.active td { background:#e8f0fe; font-weight:600; }
    .btag { display:inline-block; padding:1px 6px; border-radius:8px; font-size:10px; font-weight:600; }
    .btag.pass { background:#e6f4ea; color:#137333; }
    .btag.warn { background:#fef7e0; color:#b06000; }
    .btag.fail { background:#fce8e6; color:#c5221f; }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'ui';
  root.innerHTML = `
    <div class="gmap-top">
      <div class="gmap-search">
        <span class="logo">Road Twin</span>
        <input id="gmapSearch" type="text" placeholder="Cari IoT Unit, LTPP, atau BB-01…" />
      </div>
      <div class="gmap-chips">
        <button class="gmap-chip on" data-tab="game">Data &amp; Security</button>
        <button class="gmap-chip" data-tab="traffic">Traffic</button>
        <button class="gmap-chip" data-tab="layers">Layers</button>
        <button class="gmap-chip" data-tab="events">Alerts <span id="bd" class="badge" hidden>0</span></button>
        <button class="gmap-chip" data-tab="settings">Settings</button>
      </div>
      <span id="srcChip" class="g-pill-status local">Loading…</span>
    </div>

    <div id="drawer" class="gmap-drawer">
      <div data-pane="game">
        <h3>Data &amp; Security</h3>

        <div class="sec">
          <h4>Dataset &amp; Validation</h4>
          <div id="gameHud" class="small">
            <div class="kv"><span>Integrity</span><b id="ghIntegrity">100%</b></div>
            <div class="kv"><span>Dataset Terkumpul</span><b id="ghDataset">0 rows</b></div>
          </div>
          <div class="iot-nav-wrap">
            <span class="lbl">IoT Unit</span>
            <div class="iot-nav">
              <button id="btnIotPrev" class="iot-arr" title="IoT Unit sebelumnya">◀</button>
              <button id="btnIotFocus" class="iot-cur" title="Fokus kamera ke IoT Unit ini">
                <b id="iotUnitVal">N-001</b> <small id="iotUnitIdx" class="mut">(1/40)</small>
              </button>
              <button id="btnIotNext" class="iot-arr" title="IoT Unit berikutnya">▶</button>
            </div>
          </div>
          <label>
            <span>Nominal Export (Rows)</span>
            <select id="exportLimit">
              <option value="100">100 rows</option>
              <option value="500">500 rows</option>
              <option value="1000">1.000 rows</option>
              <option value="2000" selected>2.000 rows</option>
              <option value="5000">5.000 rows</option>
              <option value="10000">10.000 rows</option>
              <option value="0">Semua</option>
            </select>
          </label>
          <div class="row-btns">
            <button id="btnExportDataset" class="primary">Export CSV + Manifest</button>
            <button id="btnResetMission">Reset</button>
          </div>
          <ul id="sgAlerts" style="margin-top:6px;"></ul>
        </div>

        <div class="sec">
          <h4>Cryptospatial Security</h4>
          <div id="cryptoHud">
            <div class="kv"><span>IoT Unit</span><b id="chTarget">N-001</b></div>
            <div class="kv"><span>Accepted</span><b id="chAcc">0</b></div>
            <div class="kv"><span>Rejected</span><b id="chRej">0</b></div>
          </div>
          <div class="iot-nav-wrap">
            <span class="lbl">Threshold (m)</span>
            <div class="iot-nav">
              <button id="btnThrPrev" class="iot-arr" title="Kurangi threshold 5 m">◀</button>
              <span class="iot-cur" style="cursor:default;"><b id="thrVal">25 m</b></span>
              <button id="btnThrNext" class="iot-arr" title="Tambah threshold 5 m">▶</button>
            </div>
          </div>
          <div class="atk-sub">
            <span>Manual Attack Simulation (P1–P5)</span>
            <small>Klik untuk uji IoT Unit aktif</small>
          </div>
          <div class="atk-grid" id="catk">
            <button data-atk="P1" title="P1: Payload dimodifikasi setelah ditandatangani"><b>P1</b><span>Edited after signing</span></button>
            <button data-atk="P2" title="P2: Sensor dikloning dari lokasi berbeda"><b>P2</b><span>Cloned sensor, wrong place</span></button>
            <button data-atk="P3" title="P3: Identitas/kunci sensor tidak terdaftar"><b>P3</b><span>Unregistered identity</span></button>
            <button data-atk="P4" title="P4: Pengiriman ulang paket lama (replay)"><b>P4</b><span>Replayed message</span></button>
            <button data-atk="P5" title="P5: ID segmen jalan tidak cocok"><b>P5</b><span>Wrong segment ID</span></button>
          </div>
          <label class="rand-atk-row">
            <span><b>Random Events P1–P5</b></span>
            <input id="swRandAtk" type="checkbox" checked>
          </label>
        </div>

        <div class="sec">
          <h4>Sync &amp; Road Status Accuracy Bench</h4>
          <div class="row-btns">
            <button id="syncBenchBtn" class="primary">Run Sync &amp; Accuracy Bench</button>
            <button id="syncBenchCsv">Export CSV</button>
          </div>
          <div id="syncBenchStatus" class="small mut" style="margin-top:4px;">Klik untuk menguji WebSocket vs REST Polling (p50 &amp; p75) dan ketepatan status jalan.</div>
          <table class="btbl" id="syncBenchOut">
            <thead>
              <tr>
                <th>Metode</th>
                <th class="num">Update</th>
                <th class="num">p50</th>
                <th class="num">p75</th>
                <th class="num">Acc</th>
                <th class="num">Status</th>
              </tr>
            </thead>
            <tbody><tr><td colspan="6" class="mut">Belum ada data uji</td></tr></tbody>
          </table>
          <table class="btbl" id="lodBenchOut" style="margin-top:8px;">
            <thead><tr><th>LoD</th><th class="num">FPS</th><th class="num">GLB/Box</th><th class="num">Mode</th><th class="num">Acc</th></tr></thead>
            <tbody><tr><td colspan="5" class="mut">Berjalan real-time…</td></tr></tbody>
          </table>
        </div>
      </div>

      <div data-pane="traffic" hidden>
        <h3>Traffic &amp; Dynamic Weather</h3>
        <div class="sec">
          <label><b>Live Weather (ITS Surabaya)</b> <input id="swLiveWeather" type="checkbox" checked></label>
          <div id="weatherHud" class="wx-box small mut">Mengambil data cuaca nyata (Open-Meteo)…</div>
          <div class="row-btns">
            <button id="btnSyncWeather">Sync Weather Now</button>
          </div>
        </div>
        <div class="sec">
          <div class="row-btns">
            <button data-l="iri" class="on">IRI</button>
            <button data-l="den">Density</button>
            <button data-l="spd">Speed</button>
          </div>
          <div id="lgt" class="small mut" style="margin-top:4px;"></div>
        </div>
        <div class="sec">
          <label>Vehicles (Manual Override): <b id="nvehv">300</b></label>
          <input id="nveh" type="range" min="50" max="1000" value="300" style="width:100%;">
          <label><span>Daily profile <small class="mut">(Auto Sensor &amp; Time)</small></span> <input id="swProfile" type="checkbox" checked></label>
          <label>Simulation Speed</label>
          <div class="row-btns">
            <button data-spd="0">Pause</button>
            <button data-spd="1" class="on">1×</button>
            <button data-spd="2">2×</button>
            <button data-spd="4">4×</button>
          </div>
          <label>Time: <b id="hourv">12:00</b></label>
          <input id="hour" type="range" min="0" max="24" step="0.1" value="12" style="width:100%;">
          <div class="row-btns"><button id="play">Play day</button></div>
          <label>Rain (Manual Override): <b id="rainv">0%</b></label>
          <input id="rain" type="range" min="0" max="100" value="0" style="width:100%;">
          <div class="row-btns">
            <button data-rain="0">Clear</button>
            <button data-rain="0.5">Moderate</button>
            <button data-rain="1">Heavy</button>
          </div>
        </div>
        <div class="sec" id="tfacts"></div>
      </div>

      <div data-pane="layers" hidden>
        <h3>Map &amp; Layers</h3>
        <div class="sec">
          <h4>Peta Dasar &amp; Citra Satelit</h4>
          <div class="row-btns">
            <button data-base="osm">OSM</button>
            <button data-base="voyager">Light</button>
            <button data-base="dark">Dark</button>
          </div>
          <label style="margin-top:10px;">
            <span>Citra Satelit (Transparansi)</span>
            <b id="satv">0% (Peta Vektor)</b>
          </label>
          <div class="hint-box">
            Padukan foto satelit asli di atas peta jalan: <b>0%</b> = peta standar, <b>60%</b> = campuran peta &amp; satelit, <b>100%</b> = foto satelit penuh.
          </div>
          <input id="sat" type="range" min="0" max="100" value="0" style="width:100%;">
          <div class="row-btns">
            <button data-sat="0" class="on">Mati (0%)</button>
            <button data-sat="60">Campuran (60%)</button>
            <button data-sat="100">Satelit Penuh (100%)</button>
          </div>
        </div>
        <div class="sec">
          <h4>Objek 3D &amp; Kendaraan</h4>
          <label>Virtual Sensors (IoT Unit) <input id="swSen" type="checkbox" checked></label>
          <label>Coverage Circles <input id="swCov" type="checkbox" checked></label>
          <label>3D Roadworks <input id="swProcRw" type="checkbox" checked></label>
          <label>3D Billboards <input id="swProcBb" type="checkbox" checked></label>
          <label>Traffic Signals <input id="swSig" type="checkbox" checked></label>
          <label>3D Buildings (OSM) <input id="swBld" type="checkbox" checked></label>
          <label>3D Vehicle Models <input id="swModels" type="checkbox" checked></label>
          <label>Vehicle Scale</label>
          <input id="size" type="range" min="1" max="8" value="4" style="width:100%;">
          <div class="row-btns">
            <label><input id="fBike" type="checkbox" checked> Motor</label>
            <label><input id="fCar" type="checkbox" checked> Mobil</label>
            <label><input id="fTruck" type="checkbox" checked> Truck</label>
            <label><input id="fBus" type="checkbox" checked> Bus</label>
          </div>
        </div>
      </div>

      <div data-pane="events" hidden>
        <h3>Alerts &amp; Events</h3>
        <div class="row-btns" style="margin-bottom:8px;">
          <button id="evClear">Clear</button>
          <button id="evCsv">Export CSV</button>
        </div>
        <ul id="events"></ul>
      </div>

      <div data-pane="settings" hidden>
        <h3>Settings &amp; Performance</h3>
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
          <label>CARTO API Key (Map Style)</label>
          <input id="cartoKey" type="text" placeholder="Paste CARTO key…" style="width:100%;box-sizing:border-box;border:1px solid #dadce0;border-radius:6px;padding:6px 8px;font-size:12px;">
          <div class="row-btns"><button id="cartoSave">Save Key</button><span id="cartoState" class="small mut"></span></div>
        </div>
        <div class="sec">
          <label>Hardware &amp; Engine</label>
          <div id="hwInfo" class="small mut">–</div>
        </div>
        <div class="sec">
          <div class="row-btns"><button id="benchBtn">Run Crypto Benchmark</button></div>
          <table id="benchOut" class="btbl"></table>
        </div>
      </div>
    </div>

    <div id="card" hidden></div>
    <div id="threatPop" hidden></div>

    <div class="gmap-kpi">
      <span>Veh <b id="kVeh">0</b></span> ·
      <span>Avg <b id="kAvg">–</b></span> ·
      <span>Cong <b id="kCong">0%</b></span> ·
      <span>OK <b id="kOk">0</b></span> ·
      <span>Rej <b id="kRej">0</b></span> ·
      <span id="wxChip">–°C</span> ·
      <span id="clockChip">12:00</span> ·
      <span id="spdChip">1×</span> ·
      <span id="fpsChip">–</span>
      <span id="p50" hidden></span><span id="p75" hidden></span>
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

export function setIoTUnitNav(idx, sid, total = 40) {
  const valEl = $('#iotUnitVal');
  const idxEl = $('#iotUnitIdx');
  if (sid && sid !== '-') _lastTargetSid = sid;
  if (valEl && valEl.textContent !== _lastTargetSid) valEl.textContent = _lastTargetSid;
  const idxTxt = `(${(Number(idx) || 0) + 1}/${Math.max(1, Number(total) || 1)})`;
  if (idxEl && idxEl.textContent !== idxTxt) idxEl.textContent = idxTxt;
}

export function showThreatPopup({ code, name, sid, ltppId, detail, level = 'alert', onFocus }) {
  const el = $('#threatPop');
  if (!el) return;
  el.className = level === 'warn' ? 'warn' : '';
  el.innerHTML = `
    <div class="tp-info">
      <div class="tp-title">⚠ Threat [${code}]: ${name}</div>
      <div class="tp-sub">IoT Unit <b>${sid}</b>${ltppId ? ` (${ltppId})` : ''}${detail ? ` · ${detail}` : ''}</div>
    </div>
    <div class="tp-acts">
      ${onFocus ? '<button class="tp-focus" data-tp="focus">Fokus</button>' : ''}
      <button class="tp-close" data-tp="close" aria-label="Close">✕</button>
    </div>
  `;
  el.hidden = false;
  el.querySelector('[data-tp="close"]')?.addEventListener('click', () => { el.hidden = true; });
  if (onFocus) {
    el.querySelector('[data-tp="focus"]')?.addEventListener('click', () => {
      onFocus();
      el.hidden = true;
    });
  }
  clearTimeout(_threatTimer);
  _threatTimer = setTimeout(() => { el.hidden = true; }, 8000);
}

export function setKpi({ vehicles, avg, cong, ok, rej }) {
  _liveTotalPackets = (Number(ok) || 0) + (Number(rej) || 0);
  if ($('#kVeh')) $('#kVeh').textContent = vehicles;
  if ($('#kAvg')) $('#kAvg').textContent = (avg !== null && Number.isFinite(avg)) ? `${avg.toFixed(0)} km/h` : '–';
  if ($('#kCong')) $('#kCong').textContent = `${cong}%`;
  if ($('#kOk')) $('#kOk').textContent = ok;
  if ($('#kRej')) $('#kRej').textContent = rej;
}

export function setWeatherHud(w) {
  const box = $('#weatherHud');
  const chip = $('#wxChip');
  if (!w) return;
  if (w.error) {
    if (box) box.innerHTML = `<span class="mut">${w.error}</span>`;
    return;
  }
  if (chip) chip.textContent = `${w.temp}°C · ${w.label}`;
  if (box) {
    box.innerHTML = `
      <div class="wx-head">
        <span class="wx-temp">${w.temp}°C</span>
        <span class="wx-cond">${w.label}</span>
      </div>
      ${kv('Kelembapan', `${w.humidity}%`)}
      ${kv('Angin', `${w.wind} km/h`)}
      ${kv('Awan / Hujan', `${w.cloud}% · ${w.precip} mm`)}
      ${kv('Sinkronisasi', `${w.updatedAt} (${w.mode})`)}
    `;
  }
}

export function setCrypto({ acc, rej, target, thr }) {
  const tSid = target && target !== '-' ? target : _lastTargetSid;
  const elT = $('#chTarget'), elA = $('#chAcc'), elR = $('#chRej'), elTh = $('#thrVal');
  if (elT && elT.textContent !== tSid) elT.textContent = tSid;
  if (elA && elA.textContent !== String(acc)) elA.textContent = String(acc);
  if (elR && elR.textContent !== String(rej)) elR.textContent = String(rej);
  const thrTxt = `${thr} m`;
  if (elTh && elTh.textContent !== thrTxt) elTh.textContent = thrTxt;
}

export function setGameHud(s) {
  if (!s) return;
  if (s.targetSid && s.targetSid !== '-') _lastTargetSid = s.targetSid;
  const rawCollected = Number(
    s.samples ?? s.collected ?? s.collectedSamples ?? s.validSamples ??
    s.datasetCount ?? s.totalSamples ?? s.logged ?? s.count ?? s.total ?? s.done ?? s.rows ?? s.records ?? 0
  );
  const collected = rawCollected > 0 ? rawCollected : _liveTotalPackets;
  const integrity = s.integrity ?? s.integrityPct ?? 100;

  const elInt = $('#ghIntegrity'), elDs = $('#ghDataset'), elUnit = $('#iotUnitVal');
  const intTxt = `${integrity}%`;
  const dsTxt = `${collected} rows`;

  if (elInt && elInt.textContent !== intTxt) elInt.textContent = intTxt;
  if (elDs && elDs.textContent !== dsTxt) elDs.textContent = dsTxt;
  if (elUnit && elUnit.textContent !== _lastTargetSid) elUnit.textContent = _lastTargetSid;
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
  const list = Array.isArray(rows)
    ? rows
    : (rows && typeof rows === 'object' ? Object.entries(rows).map(([k, v]) => ({ Operation: k, Time_ms: v })) : []);
  if (!list.length) {
    el.innerHTML = '<tr><td class="mut">No benchmark data</td></tr>';
    return;
  }

  const fmtCell = (key, v) => {
    if (v === null || v === undefined || v === '') return '–';
    if (typeof v === 'number') {
      const k = String(key).toLowerCase();
      if (Number.isInteger(v) && !/(ms|time|lat|avg|p50|p75|p95|dur|wall|verify|sign)/.test(k)) return String(v);
      return v < 10 ? v.toFixed(3) : v.toFixed(2);
    }
    return String(v);
  };

  if (typeof list[0] === 'object' && list[0] !== null && !Array.isArray(list[0])) {
    const keys = Object.keys(list[0]);
    const prettyKey = k => k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const thead = `<thead><tr>${keys.map((k, idx) => `<th class="${idx > 0 ? 'num' : ''}">${prettyKey(k)}</th>`).join('')}</tr></thead>`;
    const tbody = `<tbody>${list.map(r =>
      `<tr>${keys.map((k, idx) => `<td class="${idx > 0 ? 'num' : ''}">${idx > 0 ? `<b>${fmtCell(k, r[k])}</b>` : fmtCell(k, r[k])}</td>`).join('')}</tr>`
    ).join('')}</tbody>`;
    el.innerHTML = thead + tbody;
    return;
  }

  const defaultLabels = ['Keygen', 'Sign', 'Verify', 'Hash/Anchor', 'Batch Verify'];
  el.innerHTML = list.map((r, i) => {
    const label = Array.isArray(r) ? (r[0] ?? defaultLabels[i] ?? `Step ${i + 1}`) : (defaultLabels[i] ?? `Step ${i + 1}`);
    const val = Array.isArray(r) ? r[1] : r;
    const formatted = typeof val === 'number' ? `${val.toFixed(2)} ms` : String(val ?? '–');
    return `<tr><td>${label}</td><td class="num"><b>${formatted}</b></td></tr>`;
  }).join('');
}

export function setSyncBench(syncRows, statusText = '') {
  if (statusText && $('#syncBenchStatus')) $('#syncBenchStatus').textContent = statusText;
  const tbody = $('#syncBenchOut tbody'); if (!tbody || !Array.isArray(syncRows)) return;
  if (!syncRows.length) return;
  tbody.innerHTML = syncRows.map(r => {
    const updOk = Number.isFinite(r.update_ms) && r.update_ms < 2000;
    const accOk = Number.isFinite(r.accuracy_pct) && r.accuracy_pct >= 70;
    const cls = updOk && accOk ? 'pass' : (updOk || accOk ? 'warn' : 'fail');
    const tag = updOk && accOk ? (r.accuracy_pct > 75 ? 'EXCEED' : 'TARGET') : (updOk ? 'LOW ACC' : 'SLOW');
    return `<tr class="${r.live ? 'active' : ''}">
      <td>${r.method}</td>
      <td class="num">${Number.isFinite(r.update_ms) ? `${r.update_ms} ms` : '–'}</td>
      <td class="num">${Number.isFinite(r.p50_ms) ? `${r.p50_ms} ms` : '–'}</td>
      <td class="num">${Number.isFinite(r.p75_ms) ? `${r.p75_ms} ms` : '–'}</td>
      <td class="num">${Number.isFinite(r.accuracy_pct) ? `${r.accuracy_pct}%` : '–'}</td>
      <td class="num"><span class="btag ${cls}">${tag}</span></td>
    </tr>`;
  }).join('');
}

export function setLodBench(lodRows, activeProfile = '') {
  const tbody = $('#lodBenchOut tbody'); if (!tbody || !Array.isArray(lodRows)) return;
  tbody.innerHTML = lodRows.map(r =>
    `<tr class="${r.profile === activeProfile ? 'active' : ''}">
      <td>${r.profile}</td>
      <td class="num">${r.fps !== null ? `${r.fps}` : '–'}</td>
      <td class="num">${r.glb}/${r.box}</td>
      <td class="num">${r.mode}</td>
      <td class="num">${r.acc !== null ? `${r.acc}%` : '–'}</td>
    </tr>`
  ).join('');
}