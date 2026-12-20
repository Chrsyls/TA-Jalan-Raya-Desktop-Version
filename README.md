# Road Twin (desktop)

The digital twin of the ITS road network as an installable desktop app (Electron). No browser, no Laravel, no Reverb, no Vite:
one program that runs the traffic simulation and the sensor verification on its own threads and draws the result with Cesium.

## Run it
```bash
npm install          # Electron, Cesium, esbuild (about 400 MB, once)
npm run setup        # copies Cesium next to the page and builds renderer/app.js
npm start            # or: npm run start:uncapped  (no 60 fps limit, no vsync)
npm run dist         # installers: AppImage + deb (Linux), nsis (Windows), dmg (macOS), written to dist/
```
Linux: if Electron complains about `chrome-sandbox`, run `sudo chown root dist/chrome-sandbox && sudo chmod 4755 dist/chrome-sandbox` inside `node_modules/electron/`, or start with `npx electron . --no-sandbox`.
Map tiles, satellite imagery and Cesium ion (terrain, 3D buildings) still need internet. `CESIUM_ION_TOKEN=... npm start` sets your ion token.

## Map and your CARTO key
CARTO's raster maps (Light and Dark styles) need a free API key since 25 Sept 2026; without one the tiles say "API KEY REQUIRED". Get one at https://carto.com/basemaps/apikey.
**Put it in the app:** Layers tab > Map style > "CARTO API key" > paste > Save. That is all: the map switches to CARTO Light.
Where it goes: the app saves it in `settings.json` in its user-data folder (the app shows the exact path under the key box; file mode 600), and the main process adds `?key=...` to CARTO tile requests. The page never sees the key.
Other ways: start with `CARTO_KEY=your_key npm start`, or edit `settings.json` yourself: `{ "cartoKey": "your_key", "contact": "you@example.com" }`.
In CARTO's dashboard, leave the key without website restrictions (a desktop app sends no web referrer, so a website-restricted key would be refused).
Without a key the app uses OpenStreetMap. It identifies itself (`RoadTwin/1.0.0 (ITS digital twin thesis project; your contact)`), because OpenStreetMap blocks generic browser and Electron agents; add your email as `contact` above.
Tiles are cached on disk for 14 days (visited areas work offline), which also keeps you well inside CARTO's free allowance. Tiles served without a key are never cached.
If a server keeps refusing the app, the map switches to the other provider by itself and tells you why. Keep the "© OpenStreetMap contributors © CARTO" credit visible: CARTO's terms require it.

## How the machine is used
```
 Electron main  ── only windows and wiring
 Renderer       ── Cesium + UI (GPU rasterisation, no background throttling, optional uncapped fps)
      ▲ MessagePort (binary frames, 4 per second; controls go back the same way)
 Simulation process ── traffic (signals, queues, parking, bus stops), sensors, sensor-radius grid
      └── crypto threads (N = CPU threads - 2, up to 16) ── sign + verify every sensor message (Ed25519), forgeries P1-P6
```
- Vehicle frames are `Int32Array` (5 numbers per vehicle), not JSON.
- System tab: threads in use, GPU, and **Run multi-core benchmark** (sign + verify messages per second for 1, 2, 4 ... threads).
- Ultra preset: lifts the frame cap, draws up to 250 models and 1200 boxes. The vehicle slider goes to 5000.
- `ROADTWIN_WORKERS=4 npm start` sets the number of crypto threads yourself.

## Tests
```bash
npm test               # engine alone: frames, signed sensors, all six attacks, controls, thread pool
npm run test:viewer    # viewer logic with a stubbed Cesium (desktop with and without a CARTO key, and the web build)
npm run test:tiles     # tile proxy and CARTO key handling in the real app, against local stand-ins for OSM and CARTO (needs openssl)
npm run smoke          # launches the real app without a GPU and checks the whole pipeline (needs a display, e.g. xvfb-run)
```

## Dataset export
In the desktop app's dataset collection panel, click **Export CSV + Manifest** to tokenize any missing road assets and record each segment's SHA-256 hash in Ganache, then download the matching CSV and `.manifest.json`.
The manifest includes the transaction/block details, asset token IDs, batch IDs, and row counts needed by `npm run contract:verify-manifest`. Keep the CSV and manifest together.
Ganache must be running on `127.0.0.1:7545` with the project contracts deployed first. Web/local mode can create a manifest but does not anchor hashes on-chain.

## Layout
`main.mjs` Electron main · `tiles.mjs` map tile proxy and cache · `preload.cjs` sandboxed bridge · `sim/` engine, thread pool, worker · `shared/` viewer code (same files as the web build) ·
`renderer/` page and bundle · `data/` roads and sensor registry · `private/keys.json` sensor keys (never served to the page) · `models/` your GLB vehicles.
