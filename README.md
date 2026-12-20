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

## Dataset hashing and Ganache

The desktop export anchors dataset integrity using two local Ethereum contracts on Ganache:

- `RoadAssetToken` gives each road segment a unique ERC-721 token ID. It identifies the road asset; it does not store the CSV.
- `DatasetIntegrityRegistry` stores each segment's SHA-256 hash under that token ID and an incrementing batch ID. Each export increments the batch ID for every included segment, preserving its previous hash history.

The CSV and `.manifest.json` are downloaded locally; neither file is uploaded to the blockchain. The manifest is a local verification index containing segment hashes, token and batch IDs, and transaction/block receipts. Verification recomputes the hashes from the CSV and checks the relevant manifest values, transaction receipts/events, and stored hashes on-chain. The complete JSON manifest (including informational metadata such as `created_at`) is not itself stored or hashed on-chain.

### Start Ganache and deploy the contracts

1. Start a Ganache workspace and configure its JSON-RPC endpoint as `127.0.0.1:7545`, network ID `5777`, and chain ID `1337`. These values must match the project configuration.
2. From the project folder, compile and deploy:

   ```bash
   npm run contract:compile
   npm run contract:deploy
   ```

   On a fresh Ganache workspace, deployment creates the road-asset and integrity-registry contracts and tokenizes the road segments referenced by sensors. Keep the same Ganache workspace running; resetting it clears its chain data and requires redeployment.

### Export and verify

1. With Ganache running and the contracts deployed, start the **desktop** app with `npm start`.
2. In the dataset collection panel, click **Export CSV + Manifest**. The app tokenizes any missing road assets, records the segment hashes in Ganache, and then downloads the matching CSV and `.manifest.json`. The tokenization transactions and hash-recording transaction advance the Ganache chain.
3. Keep the two downloaded files together. In PowerShell, set the paths to the actual downloaded filenames and run the verifier:

   ```powershell
   $downloadFolder = Join-Path $env:USERPROFILE 'Downloads'
   $csv = 'ltpp-dataset-80rows-<timestamp>.csv' # replace with the exact downloaded filename
   $env:ROADTWIN_DATASET_FILE = Join-Path $downloadFolder $csv
   $env:ROADTWIN_MANIFEST_FILE = Join-Path $downloadFolder ($csv -replace '\.csv$', '.manifest.json')
   npm.cmd run contract:verify-manifest
   ```

   Change `$downloadFolder` if the files were saved elsewhere. The verifier needs both real files and access to the same running Ganache workspace used for export; a placeholder path or an old, unanchored manifest will fail verification. A successful result reports `"matches": true`.

Web/local mode can generate a local manifest, but it does not submit hashes to Ganache; use the desktop app for blockchain-anchored exports.

## Layout
`main.mjs` Electron main · `tiles.mjs` map tile proxy and cache · `preload.cjs` sandboxed bridge · `sim/` engine, thread pool, worker · `shared/` viewer code (same files as the web build) ·
`renderer/` page and bundle · `data/` roads and sensor registry · `private/keys.json` sensor keys (never served to the page) · `models/` your GLB vehicles.
