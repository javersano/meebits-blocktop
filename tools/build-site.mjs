// Puts the whole site together in _site/: a front page with a door to each game, and each game in its
// own folder. Both games are built to fetch Meebit models from the MeebCo CDN; no model files are shipped.
//   node tools/build-site.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const run = (cwd) => execFileSync(process.execPath, ['build.mjs'], { cwd, stdio: 'inherit' });
fs.rmSync('_site', { recursive: true, force: true });
run('.'); run('chess');
fs.mkdirSync('_site');
fs.cpSync('dist', '_site/blocktop', { recursive: true });
fs.cpSync('chess/dist', '_site/chess', { recursive: true });
fs.copyFileSync('site/index.html', '_site/index.html');
fs.writeFileSync('_site/.nojekyll', '');              // GitHub Pages: serve the files as they are
console.log('_site/: front page, blocktop/, chess/');
