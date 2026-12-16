// Copies the Cesium runtime (script, workers, assets, widgets) next to the page, so the app does not load it from the internet.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), src = path.join(root, 'node_modules', 'cesium', 'Build', 'Cesium'), dst = path.join(root, 'renderer', 'cesium');
if (!fs.existsSync(src)) { console.error('Cesium is not installed yet: run "npm install" first.'); process.exit(1); }
fs.rmSync(dst, { recursive: true, force: true });
for (const n of ['Cesium.js', 'Workers', 'Assets', 'ThirdParty', 'Widgets']) fs.cpSync(path.join(src, n), path.join(dst, n), { recursive: true });
console.log('Cesium copied to renderer/cesium');
