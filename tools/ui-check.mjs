// Browser check for the things that go wrong around the game rather than in it:
//   a Meebit's model that cannot be fetched, is not a model, or never arrives;
//   a token typed into the squad picker that is not a Meebit;
//   a tab that was away and comes back.
//   node tools/ui-check.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const { server, port } = await serve(root);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const fails = [], report = {};
const need = (ok, what) => { if (!ok) fails.push(what); };

/** Open the game with every model request handled by `models` (a Playwright route handler), or left alone. */
async function open(name, query, models) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const seen = { requests: [], errors: [] };
  page.on('request', (r) => { if (/\.glb(\?|$)/.test(r.url())) seen.requests.push(r.url()); });
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  // the browser's own "failed to load" lines for the models we break on purpose are the test, not a fault
  page.on('console', (m) => { if (m.type() === 'error' && !/\.glb|fonts\.|Failed to load resource|net::ERR/.test(`${m.text()} ${m.location().url || ''}`)) seen.errors.push(m.text()); });
  if (models) await page.route(/\.glb(\?|$)/, models);
  await page.goto(`http://127.0.0.1:${port}/?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bt && window.__bt.ready, null, { timeout: 30000 });
  return { page, seen, close: () => ctx.close() };
}
const state = (page) => page.evaluate(() => window.__bt.state());
const bootMsg = (page) => page.textContent('#boot-msg');

try {
  // 1. models that cannot be had: the game plays on with stand-ins and says so, once
  for (const [name, handler, wait] of [
    ['refused', (route) => route.abort(), 5000],
    ['not a model', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>not found</body></html>' }), 5000],
    ['never arrives', () => { /* leave the request hanging */ }, 18500],
  ]) {
    const { page, seen, close } = await open(name, 'demo=1&seed=7&squad=9382,8506,2785&crowd=2', handler);
    const first = await state(page);
    await page.waitForTimeout(wait);
    const last = await state(page), msg = await bootMsg(page);
    report[name] = { models: last.models, crowd: last.crowd, ticks: last.tick - first.tick, msg };
    need(seen.requests.length >= 6, `${name}: the page should have asked for its models`);
    need(last.models === 0 && last.avatars === 6, `${name}: six stand-ins should be playing, saw ${last.models} models and ${last.avatars} players`);
    need(last.tick - first.tick > 100, `${name}: the game should keep running`);
    need(/could not (be )?load/i.test(msg) && (msg.match(/could not/gi) || []).length === 1, `${name}: it should say once that a model could not load, said "${msg}"`);
    need(seen.errors.length === 0, `${name}: errors ${seen.errors.slice(0, 2).join(' | ')}`);
    await close();
  }

  // 2. the squad picker refuses what is not a Meebit, in plain words, and fetches nothing for it
  {
    const { page, seen, close } = await open('picker', 'seed=7&squad=9382,8506,2785&crowd=0');
    await page.waitForFunction(() => window.__bt.state().models >= 6, null, { timeout: 60000 });
    const before = seen.requests.length;
    await page.click('#go-squad');
    const tries = [['99999', /not a Meebit/i], ['0', /not a Meebit/i], ['12x', /not a Meebit/i], ['', /not a Meebit/i], ['8506', /three different/i]];
    report.picker = [];
    for (const [typed, want] of tries) {
      await page.fill('#tok0', typed);
      await page.click('#squad-ok');
      const said = await page.textContent('#squad-msg'), still = await page.isVisible('#p-squad');
      report.picker.push(`${JSON.stringify(typed)} -> ${said}`);
      need(want.test(said) && still, `picker: typing ${JSON.stringify(typed)} should be refused with a reason, said "${said}"`);
    }
    need((await page.evaluate(() => JSON.parse(localStorage.getItem('blocktop.squad')))).join() === '9382,8506,2785', 'picker: a refused squad must not be saved');
    need(seen.requests.length === before, `picker: nothing should be fetched for a refused token (${seen.requests.slice(before).join(', ')})`);
    await page.fill('#tok0', '4273');
    await page.click('#squad-ok');
    await page.waitForFunction(() => window.__bt.session.tokens[0] === 4273, null, { timeout: 5000 }).catch(() => need(false, 'picker: a real Meebit should be accepted'));
    need(seen.errors.length === 0, `picker: errors ${seen.errors.slice(0, 2).join(' | ')}`);
    await close();
  }

  // 3. a tab that was away for three seconds does not fast-forward through them
  {
    const { page, seen, close } = await open('away', 'play=1&seed=7&squad=9382,8506,2785&crowd=0');
    await page.waitForTimeout(1500);
    const before = (await state(page)).tick;
    await page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 3000) { /* the tab is frozen */ } });
    await page.waitForTimeout(250);
    const after = (await state(page)).tick;
    report.away = { ticksAcrossThreeSeconds: after - before };
    need(after - before < 60, `away: three frozen seconds should cost at most a moment of game time, the game ran ${after - before} ticks`);
    need(seen.errors.length === 0, `away: errors ${seen.errors.slice(0, 2).join(' | ')}`);
    await close();
  }
} catch (e) { fails.push(String(e.message || e)); }
console.log(JSON.stringify(report, null, 1));
await browser.close(); server.close();
for (const f of fails) console.log('FAILED: ' + f);
process.exit(fails.length ? 1 : 0);
