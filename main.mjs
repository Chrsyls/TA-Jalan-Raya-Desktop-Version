// Road Twin desktop: Electron main process. It only manages windows and wires three things together:
//   renderer (Cesium + UI)  <-- MessagePort -->  simulation process (traffic + sensors)  --> crypto thread pool
// The simulation talks to the page directly through the port, so frames never pass through this process.
import { app, BrowserWindow, protocol, net, utilityProcess, MessageChannelMain, ipcMain } from 'electron';
import path from 'node:path'; import os from 'node:os'; import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerTileProxy } from './tiles.mjs';
import Web3 from 'web3';
import { anchorDatasetEntries } from './shared/ganache-export.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const unpacked = p => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);   // scripts and the page are unpacked from the asar in installed builds
const appDir = unpacked(here), root = app.isPackaged ? process.resourcesPath : here;       // data, models and keys live next to the app
const rendererDir = path.join(appDir, 'renderer'), SMOKE = process.argv.includes('--smoke');

// GPU flags: hindari enable-zero-copy di Linux karena memicu GL_INVALID_FRAMEBUFFER_OPERATION (0x0 framebuffer)
const gpuSwitches = process.platform === 'linux'
  ? ['ignore-gpu-blocklist', 'enable-gpu-rasterization', 'force_high_performance_gpu']
  : ['ignore-gpu-blocklist', 'enable-gpu-rasterization', 'enable-zero-copy', 'force_high_performance_gpu'];
for (const s of gpuSwitches) app.commandLine.appendSwitch(s);
if (process.platform === 'linux' && !SMOKE) {
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'gl');
}
if (process.argv.includes('--uncapped')) { app.commandLine.appendSwitch('disable-frame-rate-limit'); app.commandLine.appendSwitch('disable-gpu-vsync'); }

// Identify the app to tile servers (OpenStreetMap asks for this and blocks generic browser / Electron agents). Put your own contact in
// ROADTWIN_CONTACT or in settings.json in the app's user-data folder: { "contact": "you@example.com" }.
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch (e) { return {}; } };
const contact = process.env.ROADTWIN_CONTACT || readSettings().contact || '';
// CARTO's raster basemaps need a free API key (carto.com/basemaps/apikey). It is kept here, in the main process, and added to CARTO tile requests by the tile proxy.
let cartoKey = (process.env.CARTO_KEY || readSettings().cartoKey || '').trim();
const USER_AGENT = `RoadTwin/${app.getVersion()} (ITS digital twin thesis project${contact ? '; ' + contact : ''})`;
app.userAgentFallback = USER_AGENT;
protocol.registerSchemesAsPrivileged([{ scheme: 'twin', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

let win = null, sim = null;
function startSimulation() {
  sim = utilityProcess.fork(path.join(appDir, 'sim', 'sim-process.cjs'), [], { serviceName: 'road-twin-sim' });
  sim.postMessage({ type: 'init', dataDir: path.join(root, 'data'), keysFile: path.join(root, 'private', 'keys.json'), vehicles: 300, hz: 4 });
  sim.on('message', m => { if (m.type === 'ready') console.log(`[sim] ready: ${m.workers} crypto thread(s) on ${m.cores} cores`); });
  sim.on('exit', code => console.log('[sim] exited', code));
}

function registerProtocol() {   // twin://app/<path>: page, data, models and Cesium all come from local disk; secret keys are never served
  protocol.handle('twin', async req => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/api/sensors') return net.fetch(pathToFileURL(path.join(root, 'data', 'sensors.json')).toString());
    if (p.startsWith('/api/')) return new Response('{}', { headers: { 'content-type': 'application/json' } });
    let base = rendererDir, rel = p === '/' ? '/index.html' : p;
    for (const [pre, dir] of [['/data/', path.join(root, 'data')], ['/models/', path.join(root, 'models')]]) if (rel.startsWith(pre)) { base = dir; rel = rel.slice(pre.length - 1); }
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base)) return new Response('forbidden', { status: 403 });
    try { return await net.fetch(pathToFileURL(file).toString()); } catch (e) { return new Response('not found', { status: 404 }); }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1600, height: 950, minWidth: 900, minHeight: 600, backgroundColor: '#0b1117', show: !SMOKE, title: 'Road Twin',
    webPreferences: { preload: path.join(appDir, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, webgl: true },
  });
  win.removeMenu();
  win.loadURL(SMOKE ? 'twin://app/smoke.html' + (process.argv.includes('--smoke-tiles') ? '?tiles=1' : '') : 'twin://app/index.html');
}

// Every time the page (re)loads and is listening, give it a fresh port to the simulation.
ipcMain.on('renderer-ready', e => {
  const { port1, port2 } = new MessageChannelMain();
  sim.postMessage({ type: 'attach' }, [port2]); e.sender.postMessage('twin-port', null, [port1]);
});
ipcMain.on('get-config', e => { e.returnValue = { hasCartoKey: !!cartoKey, settingsPath: settingsFile }; });   // never the key itself
ipcMain.handle('set-carto-key', (e, key) => {
  key = String(key ?? '').trim();
  if (key && !/^[^\s"'<>]{6,256}$/.test(key)) return { ok: false, error: 'That does not look like a CARTO key (no spaces or quotes, at least 6 characters).' };
  cartoKey = key; fs.mkdirSync(path.dirname(settingsFile), { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), cartoKey: key }, null, 2), { mode: 0o600 });
  return { ok: true, hasCartoKey: !!cartoKey };
});
ipcMain.handle('anchor-dataset', async (_event, entries) => {
  const web3 = new Web3(new Web3.providers.HttpProvider('http://127.0.0.1:7545', { timeout: 10000 }));
  try {
    const networkId = String(await web3.eth.net.getId());
    const chainId = Number(await web3.eth.getChainId());
    if (networkId !== '5777' || chainId !== 1337) {
      throw new Error(`Unexpected Ganache network (network ID ${networkId}, chain ID ${chainId})`);
    }

    const artifactPath = name => path.join(app.getAppPath(), 'build', 'contracts', `${name}.json`);
    const assetArtifact = JSON.parse(fs.readFileSync(artifactPath('RoadAssetToken'), 'utf8'));
    const registryArtifact = JSON.parse(fs.readFileSync(artifactPath('DatasetIntegrityRegistry'), 'utf8'));
    const assetAddress = assetArtifact.networks?.[networkId]?.address;
    const registryAddress = registryArtifact.networks?.[networkId]?.address;
    if (!assetAddress || !registryAddress) {
      throw new Error('Ganache contracts are not deployed; run npm run contract:deploy first');
    }
    const [assetCode, registryCode] = await Promise.all([
      web3.eth.getCode(assetAddress),
      web3.eth.getCode(registryAddress)
    ]);
    if (assetCode === '0x' || registryCode === '0x') {
      throw new Error('Deployed contract code is missing from Ganache; run npm run contract:deploy');
    }

    const asset = new web3.eth.Contract(assetArtifact.abi, assetAddress);
    const registry = new web3.eth.Contract(registryArtifact.abi, registryAddress);
    const result = await anchorDatasetEntries(web3, asset, registry, entries);
    return {
      ...result,
      network_id: networkId,
      chain_id: chainId,
      road_asset_contract: assetAddress,
      dataset_integrity_registry: registryAddress
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Ganache anchoring failed: ${message}`);
  }
});
ipcMain.handle('sys-info', async () => {
  const cpus = os.cpus(); let gpu = null; try { gpu = (await app.getGPUInfo('basic'))?.auxAttributes?.glRenderer ?? null; } catch (e) { /* not available */ }
  return { cores: os.availableParallelism(), cpuModel: cpus[0]?.model?.replace(/\s+/g, ' ') ?? '', memGB: +(os.totalmem() / 2 ** 30).toFixed(1), platform: `${process.platform} ${os.release()}`, gpu, ionToken: process.env.CESIUM_ION_TOKEN || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJub25jZSI6Ijc2bTk2R2IydHI1Q2N6RU0iLCJqdGkiOiI1ZmFlNWNjOS00MmZhLTQ4YzktOTBkYi05MTA0OGQxMGUyOGMiLCJpZCI6NTI0Mjk1LCJpc3MiOiJodHRwczovL2FwaS5jZXNpdW0uY29tIiwiYXVkIjoidW5kZWZpbmVkX2RlZmF1bHQiLCJpYXQiOjE3OTE5NzY2MTV9.bU22EpxT1uQN2Bl6EvLk6dvbUfUAufdd3OzC3xAqbYA' };
});
if (SMOKE) {
  ipcMain.once('smoke-done', (e, r) => { console.log('SMOKE_RESULT ' + JSON.stringify(r)); app.quit(); });
  setTimeout(() => { console.log('SMOKE_TIMEOUT'); app.exit(1); }, 60000);
}

app.whenReady().then(() => {
  const tiles = registerTileProxy({ protocol, net, cacheDir: path.join(app.getPath('userData'), 'tile-cache'), userAgent: USER_AGENT, getCartoKey: () => cartoKey, onBlocked: (host, status) => { console.log(`[tiles] ${host} keeps refusing this app (HTTP ${status})`); win?.webContents.send('tiles-blocked', host); } });
  if (SMOKE) { ipcMain.handle('tile-stats', () => ({ ...tiles, settings: fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, 'utf8') : '', settingsMode: fs.existsSync(settingsFile) ? (fs.statSync(settingsFile).mode & 0o777).toString(8) : '' })); }
  registerProtocol(); startSimulation(); createWindow();
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { try { sim?.kill(); } catch (e) { /* already gone */ } });