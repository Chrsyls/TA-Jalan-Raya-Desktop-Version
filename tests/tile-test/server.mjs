// Stand-in for OpenStreetMap's tile server: refuses generic browser / Electron agents with 403 (like the real one), accepts identified apps.
import https from 'node:https'; import fs from 'node:fs';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), log = [];
https.createServer({ key: fs.readFileSync(new URL('./key.pem', import.meta.url)), cert: fs.readFileSync(new URL('./cert.pem', import.meta.url)) }, (req, res) => {
  const ua = req.headers['user-agent'] ?? '', h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  if (req.url === '/__log') { res.writeHead(200, { 'content-type': 'application/json', ...h }); return res.end(JSON.stringify(log)); }
  log.push({ host: req.headers.host, method: req.method, url: req.url, ua, referer: req.headers.referer ?? null });
  if (req.method === 'POST') { let b = ''; req.on('data', c => b += c); req.on('end', () => { res.writeHead(200, { 'content-type': 'text/plain', ...h }); res.end('echo:' + b); }); return; }
  if (req.headers.host?.startsWith('basemaps.cartocdn.com')) {   // stand-in for CARTO: without ?key= the tile is a watermark (here: a different image), with a key it is the map
    const keyed = new URL(req.url, 'https://x').searchParams.get('key'); res.writeHead(200, { 'content-type': 'image/png', 'x-watermark': keyed ? '0' : '1', ...h }); return res.end(keyed ? PNG : Buffer.concat([PNG, Buffer.from('WATERMARK')]));
  }
  const refused = req.url.includes('/403.png') || /Electron|Mozilla/.test(ua) || !/RoadTwin/.test(ua);   // like the real server: generic agents are blocked
  res.writeHead(refused ? 403 : 200, { 'content-type': 'image/png', ...h }); res.end(PNG);
}).listen(8443, () => console.log('tile test server up'));
