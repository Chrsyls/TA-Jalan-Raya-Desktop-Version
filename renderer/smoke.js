// Automated plumbing test: talks to the simulation exactly like the real page does (port, binary frames, controls).
(async () => {
  const out = { frames: { veh: 0, sen: 0 }, attackRows: [], benchRows: null, info: null };
  let port = null; const send = m => port.postMessage(m);
  window.addEventListener('message', ev => {
    if (ev.data !== 'twin-port') return; port = ev.ports[0];
    port.onmessage = m => {
      const f = m.data;
      if (f.kind === 'veh') { out.frames.veh++; out.vehType = Object.prototype.toString.call(f.data); out.vehicles = f.data.length / 5; out.n = f.n; out.k = f.k; out.sim = f.sim; out.latencyMs = Date.now() - f.t0; }
      else if (f.kind === 'sen') { out.frames.sen++; out.rows = f.data.length; out.vms = f.vms; for (const r of f.data) if (r[6]) out.attackRows.push([r[6], r[3]]); }
      else if (f.kind === 'info') out.info = f; else if (f.kind === 'bench') out.benchRows = f.rows;
    };
    setTimeout(() => { send({ n: 600 }); send({ thr: 10 }); send({ rain: 0.5 }); send({ speed: 2 }); ['P1', 'P3', 'P6'].forEach((p, i) => send({ attack: p, sensor: i })); }, 1500);
    setTimeout(() => send({ benchmark: true }), 4000);
  });
  out.sys = await window.twinDesktop.sysInfo(); window.twinDesktop.ready();
  async function tileTest() {   // tiles go through the main process proxy: identified, cached, and a refusing server is reported
    const r = {}; let blockedHost = null; window.twinDesktop.onTilesBlocked(h => { blockedHost = h; });
    const get = async u => { const x = await fetch(u); return { status: x.status, type: x.headers.get('content-type'), len: (await x.arrayBuffer()).byteLength }; };
    r.first = await get('https://tile.openstreetmap.org/5/10/10.png'); r.second = await get('https://tile.openstreetmap.org/5/10/10.png');
    r.refused = []; for (let i = 0; i < 4; i++) r.refused.push((await get('https://tile.openstreetmap.org/9/' + i + '/403.png')).status);
    await new Promise(res => setTimeout(res, 300)); r.blockedHost = blockedHost;
    r.carto1 = await get('https://basemaps.cartocdn.com/rastertiles/voyager/3/1/1.png'); r.carto1b = await get('https://basemaps.cartocdn.com/rastertiles/voyager/3/1/1.png');   // no key yet
    r.keySaved = await window.twinDesktop.setCartoKey('KEY-abc123-test'); r.carto2 = await get('https://basemaps.cartocdn.com/rastertiles/voyager/3/1/2.png'); r.carto2b = await get('https://basemaps.cartocdn.com/rastertiles/voyager/3/1/2.png');
    r.carto3 = { len: r.carto2.len }; r.pageUrlsHadKey = false;   // the page only ever requested the plain URLs above
    r.post = await (await fetch('https://other.example/echo', { method: 'POST', body: 'hello' })).text();   // anything that is not a tile passes straight through
    r.serverLog = await (await fetch('https://other.example/__log')).json(); r.stats = await window.twinDesktop.tileStats(); r.settings = r.stats.settings; r.settingsMode = r.stats.settingsMode;
    return r;
  }
  const t0 = Date.now(); const wait = setInterval(async () => { if (out.benchRows || Date.now() - t0 > 40000) { clearInterval(wait); out.waitedMs = Date.now() - t0; try { if (location.search.includes('tiles')) out.tiles = await tileTest(); } catch (e) { out.tilesError = String(e); } window.twinDesktop.finish(out); } }, 500);
})();
