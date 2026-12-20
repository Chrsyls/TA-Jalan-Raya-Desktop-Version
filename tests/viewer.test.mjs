// Viewer logic test with a stubbed Cesium (jsdom). Covers the desktop path (binary frames, controls through the port, hardware panel, benchmark)
// and checks that the web path still works. Rendering itself needs a real GPU and is not covered here.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict'; import { JSDOM } from 'jsdom';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), mode = process.argv[2] ?? 'desktop', hasKey = mode === 'desktop-key', isDesktop = mode.startsWith('desktop'), wait = ms => new Promise(r => setTimeout(r, ms));
const { Net, decodeSegments } = await import(root + '/shared/net.js'), { LocalSim } = await import(root + '/shared/localsim.js');
const net = new Net(decodeSegments(JSON.parse(fs.readFileSync(root + '/data/segments.min.json')))), reg = JSON.parse(fs.readFileSync(root + '/data/sensors.json'));
const dom = new JSDOM('<!doctype html><body><div id="cesium"></div>', { pretendToBeVisual: true, url: 'http://x/' + (mode === 'web' ? '?mode=local' : '') });
let viewer, msgHandler = null, readyCalled = false, handler = null; const G = () => new Proxy(function () {}, { get: (t, k) => k === 'then' ? undefined : G(), apply: () => G(), construct: () => G(), set: () => true });
class M4 extends Array { constructor() { super(16); this.fill(0); } static clone(m, r) { r = r ?? new M4(); for (let i = 0; i < 16; i++) r[i] = m[i] ?? 0; return r; } static multiplyByUniformScale(m, s, r) { return r; } static equals() { return false; } static multiplyByPointAsVector(m, v, r) { return r; } static fromTranslation() { return new M4(); } } M4.IDENTITY = new M4();
class Cart { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } static fromDegrees(lo, la, h, e, r) { const o = r || new Cart(); o.x = lo; o.y = la; o.z = h; return o; } static fromDegreesArray(a) { return a; } static fromDegreesArrayHeights(a) { return a; } static distanceSquared() { return 0; } static normalize(v) { return v; } }
const attr = { set color(v) {} };
const Cesium = new Proxy({}, { get: (t, k) => ({
  Viewer: class { constructor(id, o) { viewer = this; this.clock = {}; this.layers = [o.baseLayer]; this.imageryLayers = { get: i => viewer.layers[i] ?? {}, addImageryProvider: (p, i) => { const l = { p }; viewer.layers.splice(i ?? viewer.layers.length, 0, l); return l; }, remove: l => viewer.layers.splice(viewer.layers.indexOf(l), 1) }; this.entities = { add: o => o }; this.camera = { positionCartographic: { height: 1600 }, positionWC: {}, lookAt() {}, lookAtTransform() {}, flyToBoundingSphere() {} };
    this.scene = { requestRender() {}, skyBox: { show: 1 }, sun: { show: 1 }, moon: { show: 1 }, skyAtmosphere: { show: 1 }, fog: {}, globe: {}, postProcessStages: { fxaa: {} }, canvas: {}, pick: () => undefined, cartesianToCanvasCoordinates: p => ({ x: p.x * 1000, y: p.y * 1000 }),
      groundPrimitives: { add: () => ({ ready: true, getGeometryInstanceAttributes: () => attr }), remove() {} }, primitives: { add: x => x, remove() {} }, preRender: { addEventListener: f => (viewer.pre ??= []).push(f) }, postRender: { addEventListener() {} } }; } },
  ImageryLayer: class { constructor(p) { this.p = p; } }, UrlTemplateImageryProvider: class { constructor(o) { this.o = o; } },
  Primitive: class { constructor() { this.ready = true; } getGeometryInstanceAttributes() { return attr; } }, Model: { fromGltfAsync: async o => ({ url: o.url, ready: true, show: false, modelMatrix: M4.clone(o.modelMatrix) }) },
  PointPrimitiveCollection: class { show = true; add(o) { return { ...o }; } remove() {} }, PolylineCollection: class { add(o) { return { ...o }; } remove() {} },
  ScreenSpaceEventHandler: class { setInputAction(f) { handler = f; } }, Matrix4: M4, Cartesian3: Cart, Cartesian2: class {}, Transforms: { headingPitchRollToFixedFrame: (o, h, e, f, r) => r ?? new M4(), eastNorthUpToFixedFrame: () => ({}) },
  createWorldTerrainAsync: async () => ({}), sampleTerrainMostDetailed: async () => [{ height: 0 }] })[k] ?? G() });
const sent = [], port = { onmessage: null, postMessage: m => sent.push(m) };
Object.assign(globalThis, { Cesium, document: dom.window.document, location: dom.window.location, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800, addEventListener() {}, requestAnimationFrame: f => setTimeout(f, 16), CustomEvent: dom.window.CustomEvent,
  fetch: async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(u.includes('segments') ? root + '/data/segments.min.json' : root + '/data/sensors.json')) }) });
let blockedCb = null; globalThis.window = mode === 'web' ? { crypto: globalThis.crypto } : { twinDesktop: { config: { hasCartoKey: hasKey, settingsPath: '/home/me/settings.json' }, setCartoKey: async k => ({ ok: true, hasCartoKey: !!k }), ready: () => { readyCalled = true; }, onTilesBlocked: cb => { blockedCb = cb; }, sysInfo: async () => ({ cores: 16, cpuModel: 'Test CPU 16-core', memGB: 32, platform: 'test os', gpu: 'Test GPU', ionToken: '' }) }, addEventListener: (t, f) => { if (t === 'message') msgHandler = f; } };
const src = fs.readFileSync(root + '/shared/twin.js', 'utf8').replace("import './echo';", '').replace('import.meta.env.VITE_CESIUM_ION_TOKEN', 'undefined').replace(/'\.\/(localsim|net|ui|cryptospatial|dataset-manifest)'/g, (m, n) => `'${root}/shared/${n}.js'`);
fs.writeFileSync(root + '/tests/.twin.tmp.mjs', src); await import(root + '/tests/.twin.tmp.mjs');
const doc = dom.window.document, $ = s => doc.querySelector(s), T = s => $(s)?.textContent, tick = () => viewer.pre.forEach(f => f()), fire = (s, t, p = {}) => { const e = $(s); Object.assign(e, p); e.dispatchEvent(new dom.window.Event(t)); };
const ok = (c, m) => { assert.ok(c, m); console.log('  ok  ' + m); };
await wait(400);
if (isDesktop) {
  const url = () => viewer.layers[0].p.o.url;
  if (!hasKey) {
    ok(url().includes('openstreetmap') && !$('#cartoBox').hidden && T('#cartoState') === 'No key', 'without a CARTO key the desktop app starts on OpenStreetMap and shows the key box');
    $('[data-base="voyager"]').click(); ok(url().includes('openstreetmap') && /API key/.test(T('#toast')), 'a CARTO style is refused without a key, with a hint (instead of showing "API key required" tiles)');
    fire('#cartoKey', 'input', { value: 'abcdef123456' }); $('#cartoSave').click(); await wait(100);
    ok(T('#cartoState') === 'Key saved' && url().startsWith('https://basemaps.cartocdn.com/rastertiles/voyager/') && !url().includes('key='), 'saving a key switches to CARTO Light; the page URL carries no key (the main process adds it)');
    ok($('#cartoKey').value === '', 'the key field is cleared after saving');
    $('[data-base="dark"]').click(); ok(viewer.layers.length === 1 && url().includes('dark_all'), 'map style switches in place (one base layer, dark style)');
    blockedCb('basemaps.cartocdn.com'); await wait(50); ok(url().includes('openstreetmap') && /CARTO refused/.test(T('#toast')), 'if CARTO refuses the key, the map falls back to OpenStreetMap and says why');
  } else {
    ok(url().startsWith('https://basemaps.cartocdn.com/rastertiles/voyager/') && T('#cartoState') === 'Key saved', 'with a key saved the desktop app starts on CARTO Light');
    $('[data-base="osm"]').click(); blockedCb('tile.openstreetmap.org'); await wait(50); ok(url().includes('cartocdn') && /refusing this app/.test(T('#toast')), 'if OpenStreetMap refuses the app, the map switches to CARTO');
    console.log('DESKTOP-KEY VIEWER TESTS PASSED'); fs.rmSync(root + '/tests/.twin.tmp.mjs'); process.exit(0);
  }
  ok(readyCalled, 'page announces it is listening (the main process then sends the port)');
  ok(!$('#hw').hidden && T('#hwCores') === '16' && T('#hwInfo').includes('Test GPU'), 'hardware panel shows cores, CPU, RAM and GPU');
  ok(!$('[data-q="ultra"]').hidden && +$('#nveh').max === 5000, 'Ultra preset unlocked and the vehicle slider goes to 5000');
  $('[data-spd="2"]').click(); fire('#nveh', 'input', { value: 800 });   // controls sent before the port exists are queued
  msgHandler({ data: 'twin-port', ports: [port] }); await wait(400);
  ok(sent.some(m => m.speed === 2) && sent.some(m => m.n === 800), 'controls given before the port arrived are delivered once it does');
  port.onmessage({ data: { kind: 'info', workers: 6, cores: 16, sensors: reg.length } }); ok(T('#srcChip') === 'Desktop engine · 6 crypto threads' && $('#srcChip').className.includes('live'), 'source chip shows the engine and its crypto threads');
  const sim = new LocalSim(net, 300); for (let i = 0; i < 40; i++) sim.step(.25);
  const a = new Int32Array(sim.veh.length * 5); sim.veh.forEach((v, i) => a.set([v.id, v.seg, Math.round(v.s * 10), v.dir, v.st], i * 5));
  port.onmessage({ data: { kind: 'veh', data: a, t0: Date.now(), n: 300, sim: 10, k: 1 } }); await wait(60); sim.step(.25); sim.veh.forEach((v, i) => a.set([v.id, v.seg, Math.round(v.s * 10), v.dir, v.st], i * 5));
  port.onmessage({ data: { kind: 'veh', data: a, t0: Date.now(), n: 300, sim: 10.25, k: 1 } }); await wait(1400); tick();
  ok(T('#kV') === '300' && /moving/.test(T('#kVsub')), 'binary Int32Array vehicle frames are decoded (300 vehicles in the footer)');
  port.onmessage({ data: { kind: 'sen', data: [[0, 1.8, 0, 4, 20, 54, 2, 112.78, -7.28], [1, 1.8, 0, 0, 20, 3, 6, 112.79, -7.29], [2, .4, 3, 0, 20, 4, 0]], t0: Date.now(), vms: .09 } });
  $('#rail [data-tab="crypto"]').click(); await wait(1200);
  ok(T('#crP2') === '1 of 1 caught' && T('#crP6') === '1 of 1 passed' && T('#cVms') === '0.09 ms', 'sensor rows from the engine drive the cryptospatial panel (verify time from the crypto threads)');
  sent.length = 0; $('#catk [data-atk="P3"]').click(); fire('#thr', 'input', { value: 40 }); fire('#rain', 'input', { value: 60 }); $('[data-spd="4"]').click(); fire('#nveh', 'input', { value: 1200 }); $('#benchBtn').click(); await wait(700);
  ok(sent.some(m => m.attack === 'P3' && m.sensor === 0) && sent.some(m => m.thr === 40) && sent.some(m => m.rain === .6) && sent.some(m => m.speed === 4) && sent.some(m => m.n === 1200) && sent.some(m => m.benchmark), 'attack, threshold, rain, speed, vehicle count and benchmark go to the engine through the port');
  port.onmessage({ data: { kind: 'bench', rows: [{ threads: 1, perSec: 8000 }, { threads: 2, perSec: 15800 }, { threads: 4, perSec: 30500 }] } });
  ok(T('#benchOut').includes('3.81×') && T('#benchOut').includes('30,500'), 'benchmark table shows messages per second and the speed-up per thread count');
  $('[data-q="ultra"]').click(); ok(viewer.targetFrameRate === undefined && viewer.resolutionScale === 1 && T('#perf').includes('none'), 'Ultra lifts the frame-rate cap');
  tick(); ok(!/Viewer error/.test(T('#toast') ?? ''), 'no viewer error was reported');
} else {
  await wait(3800); $('#rail [data-tab="crypto"]').click(); await wait(1200);
  ok(viewer.layers[0].p.o.url.includes('openstreetmap'), 'web build keeps OpenStreetMap as its default map (browsers send a valid referrer)');
  ok(T('#kV') === '300' && T('#srcChip').includes('Local simulation'), 'web path still works: local simulation with 300 vehicles');
  $('#catk [data-atk="P1"]').click(); await wait(2500); ok(T('#crP1') === '1 of 1 caught', 'web path still works: in-browser signing and verification catch a forged message');
}
console.log(mode.toUpperCase() + ' VIEWER TESTS PASSED'); fs.rmSync(root + '/tests/.twin.tmp.mjs'); process.exit(0);
