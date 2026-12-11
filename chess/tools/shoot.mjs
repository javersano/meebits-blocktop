// Opens the built game in headless Chrome, optionally plays some of it, and takes pictures.
//   node tools/shoot.mjs --query "play=1" --size 844x390 --touch --run "await __chess.move('e2','e4')" --shots 0.5,2 --out /tmp/shot
// Prints the game's own account of itself (window.__chess.state()) and any errors the page logged.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const arg = (name, d) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : d; };
const has = (name) => process.argv.includes(`--${name}`);
const require = createRequire(process.env.PLAYWRIGHT_FROM || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  });
}).listen(0, '127.0.0.1');
await new Promise((go) => server.on('listening', go));

const [w, h] = arg('size', '1280x720').split('x').map(Number), out = arg('out', '/tmp/chess');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: has('touch'), isMobile: has('touch'), deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g|ERR_TUNNEL|ERR_NAME|net::ERR_/.test(m.text())) errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push(`uncaught: ${String(e.stack || e).slice(0, 400)}`));
await page.goto(`http://127.0.0.1:${server.address().port}/?${arg('query', '')}`);
await page.waitForFunction('window.__chess && window.__chess.ready', null, { timeout: 60000 });
const models = +arg('models', 0);
if (models) await page.waitForFunction(`window.__chess.state().models.have >= ${models}`, null, { timeout: +arg('timeout', 240) * 1000 }).catch(() => errors.push('models did not all arrive in time'));
const run = arg('run-file', '') ? fs.readFileSync(arg('run-file'), 'utf8') : arg('run', '');
let result;
const shots = arg('shots', run ? '' : '0.3').split(',').filter(Boolean).map(Number);
const started = Date.now();
// --seq "js ||| js ||| ...": run each piece in turn and take a picture after each
const seq = arg('seq', '');
if (seq) {
  const parts = seq.split('|||');
  for (let i = 0; i < parts.length; i++) {
    try { result = await page.evaluate(`(async () => { ${parts[i]} })()`); } catch (e) { errors.push(`seq ${i}: ${e.message.slice(0, 300)}`); }
    await page.screenshot({ path: `${out}-${i}.png` });
  }
}
const running = run ? page.evaluate(`(async () => { ${run} })()`).then((r) => { result = r; }, (e) => errors.push(`run: ${e.message.slice(0, 300)}`)) : Promise.resolve();
for (let i = 0; !seq && i < shots.length; i++) {
  await page.waitForTimeout(Math.max(0, shots[i] * 1000 - (Date.now() - started)));
  await page.screenshot({ path: `${out}-${i}.png` });
}
await running;
const state = await page.evaluate('window.__chess.state()');
console.log(JSON.stringify({ state, result, errors }));
await browser.close(); server.close();
process.exit(errors.length ? 1 : 0);
