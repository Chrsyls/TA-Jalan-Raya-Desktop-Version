// Sandboxed preload: the only bridge between the page and the system. It exposes a few functions and hands over the simulation's MessagePort.
const { contextBridge, ipcRenderer } = require('electron');
ipcRenderer.on('twin-port', e => window.postMessage('twin-port', '*', e.ports));   // the port goes straight to the page, so frames are not relayed
contextBridge.exposeInMainWorld('twinDesktop', {
  isDesktop: true,
  config: ipcRenderer.sendSync('get-config'),                // { hasCartoKey, settingsPath }: whether a CARTO key is set, never the key
  setCartoKey: k => ipcRenderer.invoke('set-carto-key', k),
  anchorDatasetHashes: entries => ipcRenderer.invoke('anchor-dataset-hashes', entries),
  ready: () => ipcRenderer.send('renderer-ready'),         // the page is listening: send the port now
  sysInfo: () => ipcRenderer.invoke('sys-info'),
  onTilesBlocked: cb => ipcRenderer.on('tiles-blocked', (e, host) => cb(host)),   // a tile server keeps refusing the app
  tileStats: () => ipcRenderer.invoke('tile-stats'),     // smoke test only
  finish: r => ipcRenderer.send('smoke-done', r),          // only used by the automated smoke test
});
