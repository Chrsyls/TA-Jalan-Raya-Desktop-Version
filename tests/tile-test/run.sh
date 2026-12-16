#!/bin/sh
# Checks the map tile proxy against a local stand-in for OpenStreetMap's server (it refuses generic browser/Electron agents, like the real one).
# Needs openssl, and a display (or xvfb-run on a headless machine). Override the Electron binary with ELECTRON=/path/to/electron.
cd "$(dirname "$0")" || exit 1; ROOT=$(cd ../.. && pwd); ELECTRON=${ELECTRON:-$ROOT/node_modules/.bin/electron}
rm -f key.pem cert.pem; [ -f key.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 30 -subj "/CN=tile.openstreetmap.org" -addext "subjectAltName=DNS:tile.openstreetmap.org,DNS:other.example,DNS:basemaps.cartocdn.com" 2>/dev/null
node server.mjs > server.log 2>&1 & SERVER=$!; sleep 1.5
RUN="$ELECTRON $ROOT --smoke --smoke-tiles --no-sandbox --disable-gpu --user-data-dir=$(mktemp -d) --ignore-certificate-errors --host-resolver-rules=\"MAP tile.openstreetmap.org 127.0.0.1:8443, MAP other.example 127.0.0.1:8443, MAP basemaps.cartocdn.com 127.0.0.1:8443\""
if [ -z "$DISPLAY" ] && command -v xvfb-run >/dev/null; then OUT=$(eval xvfb-run -a $RUN 2>&1); else OUT=$(eval $RUN 2>&1); fi
kill $SERVER 2>/dev/null
printf "%s\n" "$OUT" | grep SMOKE_RESULT | sed 's/^SMOKE_RESULT //' | node -e "
const d=JSON.parse(require('fs').readFileSync(0,'utf8')), t=d.tiles, ok=(c,m)=>{console.log((c?'  ok  ':'  FAIL ')+m); if(!c) process.exitCode=1};
if(!t){console.log('no tile result',d.tilesError);process.exit(1)}
const hits=t.serverLog.filter(x=>x.method==='GET'&&x.url.includes('/5/10/10.png'));
ok(t.first.status===200&&t.first.type==='image/png','an identified app gets the tile (a generic browser or Electron agent would get 403)');
ok(hits.length===1&&/RoadTwin/.test(hits[0].ua)&&!/Electron/.test(hits[0].ua)&&hits[0].referer===null,'one request upstream, user agent \"'+hits[0].ua+'\", no referrer');
ok(t.stats.hits>=1,'the repeated tile came from the cache');
ok(t.refused.every(s=>s===403)&&t.blockedHost==='tile.openstreetmap.org','a server that keeps refusing is reported to the page (it then switches map style)');
ok(t.post==='echo:hello','other HTTPS traffic passes straight through');
const carto=u=>t.serverLog.filter(x=>x.host?.startsWith('basemaps.cartocdn.com')&&x.url.startsWith(u));
ok(carto('/rastertiles/voyager/3/1/1.png').length===2&&carto('/rastertiles/voyager/3/1/1.png').every(x=>!x.url.includes('key=')),'without a key the app sends nothing extra to CARTO and never caches those (watermark) tiles: 2 requests for 2 loads');
ok(t.keySaved&&t.keySaved.ok&&t.keySaved.hasCartoKey,'saving a key works through the secure bridge (the page learns only that a key exists)');
ok(carto('/rastertiles/voyager/3/1/2.png').length===1&&carto('/rastertiles/voyager/3/1/2.png')[0].url.includes('key=KEY-abc123-test'),'after saving, CARTO requests carry ?key=... added by the main process, and the second load is served from cache');
ok(t.carto1.len===79&&t.carto2.len===70,'the unkeyed tile is the watermark (79 bytes here) and the keyed tile is the real map (70 bytes)');
ok(t.pageUrlsHadKey===false,'the key never appears in a URL the page requested');
ok(t.settings&&t.settings.includes('KEY-abc123-test')&&t.settingsMode==='600','the key is stored in settings.json, readable only by you');"
