// Road Twin desktop: Electron main process. It only manages windows and wires three things together:
//   renderer (Cesium + UI)  <-- MessagePort -->  simulation process (traffic + sensors)  --> crypto thread pool
// The simulation talks to the page directly through the port, so frames never pass through this process.
import { app, BrowserWindow, protocol, net, utilityProcess, MessageChannelMain, ipcMain } from 'electron';
import path from 'node:path'; import os from 'node:os'; import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Web3 from 'web3';
import { registerTileProxy } from './tiles.mjs';
import { bufferedGasLimit, resolveRoadAssetEntries } from './shared/ganache-export.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const unpacked = p => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);   // scripts and the page are unpacked from the asar in installed builds
const appDir = unpacked(here), root = app.isPackaged ? process.resourcesPath : here;       // data, models and keys live next to the app
const rendererDir = path.join(appDir, 'renderer'), SMOKE = process.argv.includes('--smoke');
const blockchainWeb3 = new Web3(new Web3.providers.HttpProvider('http://127.0.0.1:7545', { timeout: 5000 }));
let blockchainAnchorQueue = Promise.resolve();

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
async function anchorDatasetHashes(entries) {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 100) {
    throw new Error('Expected between 1 and 100 segment hashes');
  }
  const assetIds = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry.asset_id !== 'string' || !/^S-\d{4,}$/.test(entry.asset_id)) {
      throw new Error('Invalid segment asset ID in dataset manifest');
    }
    if (!/^0x[0-9a-f]{64}$/i.test(entry.sha256)) {
      throw new Error(`Invalid SHA-256 for ${entry.asset_id}`);
    }
    if (!Number.isSafeInteger(entry.row_count) || entry.row_count < 1) {
      throw new Error(`Invalid row count for ${entry.asset_id}`);
    }
    if (assetIds.has(entry.asset_id)) {
      throw new Error(`Duplicate segment asset ID: ${entry.asset_id}`);
    }
    assetIds.add(entry.asset_id);
  }

  const [networkId, chainId] = await Promise.all([
    blockchainWeb3.eth.net.getId(),
    blockchainWeb3.eth.getChainId()
  ]);
  if (String(networkId) !== '5777' || Number(chainId) !== 1337) {
    throw new Error(`Unexpected Ganache network (network ID ${networkId}, chain ID ${chainId})`);
  }

  const artifactDir = path.join(here, 'build', 'contracts');
  const readArtifact = name => JSON.parse(fs.readFileSync(path.join(artifactDir, `${name}.json`), 'utf8'));
  const assetArtifact = readArtifact('RoadAssetToken');
  const registryArtifact = readArtifact('DatasetIntegrityRegistry');
  const assetAddress = assetArtifact.networks?.[String(networkId)]?.address;
  const registryAddress = registryArtifact.networks?.[String(networkId)]?.address;
  if (!assetAddress || !registryAddress) {
    throw new Error('Contract deployments for Ganache were not found; run npm run contract:deploy');
  }

  const asset = new blockchainWeb3.eth.Contract(assetArtifact.abi, assetAddress);
  const registry = new blockchainWeb3.eth.Contract(registryArtifact.abi, registryAddress);
  const [registryOwner, assetOwner, accounts] = await Promise.all([
    registry.methods.owner().call(),
    asset.methods.owner().call(),
    blockchainWeb3.eth.getAccounts()
  ]);
  if (!accounts.some(account => account.toLowerCase() === registryOwner.toLowerCase())) {
    throw new Error('The registry owner is not an unlocked Ganache account');
  }
  if (!accounts.some(account => account.toLowerCase() === assetOwner.toLowerCase())) {
    throw new Error('The road asset owner is not an unlocked Ganache account');
  }

  const { resolved, tokenizations } = await resolveRoadAssetEntries(asset, registry, entries, assetOwner);

  const batchMethod = registry.methods.recordDatasetHashes(
    resolved.map(entry => entry.token_id),
    resolved.map(entry => entry.sha256)
  );
  const [gasEstimate, latestBlock] = await Promise.all([
    batchMethod.estimateGas({ from: registryOwner }),
    blockchainWeb3.eth.getBlock('latest')
  ]);
  const gas = bufferedGasLimit(gasEstimate, latestBlock.gasLimit);
  const receipt = await batchMethod.send({ from: registryOwner, gas });

  return {
    transaction_hash: receipt.transactionHash,
    block_number: Number(receipt.blockNumber),
    tokenizations,
    segments: resolved
  };
}
ipcMain.handle('anchor-dataset-hashes', (_event, entries) => {
  return (async () => {
    const previous = blockchainAnchorQueue;
    let release;
    blockchainAnchorQueue = new Promise(resolve => { release = resolve; });
    await previous;
    try {
      return await anchorDatasetHashes(entries);
    } finally {
      release();
    }
  })();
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