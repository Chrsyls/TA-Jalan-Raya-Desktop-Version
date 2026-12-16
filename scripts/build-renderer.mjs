// Bundles the viewer (shared/twin.js and its modules) into renderer/app.js. Laravel Echo is replaced by an empty stub: there is no Reverb here.
import esbuild from 'esbuild'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const stubEcho = { name: 'stub-echo', setup(b) { b.onResolve({ filter: /^\.\/echo$/ }, () => ({ path: path.join(root, 'renderer', 'echo-stub.js') })); } };
await esbuild.build({ entryPoints: [path.join(root, 'shared', 'twin.js')], bundle: true, minify: true, format: 'iife', target: 'chrome120', outfile: path.join(root, 'renderer', 'app.js'),
  define: { 'import.meta.env.VITE_CESIUM_ION_TOKEN': 'undefined' }, plugins: [stubEcho], logLevel: 'info' });
