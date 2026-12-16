// Electron utility process entry (CommonJS): runs the engine in its own process, away from the UI thread.
let engine = null, initP = null, port = null;
const emit = m => { try { port?.postMessage(m); } catch (e) { /* page closed */ } };
process.parentPort.on('message', async e => {
  const m = e.data;
  if (m.type === 'init') {
    initP = import('./engine.mjs').then(({ createEngine }) => createEngine({ ...m, emit })).then(en => { engine = en; process.parentPort.postMessage({ type: 'ready', workers: en.workers, cores: en.cores }); });
  } else if (m.type === 'attach') {   // a window (re)loaded: give it a fresh port
    const [p] = e.ports; await initP; try { port?.close(); } catch (err) { /* ignore */ }
    port = p; p.on('message', ev => engine.control(ev.data)); p.start(); engine.hello();
  }
});
