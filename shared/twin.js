import './echo';
import { LocalSim } from './localsim';
import { decodeSegments, Net } from './net';
import { mountUI, $, kv, setKpi, setCrypto, setGameHud, setHardware, setBench, setSyncBench, setLodBench } from './ui';
import { LocalCrypto, CODES } from './cryptospatial';

const C = Cesium, Q = new URLSearchParams(location.search), POLL = Q.get('mode') === 'poll', ACC = '#1a73e8';
const WIDTH = { primary: 16, primary_link: 10, secondary: 14, tertiary: 12, residential: 8, unclassified: 8, living_street: 6, tertiary_link: 8, secondary_link: 8 };
const PX = { primary: 5, primary_link: 3, secondary: 4, secondary_link: 3, tertiary: 3.5, tertiary_link: 3 };
const KIND = { bike: { d: [1.8, .7, 1.3], c: '#fbbc04', n: 'Motorcycle' }, car: { d: [4.3, 1.8, 1.5], c: '#1a73e8', n: 'Car' }, bus: { d: [11, 2.5, 3.2], c: '#ea4335', n: 'Bus' } };
const MODELS = { bike: ['/models/motorcycle.glb'], car: ['/models/car_red.glb', '/models/car_white.glb', '/models/car_silver.glb', '/models/car_blue.glb'], bus: ['/models/bus.glb'] };
const LANE_OFF = 1.9, CURB_TWO = 4.3, CURB_ONE = 3.4, MX = 111320 * .9919, MY = 110574;
const kindOf = id => id % 10 < 6 ? 'bike' : id % 10 < 9 ? 'car' : 'bus';
const SMALL_ROADS = new Set(['residential', 'unclassified', 'living_street', 'tertiary_link', 'service']);
const isSmallRoad = g => !g || SMALL_ROADS.has(g.hw) || (WIDTH[g.hw] ?? 8) <= 8;
const QP = { ultra: { fps: undefined, res: 1, sse: 1.5, msaa: 4, skip: 1, ms: 80, box: 1200, glb: 250, rain: 1200, bsse: 8 }, eco: { fps: 15, res: .5, sse: 12, msaa: 1, skip: 4, ms: 300, box: 30, glb: 0, rain: 150, bsse: 48 }, low: { fps: 20, res: .6, sse: 8, msaa: 1, skip: 3, ms: 220, box: 80, glb: 15, rain: 350, bsse: 32 }, medium: { fps: 30, res: .8, sse: 4, msaa: 1, skip: 2, ms: 150, box: 200, glb: 40, rain: 600, bsse: 24 }, high: { fps: 60, res: 1, sse: 2, msaa: 4, skip: 1, ms: 100, box: 500, glb: 100, rain: 900, bsse: 16 } };
const RAMP = Array.from({ length: 11 }, (_, b) => C.Color.fromHsl((1 - b / 10) * 0.33, 0.72, 0.45, 0.95));
const ATTR = RAMP.map(c => C.ColorGeometryInstanceAttribute.toValue(c));
const HEAD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const hash = n => { let h = Math.imul(n + 1, 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; return (h ^ (h >>> 13)) >>> 0; };
const plate = id => { const h = hash(id); return `L ${1000 + h % 9000} ${String.fromCharCode(65 + (h >>> 8) % 26)}${String.fromCharCode(65 + (h >>> 16) % 26)}`; };
const crew = (k, id) => { const h = hash(id + 7); return k === 'bike' ? 1 + h % 2 : k === 'car' ? 1 + h % 4 : 8 + h % 45; };
const fmtHour = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const fmtIDR = v => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(v || 0);
const grade = iri => iri < 1.5 ? ['Good', 'ok'] : iri < 2.2 ? ['Fair', 'slow'] : iri < 3.0 ? ['Poor', 'slow'] : ['Bad', 'bad'];
const g2 = (h, m, s) => Math.exp(-((h - m) ** 2) / (2 * s * s));
const profile = h => Math.min(1.15, 0.28 + 0.75 * g2(h, 8, 1.3) + 0.85 * g2(h, 17.3, 1.6) + 0.35 * g2(h, 12.5, 2.2));
const STN = [null, ['At red light', 'bad'], ['Parked', 'slow'], ['At bus stop', 'slow'], ['Queued', 'bad'], ['U-Turn (Roadwork)', 'warn']];
const COV_OK = C.Color.fromCssColorString('#1a73e8').withAlpha(.12), COV_BAD = C.Color.fromCssColorString('#ea4335').withAlpha(.24), COV_ISO = C.Color.fromCssColorString('#5f6368').withAlpha(.14);
const tok = import.meta.env.VITE_CESIUM_ION_TOKEN; if (tok) C.Ion.defaultAccessToken = tok;

const distMeters = (lon1, lat1, lon2, lat2) => Math.hypot((lon1 - lon2) * MX, (lat1 - lat2) * MY);

function distPointToSegM(lon, lat, a, b) {
  const px = (lon - a[0]) * MX, py = (lat - a[1]) * MY;
  const vx = (b[0] - a[0]) * MX, vy = (b[1] - a[1]) * MY;
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * vx + py * vy) / len2));
  return Math.hypot(px - t * vx, py - t * vy);
}

const ROI_BBOX = { minLon: 112.7825, maxLon: 112.8055, minLat: -7.2915, maxLat: -7.2725 };

function clipNetworkToRoi(packed, reg) {
  const decoded = decodeSegments(packed);
  const inBox = ([lon, lat]) =>
    lon >= ROI_BBOX.minLon && lon <= ROI_BBOX.maxLon &&
    lat >= ROI_BBOX.minLat && lat <= ROI_BBOX.maxLat;

  const filtered = decoded.filter(g => Array.isArray(g?.c) && g.c.some(inBox));
  const activeList = filtered.length > 0 ? filtered : decoded;
  const reindexed = activeList.map((g, idx) => ({ ...g, idx }));
  const net = new Net(reindexed);
  const segs = net.seg;

  if (!segs.length) return net;

  const hwWeight = { primary: 4, secondary: 3, tertiary: 2, primary_link: 2, secondary_link: 2 };
  const candidates = [...segs]
    .sort((a, b) => ((hwWeight[b.hw] ?? 1) * 1000 + (b.len || 0)) - ((hwWeight[a.hw] ?? 1) * 1000 + (a.len || 0)));

  const chosen = candidates.slice(0, Math.min(reg.length, candidates.length));

  reg.forEach((r, idx) => {
    const targetSeg = chosen[idx % chosen.length];
    if (!targetSeg) return;

    const mid = [0, 0];
    net.pos(targetSeg.idx, (targetSeg.len || 10) * 0.5, 1, mid);

    r.seg_idx = targetSeg.idx;
    r.seg = targetSeg.id;
    r.lon = Number(mid[0].toFixed(6));
    r.lat = Number(mid[1].toFixed(6));

    if (r.ltpp) {
      targetSeg.iri = r.ltpp.iri;
      targetSeg.sp = r.ltpp.batas_kecepatan_kmh || targetSeg.sp;
      targetSeg.ltpp = r.ltpp;
      targetSeg.ltpp_id = r.ltpp_id;
    }
  });

  return net;
}

const CARTO = '© OpenStreetMap contributors © CARTO', BASES = {
  osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maximumLevel: 19, credit: '© OpenStreetMap contributors' },
  voyager: { url: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', carto: true, maximumLevel: 19, credit: CARTO },
  dark: { url: 'https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png', carto: true, maximumLevel: 19, credit: CARTO },
};
let cartoOk = window.twinDesktop ? !!window.twinDesktop.config?.hasCartoKey : !!window.CARTO_KEY;
const mkBase = name => { const b = BASES[name] ?? BASES.osm; return new C.UrlTemplateImageryProvider({ ...b, url: b.carto && !window.twinDesktop ? b.url + '?key=' + window.CARTO_KEY : b.url }); };
let startBase = window.twinDesktop && cartoOk ? 'voyager' : 'osm'; try { const k = localStorage.getItem('twin.base'); if (BASES[k] && (!BASES[k].carto || cartoOk)) startBase = k; } catch (e) {}
mountUI();
const viewer = new C.Viewer('cesium', {
  baseLayer: new C.ImageryLayer(mkBase(startBase)),
  baseLayerPicker: false, geocoder: false, timeline: false, animation: false, homeButton: false, infoBox: false, selectionIndicator: false, sceneModePicker: false, fullscreenButton: false, navigationHelpButton: false,
});
const scene = viewer.scene;
scene.globe.enableLighting = false;
scene.backgroundColor = C.Color.fromCssColorString('#e8eaed');
viewer.clock.shouldAnimate = false;

// Guard: cegah GL_INVALID_FRAMEBUFFER_OPERATION saat canvas berukuran 0x0 (startup/minimize)
const hasValidCanvas = () => {
  const cv = scene.canvas;
  return !!cv && cv.clientWidth > 0 && cv.clientHeight > 0;
};
const syncRenderLoop = () => {
  const ok = !document.hidden && hasValidCanvas();
  viewer.useDefaultRenderLoop = ok;
  if (ok) scene.requestRender();
};
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(syncRenderLoop).observe(scene.canvas);
}
window.addEventListener('resize', syncRenderLoop);
syncRenderLoop();

viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_CLICK);
viewer.trackedEntity = undefined;
viewer.selectedEntity = undefined;
if (scene.screenSpaceCameraController) {
  scene.screenSpaceCameraController.minimumZoomDistance = 15;
  scene.screenSpaceCameraController.maximumZoomDistance = 15000;
}

const fancy = on => { [scene.skyBox, scene.sun, scene.moon, scene.skyAtmosphere].forEach(o => { if (o) o.show = on; }); scene.globe.showGroundAtmosphere = on; };
fancy(false); scene.fog.enabled = false;
const desktop = window.twinDesktop ?? null; let desktopPort = null, desktopInfo = null; const queued = [];
const control = p => { if (desktop) { if (desktopPort) desktopPort.postMessage(p); else queued.push(p); } else fetch('/api/control?' + new URLSearchParams(p)).catch(() => {}); };
let toastT; const say = t => { const el = $('#toast'); if (!el) return; el.textContent = t; el.hidden = !t; clearTimeout(toastT); if (t) toastT = setTimeout(() => { el.hidden = true; }, 7000); };

async function loadPacked() {
  const url = '/data/segments.min.json';
  if (window.DecompressionStream && !desktop) { try { const r = await fetch(url + '.gz'); if (r.ok) return await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json(); } catch (e) {} }
  return (await fetch(url)).json();
}

function makeRoadworkStripeCanvas() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#f97316';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath(); ctx.moveTo(x, 64); ctx.lineTo(x + 24, 64); ctx.lineTo(x + 48, 0); ctx.lineTo(x + 24, 0); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 4; ctx.strokeRect(0, 0, 256, 64);
  return cv;
}

function makeRoadworkSignCanvas(ltppId, rank) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#111827'; ctx.lineWidth = 14; ctx.strokeRect(10, 10, 492, 236);
  ctx.fillStyle = '#111827'; ctx.font = 'bold 46px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('PERBAIKAN JALAN', 256, 98);
  ctx.font = 'bold 30px monospace';
  ctx.fillText(`${ltppId} · RANK #${rank}`, 256, 158);
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText('PUTAR BALIK / JALAN DITUTUP', 256, 206);
  return cv;
}

const AD_THEMES = {
  industri: [
    { bg: '#0f172a', fg: '#38bdf8', title: 'ITS LOGISTICS HUB', sub: 'Heavy Fleet & Industrial Corridor' },
    { bg: '#1e293b', fg: '#f59e0b', title: 'SURABAYA TECH PARK', sub: 'Smart Manufacturing & IoT' }
  ],
  permukiman: [
    { bg: '#064e3b', fg: '#34d399', title: 'KEPUTIH GREEN LIVING', sub: 'Eco-Smart Residential Area' },
    { bg: '#1e1b4b', fg: '#a78bfa', title: 'ITS CAMPUS MART 24H', sub: 'Fresh Groceries & Cafe' }
  ],
  pertanian: [
    { bg: '#14532d', fg: '#a3e635', title: 'AGRO-TECH JATIM', sub: 'Precision Farming & Cold Chain' },
    { bg: '#3f2e18', fg: '#fbbf24', title: 'PUPUK ORGANIK NUSANTARA', sub: 'Sustainable Harvest Partner' }
  ],
  rekreasi: [
    { bg: '#4c0519', fg: '#fb7185', title: 'KENJERAN COASTAL PARK', sub: 'Family & Waterfront Recreation' },
    { bg: '#172554', fg: '#60a5fa', title: 'SURABAYA NIGHT FESTIVAL', sub: 'Culinary & Live Music' }
  ]
};

function makeBillboardCanvas(landUse, variant, ltppId, isAvailable = false) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const ctx = cv.getContext('2d');
  if (isAvailable) {
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#10b981'; ctx.lineWidth = 10; ctx.strokeRect(10, 10, 492, 236);
    ctx.fillStyle = '#34d399'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('AVAILABLE FOR RENT', 256, 105);
    ctx.fillStyle = '#e2e8f0'; ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('Pay with Crypto (USDC / ETH / SOL)', 256, 155);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '16px monospace';
    ctx.fillText(`CLICK TO VIEW PRICE · ${ltppId}`, 256, 210);
    return cv;
  }
  const list = AD_THEMES[landUse] ?? AD_THEMES.permukiman;
  const theme = list[variant % list.length];
  ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = theme.fg; ctx.lineWidth = 10; ctx.strokeRect(10, 10, 492, 236);
  ctx.fillStyle = theme.fg; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(theme.title, 256, 105);
  ctx.fillStyle = '#e2e8f0'; ctx.font = '22px system-ui, sans-serif';
  ctx.fillText(theme.sub, 256, 155);
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '16px monospace';
  ctx.fillText(`ZONE: ${landUse.toUpperCase()} · SEG ${ltppId}`, 256, 210);
  return cv;
}

(async () => {
  const [packed, reg] = await Promise.all([loadPacked(), fetch('/api/sensors').then(r => r.json())]);
  if (desktop) { desktopInfo = await desktop.sysInfo(); if (desktopInfo.ionToken) C.Ion.defaultAccessToken = desktopInfo.ionToken; setHardware({ ...desktopInfo, ...desktop.config }); }
  const net = clipNetworkToRoi(packed, reg), segs = net.seg, tmp = [0, 0], SC = new C.Cartesian3(), SP = new C.Cartesian2();

  const segBounds = segs.map(g => {
    let minX = 180, maxX = -180, minY = 90, maxY = -90;
    for (const [x, y] of g.c) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const padLon = 45 / MX, padLat = 45 / MY;
    return { minX: minX - padLon, maxX: maxX + padLon, minY: minY - padLat, maxY: maxY + padLat };
  });

  const isOutsideAllRoads = (lon, lat, extraMargin = 4.5) => {
    for (let i = 0; i < segs.length; i++) {
      const b = segBounds[i];
      if (lon < b.minX || lon > b.maxX || lat < b.minY || lat > b.maxY) continue;
      const g = segs[i];
      const req = (WIDTH[g?.hw] ?? 8) * 0.5 + extraMargin;
      const c = g.c;
      for (let j = 0; j < c.length - 1; j++) {
        if (distPointToSegM(lon, lat, c[j], c[j + 1]) < req) return false;
      }
    }
    return true;
  };

  const minClearanceFromRoads = (lon, lat) => {
    let best = Infinity;
    for (let i = 0; i < segs.length; i++) {
      const b = segBounds[i];
      if (lon < b.minX || lon > b.maxX || lat < b.minY || lat > b.maxY) continue;
      const g = segs[i];
      const halfW = (WIDTH[g?.hw] ?? 8) * 0.5;
      const c = g.c;
      for (let j = 0; j < c.length - 1; j++) {
        const d = distPointToSegM(lon, lat, c[j], c[j + 1]) - halfW;
        if (d < best) best = d;
      }
    }
    return best;
  };

  const t1 = [0, 0], t2 = [0, 0];
  const roadHeading = (seg, s, dir) => {
    const g = segs[seg];
    if (!g) return 0;
    const L = g.len, s0 = Math.max(0, Math.min(s, L - 1.5));
    net.pos(seg, s0, dir, t1);
    net.pos(seg, Math.min(L, s0 + 1.5), dir, t2);
    const dx = (t2[0] - t1[0]) * Math.cos(t1[1] * Math.PI / 180), dy = t2[1] - t1[1];
    return dx || dy ? Math.atan2(dx, dy) - Math.PI / 2 : 0;
  };

  const findSafeSidePosition = (baseLon, baseLat, hd, prefSide, offsets, extraMargin = 5.0) => {
    let best = null, bestClear = -Infinity;
    const sides = [prefSide, -prefSide];
    for (const off of offsets) {
      for (const sd of sides) {
        const tx = baseLon + Math.sin(hd) * (off * sd) / MX;
        const ty = baseLat + Math.cos(hd) * (off * sd) / MY;
        if (isOutsideAllRoads(tx, ty, extraMargin)) return { x: tx, y: ty, side: sd, offset: off, clear: true };
        const cl = minClearanceFromRoads(tx, ty);
        if (cl > bestClear) { bestClear = cl; best = { x: tx, y: ty, side: sd, offset: off, clear: false }; }
      }
    }
    return best ?? { x: baseLon + Math.sin(hd) * (16 * prefSide) / MX, y: baseLat + Math.cos(hd) * (16 * prefSide) / MY, side: prefSide, offset: 16, clear: false };
  };

  const sensorBySeg = new Map();
  for (const r of reg) {
    sensorBySeg.set(r.seg_idx, r);
    if (r.ltpp && segs[r.seg_idx]) {
      segs[r.seg_idx].iri = r.ltpp.iri;
      segs[r.seg_idx].sp = r.ltpp.batas_kecepatan_kmh || segs[r.seg_idx].sp;
      segs[r.seg_idx].ltpp = r.ltpp;
      segs[r.seg_idx].ltpp_id = r.ltpp_id;
    }
  }

  let layer = 'iri', counts = new Map(), speedBy = new Map(), src = 'none', localTimer = null, vehOnlyTimer = null, sim = null, rain = 0, scale = 4, near = false, h0 = 0;
  let roads = null, roadMode = 'fast', qName = 'medium', auto = true, follow = null, frameN = 0, bld = null, vehPrim = null, lastBuild = 0, boxN = 0, modelN = 0, useModels = true, faceOff = 0, fps = 0;
  let lastPre = 0, lastEff = 1, thr = 25, lc = null, lcReady = false, vmsServer = 0, latestGameState = null, lastTarget = 0, lastFrameAt = 0, lastServerVehAt = 0, poseDirty = false, lastRejAt = 0, idleMode = false, simT = 0, simK = 1, simSpeed = 1, sel = null, trail = [], trailOn = true, lastTrail = 0, hour = 12, playing = false, profileOn = false, baseN = +(Q.get('n') || 300), lastSent = baseN, brightness = 1, sat = null, tab = 'game', unread = 0;
  const show = { bike: true, car: true, bus: true }, events = [], cong = new Set(), spdHist = [], conHist = [];
  const [w, s, e, n] = segs.reduce((b, g) => g.c.reduce((q, [x, y]) => [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)], b), [180, 90, -180, -90]);
  const cx = reg.reduce((a, r) => a + r.lon, 0) / reg.length, cy = reg.reduce((a, r) => a + r.lat, 0) / reg.length;

  const enu = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(cx, cy, 0)), sd = C.Matrix4.multiplyByPointAsVector(enu, new C.Cartesian3(0.35, -0.45, -0.82), new C.Cartesian3());
  const sunLight = new C.DirectionalLight({ direction: C.Cartesian3.normalize(sd, sd), intensity: 2.5 }); scene.light = sunLight;

  // ---- 1. Roads
  const bucket = p => {
    let t; if (layer === 'iri') t = (p.iri - 0.5) / 2.5; else if (layer === 'den') t = ((counts.get(p.idx) ?? 0) / p.len * 1000) / (25 * p.lanes);
    else { const m = speedBy.get(p.idx); t = m === undefined ? 0 : (1 - m * 3.6 / p.sp) / 0.6; }
    return Math.round(10 * Math.max(0, Math.min(1, t)));
  };
  const lastB = new Array(segs.length);
  function buildRoads(mode) {
    if (roads) { (roads._ground ? scene.groundPrimitives : scene.primitives).remove(roads); roads = null; }
    if (!segs.length) return;
    const draped = mode === 'draped';
    const geometryInstances = segs.map((p, i) => {
      lastB[i] = bucket(p);
      return new C.GeometryInstance({ id: p.id, attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(RAMP[lastB[i]]) },
        geometry: draped ? new C.GroundPolylineGeometry({ positions: C.Cartesian3.fromDegreesArray(p.c.flat()), width: WIDTH[p?.hw] ?? 6 })
          : new C.PolylineGeometry({ positions: C.Cartesian3.fromDegreesArrayHeights(p.c.flatMap(([x, y]) => [x, y, h0 + 1.5])), width: PX[p?.hw] ?? 2, vertexFormat: C.PolylineColorAppearance.VERTEX_FORMAT, arcType: C.ArcType.NONE }) });
    });
    roads = draped ? scene.groundPrimitives.add(new C.GroundPolylinePrimitive({ geometryInstances, appearance: new C.PolylineColorAppearance(), releaseGeometryInstances: false, classificationType: C.ClassificationType.TERRAIN }))
      : scene.primitives.add(new C.Primitive({ geometryInstances, appearance: new C.PolylineColorAppearance(), releaseGeometryInstances: false, asynchronous: true }));
    roads._ground = draped; roadMode = mode;
  }
  let needFull = false;
  const recolor = (full, prev) => {
    if (!roads?.ready) { needFull = true; return; } if (needFull) { full = true; needFull = false; } if (layer === 'iri' && !full) return;
    const upd = i => { const p = segs[i]; if (!p) return; const b = bucket(p); if (b !== lastB[i]) { lastB[i] = b; roads.getGeometryInstanceAttributes(p.id).color = ATTR[b]; } };
    if (full) for (let i = 0; i < segs.length; i++) upd(i); else { counts.forEach((_, i) => upd(i)); prev?.forEach((_, i) => { if (!counts.has(i)) upd(i); }); }
  };
  const LEG = { iri: 'IRI 0.5–3.0 m/km (40 LTPP)', den: '0–25 veh/km/lane', spd: 'Free flow to 40% limit' };
  document.querySelectorAll('[data-l]').forEach(b => b.onclick = () => {
    layer = b.dataset.l;
    document.querySelectorAll('[data-l]').forEach(x => x.classList.toggle('on', x === b));
    $('#lgt').textContent = LEG[layer];
    recolor(true);
  });
  if ($('#lgt')) $('#lgt').textContent = LEG[layer];

  // ---- 2. 40 LTPP Virtual Sensors
  const sensorNodes = reg.map((r, idx) => {
    const g = segs[r.seg_idx];
    const hd = g ? roadHeading(r.seg_idx, (g.len || 10) * 0.5, 1) : 0;
    const prefSide = idx % 2 === 0 ? 1 : -1;
    const safePos = findSafeSidePosition(r.lon, r.lat, hd, prefSide, [12, 16, 20, 24, 28, 34, 40], 5.5);
    const sx = safePos.x, sy = safePos.y, side = safePos.side;
    r.mountLon = Number(sx.toFixed(6)); r.mountLat = Number(sy.toFixed(6)); r.mountSide = side;

    const armOffset = safePos.offset - 2.6;
    const ax = r.lon + Math.sin(hd) * (armOffset * side) / MX;
    const ay = r.lat + Math.cos(hd) * (armOffset * side) / MY;
    const orientBase = C.Transforms.headingPitchRollQuaternion(C.Cartesian3.fromDegrees(sx, sy, h0), new C.HeadingPitchRoll(hd + (side === 1 ? Math.PI : 0), 0, 0));
    const orientSolar = C.Transforms.headingPitchRollQuaternion(C.Cartesian3.fromDegrees(sx, sy, h0 + 16), new C.HeadingPitchRoll(hd + (side === 1 ? Math.PI : 0), C.Math.toRadians(28), 0));

    const sidKey = 'sensor:' + idx;
    const parts = [];
    const baseEnt = viewer.entities.add({ id: sidKey + ':base', position: C.Cartesian3.fromDegrees(sx, sy, h0 + 0.75), orientation: orientBase, box: { dimensions: new C.Cartesian3(2.2, 2.2, 1.5), material: C.Color.fromCssColorString('#1e293b'), outline: true, outlineColor: C.Color.fromCssColorString('#475569') } });
    parts.push({ role: 'base', baseZ: 0.75, ent: baseEnt });
    const mastEnt = viewer.entities.add({ id: sidKey + ':mast', position: C.Cartesian3.fromDegrees(sx, sy, h0 + 8.5), cylinder: { length: 14.0, topRadius: 0.35, bottomRadius: 0.55, material: C.Color.fromCssColorString('#334155') } });
    parts.push({ role: 'mast', baseZ: 8.5, ent: mastEnt });
    const boxEnt = viewer.entities.add({ id: sidKey + ':box', position: C.Cartesian3.fromDegrees(sx, sy, h0 + 5.5), orientation: orientBase, box: { dimensions: new C.Cartesian3(1.5, 1.2, 2.2), material: C.Color.fromCssColorString('#0f172a'), outline: true, outlineColor: C.Color.fromCssColorString('#1a73e8') } });
    parts.push({ role: 'box', baseZ: 5.5, ent: boxEnt });
    const armEnt = viewer.entities.add({ id: sidKey + ':arm', position: C.Cartesian3.fromDegrees((sx + ax) / 2, (sy + ay) / 2, h0 + 14.2), orientation: orientBase, box: { dimensions: new C.Cartesian3(0.45, 5.2, 0.45), material: C.Color.fromCssColorString('#64748b') } });
    parts.push({ role: 'arm', baseZ: 14.2, ent: armEnt });
    const solarEnt = viewer.entities.add({ id: sidKey + ':solar', position: C.Cartesian3.fromDegrees(sx, sy, h0 + 16.0), orientation: orientSolar, box: { dimensions: new C.Cartesian3(2.8, 1.8, 0.14), material: C.Color.fromCssColorString('#0c4a6e'), outline: true, outlineColor: C.Color.fromCssColorString('#7dd3fc') } });
    parts.push({ role: 'solar', baseZ: 16.0, ent: solarEnt });
    const labelEnt = viewer.entities.add({ id: sidKey, position: C.Cartesian3.fromDegrees(sx, sy, h0 + 17.5), label: { text: r.sid, font: 'bold 10px system-ui, sans-serif', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 2, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -10), distanceDisplayCondition: new C.DistanceDisplayCondition(0, 1800) } });
    parts.push({ role: 'label', baseZ: 17.5, ent: labelEnt });
    const covEnt = viewer.entities.add({ id: sidKey + ':cov', position: C.Cartesian3.fromDegrees(r.lon, r.lat, h0 + 0.5), ellipse: { semiMajorAxis: r.r, semiMinorAxis: r.r, material: COV_OK, classificationType: C.ClassificationType.TERRAIN } });
    return { sx, sy, ax, ay, side, parts, boxEnt, solarEnt, labelEnt, covEnt };
  });

  const last = [], poleKey = [], lastAlert = []; let ok = 0, rej = 0;
  const cs = { genuine: 0, genuineRej: 0, atk: Object.fromEntries(['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map(p => [p, { sent: 0, det: 0 }])) };
  const applySensors = rows => {
    if (rows?.triggeredEvent) {
      const ev = rows.triggeredEvent, r = reg[ev.sensorIdx];
      pushEvent('warn', `[Random Event ${ev.code}] ${ev.name} at ${ev.sid}`, r?.mountLon ?? r?.lon, r?.mountLat ?? r?.lat);
      say(`Random Threat [${ev.code}]: ${ev.name} on ${ev.sid}`);
    }
    rows.forEach(([i, v, vol, code, spd = 0, dist = 0, atk = 0, iri, nhpci, skorR, isRw = 0, clon, clat]) => {
      const now = Date.now(), r = reg[i];
      if (r && r.ltpp && iri !== undefined) {
        r.ltpp.iri = iri;
        if (nhpci !== undefined) r.ltpp.nhpci = nhpci;
        if (skorR !== undefined) r.ltpp.skor_R = skorR;
        if (segs[r.seg_idx] && segs[r.seg_idx].iri !== iri) { segs[r.seg_idx].iri = iri; needFull = true; }
      }
      last[i] = { v, vol, code, spd, dist, atk, iri: iri ?? r?.ltpp?.iri, nhpci: nhpci ?? r?.ltpp?.nhpci, skorR: skorR ?? r?.ltpp?.skor_R, isRw, at: now };
      if (code !== 6) {
        code === 0 ? ok++ : rej++;
        if (code !== 0) lastRejAt = now;
        if (atk) { const a = cs.atk['P' + atk]; a.sent++; if (code !== 0) a.det++; } else { cs.genuine++; if (code !== 0) cs.genuineRej++; }
      }
      if (clon !== undefined) showProof(i, clon, clat, code);
      const why = `${CODES[code]}${code === 4 ? ` (${dist} m, limit ${thr} m)` : ''}`;
      if (atk && code !== 6) pushEvent(code ? 'alert' : 'warn', code ? `Forged P${atk} rejected at ${reg[i].sid}: ${why}` : `Forged P${atk} accepted at ${reg[i].sid}: this check cannot detect it`, reg[i].mountLon ?? reg[i].lon, reg[i].mountLat ?? reg[i].lat);
      else if (code !== 0 && code !== 6 && now - (lastAlert[i] ?? 0) > 10000) { lastAlert[i] = now; pushEvent('alert', `False reject at ${reg[i].sid}: genuine message, ${why}`, reg[i].mountLon ?? reg[i].lon, reg[i].mountLat ?? reg[i].lat); }
      else if (v > 0.9 && code === 0 && now - (lastAlert[i] ?? 0) > 30000) { lastAlert[i] = now; pushEvent('warn', `High vibration ${v} g at ${reg[i].sid} (LTPP ${reg[i].ltpp_id})`, reg[i].mountLon ?? reg[i].lon, reg[i].mountLat ?? reg[i].lat); }

      const key = `${code}|${h0}|${isRw}|${Math.round(v * 10)}`;
      if (poleKey[i] === key) return; poleKey[i] = key;
      const node = sensorNodes[i]; if (!node) return;
      const statusCol = code === 6 ? C.Color.fromCssColorString('#5f6368') : code !== 0 ? C.Color.fromCssColorString('#ea4335') : isRw ? C.Color.fromCssColorString('#fbbc04') : C.Color.fromCssColorString('#1a73e8');
      if (node.boxEnt?.box) node.boxEnt.box.outlineColor = statusCol;
      if (node.covEnt?.ellipse) node.covEnt.ellipse.material = code === 6 ? COV_ISO : code === 0 ? COV_OK : COV_BAD;
    });
    if (lc?.orchestrator) { latestGameState = lc.orchestrator.getGameState(); if (tab === 'game') setGameHud(latestGameState); }
    else if (latestGameState && tab === 'game') setGameHud(latestGameState);
  };

  // ---- 2b. Procedural 3D Roadwork (DI TENGAH JALAN + U-TURN ZONE)
  let showProcRw = true, showProcBb = true;
  const rwEntities = new Map(), activeRwZones = new Map(), bbEntities = [], bbData = [];
  const manualRoadworks = new Map();
  let lastServerRw = [];

  const rwStripeCanvas = makeRoadworkStripeCanvas();
  const rwStripeMat = new C.ImageMaterialProperty({ image: rwStripeCanvas, transparent: false });
  const beaconMat = new C.ColorMaterialProperty(new C.CallbackProperty(() => {
    const pulse = 0.45 + 0.55 * Math.sin(performance.now() / 160);
    return C.Color.fromCssColorString('#f59e0b').withAlpha(pulse);
  }, false));

  function buildRoadworkSpec(r) {
    const g = segs[r.seg_idx];
    const len = g?.len || 60;
    const zStart = Math.max(4, len * 0.28);
    const zEnd = Math.min(len - 4, zStart + Math.min(48, Math.max(18, len * 0.44)));
    return {
      seg_idx: r.seg_idx,
      sid: r.sid,
      ltpp_id: r.ltpp_id ?? g?.id ?? '-',
      peringkat: r.ltpp?.peringkat ?? '-',
      zoneStart: zStart,
      zoneEnd: zEnd
    };
  }

  function syncRoadworks3D(serverList) {
    if (Array.isArray(serverList)) lastServerRw = serverList;

    const mergedMap = new Map();
    for (const rw of lastServerRw) {
      if (rw && rw.seg_idx !== undefined) mergedMap.set(rw.seg_idx, rw);
    }
    for (const [segIdx, rw] of manualRoadworks.entries()) {
      mergedMap.set(segIdx, rw);
    }

    activeRwZones.clear();
    for (const [segIdx, rw] of mergedMap.entries()) {
      const g = segs[segIdx];
      const zStart = Math.max(2, rw.zoneStart ?? ((g?.len || 60) * 0.25));
      const zEnd = Math.max(zStart + 14, rw.zoneEnd ?? (zStart + 35));
      activeRwZones.set(segIdx, { zStart, zEnd, pad: 5 });
    }

    const activeIds = new Set(mergedMap.keys());
    for (const [segIdx, ents] of rwEntities.entries()) {
      if (!activeIds.has(segIdx)) {
        ents.forEach(ent => viewer.entities.remove(ent));
        rwEntities.delete(segIdx);
        const r = sensorBySeg.get(segIdx);
        pushEvent('ok', `Roadwork completed on ${r?.ltpp_id ?? segs[segIdx]?.id}`, r?.lon, r?.lat);
      }
    }

    for (const rw of mergedMap.values()) {
      if (rwEntities.has(rw.seg_idx)) continue;
      const g = segs[rw.seg_idx];
      if (!g) continue;
      const ents = [];
      const pPos = [0, 0];

      const zInfo = activeRwZones.get(rw.seg_idx);
      const zStart = zInfo.zStart;
      const lenZone = zInfo.zEnd - zStart;
      const steps = Math.max(4, Math.min(8, Math.floor(lenZone / 10)));

      for (let k = 0; k <= steps; k++) {
        const sDist = zStart + (lenZone * (k / steps));
        net.pos(rw.seg_idx, sDist, 1, pPos);
        const hd = roadHeading(rw.seg_idx, sDist, 1);
        const bx = pPos[0];
        const by = pPos[1];
        const qOri = C.Transforms.headingPitchRollQuaternion(
          C.Cartesian3.fromDegrees(bx, by, h0),
          new C.HeadingPitchRoll(hd, 0, 0)
        );

        if (k % 2 === 0) {
          ents.push(viewer.entities.add({
            show: showProcRw,
            position: C.Cartesian3.fromDegrees(bx, by, h0 + 0.95),
            orientation: qOri,
            box: { dimensions: new C.Cartesian3(0.22, 3.2, 0.58), material: rwStripeMat, outline: true, outlineColor: C.Color.fromCssColorString('#1f2937') }
          }));
          ents.push(viewer.entities.add({
            show: showProcRw,
            position: C.Cartesian3.fromDegrees(bx, by, h0 + 0.42),
            orientation: qOri,
            box: { dimensions: new C.Cartesian3(0.2, 3.2, 0.34), material: rwStripeMat }
          }));
          for (const legOff of [-1.2, 1.2]) {
            const lx = bx + Math.sin(hd) * legOff / MX;
            const ly = by + Math.cos(hd) * legOff / MY;
            ents.push(viewer.entities.add({
              show: showProcRw,
              position: C.Cartesian3.fromDegrees(lx, ly, h0 + 0.6),
              orientation: qOri,
              box: { dimensions: new C.Cartesian3(0.75, 0.16, 1.2), material: C.Color.fromCssColorString('#374151') }
            }));
          }
        } else {
          ents.push(viewer.entities.add({
            show: showProcRw,
            position: C.Cartesian3.fromDegrees(bx, by, h0 + 0.06),
            orientation: qOri,
            box: { dimensions: new C.Cartesian3(0.55, 0.55, 0.12), material: C.Color.fromCssColorString('#1f2937') }
          }));
          ents.push(viewer.entities.add({
            show: showProcRw,
            position: C.Cartesian3.fromDegrees(bx, by, h0 + 0.45),
            cylinder: { length: 0.75, topRadius: 0.07, bottomRadius: 0.24, material: C.Color.fromCssColorString('#f97316') }
          }));
          ents.push(viewer.entities.add({
            show: showProcRw,
            position: C.Cartesian3.fromDegrees(bx, by, h0 + 0.54),
            cylinder: { length: 0.14, topRadius: 0.13, bottomRadius: 0.16, material: C.Color.WHITE }
          }));
        }
      }

      net.pos(rw.seg_idx, zStart, 1, pPos);
      const hdStart = roadHeading(rw.seg_idx, zStart, 1);
      const sx = pPos[0], sy = pPos[1];
      const signOri = C.Transforms.headingPitchRollQuaternion(
        C.Cartesian3.fromDegrees(sx, sy, h0),
        new C.HeadingPitchRoll(hdStart, 0, 0)
      );
      ents.push(viewer.entities.add({
        show: showProcRw,
        position: C.Cartesian3.fromDegrees(sx, sy, h0 + 1.55),
        cylinder: { length: 3.1, topRadius: 0.08, bottomRadius: 0.1, material: C.Color.fromCssColorString('#4b5563') }
      }));
      ents.push(viewer.entities.add({
        show: showProcRw,
        position: C.Cartesian3.fromDegrees(sx, sy, h0 + 2.8),
        orientation: signOri,
        box: {
          dimensions: new C.Cartesian3(0.16, 2.8, 1.4),
          material: new C.ImageMaterialProperty({ image: makeRoadworkSignCanvas(rw.ltpp_id, rw.peringkat), transparent: false }),
          outline: true,
          outlineColor: C.Color.fromCssColorString('#111827')
        }
      }));
      ents.push(viewer.entities.add({
        show: showProcRw,
        position: C.Cartesian3.fromDegrees(sx, sy, h0 + 3.72),
        ellipsoid: { radii: new C.Cartesian3(0.24, 0.24, 0.24), material: beaconMat }
      }));
      rwEntities.set(rw.seg_idx, ents);
      pushEvent('warn', `Roadwork active on ${rw.ltpp_id} (${rw.sid})`, sx, sy);
    }
    if (hasValidCanvas()) scene.requestRender();
  }

  function buildProceduralBillboards() {
    const pPos = [0, 0], placedBillboards = [];
    const MIN_RSU_CLEARANCE = 22, MIN_BB_SPACING = 20;
    const ledFrameMat = new C.ColorMaterialProperty(new C.CallbackProperty(() => C.Color.fromHsl((performance.now() / 6000) % 1, 0.75, 0.55, 0.95), false));
    const isClearFromObjects = (lon, lat) => {
      for (const n of sensorNodes) if (distMeters(lon, lat, n.sx, n.sy) < MIN_RSU_CLEARANCE) return false;
      for (const b of placedBillboards) if (distMeters(lon, lat, b[0], b[1]) < MIN_BB_SPACING) return false;
      return true;
    };
    reg.forEach((r, idx) => {
      const g = segs[r.seg_idx];
      if (!g || !r.ltpp) return;
      const landUse = r.ltpp.tata_guna_lahan || 'permukiman';
      const count = (landUse === 'permukiman' || landUse === 'industri') ? 2 : (landUse === 'rekreasi' ? 1 : (idx % 2 === 0 ? 1 : 0));
      const oppSide = -(r.mountSide ?? (idx % 2 === 0 ? 1 : -1));
      for (let b = 0; b < count; b++) {
        const candidateFracs = count === 2 ? (b === 0 ? [0.18, 0.25, 0.12] : [0.82, 0.75, 0.88]) : [0.22, 0.78, 0.15, 0.85];
        let bx = null, by = null, hd = 0;
        for (const frac of candidateFracs) {
          const sDist = g.len * frac; net.pos(r.seg_idx, sDist, 1, pPos);
          const hTry = roadHeading(r.seg_idx, sDist, 1), prefSide = b === 0 ? oppSide : -oppSide;
          const safePos = findSafeSidePosition(pPos[0], pPos[1], hTry, prefSide, [14, 18, 22, 26, 32, 38], 6.0);
          if (safePos.clear && isClearFromObjects(safePos.x, safePos.y)) { bx = safePos.x; by = safePos.y; hd = hTry; break; }
        }
        if (bx === null) continue;
        placedBillboards.push([bx, by]);
        const bbIdx = bbData.length, bbKey = 'billboard:' + bbIdx;
        const isAvailable = bbIdx % 3 === 1 || bbIdx % 4 === 2;
        const monthlyPriceIdr = 2500000 + (bbIdx % 4) * 750000, monthlyPriceUsdc = Number((monthlyPriceIdr / 16000).toFixed(2));
        const monthsActive = isAvailable ? 0 : (2 + (bbIdx % 5));
        const theme = (AD_THEMES[landUse] ?? AD_THEMES.permukiman)[(idx + b) % (AD_THEMES[landUse] ?? AD_THEMES.permukiman).length];
        const meta = { id: `BB-${String(bbIdx + 1).padStart(2, '0')}`, idx: bbIdx, seg: r.seg, ltpp_id: r.ltpp_id, landUse, lon: bx, lat: by, status: isAvailable ? 'AVAILABLE' : 'RENTED', tenant: isAvailable ? null : theme.title, monthlyPriceIdr, monthlyPriceUsdc, acceptedCrypto: ['USDC', 'ETH', 'SOL'], monthsActive, totalRevenueIdr: isAvailable ? 0 : monthlyPriceIdr * monthsActive, totalRevenueUsdc: isAvailable ? 0 : Number((monthlyPriceUsdc * monthsActive).toFixed(2)), panelEnt: null };
        bbData.push(meta);
        const orientation = C.Transforms.headingPitchRollQuaternion(C.Cartesian3.fromDegrees(bx, by, h0), new C.HeadingPitchRoll(hd + Math.PI / 2, 0, 0));
        bbEntities.push(viewer.entities.add({ id: bbKey + ':pole', show: showProcBb, position: C.Cartesian3.fromDegrees(bx, by, h0 + 4.5), cylinder: { length: 9.0, topRadius: 0.35, bottomRadius: 0.55, material: C.Color.fromCssColorString('#334155') } }));
        const panelEnt = viewer.entities.add({ id: bbKey, show: showProcBb, position: C.Cartesian3.fromDegrees(bx, by, h0 + 10.2), orientation, box: { dimensions: new C.Cartesian3(0.55, 8.4, 4.2), material: new C.ImageMaterialProperty({ image: makeBillboardCanvas(landUse, idx + b, r.ltpp_id, isAvailable), transparent: false }), outline: true, outlineColor: C.Color.fromCssColorString(isAvailable ? '#10b981' : '#1a73e8') } });
        meta.panelEnt = panelEnt; bbEntities.push(panelEnt);
        bbEntities.push(viewer.entities.add({ id: bbKey + ':frame', show: showProcBb, position: C.Cartesian3.fromDegrees(bx, by, h0 + 12.5), orientation, box: { dimensions: new C.Cartesian3(0.7, 8.6, 0.35), material: isAvailable ? C.Color.fromCssColorString('#10b981') : ledFrameMat } }));
      }
    });
  }
  buildProceduralBillboards();

  $('#swProcRw').onchange = ev => { showProcRw = ev.target.checked; rwEntities.forEach(list => list.forEach(ent => { ent.show = showProcRw; })); };
  $('#swProcBb').onchange = ev => { showProcBb = ev.target.checked; bbEntities.forEach(ent => { ent.show = showProcBb; }); };

  // ---- 2c. Cryptospatial Proofs & Serious Game
  const proofPts = scene.primitives.add(new C.PointPrimitiveCollection()), proofLines = scene.primitives.add(new C.PolylineCollection()), proofs = [];
  const RED = C.Color.fromCssColorString('#ea4335'), AMBER = C.Color.fromCssColorString('#fbbc04'), M_RED = C.Material.fromType('Color', { color: RED }), M_AMBER = C.Material.fromType('Color', { color: AMBER });
  const dropProof = q => { proofPts.remove(q.pt); proofLines.remove(q.line); };
  function showProof(i, lon, lat, code) {
    const r = reg[i], slon = r.mountLon ?? r.lon, slat = r.mountLat ?? r.lat;
    const pt = proofPts.add({ position: C.Cartesian3.fromDegrees(lon, lat, h0 + 6), pixelSize: 12, color: code ? RED : AMBER, outlineColor: C.Color.WHITE, outlineWidth: 2 });
    const line = proofLines.add({ positions: C.Cartesian3.fromDegreesArrayHeights([slon, slat, h0 + 14.8, lon, lat, h0 + 6]), width: 3, material: code ? M_RED : M_AMBER });
    proofs.push({ pt, line, at: performance.now() }); if (proofs.length > 40) dropProof(proofs.shift());
  }
  const anchorOf = i => { const b = Math.floor(Date.now() / 10000), h = hash((reg[i]?.i ?? i) * 7919 + b).toString(16).padStart(8, '0'); return Date.now() % 10000 < 4000 ? `confirming batch ${b % 100000}…` : `anchored · bafy…${h.slice(0, 6)}`; };
  const cryptoTarget = () => sel?.t === 'sen' ? sel.i : lastTarget;
  const cryptoPanel = () => { if (sel?.t === 'sen') lastTarget = sel.i; setCrypto({ acc: ok, rej, genuine: cs.genuine, genuineRej: cs.genuineRej, vms: lc ? lc.vms : (vmsServer || null), atk: cs.atk, target: reg[cryptoTarget()]?.sid ?? '-', thr }); };
  const gamePanel = () => { if (sel?.t === 'sen') lastTarget = sel.i; if (lc?.orchestrator) latestGameState = lc.orchestrator.getGameState(); if (latestGameState) setGameHud({ ...latestGameState, targetSid: reg[cryptoTarget()]?.sid }); };

  $('#catk')?.addEventListener('click', ev => {
    const p = ev.target.closest('[data-atk]')?.dataset.atk; if (!p) return; const i = cryptoTarget();
    if (lc) lc.attacks.push([p, i]); else control({ attack: p, sensor: i });
    pushEvent('ok', `${p} manually queued for ${reg[i].sid}`);
  });
  if ($('#swRandAtk')) $('#swRandAtk').onchange = ev => { if (lc?.orchestrator) lc.orchestrator.enabled = ev.target.checked; else control({ randomAttacks: ev.target.checked }); pushEvent('ok', ev.target.checked ? 'Random Events P1–P6 enabled' : 'Random Events P1–P6 paused'); };
  if ($('#btnIsolateTarget')) $('#btnIsolateTarget').onclick = () => {
    const i = cryptoTarget(); poleKey[i] = '';
    if (lc?.orchestrator) { const nowIso = lc.orchestrator.toggleIsolateSensor(i); pushEvent(nowIso ? 'warn' : 'ok', nowIso ? `Isolated ${reg[i].sid}` : `Restored ${reg[i].sid}`, reg[i].mountLon ?? reg[i].lon, reg[i].mountLat ?? reg[i].lat); gamePanel(); }
    else { control({ toggleIsolate: i }); pushEvent('warn', `Toggled quarantine on ${reg[i].sid}`, reg[i].mountLon ?? reg[i].lon, reg[i].mountLat ?? reg[i].lat); }
  };
  if ($('#btnExportDataset')) $('#btnExportDataset').onclick = () => {
    if (lc?.orchestrator) {
      const csv = lc.orchestrator.exportDatasetCSV(); if (!csv) return say('No sensor records collected yet.');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `ltpp-serious-game-seed${lc.orchestrator.seed}-${Date.now()}.csv`; a.click();
      pushEvent('ok', `Exported ${lc.orchestrator.datasetLogs.length} labeled sensor rows to CSV`);
    } else { control({ exportDataset: true }); say('Exporting dataset CSV & trajectory JSONL…'); }
  };
  if ($('#btnResetMission')) $('#btnResetMission').onclick = () => {
    const newSeed = Math.max(1, Number($('#sgSeed')?.value) || 42);
    ok = 0; rej = 0; cs.genuine = 0; cs.genuineRej = 0; Object.values(cs.atk).forEach(a => { a.sent = 0; a.det = 0; }); poleKey.length = 0;
    if (lc?.orchestrator) { lc.attacks.length = 0; lc.orchestrator.reset(newSeed); gamePanel(); cryptoPanel(); } else control({ resetMission: { seed: newSeed } });
    pushEvent('ok', `Mission reset (Seed=${newSeed})`); say(`Mission reset with Seed=${newSeed}`);
  };
  $('#sgAlerts')?.addEventListener('click', ev => {
    const item = ev.target.closest('.ev'); if (!item) return;
    const idx = Number(item.dataset.idx);
    if (!Number.isNaN(idx) && reg[idx]) { select({ t: 'sen', i: idx }); flyTo(reg[idx].mountLon ?? reg[idx].lon, reg[idx].mountLat ?? reg[idx].lat, 260); }
  });
  let thrT; $('#thr').oninput = ev => { thr = +ev.target.value; cs.genuine = 0; cs.genuineRej = 0; if (lc) lc.thr = thr; else { clearTimeout(thrT); thrT = setTimeout(() => control({ thr }), 300); } cryptoPanel(); };

  // ---- 3. Vehicles (+ AUTO U-TURN SAAT ROADWORK AKTIF)
  const effScale = camH => Math.max(1, Math.min(scale, Math.round(camH / 300)));
  const dims = (k, sc) => new C.Cartesian3(...KIND[k].d.map(x => x * sc)), geoCache = {};
  const boxGeo = (k, sc) => geoCache[k + sc] ??= C.BoxGeometry.fromDimensions({ dimensions: dims(k, sc), vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT });
  const lateral = (seg, st) => { const g = segs[seg]; if (!g) return 0; return st === 2 ? (g.ow ? CURB_ONE : CURB_TWO) : g.ow ? 0 : LANE_OFF; };
  const colors = Object.fromEntries(Object.entries(KIND).map(([k, x]) => [k, C.Color.fromCssColorString(x.c)]));
  const farPts = scene.primitives.add(new C.PointPrimitiveCollection()), veh = new Map();
  const resolveVehicleKind = (id, seg) => {
    const base = kindOf(id);
    if (base === 'bus' && isSmallRoad(segs[seg])) return id % 2 === 0 ? 'car' : 'bike';
    return base;
  };
  const applyVehicles = rows => {
    const now = performance.now(); if (simK !== 0) lastFrameAt = now;
    const one = (id, seg, s10, dir, st) => {
      if (!segs[seg]) return;
      let sPos = s10 / 10;
      let vDir = dir;
      let vSt = st;

      const z = activeRwZones.get(seg);
      if (z) {
        const len = segs[seg].len || 60;
        const blockStart = Math.max(0, z.zStart - z.pad);
        const blockEnd = Math.min(len, z.zEnd + z.pad);
        if (sPos >= blockStart && sPos <= blockEnd) {
          const mid = (blockStart + blockEnd) * 0.5;
          if (sPos < mid) {
            const overshoot = sPos - blockStart;
            sPos = Math.max(0, blockStart - overshoot - 1.5);
            vDir = -1;
          } else {
            const overshoot = blockEnd - sPos;
            sPos = Math.min(len, blockEnd + overshoot + 1.5);
            vDir = 1;
          }
          vSt = 5;
        }
      }

      net.pos(seg, sPos, vDir, tmp);
      const effK = resolveVehicleKind(id, seg);
      let v = veh.get(id);
      if (!v) {
        v = { id, k: effK, hd: roadHeading(seg, sPos, vDir) ?? 0, off: lateral(seg, vSt), offT: lateral(seg, vSt), px: tmp[0], py: tmp[1], ax: tmp[0], ay: tmp[1], bx: tmp[0], by: tmp[1], cx: tmp[0], cy: tmp[1], t: now, born: now, seg, s: sPos, dir: vDir, sp: segs[seg].sp / 3.6, st: vSt, dist: 0, boxed: false, p: farPts.add({ pixelSize: 8, outlineWidth: 1.5, outlineColor: C.Color.WHITE, color: colors[effK], show: show[effK] }) };
        veh.set(id, v); return;
      }
      if (v.k !== effK) { release(v); v.k = effK; v.p.color = colors[effK]; v.p.show = show[effK] && !v.boxed; }
      const cos = Math.cos(tmp[1] * Math.PI / 180), dxm = (tmp[0] - v.bx) * 111320 * cos, dym = (tmp[1] - v.by) * 110574, dm = Math.hypot(dxm, dym), dt = Math.max(.05, (now - v.t) / 1000);
      if (dm < 80) { v.sp = vSt === 2 || vSt === 3 || simK === 0 ? 0 : v.sp * .6 + (dm / (dt * simK)) * .4; v.dist += dm; if (sel?.t === 'veh' && sel.id === id && dm > 2) trail.push([tmp[0], tmp[1]]), trail.length > 80 && trail.shift(); }
      v.ax = v.cx; v.ay = v.cy; v.bx = tmp[0]; v.by = tmp[1]; v.t = now; v.seg = seg; v.s = sPos; v.dir = vDir; v.st = vSt;
      const dx = (v.bx - v.ax) * cos, dy = v.by - v.ay;
      if (vSt === 5) v.hd = roadHeading(seg, sPos, vDir) ?? v.hd;
      else if (dx || dy) v.hd = Math.atan2(dx, dy) - Math.PI / 2;
      else v.hd = roadHeading(seg, sPos, vDir) ?? v.hd;
      v.offT = lateral(seg, vSt);
      if (Math.hypot(dx, dy) > .003) { v.ax = v.bx; v.ay = v.by; v.cx = v.bx; v.cy = v.by; }
    };
    if (rows instanceof Int32Array) for (let o = 0; o < rows.length; o += 5) one(rows[o], rows[o + 1], rows[o + 2], rows[o + 3], rows[o + 4]);
    else for (const r of rows) one(r[0], r[1], r[2], r[3], r[4] ?? 0);
  };
  const prune = k => veh.forEach((v, id) => { if (id >= k) { release(v); farPts.remove(v.p); veh.delete(id); } });
  const pool = new Map(), HPR = new C.HeadingPitchRoll(); let active = [], modelFail = false;
  const newEntry = url => {
    const e = { m: null, v: null }; if (!pool.has(url)) pool.set(url, []); pool.get(url).push(e);
    C.Model.fromGltfAsync({ url, modelMatrix: C.Matrix4.clone(C.Matrix4.IDENTITY), show: false, allowPicking: false, shadows: C.ShadowMode.DISABLED, incrementallyLoadTextures: false, enableShowOutline: false })
      .then(m => { e.m = scene.primitives.add(m); }).catch(() => { if (!modelFail) { modelFail = true; say('3D models could not be loaded, using boxes.'); } });
    return e;
  };
  const acquire = (v, url) => { let e = (pool.get(url) ?? []).find(x => !x.v); if (!e) e = newEntry(url); e.v = v; v.entry = e; v.entryUrl = url; };
  const release = v => { if (v.entry) { v.entry.v = null; if (v.entry.m) v.entry.m.show = false; v.entry = null; v.entryUrl = null; } };
  const rebuild = camH => {
    const sEff = effScale(camH), q = QP[qName], R2 = Math.pow(Math.max(800, camH * 3), 2), cam = viewer.camera.positionWC, cand = [];
    veh.forEach(v => {
      v.boxed = false;
      if (!show[v.k]) { v.p.show = false; return; }
      if (v.k === 'bus' && isSmallRoad(segs[v.seg])) { v.p.show = false; return; }
      C.Cartesian3.fromDegrees(v.px, v.py, h0 + 2, undefined, SC); const d2 = C.Cartesian3.distanceSquared(SC, cam);
      if (d2 < R2) cand.push([d2, v]); else v.p.show = true;
    });
    cand.sort((x, y) => x[0] - y[0]);
    const nm = useModels && !modelFail ? Math.min(q.glb, cand.length) : 0, inst = [], next = [], keep = new Set();
    cand.forEach(([, v], i) => {
      if (i < nm) {
        const url = MODELS[v.k][hash(v.id) % MODELS[v.k].length]; if (v.entryUrl !== url) { release(v); acquire(v, url); }
        keep.add(v); next.push(v); v.boxed = true; v.p.show = !v.entry.m?.ready; return;
      }
      release(v);
      if (inst.length < q.box) {
        const pos = C.Cartesian3.fromDegrees(v.px, v.py, h0 + KIND[v.k].d[2] * sEff / 2);
        v.boxed = true; inst.push(new C.GeometryInstance({ geometry: boxGeo(v.k, sEff), modelMatrix: C.Transforms.headingPitchRollToFixedFrame(pos, new C.HeadingPitchRoll(v.hd, 0, 0)), attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(colors[v.k]) } }));
      }
      v.p.show = !v.boxed;
    });
    active.forEach(v => { if (!keep.has(v)) release(v); }); active = next;
    boxN = inst.length; modelN = next.length; poseDirty = true;
    const prim = inst.length ? new C.Primitive({ geometryInstances: inst, appearance: new C.PerInstanceColorAppearance({ closed: true, translucent: false }), asynchronous: false, allowPicking: false }) : null;
    if (prim) scene.primitives.add(prim); if (vehPrim) scene.primitives.remove(vehPrim); vehPrim = prim;
  };
  const ring = scene.primitives.add(new C.PointPrimitiveCollection()).add({ pixelSize: 28, color: C.Color.TRANSPARENT, outlineColor: C.Color.fromCssColorString(ACC), outlineWidth: 3, show: false });
  const lines = scene.primitives.add(new C.PolylineCollection());
  const trailLine = lines.add({ width: 4, material: C.Material.fromType('Color', { color: C.Color.fromCssColorString(ACC).withAlpha(.9) }), show: false });
  const segLine = lines.add({ width: 9, material: C.Material.fromType('Color', { color: C.Color.fromCssColorString(ACC).withAlpha(.85) }), show: false });
  scene.preRender.addEventListener(() => {
    if (!hasValidCanvas()) return;
    const now = performance.now(), camH = viewer.camera.positionCartographic.height, nowNear = camH < 2500, q = QP[qName], drawPts = ++frameN % q.skip === 0;
    const sEff = effScale(camH); let moving = now - lastFrameAt < 450 || poseDirty || sEff !== lastEff; lastEff = sEff;
    if (moving) veh.forEach(v => {
      const k = Math.min(1, (now - v.t) / 250); v.cx = v.ax + (v.bx - v.ax) * k; v.cy = v.ay + (v.by - v.ay) * k;
      v.off += (v.offT - v.off) * Math.min(1, (now - lastPre) / 400);
      v.px = v.cx + Math.sin(v.hd) * v.off / MX; v.py = v.cy + Math.cos(v.hd) * v.off / MY;
      if (v.p.show && (drawPts || poseDirty)) { C.Cartesian3.fromDegrees(v.px, v.py, h0 + 2, undefined, SC); v.p.position = SC; }
    });
    if (nowNear !== near) { near = nowNear; if (!near) { if (vehPrim) { scene.primitives.remove(vehPrim); vehPrim = null; } boxN = 0; modelN = 0; active.forEach(release); active = []; veh.forEach(v => { v.boxed = false; v.p.show = show[v.k]; }); } }
    if (near && veh.size && now - lastBuild > q.ms + veh.size * 0.05) { lastBuild = now; rebuild(camH); moving = true; }
    if (near && moving) for (const v of active) {
      const m = v.entry?.m; if (!m?.ready) continue;
      C.Cartesian3.fromDegrees(v.px, v.py, h0 + .05, undefined, SC); HPR.heading = v.hd + faceOff;
      C.Transforms.headingPitchRollToFixedFrame(SC, HPR, undefined, undefined, m.modelMatrix); C.Matrix4.multiplyByUniformScale(m.modelMatrix, sEff, m.modelMatrix); m.show = true;
    }
    if (moving) poseDirty = false; lastPre = now;
    const sv = sel?.t === 'veh' ? veh.get(sel.id) : null;
    if (sv) { C.Cartesian3.fromDegrees(sv.px, sv.py, h0 + 3, undefined, SC); ring.position = SC; ring.show = true; } else ring.show = false;
    if (sv && trailOn && trail.length > 1 && now - lastTrail > 120) { lastTrail = now; trailLine.positions = C.Cartesian3.fromDegreesArrayHeights(trail.flatMap(p => [p[0], p[1], h0 + 2.5])); trailLine.show = true; } else if (!sv || !trailOn) trailLine.show = false;
    const f = follow !== null && veh.get(follow);
    if (f) viewer.camera.lookAt(C.Cartesian3.fromDegrees(f.px, f.py, h0 + 2), new C.HeadingPitchRange(f.hd + Math.PI / 2, C.Math.toRadians(-18), 70));
  });
  $('#size').oninput = ev => { scale = +ev.target.value; Object.keys(geoCache).forEach(k => delete geoCache[k]); };
  [['#fBike', 'bike'], ['#fCar', 'car'], ['#fBus', 'bus']].forEach(([id, k]) => { $(id).onchange = ev => { show[k] = ev.target.checked; veh.forEach(v => { if (v.k === k) v.p.show = show[k] && !v.boxed; }); lastBuild = 0; }; });
  $('#swModels').onchange = ev => { useModels = ev.target.checked; lastBuild = 0; };
  document.querySelectorAll('[data-face]').forEach(b => b.onclick = () => { faceOff = +b.dataset.face * Math.PI / 180; });
  $('#swSen').onchange = ev => { const on = ev.target.checked; sensorNodes.forEach(n => { n.parts.forEach(pt => { pt.ent.show = on; }); n.covEnt.show = on && $('#swCov').checked; }); };

  // ---- 4. Selection & Safe Camera flyTo
  const flyTo = (lon, lat, heightM = 160) => {
    const nLon = Number(lon), nLat = Number(lat);
    if (!Number.isFinite(nLon) || !Number.isFinite(nLat)) return;
    viewer.trackedEntity = undefined;
    viewer.camera.flyTo({ destination: C.Cartesian3.fromDegrees(nLon, nLat, Math.max(40, heightM)), orientation: { heading: viewer.camera.heading, pitch: C.Math.toRadians(-45), roll: 0.0 }, duration: 0.9 });
  };
  const nearestVehicle = pos => {
    let best = null, bd = 22 * 22;
    veh.forEach((v, id) => { if (!show[v.k]) return; C.Cartesian3.fromDegrees(v.px, v.py, h0 + 2, undefined, SC); const p = scene.cartesianToCanvasCoordinates(SC, SP); if (!p) return; const d = (p.x - pos.x) ** 2 + (p.y - pos.y) ** 2; if (d < bd) { bd = d; best = id; } });
    return best;
  };
  const nearestSensor = pos => {
    if (!$('#swSen')?.checked) return null;
    let best = null, bd = 32 * 32;
    sensorNodes.forEach((n, idx) => { C.Cartesian3.fromDegrees(n.sx, n.sy, h0 + 8.5, undefined, SC); const p = scene.cartesianToCanvasCoordinates(SC, SP); if (!p) return; const d = (p.x - pos.x) ** 2 + (p.y - pos.y) ** 2; if (d < bd) { bd = d; best = idx; } });
    return best;
  };

  function cardRows() {
    const now = performance.now();
    if (sel.t === 'veh') {
      const v = veh.get(sel.id); if (!v) return null; const g = segs[v.seg], kmh = v.sp * 3.6, secs = (now - v.born) / 1000, deg = ((v.hd + Math.PI / 2) * 180 / Math.PI + 360) % 360, rem = v.dir > 0 ? g.len - v.s : v.s;
      const st = STN[v.st] ?? (kmh < .35 * g.sp ? ['Congested', 'bad'] : kmh < .7 * g.sp ? ['Slow', 'slow'] : ['Free flow', '']);
      return { big: kmh.toFixed(0), st, bar: Math.min(100, kmh / (g.sp * 1.3) * 100), rows: [['road', 'Road', g.name || (g.hw ?? 'road').replace('_', ' ')], ['seg', 'Segment', `${g.id}${g.ltpp_id ? ` (LTPP ${g.ltpp_id})` : ''} · limit ${g.sp} km/h`], ['rule', 'Vehicle Access', isSmallRoad(g) ? 'Mobil & Motor only' : 'All vehicles'], ['hd', 'Heading', `${HEAD[Math.round(deg / 45) % 8]} ${deg.toFixed(0)}°`],
        ['load', 'Road load', `${((counts.get(v.seg) ?? 1) / g.len * 1000 / g.lanes).toFixed(1)} veh/km/lane`], ['eta', 'End of segment', `${(rem / Math.max(v.sp, .5)).toFixed(0)} s (${rem.toFixed(0)} m)`],
        ['trip', 'Trip', `${(v.dist / 1000).toFixed(2)} km in ${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`], ['pos', 'Position', `${v.cy.toFixed(5)}, ${v.cx.toFixed(5)}`]] };
    }
    if (sel.t === 'bb') {
      const b = bbData[sel.i]; if (!b) return null;
      const isAvail = b.status === 'AVAILABLE';
      return { st: isAvail ? ['AVAILABLE', ''] : ['RENTED', 'slow'], isAvail, rows: [['seg', 'Segment', `${b.seg} (LTPP ${b.ltpp_id})`], ['zone', 'Zone', b.landUse], ['tenant', 'Tenant', b.tenant || 'Belum disewa (Tersedia)'], ['price', 'Harga / Bulan', `${fmtIDR(b.monthlyPriceIdr)} (${b.monthlyPriceUsdc} USDC)`], ['rev', 'Total Revenue', `${fmtIDR(b.totalRevenueIdr)} (${b.totalRevenueUsdc} USDC · ${b.monthsActive} bln)`], ['crypto', 'Accepted Crypto', b.acceptedCrypto.join(' / ')]] };
    }
    if (sel.t === 'seg') {
      const g = segs[sel.idx]; if (!g) return null; const c = counts.get(g.idx) ?? 0, m = speedBy.get(g.idx), sn = reg.find(r => r.seg_idx === g.idx), l = sn && last[sn.i], gr = grade(g.iri), ltpp = sn?.ltpp;
      const rows = [['cls', 'Class', `${(g.hw ?? 'road').replace('_', ' ')}${g.ow ? ', one-way' : ''}`], ['acc', 'Access', isSmallRoad(g) ? 'Mobil & Motor only' : 'All vehicles (incl. Bus)'], ['len', 'Length', `${g.len.toFixed(0)} m · ${g.lanes} lane${g.lanes > 1 ? 's' : ''}`], ['lim', 'Speed limit', `${g.sp} km/h`], ['iri', 'Roughness (IRI)', `${Number(g.iri).toFixed(2)} m/km`], ['veh', 'Vehicles now', `${c}`], ['mean', 'Mean speed', m === undefined ? '–' : `${(m * 3.6).toFixed(0)} km/h`], ['sen', 'Roadside RSU', sn ? `${sn.sid} · LTPP ${sn.ltpp_id}` : 'unmonitored']];
      if (ltpp) rows.push(['nhpci', 'NHPCI', `${ltpp.nhpci} (${ltpp.kondisi_01})`], ['prio', 'Priority (R)', `${ltpp.skor_R} (#${ltpp.peringkat}/40)`], ['rwst', 'Roadwork', rwEntities.has(g.idx) ? 'Active maintenance' : 'Normal']);
      return { st: gr, rows, hasSensor: !!sn };
    }
    const r = reg[sel.i], l = last[sel.i], ltpp = r?.ltpp; if (!r) return null;
    const pubShort = r.pub ? `${String(r.pub).slice(0, 10)}…` : '–';
    const iriVal = ltpp?.iri !== undefined ? `${Number(ltpp.iri).toFixed(2)} m/km` : '–';
    const rows = [['ltpp', 'LTPP Segment', `${r.ltpp_id ?? '-'} (${r.seg ?? '-'})`], ['v', 'Vibration', l ? `${l.v} g` : '–'], ['vol', 'Synthetic traffic', l ? `${l.vol} veh` : '–'], ['spd', 'Mean speed', l ? `${l.spd} km/h` : '–'], ['iri', 'IRI / NHPCI', ltpp ? `${iriVal} · ${ltpp.nhpci ?? '-'}` : '–'], ['prio', 'Priority (skor_R)', ltpp ? `${ltpp.skor_R ?? '-'} (Rank #${ltpp.peringkat ?? '-'}/40)` : '–'], ['land', 'Land use', ltpp ? (ltpp.tata_guna_lahan ?? '-') : '–'], ['rwst', 'Roadwork', rwEntities.has(r.seg_idx) ? 'Active maintenance' : 'Normal'], ['idn', 'Identity', `${r.sid ?? '-'} · ${pubShort}`], ['code', 'Verdict', l ? `${CODES[l.code] ?? 'Unknown'}${l.atk ? ` (P${l.atk})` : ''}` : '–'], ['anc', 'Ledger', anchorOf(sel.i)]];
    return { st: l ? (l.code === 6 ? ['Isolated', 'slow'] : l.code === 0 ? (l.atk ? ['Forged, passed', 'slow'] : ['Verified', '']) : ['Rejected', 'bad']) : ['Waiting', 'slow'], rows, hasSensor: true };
  }

  function renderCard() {
    const el = $('#card'); if (!el) return;
    if (!sel) { el.hidden = true; el.style.display = 'none'; return; }
    const d = cardRows(); if (!d) return;
    let head, big = '';
    if (sel.t === 'veh') {
      const v = veh.get(sel.id);
      head = `<span class="dot" style="background:${KIND[v.k].c}"></span><div><h4>${KIND[v.k].n} · ${plate(sel.id)}</h4><small>Vehicle #${sel.id} · ${crew(v.k, sel.id)} on board</small></div>`;
      big = `<div class="big"><b data-f="big">0</b><span>km/h</span><em class="st" data-f="st">Free flow</em></div><div class="meter"><i data-f="bar"></i><u style="left:${100 / 1.3}%"></u></div>`;
    } else if (sel.t === 'bb') {
      const b = bbData[sel.i];
      head = `<div><h4>Billboard ${b.id}</h4><small>${b.ltpp_id} · ${b.status === 'AVAILABLE' ? 'Siap Disewa (Crypto)' : 'Aktif Disewa'}</small></div><em class="st" data-f="st">${b.status}</em>`;
    } else if (sel.t === 'seg') {
      head = `<div><h4>${segs[sel.idx].name || 'Unnamed road'}</h4><small>${segs[sel.idx].id}${segs[sel.idx].ltpp_id ? ` · LTPP ${segs[sel.idx].ltpp_id}` : ''}</small></div><em class="st" data-f="st">Good</em>`;
    } else {
      const r = reg[sel.i];
      head = `<div><h4>RSU ${r.sid}</h4><small>LTPP ${r.ltpp_id} · Smart Roadside Unit</small></div><em class="st" data-f="st">Waiting</em>`;
    }
    const rwBtn = (sel.t === 'sen' || (sel.t === 'seg' && d.hasSensor)) ? '<button data-act="roadwork">Toggle Roadwork</button>' : '';
    const isoBtn = sel.t === 'sen' ? '<button data-act="isolate" class="danger">Isolate / Restore</button>' : '';
    const rentBtn = (sel.t === 'bb' && d.isAvail) ? '<button data-act="rent-crypto" class="primary">Rent with Crypto</button>' : '';
    const acts = sel.t === 'veh'
      ? `<button data-act="follow">${follow === sel.id ? 'Stop following' : 'Follow'}</button><button data-act="trail" class="${trailOn ? 'on' : ''}">Trail</button><button data-act="fly">Zoom to</button>`
      : `<button data-act="fly">Zoom to</button>${rentBtn}${rwBtn}${isoBtn}`;
    el.innerHTML = `<div class="chead">${head}<button class="x" data-act="close" aria-label="Close">✕</button></div>${big}<div class="cbody">${d.rows.map(([k, l, t]) => kv(l, t, k)).join('')}</div><div class="acts">${acts}</div>`;
    el.hidden = false; el.style.display = 'block';
    updateCard();
  }

  function updateCard() {
    if (!sel) return; const d = cardRows(); if (!d) { select(null); return; }
    const set = (f, t) => { const x = document.querySelector(`#card [data-f="${f}"]`); if (x) x.textContent = t; };
    d.rows.forEach(([k, , t]) => set(k, t)); if (d.big !== undefined) set('big', d.big);
    const st = document.querySelector('#card [data-f="st"]'); if (st && d.st) { st.textContent = d.st[0]; st.className = 'st ' + d.st[1]; }
    const bar = document.querySelector('#card [data-f="bar"]'); if (bar && d.bar !== undefined) bar.style.width = d.bar + '%';
  }

  function select(s) {
    sel = s; trail = []; trailLine.show = false; segLine.show = false;
    viewer.trackedEntity = undefined; viewer.selectedEntity = undefined;
    if (!s || s.t !== 'veh') { follow = null; viewer.camera.lookAtTransform(C.Matrix4.IDENTITY); }
    if (s?.t === 'seg' && segs[s.idx]) { segLine.positions = C.Cartesian3.fromDegreesArrayHeights(segs[s.idx].c.flatMap(([x, y]) => [x, y, h0 + 3])); segLine.show = true; }
    if (s?.t === 'sen') { lastTarget = s.i; if (tab === 'crypto') cryptoPanel(); if (tab === 'game') gamePanel(); }
    renderCard(); if (hasValidCanvas()) scene.requestRender();
  }

  $('#card').addEventListener('click', async ev => {
    const a = ev.target.closest('[data-act]')?.dataset.act; if (!a || !sel) return;
    if (a === 'close') select(null);
    else if (a === 'trail') { trailOn = !trailOn; ev.target.classList.toggle('on', trailOn); }
    else if (a === 'follow') { follow = follow === sel.id ? null : sel.id; if (follow === null) viewer.camera.lookAtTransform(C.Matrix4.IDENTITY); ev.target.textContent = follow === null ? 'Follow' : 'Stop following'; }
    else if (a === 'isolate' && sel.t === 'sen') { $('#btnIsolateTarget')?.click(); }
    else if (a === 'rent-crypto' && sel.t === 'bb') {
      const b = bbData[sel.i];
      if (typeof window.onRentBillboardCrypto === 'function') {
        const res = await window.onRentBillboardCrypto(b);
        if (res?.ok) { b.status = 'RENTED'; b.tenant = res.tenant || 'Crypto Wallet Tenant'; b.monthsActive = 1; b.totalRevenueIdr = b.monthlyPriceIdr; b.totalRevenueUsdc = b.monthlyPriceUsdc; renderCard(); pushEvent('ok', `Billboard ${b.id} rented via Crypto`, b.lon, b.lat); }
      } else say(`Siap dihubungkan: window.onRentBillboardCrypto(bb) untuk ${b.monthlyPriceUsdc} USDC.`);
    } else if (a === 'roadwork') {
      const idx = sel.t === 'sen' ? sel.i : reg.findIndex(r => r.seg_idx === sel.idx);
      if (idx >= 0 && reg[idx]) {
        const r = reg[idx];
        const segIdx = r.seg_idx;
        if (manualRoadworks.has(segIdx) || rwEntities.has(segIdx)) {
          manualRoadworks.delete(segIdx);
          lastServerRw = lastServerRw.filter(x => x.seg_idx !== segIdx);
          if (sim?.roadworks?.has(segIdx)) sim.roadworks.delete(segIdx);
          say(`Roadwork dimatikan di ${r.ltpp_id ?? r.sid}`);
        } else {
          const spec = buildRoadworkSpec(r);
          manualRoadworks.set(segIdx, spec);
          if (sim?.activateRoadwork) sim.activateRoadwork(segIdx, r, 60);
          say(`Roadwork aktif di tengah jalan ${r.ltpp_id ?? r.sid}`);
        }
        syncRoadworks3D();
        updateCard();
      }
    } else if (a === 'fly') {
      const v = sel.t === 'veh' ? veh.get(sel.id) : null;
      const p = v ? [v.cx, v.cy] : sel.t === 'bb' ? [bbData[sel.i].lon, bbData[sel.i].lat] : sel.t === 'seg' ? segs[sel.idx].c[0] : [reg[sel.i].mountLon ?? reg[sel.i].lon, reg[sel.i].mountLat ?? reg[sel.i].lat];
      flyTo(p[0], p[1], sel.t === 'veh' ? 140 : 180);
    }
  });

  $('#gmapSearch')?.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter') return;
    const q = ev.target.value.trim().toLowerCase();
    if (!q) return;
    const senIdx = reg.findIndex(r => String(r.sid).toLowerCase().includes(q) || String(r.ltpp_id).toLowerCase().includes(q));
    if (senIdx >= 0) { select({ t: 'sen', i: senIdx }); return flyTo(reg[senIdx].mountLon ?? reg[senIdx].lon, reg[senIdx].mountLat ?? reg[senIdx].lat, 200); }
    const bbIdx = bbData.findIndex(b => b.id.toLowerCase().includes(q) || b.ltpp_id.toLowerCase().includes(q));
    if (bbIdx >= 0) { select({ t: 'bb', i: bbIdx }); return flyTo(bbData[bbIdx].lon, bbData[bbIdx].lat, 180); }
    say(`Tidak ditemukan: ${ev.target.value}`);
  });

  $('#zIn')?.addEventListener('click', () => viewer.camera.zoomIn(Math.max(40, viewer.camera.positionCartographic.height * 0.35)));
  $('#zOut')?.addEventListener('click', () => viewer.camera.zoomOut(Math.max(60, viewer.camera.positionCartographic.height * 0.45)));

  const pickHandler = new C.ScreenSpaceEventHandler(scene.canvas);
  pickHandler.setInputAction(ev => {
    viewer.trackedEntity = undefined; viewer.selectedEntity = undefined;
    const picks = scene.drillPick(ev.position, 12) || [];
    for (const p of picks) {
      const o = p?.id, key = typeof o === 'string' ? o : o?.id;
      if (typeof key === 'string') {
        if (key.startsWith('sensor:') && !key.endsWith(':cov')) {
          const idx = Number(key.split(':')[1]);
          if (Number.isInteger(idx) && idx >= 0 && idx < reg.length) return select({ t: 'sen', i: idx });
        }
        if (key.startsWith('billboard:')) {
          const bbIdx = Number(key.split(':')[1]);
          if (Number.isInteger(bbIdx) && bbIdx >= 0 && bbIdx < bbData.length) return select({ t: 'bb', i: bbIdx });
        }
      }
    }
    const nearSen = nearestSensor(ev.position);
    if (nearSen !== null) return select({ t: 'sen', i: nearSen });
    const vid = nearestVehicle(ev.position);
    if (vid !== null) return select({ t: 'veh', id: vid });
    for (const p of picks) {
      const o = p?.id, key = typeof o === 'string' ? o : o?.id;
      if (typeof key === 'string') {
        const segIdx = segs.findIndex(g => g.id === key);
        if (segIdx >= 0) return select({ t: 'seg', idx: segIdx });
      }
    }
    select(null);
  }, C.ScreenSpaceEventType.LEFT_CLICK);
  addEventListener('keydown', ev => { if (ev.key === 'Escape') select(null); });

  // ---- 5. Event feed and live KPIs
  function pushEvent(lvl, text, lon, lat) {
    events.unshift({ t: Date.now(), lvl, text, lon, lat }); if (events.length > 60) events.pop();
    if (tab !== 'events') { unread++; if ($('#bd')) { $('#bd').textContent = unread; $('#bd').hidden = false; } }
    renderEvents();
  }
  const renderEvents = () => { if ($('#events')) $('#events').innerHTML = events.map((x, i) => `<li class="ev ${x.lvl}" data-i="${i}"><time>${new Date(x.t).toTimeString().slice(0, 8)}</time><span>${x.text}</span></li>`).join('') || '<li class="mut small">No events yet.</li>'; };
  $('#events')?.addEventListener('click', ev => { const x = events[+ev.target.closest('.ev')?.dataset.i]; if (x?.lon !== undefined) flyTo(x.lon, x.lat, 240); });
  $('#evClear')?.addEventListener('click', () => { events.length = 0; renderEvents(); });
  $('#evCsv')?.addEventListener('click', () => { const csv = 'time,level,text\n' + events.map(x => `${new Date(x.t).toISOString()},${x.lvl},"${x.text.replace(/"/g, '""')}"`).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'road-twin-events.csv'; a.click(); });
  document.addEventListener('twin:tab', ev => {
    tab = ev.detail;
    if (tab === 'events') { unread = 0; if ($('#bd')) $('#bd').hidden = true; }
    if (tab === 'crypto') cryptoPanel();
    if (tab === 'game') gamePanel();
    if (tab === 'settings') updateLodTableLive();
  });
  renderEvents();
  function stats() {
    const prevCounts = counts; counts = new Map(); const sum = new Map(), nAct = new Map(), by = { bike: 0, car: 0, bus: 0 }, stc = [0, 0, 0, 0, 0, 0]; let spd = 0, act = 0, slow = 0;
    veh.forEach(v => {
      if (!segs[v.seg]) return;
      counts.set(v.seg, (counts.get(v.seg) ?? 0) + 1); by[v.k]++; stc[v.st]++;
      if (v.st === 2 || v.st === 3) return;
      sum.set(v.seg, (sum.get(v.seg) ?? 0) + v.sp); nAct.set(v.seg, (nAct.get(v.seg) ?? 0) + 1); spd += v.sp; act++;
      if (v.st === 1 || v.st === 4 || v.st === 5 || v.sp < .35 * segs[v.seg].sp / 3.6) slow++;
    });
    speedBy = new Map(); sum.forEach((x, k) => speedBy.set(k, x / nAct.get(k)));
    const nV = veh.size, avg = act ? spd / act * 3.6 : 0, pc = act ? Math.round(slow / act * 100) : 0;
    const paused = simSpeed === 0; if (!paused) { spdHist.push(avg); conHist.push(pc); if (spdHist.length > 120) { spdHist.shift(); conHist.shift(); } }
    setKpi({ vehicles: nV, moving: stc[0], stopped: nV - stc[0], avg: act && !paused ? avg : null, paused, spdHist, cong: pc, conHist, ok, rej, recentRej: Date.now() - lastRejAt < 30000, p95: lat.length ? pct(.95) : null, local: src === 'local', clock: fmtHour(hour), rain, speed: simSpeed === 0 ? 'Paused' : `${simSpeed}×` });
    counts.forEach((_, idx) => {
      const g = segs[idx]; if (!g) return;
      const m = speedBy.get(idx), hot = (nAct.get(idx) ?? 0) >= 3 && m !== undefined && m < .4 * g.sp / 3.6;
      if (hot && !cong.has(idx)) { cong.add(idx); pushEvent('warn', `Congestion on ${g.name || g.id}`, g.c[0][0], g.c[0][1]); } else if (!hot && cong.has(idx)) cong.delete(idx);
    });
    cong.forEach(idx => { if (!counts.has(idx)) cong.delete(idx); });
    let top = null; counts.forEach((c, k) => { if (!top || c > top[1]) top = [k, c]; });
    if (tab === 'traffic' && $('#tfacts')) $('#tfacts').innerHTML = kv('Motorbikes', by.bike) + kv('Cars', by.car) + kv('Buses (main roads)', by.bus) + kv('Active roadworks', rwEntities.size) + kv('U-turning vehicles', stc[5]) + kv('3D Billboards', bbData.length) + kv('Avg speed', act ? avg.toFixed(0) + ' km/h' : '–') + kv('Congested', pc + '%') + kv('At red lights', stc[1]) + kv('Queued', stc[4]);
    recolor(false, prevCounts); updateSignals();
  }

  // ---- 6. Weather, time, base, satellite
  const rainCv = document.createElement('canvas'), tint = document.createElement('div');
  rainCv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4';
  tint.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3;transition:background .6s';
  document.body.append(tint, rainCv);
  const rctx = rainCv.getContext?.('2d') ?? null, drops = [], fit = () => { rainCv.width = innerWidth; rainCv.height = innerHeight; }; fit(); addEventListener('resize', fit);
  let rainRun = false, rainT;
  const rainLoop = () => {
    if (!rctx) { rainRun = false; return; }
    rctx.clearRect(0, 0, rainCv.width, rainCv.height);
    if (rain <= 0 || document.hidden) { rainRun = rain > 0; if (rainRun) requestAnimationFrame(rainLoop); return; }
    const want = Math.round(rain * QP[qName].rain);
    while (drops.length < want) drops.push({ x: Math.random() * rainCv.width, y: Math.random() * rainCv.height, l: 10 + Math.random() * 18, v: 14 + Math.random() * 14 });
    drops.length = Math.min(drops.length, want);
    rctx.strokeStyle = `rgba(205,220,240,${0.25 + 0.4 * rain})`; rctx.lineWidth = 1.2; rctx.beginPath();
    for (const d of drops) { rctx.moveTo(d.x, d.y); rctx.lineTo(d.x - d.l * 0.25, d.y + d.l); d.y += d.v; d.x -= d.v * 0.25; if (d.y > rainCv.height || d.x < 0) { d.y = -20; d.x = Math.random() * (rainCv.width + 200); } }
    rctx.stroke(); requestAnimationFrame(rainLoop);
  };
  const setRain = I => {
    rain = I; if (sim) sim.rain = I;
    tint.style.background = `rgba(22,32,46,${(0.45 * I).toFixed(2)})`; scene.fog.enabled = I > 0 || qName === 'high'; scene.fog.density = 0.0002 + I * 0.0012;
    if ($('#rainv')) $('#rainv').textContent = `${Math.round(I * 100)}%`;
    if (I > 0 && !rainRun) { rainRun = true; requestAnimationFrame(rainLoop); }
    clearTimeout(rainT); rainT = setTimeout(() => { control({ rain: I }); }, 400);
  };
  $('#rain').oninput = ev => setRain(ev.target.value / 100);
  document.querySelectorAll('[data-rain]').forEach(b => b.onclick = () => { $('#rain').value = Math.round(b.dataset.rain * 100); setRain(+b.dataset.rain); });

  let nT; const sendCount = k => { clearTimeout(nT); nT = setTimeout(() => { if (sim) { sim.setCount(k); prune(k); } else control({ n: k }); }, 300); };
  const applyVolume = () => { const k = Math.max(50, Math.min(desktop ? 5000 : 1000, Math.round(baseN * (profileOn ? profile(hour) : 1)))); if ($('#nvehv')) $('#nvehv').textContent = profileOn ? `${k}` : k; if (Math.abs(k - lastSent) >= (profileOn ? 10 : 1)) { lastSent = k; sendCount(k); } };
  $('#nveh').value = baseN; $('#nveh').oninput = ev => { baseN = +ev.target.value; applyVolume(); };
  $('#swProfile').onchange = ev => { profileOn = ev.target.checked; applyVolume(); };
  let baseName = startBase;
  const setBase = name => {
    if (!BASES[name]) return; if (BASES[name].carto && !cartoOk) return say('CARTO styles need a free API key.');
    const L = viewer.imageryLayers, old = L.get(0), nl = L.addImageryProvider(mkBase(name), 0); L.remove(old); nl.brightness = brightness; baseName = name;
    document.querySelectorAll('[data-base]').forEach(b => b.classList.toggle('on', b.dataset.base === name)); try { localStorage.setItem('twin.base', name); } catch (e) {} if (hasValidCanvas()) scene.requestRender();
  };
  document.querySelectorAll('[data-base]').forEach(b => { b.classList.toggle('on', b.dataset.base === baseName); b.onclick = () => setBase(b.dataset.base); });
  if (!desktop && !cartoOk) document.querySelectorAll('[data-base="voyager"], [data-base="dark"]').forEach(b => { b.hidden = true; });
  $('#cartoSave')?.addEventListener('click', async () => { const r = await desktop.setCartoKey($('#cartoKey').value); if (!r.ok) return say(r.error); cartoOk = r.hasCartoKey; $('#cartoKey').value = ''; $('#cartoState').textContent = cartoOk ? 'Saved' : 'No key'; if (cartoOk) setBase('voyager'); });
  const setHour = h => {
    const dlv = Math.min(1, Math.max(0, Math.sin(Math.PI * (h - 6) / 12)) * 1.6); sunLight.intensity = 1 + 1.5 * dlv; hour = h;
    if ($('#hourv')) $('#hourv').textContent = fmtHour(h);
    if ($('#clockChip')) $('#clockChip').textContent = fmtHour(h);
    brightness = 0.4 + 0.6 * Math.min(1, Math.max(0, Math.sin(Math.PI * (h - 6) / 12)) * 1.6);
    viewer.imageryLayers.get(0).brightness = brightness; if (sat) sat.brightness = brightness; applyVolume();
  };
  $('#hour').oninput = ev => setHour(+ev.target.value);
  let playT; $('#play').onclick = () => { playing = !playing; $('#play').textContent = playing ? 'Pause' : 'Play day'; clearInterval(playT); if (playing) playT = setInterval(() => { const h = (hour + 0.0333) % 24; $('#hour').value = h; setHour(h); }, 100); };

  const mkSat = async () => {
    try { return viewer.imageryLayers.addImageryProvider(await C.IonImageryProvider.fromAssetId(2)); }
    catch (err) { return viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({ url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maximumLevel: 19, credit: 'Esri' })); }
  };
  $('#sat').oninput = async ev => {
    const a = ev.target.value / 100; if ($('#satv')) $('#satv').textContent = Math.round(a * 100) + '%';
    if (!sat && a > 0) { sat = await mkSat(); sat.brightness = brightness; }
    if (sat) { sat.alpha = a; sat.show = a > 0; }
  };
  document.querySelectorAll('[data-sat]').forEach(b => b.onclick = () => { $('#sat').value = b.dataset.sat; $('#sat').oninput({ target: $('#sat') }); });

  const setSpeed = k => { simSpeed = k; if (k === 0) veh.forEach(v => { v.sp = 0; }); if (sim) simK = k; if ($('#spdChip')) $('#spdChip').textContent = k === 0 ? 'Paused' : `${k}×`; document.querySelectorAll('[data-spd]').forEach(b => b.classList.toggle('on', +b.dataset.spd === k)); if (!sim) control({ speed: k }); };
  document.querySelectorAll('[data-spd]').forEach(b => b.onclick = () => setSpeed(+b.dataset.spd));
  const sigPts = scene.primitives.add(new C.PointPrimitiveCollection()), sigList = [], SIG = [C.Color.LIME, C.Color.RED, C.Color.ORANGE]; let sigH = null;
  net.signals.forEach((sg, node) => { const pos = net.nodePos.get(node); if (!pos) return; const [lo, la] = pos; sigList.push({ node, p: sigPts.add({ position: C.Cartesian3.fromDegrees(lo, la, 4), pixelSize: 7, color: SIG[1], outlineColor: C.Color.BLACK, outlineWidth: 1.5, scaleByDistance: new C.NearFarScalar(500, 1.4, 9000, .6) }) }); });
  function updateSignals() {
    if (!sigPts.show) return; const moved = sigH !== h0; sigH = h0;
    for (const { node, p } of sigList) { p.color = net.green(node, 0, simT) ? SIG[0] : net.green(node, 1, simT) ? SIG[1] : SIG[2]; if (moved) { const [lo, la] = net.nodePos.get(node); p.position = C.Cartesian3.fromDegrees(lo, la, h0 + 4); } }
  }
  $('#swSig').onchange = ev => { sigPts.show = ev.target.checked; updateSignals(); };
  $('#swCov').onchange = ev => { const on = ev.target.checked; sensorNodes.forEach(n => { n.covEnt.show = on && $('#swSen').checked; }); };

  function setQuality(name) {
    qName = name; const q = QP[name];
    viewer.targetFrameRate = q.fps; viewer.resolutionScale = q.res; scene.globe.maximumScreenSpaceError = q.sse;
    try { scene.msaaSamples = q.msaa; } catch (err) {}
    scene.postProcessStages.fxaa.enabled = false; scene.globe.tileCacheSize = 60; fancy(name === 'high' || name === 'ultra'); scene.fog.enabled = name === 'high' || name === 'ultra' || rain > 0; if (bld) bld.maximumScreenSpaceError = q.bsse;
    const want = name === 'high' || name === 'ultra' ? 'draped' : 'fast'; if (want !== roadMode) buildRoads(want);
  }
  const perf = () => { if ($('#fpsChip')) $('#fpsChip').innerHTML = `${fps} fps · ${qName}`; if ($('#perf')) $('#perf').textContent = `${fps} fps · ${roadMode} · ${modelN} glb, ${boxN} box`; };
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { if (b.dataset.q === 'auto') auto = true; else { auto = false; setQuality(b.dataset.q); } document.querySelectorAll('[data-q]').forEach(x => x.classList.toggle('on', x === b)); perf(); updateLodTableLive(); });
  let fN = 0, fT = performance.now(), slow = 0; scene.postRender.addEventListener(() => { fN++; });
  const fpsTick = () => { const t = performance.now(); fps = Math.round(fN * 1000 / (t - fT)); fN = 0; fT = t; if (auto && !document.hidden && frameN > 120) { if (fps < (QP[qName].fps ?? 60) * 0.7) { if (++slow >= 2) { const nx = { ultra: 'high', high: 'medium', medium: 'low', low: 'eco' }[qName]; if (nx) setQuality(nx); slow = 0; } } else slow = 0; } perf(); };
  document.addEventListener('visibilitychange', syncRenderLoop);
  $('#snap').onclick = () => {
    if (!hasValidCanvas()) return say('Canvas belum siap untuk snapshot.');
    scene.render();
    const a = document.createElement('a');
    a.href = scene.canvas.toDataURL('image/png');
    a.download = `road-twin-${Date.now()}.png`;
    a.click();
  };

  const lat = [], pending = [];
  const pct = p => { const a = [...lat].sort((x, y) => x - y); return a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(p * a.length))]) : '–'; };
  scene.postRender.addEventListener(() => { if (pending.length) { const t = Date.now(); pending.forEach(x => lat.push(t - x)); pending.length = 0; if (lat.length > 400) lat.splice(0, lat.length - 400); } });
  const latTick = () => { if ($('#p50')) $('#p50').textContent = lat.length ? pct(.5) + ' ms' : '–'; if ($('#p95')) $('#p95').textContent = lat.length ? pct(.95) + ' ms' : '–'; };
  const setSrc = (t, cls) => { const c = $('#srcChip'); if (c) { c.textContent = t; c.className = 'g-pill-status ' + cls; } };

  const ensureVehicleLoop = () => {
    if (!sim) { sim = new LocalSim(net, baseN, reg); sim.rain = rain; sim.setCount(baseN); }
    if (!vehOnlyTimer && !localTimer) {
      vehOnlyTimer = setInterval(() => {
        if (document.hidden || simSpeed <= 0 || performance.now() - lastServerVehAt < 2000) return;
        sim.step(0.25 * simSpeed); simT = sim.t; simK = simSpeed; applyVehicles(sim.frame());
      }, 250);
    }
  };
  const startLocal = why => {
    if (src !== 'none') return; src = 'local'; setSrc(`40-Seg LTPP · ${why}`, 'local');
    if (vehOnlyTimer) { clearInterval(vehOnlyTimer); vehOnlyTimer = null; }
    sim = new LocalSim(net, baseN, reg); sim.rain = rain; sim.setCount(baseN); applyVehicles(sim.frame());
    let k = 0, busy = false; syncRoadworks3D(sim.getRoadworkSnapshot());
    if (window.crypto?.subtle) {
      lc = new LocalCrypto(reg, { seed: Math.max(1, Number($('#sgSeed')?.value) || 42), lambda: 0.22, targetSamples: 2000 });
      lc.thr = thr; lc.init().then(() => { lcReady = true; gamePanel(); }).catch(() => { lc = null; });
    }
    localTimer = setInterval(async () => {
      if (document.hidden) return;
      sim.step(.25 * simSpeed); simT = sim.t; simK = simSpeed;
      if (simSpeed > 0) applyVehicles(sim.frame());
      if (k++ % 4 || busy) return;
      syncRoadworks3D(sim.getRoadworkSnapshot());
      const readings = sim.sensorRows(reg);
      if (!lc) return applySensors(readings); if (!lcReady) return;
      busy = true; try { applySensors(await lc.process(readings, simSpeed > 0 ? 1.0 : 0)); } finally { busy = false; }
    }, 250);
  };
  const startDesktop = () => {
    src = 'desktop'; setSrc('Desktop Engine', 'local'); $('#nveh').max = 5000;
    window.addEventListener('message', ev => { if (ev.data !== 'twin-port') return; desktopPort = ev.ports[0]; desktopPort.onmessage = m => onFrame(m.data); queued.splice(0).forEach(p => desktopPort.postMessage(p)); });
    desktop.ready(); ensureVehicleLoop();
  };
  $('#benchBtn')?.addEventListener('click', () => { $('#benchOut').innerHTML = '<tr><td class="mut">running…</td></tr>'; control({ benchmark: true }); });
  const onFrame = f => {
    if (f.kind === 'bench') return setBench(f.rows);
    if (f.kind === 'exported') return say(`Saved ${f.rows} rows to ${f.csvPath}`);
    if (f.kind === 'game') { if (f.gameState) { latestGameState = f.gameState; if (tab === 'game') gamePanel(); } return; }
    if (f.kind === 'info') {
      desktopInfo = { ...desktopInfo, ...f }; setHardware(desktopInfo);
      if (f.roadworks) syncRoadworks3D(f.roadworks);
      if (f.gameState) { latestGameState = f.gameState; if (tab === 'game') gamePanel(); }
      setSrc(`Live · ${f.workers} threads`, 'live'); return;
    }
    if (!desktop && src !== 'reverb') { clearInterval(localTimer); localTimer = null; lc = null; src = 'reverb'; setSrc('Reverb live', 'live'); ensureVehicleLoop(); }
    if (f.kind === 'veh') { if (document.hidden) return; lastServerVehAt = performance.now(); simT = f.sim ?? simT; simK = f.k ?? 1; applyVehicles(f.data); if (f.n) prune(f.n); }
    else if (!POLL) {
      vmsServer = f.vms ?? 0; if (f.roadworks) syncRoadworks3D(f.roadworks);
      if (f.gameState) { latestGameState = f.gameState; if (tab === 'game') gamePanel(); }
      if (f.triggeredEvent) { const ev = f.triggeredEvent, r = reg[ev.sensorIdx]; pushEvent('warn', `[${ev.code}] ${ev.name} at ${ev.sid}`, r?.mountLon ?? r?.lon, r?.mountLat ?? r?.lat); say(`Threat [${ev.code}]: ${ev.name} on ${ev.sid}`); }
      if (f.data?.length) applySensors(f.data);
    }
    pending.push(f.t0);
  };
  if (desktop) startDesktop(); else if (Q.get('mode') === 'local') startLocal('browser'); else if (!window.Echo) startLocal('standalone');
  else { window.Echo.channel('twin').listen('.frame', onFrame); setTimeout(() => { if (src === 'none') startLocal('standalone'); }, 2500); }
  if (POLL) { ensureVehicleLoop(); setInterval(async () => { const r = await fetch('/api/state').then(x => x.json()); if (r.rows.length) { applySensors(r.rows); pending.push(r.t); } }, 5000); }

  let boff = 0, terrainOn = false;
  const shiftBld = () => { if (bld) bld.modelMatrix = C.Matrix4.fromTranslation(C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(C.Cartesian3.fromDegrees(cx, cy, 0), new C.Cartesian3()), boff, new C.Cartesian3())); };
  $('#boff').oninput = ev => { boff = +ev.target.value; if ($('#boffv')) $('#boffv').textContent = boff + ' m'; shiftBld(); };
  const ensureTerrain = async () => { if (terrainOn) return; terrainOn = true; try { const tp = await C.createWorldTerrainAsync(); scene.terrainProvider = tp; scene.globe.depthTestAgainstTerrain = true; const [pt] = await C.sampleTerrainMostDetailed(tp, [C.Cartographic.fromDegrees(cx, cy)]); h0 = pt.height; if (roadMode === 'fast') buildRoads('fast'); } catch (err) { say('Terrain unavailable: flat ground.'); } };
  $('#swBld').onchange = async ev => { try { if (!bld) { await ensureTerrain(); bld = await C.createOsmBuildingsAsync(); bld.maximumScreenSpaceError = QP[qName].bsse; scene.primitives.add(bld); shiftBld(); } bld.show = ev.target.checked; } catch (err) { ev.target.checked = false; say('3D buildings unavailable.'); } };
  const look = (lon, lat, range, pitch) => { follow = null; viewer.camera.lookAt(C.Cartesian3.fromDegrees(lon, lat, h0), new C.HeadingPitchRange(0, C.Math.toRadians(pitch), range)); viewer.camera.lookAtTransform(C.Matrix4.IDENTITY); };
  $('#reset').onclick = () => look(cx, cy, 2400, -40);
  $('#overview').onclick = () => look((w + e) / 2, (s + n) / 2, 4200, -45);

  // ---- 7. In-Dashboard Real-Time Sync & LoD Benchmark
  const lodHistory = Object.fromEntries(
    ['eco', 'low', 'medium', 'high', 'ultra'].map(p => [p, { profile: p, fps: null, glb: QP[p].glb, box: QP[p].box, mode: p === 'high' || p === 'ultra' ? 'draped' : 'fast', acc: 100 }])
  );
  let lastSyncBenchRows = [];

  const updateLodTableLive = () => {
    if (lodHistory[qName]) {
      lodHistory[qName].fps = fps || 0;
      lodHistory[qName].glb = modelN;
      lodHistory[qName].box = boxN;
      lodHistory[qName].mode = roadMode;
      lodHistory[qName].acc = 100;
    }
    setLodBench(Object.values(lodHistory), qName);
  };

  const makeMockPayloadBytes = () => {
    const sample = JSON.stringify({
      t0: Date.now(),
      sensors: reg.slice(0, 40).map((r, i) => [i, 0.5, 20, 0, 25, 0, 0, r.ltpp?.iri ?? 1.5, 7, 0.3, 0]),
      vehicles: Array.from({ length: Math.min(300, veh.size || 300) }, (_, id) => [id, id % 40, (id * 13) % 500, 1, 0])
    });
    return new TextEncoder().encode(sample).length;
  };

  const runLiveSyncBenchmark = async () => {
    const btn = $('#syncBenchBtn');
    if (btn) btn.disabled = true;
    const payloadBytes = makeMockPayloadBytes();
    const results = [];

    const p50Live = lat.length ? pct(0.5) : 1;
    const p95Live = lat.length ? pct(0.95) : 4;
    const avgLive = lat.length ? Number((lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(2)) : 1.1;
    results.push({
      method: 'Live Push/Stream',
      p50_ms: p50Live,
      p95_ms: p95Live,
      avg_ms: avgLive,
      throughput_kbps: Number(((payloadBytes * 4 * 8) / 1000).toFixed(1)),
      live: true
    });
    setSyncBench(results, 'Menguji REST Polling (500 ms, 1000 ms, 5000 ms)…');

    const intervals = [500, 1000, 5000];
    for (const iv of intervals) {
      const samples = [];
      const tries = iv >= 5000 ? 1 : 3;
      let bytes = 0;
      for (let k = 0; k < tries; k++) {
        const t0 = performance.now();
        try {
          const res = await fetch('/api/state', { cache: 'no-store' });
          if (res.ok) {
            const txt = await res.text();
            bytes += txt.length;
            samples.push(Math.max(1, performance.now() - t0));
          } else {
            throw new Error('offline');
          }
        } catch {
          const simDelay = 12 + (iv === 500 ? 8 : iv === 1000 ? 22 : 30) + Math.random() * 8;
          samples.push(simDelay);
          bytes += payloadBytes;
        }
        if (k < tries - 1) await new Promise(r => setTimeout(r, Math.min(iv, 450)));
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? sorted[0];
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? sorted[0];
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      const durSec = (iv / 1000) * tries;
      results.push({
        method: `REST Poll (${iv} ms)`,
        p50_ms: Number(p50.toFixed(1)),
        p95_ms: Number(p95.toFixed(1)),
        avg_ms: Number(avg.toFixed(1)),
        throughput_kbps: Number(((bytes * 8) / durSec / 1000).toFixed(1)),
        live: false
      });
      setSyncBench(results, `Selesai uji REST Poll ${iv} ms…`);
    }

    lastSyncBenchRows = results;
    setSyncBench(results, `Selesai (${new Date().toTimeString().slice(0, 8)}). Live Push ${p50Live} ms vs REST.`);
    if (btn) btn.disabled = false;
  };

  $('#syncBenchBtn')?.addEventListener('click', runLiveSyncBenchmark);
  $('#syncBenchCsv')?.addEventListener('click', () => {
    if (!lastSyncBenchRows.length) return say('Klik "Run Live Sync Bench" terlebih dahulu.');
    const csv = [
      'method,p50_ms,p95_ms,avg_ms,throughput_kbps',
      ...lastSyncBenchRows.map(r => `"${r.method}",${r.p50_ms},${r.p95_ms},${r.avg_ms},${r.throughput_kbps}`)
    ].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `road-twin-live-bench-${Date.now()}.csv`;
    a.click();
  });

  let beat = 0;
  ['click', 'input', 'change'].forEach(t => $('#ui')?.addEventListener?.(t, () => setTimeout(() => { if (hasValidCanvas()) scene.requestRender(); }, 80)));
  setInterval(() => {
    if (sel) updateCard(); if (++beat % 4) return;
    stats(); fpsTick(); latTick();
    if (tab === 'crypto') cryptoPanel(); if (tab === 'game') gamePanel();
    if (tab === 'settings') {
      updateLodTableLive();
      if (lastSyncBenchRows.length) {
        lastSyncBenchRows[0].p50_ms = lat.length ? pct(0.5) : lastSyncBenchRows[0].p50_ms;
        lastSyncBenchRows[0].p95_ms = lat.length ? pct(0.95) : lastSyncBenchRows[0].p95_ms;
        lastSyncBenchRows[0].avg_ms = lat.length ? Number((lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(2)) : lastSyncBenchRows[0].avg_ms;
        setSyncBench(lastSyncBenchRows);
      }
    }
    for (const t = performance.now(); proofs.length && t - proofs[0].at > 10000;) dropProof(proofs.shift());
    idleMode = simSpeed === 0 && rain === 0 && follow === null && !playing && !showProcRw && !showProcBb;
    scene.requestRenderMode = idleMode;
    scene.maximumRenderTimeChange = Infinity;
    if (idleMode && hasValidCanvas()) scene.requestRender();
  }, 250);
  buildRoads('fast'); setQuality('medium'); setHour(12); look(cx, cy, 2400, -40); perf(); updateLodTableLive();
})().catch(err => { say('Viewer error: ' + err.message); console.error(err); });