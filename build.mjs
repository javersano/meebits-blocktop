// Bundles the game into dist/: one game.js beside index.html and the assets in public/.
//   node build.mjs          minified
//   node build.mjs --dev    readable, with a source map
//   node build.mjs --no-cdn only models shipped in public/models; never asks the MeebCo CDN
//   node build.mjs --no-rooms  no online rooms, for hosts that block connections between players
//   node build.mjs --squad 9382,8506,2785   the three a new visitor starts with (otherwise three at random)
import { build } from 'esbuild';
import fs from 'node:fs';

const dev = process.argv.includes('--dev'), noCdn = process.argv.includes('--no-cdn');
fs.rmSync('dist', { recursive: true, force: true });
// Model files stay out of a build that can reach the CDN: they are MeebCo's to serve, and nothing here re-hosts them.
fs.cpSync('public', 'dist', { recursive: true, filter: (src) => noCdn || !/[\\/]models[\\/].+/.test(src) });
if (!fs.existsSync('dist/models/index.json')) { fs.mkdirSync('dist/models', { recursive: true }); fs.writeFileSync('dist/models/index.json', '[]'); }
await build({
  entryPoints: ['src/main.js'], outfile: 'dist/game.js', bundle: true, format: 'esm', target: ['es2020'],
  minify: !dev, sourcemap: dev, legalComments: 'none', logLevel: 'warning',
});
// Where the page may fetch Meebit models from. --no-cdn builds a page that only uses the copies
// in public/models (for hosts that block other origins, such as a Claude artifact page).
const cdn = noCdn ? '' : 'https://cdn.meebco.com/meebco-site/glb/{token}.glb';
const rooms = !process.argv.includes('--no-rooms');
const at = process.argv.indexOf('--squad'), squad = at > 0 && /^\d{1,5},\d{1,5},\d{1,5}$/.test(process.argv[at + 1] || '') ? process.argv[at + 1] : '';
fs.writeFileSync('dist/index.html', fs.readFileSync('dist/index.html', 'utf8').replace('%CDN%', cdn).replace('%ROOMS%', String(rooms)).replace('%SQUAD%', squad));
const kb = (f) => (fs.statSync(f).size / 1024).toFixed(0);
console.log(`dist/game.js ${kb('dist/game.js')} KB`);
