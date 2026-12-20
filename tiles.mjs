// Map tile proxy for the main process. Every tile request from the page goes through here, which
//  1. identifies the app (OpenStreetMap blocks clients that look like a generic browser or Electron),
//  2. caches tiles on disk (the OSM usage policy expects clients to cache; it also makes visited areas load instantly and work offline),
//  3. tells the page when a server keeps refusing us, so it can switch to another map style.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';

const TILE_HOSTS = /^(tile\.openstreetmap\.org|[abcd]\.basemaps\.cartocdn\.com|basemaps\.cartocdn\.com|server\.arcgisonline\.com|services\.arcgisonline\.com)$/;
const MAX_AGE = 14 * 86400e3, CORS = { 'access-control-allow-origin': '*' };

export function registerTileProxy({ protocol, net, cacheDir, userAgent, onBlocked, getCartoKey }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  // v2: tiles cached by an older version may be CARTO "API KEY REQUIRED" tiles (CARTO stopped serving raster tiles without a key), so start clean once.
  const verFile = path.join(cacheDir, 'cache-version'); let ver = ''; try { ver = fs.readFileSync(verFile, 'utf8'); } catch (e) { /* first run */ }
  if (ver !== '2') { for (const f of fs.readdirSync(cacheDir)) { try { fs.rmSync(path.join(cacheDir, f)); } catch (e) { /* ignore */ } } fs.writeFileSync(verFile, '2'); }
  for (const f of fs.readdirSync(cacheDir)) { try { const p = path.join(cacheDir, f); if (Date.now() - fs.statSync(p).mtimeMs > 3 * MAX_AGE) fs.rmSync(p); } catch (e) { /* already gone */ } }   // forget very old tiles
  let refused = 0, notified = false; const mem = new Map(), inflight = new Map();   // mem: the last tiles in memory (disk writes are asynchronous); inflight: one download per tile at a time
  const stats = { hits: 0, misses: 0, refused: 0 };
  protocol.handle('https', async req => {
    const u = new URL(req.url);
    if (!TILE_HOSTS.test(u.hostname) || req.method !== 'GET') return net.fetch(req, { bypassCustomProtocolHandlers: true });   // everything else (Cesium ion, ...) passes straight through
    const isCarto = /(^|\.)basemaps\.cartocdn\.com$/.test(u.hostname), cartoKey = isCarto ? (getCartoKey?.() ?? '') : '';
    const cacheable = !isCarto || !!cartoKey;   // CARTO tiles served without a key carry a watermark: never cache those
    let upstream = req.url; if (isCarto && cartoKey) { const x = new URL(req.url); x.searchParams.set('key', cartoKey); upstream = x.toString(); }   // the key is added here, in the main process: the page never sees it
    const key = path.join(cacheDir, crypto.createHash('sha1').update(req.url).digest('hex')), meta = key + '.json', hot = cacheable ? mem.get(req.url) : null;
    if (hot && Date.now() - hot.at < MAX_AGE) { stats.hits++; return new Response(hot.buf, { headers: { 'content-type': hot.type, 'cache-control': 'public, max-age=86400', ...CORS } }); }
    if (inflight.has(req.url)) { stats.hits++; return (await inflight.get(req.url)).clone(); }   // the same tile is already being downloaded
    if (cacheable) try {
      const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
      if (Date.now() - m.at < MAX_AGE) { stats.hits++; return new Response(fs.readFileSync(key), { headers: { 'content-type': m.type, 'cache-control': 'public, max-age=86400', ...CORS } }); }
    } catch (e) { /* not cached */ }
    stats.misses++;
    const job = (async () => {
      let res;
      try { res = await net.fetch(upstream, { headers: { 'user-agent': userAgent, accept: 'image/png,image/*;q=0.8' }, bypassCustomProtocolHandlers: true }); }   // no Referer: the app identifies itself through its user agent
      catch (e) { try { return new Response(fs.readFileSync(key), { headers: { 'content-type': JSON.parse(fs.readFileSync(meta, 'utf8')).type, ...CORS } }); } catch (e2) { return new Response('offline', { status: 504 }); } }   // offline: serve a stale tile if there is one
      const type = res.headers.get('content-type') ?? '';
      if (res.ok && type.startsWith('image/')) {
        const buf = Buffer.from(await res.arrayBuffer()); refused = 0;
        if (cacheable && buf.length < 2e6) { mem.set(req.url, { buf, type, at: Date.now() }); if (mem.size > 400) mem.delete(mem.keys().next().value); fs.writeFile(key, buf, () => fs.writeFile(meta, JSON.stringify({ type, at: Date.now() }), () => {})); }
        return new Response(buf, { headers: { 'content-type': type, 'cache-control': 'public, max-age=86400', ...CORS } });
      }
      if (res.status === 401 || res.status === 403 || res.status === 429) { stats.refused++; if (++refused >= 3 && !notified) { notified = true; onBlocked?.(u.hostname, res.status); } }   // OSM answers a blocked client with a 403 and a picture of the policy
      return new Response(await res.arrayBuffer(), { status: res.status, headers: { 'content-type': type, ...CORS } });
    })();
    inflight.set(req.url, job); try { return (await job).clone(); } finally { inflight.delete(req.url); }
  });
  return stats;
}
