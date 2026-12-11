// Serves _site/ and checks the whole site in headless Chrome: the front page and its two doors, an old
// basketball link still landing on the game, and each game starting from its own folder with models
// from the MeebCo CDN.   node tools/build-site.mjs && node tools/site-check.mjs [--shots /tmp/site]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(process.env.PLAYWRIGHT_FROM || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const root = path.resolve('_site'), at = process.argv.indexOf('--shots'), shots = at > 0 ? process.argv[at + 1] : '';
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  });
}).listen(0, '127.0.0.1');
await new Promise((go) => server.on('listening', go));
const base = `http://127.0.0.1:${server.address().port}`, fails = [], errors = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const open = async (url, size = { width: 1280, height: 720 }) => {
  const page = await browser.newPage({ viewport: size });
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_/.test(m.text())) errors.push(`${url}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => errors.push(`${url}: ${String(e).slice(0, 200)}`));
  await page.goto(base + url);
  return page;
};
const ok = (cond, what) => { if (!cond) fails.push(what); };

let page = await open('/');
const doors = await page.$$eval('a.door', (as) => as.map((a) => a.getAttribute('href')));
ok(doors.join() === 'blocktop/,chess/', `the front page's doors lead to ${doors}`);
if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: `${shots}-wide.png` }); }
await page.close();
if (shots) { page = await open('/', { width: 390, height: 844 }); await page.waitForTimeout(400); await page.screenshot({ path: `${shots}-tall.png` }); await page.close(); }

page = await open('/?squad=9382,8506,2785');
await page.waitForURL(/\/blocktop\/\?squad=9382,8506,2785$/, { timeout: 15000 }).catch(() => fails.push(`an old squad link ended at ${page.url()}`));
await page.waitForFunction('window.__bt && window.__bt.ready', null, { timeout: 60000 }).catch(() => fails.push('Blocktop did not start from blocktop/'));
await page.waitForFunction('window.__bt.state().models >= 6', null, { timeout: 120000 }).catch(() => fails.push('Blocktop got no models from the CDN'));
await page.close();

page = await open('/chess/?play=1');
await page.waitForFunction('window.__chess && window.__chess.ready', null, { timeout: 60000 }).catch(() => fails.push('Chess did not start from chess/'));
await page.waitForFunction('window.__chess.state().models.have >= 32', null, { timeout: 240000 }).catch(() => fails.push('Chess did not get all 32 models from the CDN'));
const missed = await page.evaluate('window.__chess.state().models.missed').catch(() => ['?']);
ok(missed.length === 0, `Chess could not load ${missed}`);
if (shots) await page.screenshot({ path: `${shots}-chess.png` });
await page.close();

await browser.close(); server.close();
console.log(JSON.stringify({ fails, errors }));
process.exit(fails.length || errors.length ? 1 : 0);
