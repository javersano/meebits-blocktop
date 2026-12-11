// Bundles the game into dist/: one game.js beside index.html and the assets in public/.
//   node build.mjs           minified; Meebit models come from the MeebCo CDN
//   node build.mjs --dev     readable, with a source map
//   node build.mjs --no-cdn  ships the cast's models from public/models and never asks the CDN
//                            (for hosts that block other origins, such as a Claude artifact page)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { allTokens } from './src/chess/lineup.js';

const dev = process.argv.includes('--dev'), noCdn = process.argv.includes('--no-cdn');
const file = (t) => `${String(t).padStart(5, '0')}.glb`;
fs.rmSync('dist', { recursive: true, force: true });
// Model files stay out of a build that can reach the CDN: they are MeebCo's to serve, and nothing here re-hosts them.
fs.cpSync('public', 'dist', { recursive: true, filter: (src) => !/[\\/]models[\\/].+/.test(src) });
fs.mkdirSync('dist/models', { recursive: true });
// The two typefaces travel with the game (both under the Open Font License), so it looks the same everywhere.
fs.mkdirSync('dist/assets/fonts', { recursive: true });
const found = createRequire(import.meta.url);                 // wherever npm put the packages
const fonts = (pkg, files) => files.map((f) => path.join(path.dirname(found.resolve(`@fontsource/${pkg}/package.json`)), 'files', f));
for (const f of [...fonts('bungee', ['bungee-latin-400-normal.woff2']), ...fonts('barlow-condensed', [500, 600, 700].map((w) => `barlow-condensed-latin-${w}-normal.woff2`))]) {
  fs.copyFileSync(f, `dist/assets/fonts/${path.basename(f)}`);
}
const shipped = noCdn ? allTokens().filter((t) => fs.existsSync(`public/models/${file(t)}`)) : [];
for (const t of shipped) fs.copyFileSync(`public/models/${file(t)}`, `dist/models/${file(t)}`);
fs.writeFileSync('dist/models/index.json', JSON.stringify(shipped));
await build({
  entryPoints: ['src/main.js'], outfile: 'dist/game.js', bundle: true, format: 'esm', target: ['es2020'],
  minify: !dev, sourcemap: dev, legalComments: 'none', logLevel: 'warning',
});
const cdn = noCdn ? '' : 'https://cdn.meebco.com/meebco-site/glb/{token}.glb';
fs.writeFileSync('dist/index.html', fs.readFileSync('dist/index.html', 'utf8').replace('%CDN%', cdn));
console.log(`dist/game.js ${(fs.statSync('dist/game.js').size / 1024).toFixed(0)} KB, ${shipped.length} models shipped`);
