// Bundles the game into dist/: one game.js beside index.html and the assets in public/.
//   node build.mjs          minified
//   node build.mjs --dev    readable, with a source map
//   node build.mjs --no-cdn only models shipped in public/models; never asks the MeebCo CDN
import { build } from 'esbuild';
import fs from 'node:fs';

const dev = process.argv.includes('--dev');
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('public', 'dist', { recursive: true });
await build({
  entryPoints: ['src/main.js'], outfile: 'dist/game.js', bundle: true, format: 'esm', target: ['es2020'],
  minify: !dev, sourcemap: dev, legalComments: 'none', logLevel: 'warning',
});
// Where the page may fetch Meebit models from. --no-cdn builds a page that only uses the copies
// in public/models (for hosts that block other origins, such as a Claude artifact page).
const cdn = process.argv.includes('--no-cdn') ? '' : 'https://cdn.meebco.com/meebco-site/glb/{token}.glb';
fs.writeFileSync('dist/index.html', fs.readFileSync('dist/index.html', 'utf8').replace('%CDN%', cdn));
const kb = (f) => (fs.statSync(f).size / 1024).toFixed(0);
console.log(`dist/game.js ${kb('dist/game.js')} KB`);
