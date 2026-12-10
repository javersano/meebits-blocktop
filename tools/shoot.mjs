// Browser check: serve dist/, open the game in headless Chrome, let it run, take screenshots and
// fail on console errors or a game that did not start.
//   node tools/shoot.mjs --query "demo=1&speed=4" --size 844x390 --secs 12 --shots 2,6,11 --out /tmp/shots --name phone
//   optional limits: --min-models 6 --min-crowd 6 --max-tex-mb 60 --expect-score
// Exit code 0 only if the page reported ready, the sim advanced and there were no errors.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const [w, h] = arg('size', '1280x720').split('x').map(Number);
const secs = +arg('secs', '10'), shots = arg('shots', '').split(',').filter(Boolean).map(Number);
const out = arg('out', '/tmp/shots'), name = arg('name', 'shot'), query = arg('query', 'demo=1');
const wantScore = process.argv.includes('--expect-score');
const maxTex = +arg('max-tex-mb', '0'), minCrowd = +arg('min-crowd', '0'), minModels = +arg('min-models', '0');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const { server, port } = await serve(root);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: process.argv.includes('--touch') });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !external(m.location().url || '')) errors.push(`${m.text()} ${m.location().url || ''}`); });
page.on('pageerror', (e) => errors.push(String(e)));
// web fonts come from Google's CDN, which a sealed test machine may not reach; the page falls back to system faces
const external = (u) => /fonts\.(googleapis|gstatic)\.com/.test(u);
page.on('requestfailed', (r) => { if (!external(r.url())) errors.push(`request failed: ${r.url()}`); });
let fail = '';
try {
  await page.goto(`http://127.0.0.1:${port}/?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bt && window.__bt.ready, null, { timeout: 30000 });
  const t0 = Date.now(), first = await page.evaluate(() => window.__bt.state());
  for (const s of [...shots, secs]) {
    await page.waitForTimeout(Math.max(0, s * 1000 - (Date.now() - t0)));
    if (s !== secs || shots.includes(secs)) await page.screenshot({ path: path.join(out, `${name}-${s}.png`) });
  }
  const last = await page.evaluate(() => window.__bt.state());
  console.log(JSON.stringify({ first, last }));
  if (!(last.tick > first.tick + 30)) fail = 'the simulation did not advance';
  else if (last.avatars !== 6) fail = `expected 6 avatars, saw ${last.avatars}`;
  else if (wantScore && last.points <= first.points && last.games === first.games) fail = 'nobody scored';
  else if (last.models < minModels) fail = `expected ${minModels} player models, ${last.models} loaded`;
  else if (last.crowd < minCrowd) fail = `expected ${minCrowd} Meebits in the crowd, ${last.crowd} loaded`;
  else if (maxTex && last.texMB > maxTex) fail = `textures take ${last.texMB} MB, over the ${maxTex} MB allowed`;
} catch (e) { fail = String(e.message || e); }
await browser.close(); server.close();
if (errors.length) console.log('console errors:\n  ' + [...new Set(errors)].slice(0, 12).join('\n  '));
if (fail) console.log('FAILED: ' + fail);
process.exit(fail || errors.length ? 1 : 0);
