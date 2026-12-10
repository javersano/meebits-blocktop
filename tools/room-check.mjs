// Browser check for rooms: one page hosts, another joins by link through a broker on this machine, they
// play, and both must show the same game. Fails on console errors, a guest that never syncs, or scores apart.
//   node tools/room-check.mjs --secs 30 --out /tmp/shots
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PeerServer } from 'peer';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const secs = +arg('secs', '30'), out = arg('out', '/tmp/shots'), size = arg('size', '640x360').split('x').map(Number);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
fs.mkdirSync(out, { recursive: true });

const { server, port } = await serve(root);
const brokerPort = 9000 + Math.floor(Math.random() * 800);
// IPv4: sealed machines often have no IPv6
const httpServer = await new Promise((go, no) => { const app = PeerServer({ port: brokerPort, path: '/', host: '127.0.0.1' }, go); app.on('error', no); });

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required',
    // two pages on one machine with no outside network: let them meet over the local address
    '--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection'],
});
const errors = [], external = (u) => /fonts\.(googleapis|gstatic)\.com/.test(u);
async function open(name, query) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 });   // its own storage: a separate device
  const page = await ctx.newPage();
  // a page that is meant to fail to connect logs the browser's own network errors: those are the test, not a fault
  const expected = (t) => /stun|turn|ICE/i.test(t) || (['lost', 'alone', 'second'].includes(name) && /WebSocket|ERR_CONNECTION|Failed to load resource|peer/i.test(t));
  page.on('console', (m) => { if (m.type() === 'error' && !external(m.location().url || '') && !expected(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  await page.goto(`http://127.0.0.1:${port}/?broker=127.0.0.1:${brokerPort}&low=1&crowd=0&${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bt && window.__bt.ready, null, { timeout: 30000 });
  return page;
}
const state = (page) => page.evaluate(() => { const s = window.__bt.state(), ses = window.__bt.session; return { ...s, lead: ses.tick ? ses.tick - ses.base : 0, me: ses.me, team: ses.team, players: ses.game.players.map((p) => [+p.x.toFixed(2), +p.z.toFixed(2)]) }; });

let fail = '';
const report = {};
try {
  const host = await open('host', 'seed=5');
  await host.click('#go-friends');
  await host.click('#room-host');
  await host.waitForFunction(() => window.__bt.room && window.__bt.room.state().code.length === 4, null, { timeout: 20000 });
  const code = await host.evaluate(() => window.__bt.room.state().code);
  const guest = await open('guest', `room=${code}`);
  await host.waitForFunction(() => window.__bt.room.state().members.length === 2, null, { timeout: 30000 });
  await guest.waitForFunction(() => window.__bt.room && window.__bt.room.state().members.length === 2, null, { timeout: 15000 });
  report.lineup = (await guest.evaluate(() => window.__bt.room.state())).lineup.map((side) => side.map((x) => `${x.token}:${x.who}`).join(' '));
  await host.screenshot({ path: path.join(out, 'room-host-lobby.png') });
  await guest.screenshot({ path: path.join(out, 'room-guest-lobby.png') });

  await host.click('#room-start');
  await guest.waitForFunction(() => window.__bt.state().online && window.__bt.state().status === 'ok', null, { timeout: 20000 });
  const t0 = Date.now();
  await host.waitForTimeout(3000);

  // the guest pushes his stick: his Meebit must move in the HOST's game
  const before = await state(host), gs = await state(guest);
  await guest.keyboard.down('KeyD');
  await guest.waitForTimeout(1200);
  await guest.keyboard.up('KeyD');
  const after = await state(host);
  const moved = Math.max(...after.players.slice(3).map((p, i) => p[0] - before.players[3 + i][0]));
  report.guestTeam = gs.team; report.guestMoved = +moved.toFixed(2);
  if (gs.team !== 1) fail = `the guest should be on the away side, is on ${gs.team}`;
  else if (!(moved > 1.5)) fail = `the guest's stick did not move his Meebit on the host (${moved.toFixed(2)} m)`;

  // both play: run at the other rim and put up a shot every second and a half, so there are baskets to agree on
  const until = t0 + secs * 1000;
  const play = async (page, key) => {
    await page.keyboard.down(key);
    while (Date.now() < until) {
      await page.waitForTimeout(1100);
      await page.keyboard.down('KeyJ'); await page.waitForTimeout(315); await page.keyboard.up('KeyJ');
    }
    await page.keyboard.up(key);
  };
  await Promise.all([play(host, 'KeyD'), play(guest, 'KeyA')]);
  await host.waitForTimeout(1500);
  await host.screenshot({ path: path.join(out, 'room-host-game.png') });
  await guest.screenshot({ path: path.join(out, 'room-guest-game.png') });
  let same = false, h, g;
  for (let i = 0; i < 6 && !same; i++) {
    [h, g] = await Promise.all([state(host), state(guest)]);
    same = h.scores[0] === g.scores[0] && h.scores[1] === g.scores[1];
    if (!same) await host.waitForTimeout(400);
  }
  const apart = Math.max(...h.players.map((p, i) => Math.hypot(p[0] - g.players[i][0], p[1] - g.players[i][1])));
  Object.assign(report, { host: { tick: h.tick, scores: h.scores }, guest: { tick: g.tick, scores: g.scores, status: g.status, lead: g.lead }, playersApart: +apart.toFixed(2) });
  if (!fail && !same) fail = `scores differ: host ${h.scores} guest ${g.scores}`;
  else if (!fail && h.scores[0] + h.scores[1] === 0) fail = 'nobody scored, so equal scores prove nothing: run longer';
  else if (!fail && g.status !== 'ok') fail = `the guest is ${g.status}`;
  else if (!fail && !(h.tick > 600)) fail = 'the host game did not run';
  else if (!fail && apart > 3) fail = `the two screens show players ${apart.toFixed(1)} m apart`;

  // the guest closes his tab: the host must hand his Meebits to the CPU and keep playing
  await guest.goto('about:blank');
  await guest.context().close();
  await host.waitForFunction(() => window.__bt.session.game.controllers[1].off === true, null, { timeout: 8000 }).catch(() => { if (!fail) fail = 'the host kept waiting on a guest who left'; });
  const tick = (await state(host)).tick;
  await host.waitForTimeout(1000);
  if (!fail && !((await state(host)).tick > tick + 20)) fail = 'the host game stopped when the guest left';
  report.afterLeave = await host.evaluate(() => window.__bt.room.state().members.map((m) => m.here));
  if (!fail && report.afterLeave.join() !== 'true,false') fail = `the room still lists the guest who left as here: ${report.afterLeave}`;

  // the ways it goes wrong, as a player meets them
  const said = (page, re) => page.waitForFunction((src) => new RegExp(src, 'i').test(document.getElementById('room-msg').textContent), re, { timeout: 25000 }).then(() => true, () => false);
  const lost = await open('lost', 'room=ZZZZ');
  report.noRoom = await said(lost, 'no room ZZZZ');
  if (!fail && !report.noRoom) fail = `a wrong code should say there is no such room, said "${await lost.textContent('#room-msg')}"`;
  await lost.context().close();

  const second = await open('second', `room=${code}`);
  await second.waitForFunction(() => window.__bt.state().online && window.__bt.state().status === 'ok', null, { timeout: 20000 });
  report.lateJoin = await second.evaluate(() => ({ me: window.__bt.session.me, tick: window.__bt.session.game.tick }));
  if (!fail && !(report.lateJoin.me === -1 && report.lateJoin.tick > 600)) fail = `a late joiner should be watching the game in progress: ${JSON.stringify(report.lateJoin)}`;
  await host.goto('about:blank');                         // the host leaves
  report.hostLeft = await said(second, 'host closed the room');
  if (!fail && !report.hostLeft) fail = `a guest should be told the host closed the room, saw "${await second.textContent('#room-msg')}"`;
  await second.context().close();

  httpServer.close();                                     // and with no broker to reach
  const alone = await open('alone', 'seed=1');
  await alone.click('#go-friends');
  await alone.click('#room-host');
  report.noBroker = await said(alone, 'could not reach the room service');
  if (!fail && !report.noBroker) fail = `with no broker a host should be told, saw "${await alone.textContent('#room-msg')}"`;
} catch (e) { fail = fail || String(e.message || e); }
console.log(JSON.stringify(report));
await browser.close(); server.close();
try { httpServer.close(); } catch { /* already closed */ }
if (errors.length) console.log('console errors:\n  ' + [...new Set(errors)].slice(0, 12).join('\n  '));
if (fail) console.log('FAILED: ' + fail);
process.exit(fail || errors.length ? 1 : 0);
