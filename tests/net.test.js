import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/sim/sim.js';
import { TICK, SHOT } from '../src/sim/constants.js';
import { botInput, primeBots } from '../src/sim/bots.js';
import { schemaOf, snapState, unpackState, quantize, packFrames, unpackFrames } from '../src/net/protocol.js';

const TOKENS = [1, 2, 3, 4, 5, 6];
const SEATS = [{ team: 0, mode: 'team' }, { team: 1, mode: 'team' }];
const inp = (o = {}) => ({ mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, hold: 0, ...o });
const bot = (g, id) => botInput(g, id, 0.6);
const fresh = (seed = 9) => primeBots(createGame({ seed, tokens: TOKENS, controllers: SEATS }));
/** Two people mashing buttons, the same way every run. */
const mash = (i) => [
  inp({ mx: Math.sin(i / 50), mz: Math.cos(i / 70), shoot: i % 200 < 20 ? 1 : 0, pass: i % 330 < 3 ? 1 : 0, trick: i % 140 < 4 ? 1 : 0 }),
  inp({ mx: -Math.sin(i / 40), mz: Math.cos(i / 90), shoot: i % 260 < 25 ? 1 : 0, trick: i % 170 < 30 ? 1 : 0 }),
];

test('the game state is numbers, strings and yes/no values in a shape that never changes', () => {
  const g = fresh(), shape = JSON.stringify(schemaOf(g));
  assert.ok(!shape.includes('events'), 'events travel on their own');
  for (const key of ['"rng"', '"players"', '"ball"', '"controllers"', '"plan"', '"off"', '"shotClock"']) assert.ok(shape.includes(key), `the shape covers ${key}`);
  for (let i = 0; i < 6000; i++) {
    step(g, mash(i), bot);
    if (i % 97 === 0) assert.equal(JSON.stringify(schemaOf(g)), shape, `shape changed by tick ${i}`);
  }
});

test('a packed state restores a game that plays on exactly as the sender does', () => {
  const a = fresh();
  for (let i = 0; i < 700; i++) step(a, mash(i), bot);
  const schema = schemaOf(a), b = fresh(1234), sb = schemaOf(b);
  let wire = structuredClone(snapState(a, schema));
  assert.ok(wire.n instanceof ArrayBuffer && Array.isArray(wire.s) && Number.isInteger(wire.r));
  const bytes = wire.n.byteLength + JSON.stringify(wire.s).length;
  assert.ok(bytes < 2600, `a state is ${bytes} bytes on the wire`);
  unpackState(b, sb, wire);
  assert.equal(b.tick, a.tick);
  assert.deepEqual(b.scores, a.scores);
  assert.equal(b.ball.st, a.ball.st);
  assert.equal(b.players[2].bot.m.plan, a.players[2].bot.m.plan);
  // many restores, each played on for longer than any replay: the copy never leaves the sender's line
  for (let i = 700; i < 12700; i++) {
    step(a, mash(i), bot); step(b, mash(i), bot);
    if (i % 40 !== 0) continue;
    a.players.forEach((p, k) => {
      const q = b.players[k];
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z, p.y - q.y) < 1e-6 && q.st === p.st, `player ${k} drifted by tick ${i}`);
    });
    assert.ok(Math.hypot(a.ball.x - b.ball.x, a.ball.y - b.ball.y, a.ball.z - b.ball.z) < 1e-6 && b.ball.st === a.ball.st, `the ball drifted by tick ${i}`);
    assert.equal(b.rng, a.rng, 'the same chances come up');
    wire = structuredClone(snapState(a, schema)); unpackState(b, sb, wire);
  }
});

test('a state from a different build of the game is refused, not misread', () => {
  const a = fresh(), wire = snapState(a, schemaOf(a));
  const b = fresh(); b.players[0].extra = 1;
  assert.throws(() => unpackState(b, schemaOf(b), wire), /shape/);
  assert.throws(() => unpackState(a, schemaOf(a), { ...wire, n: wire.n.slice(8) }), /shape/);
  assert.throws(() => unpackState(a, schemaOf(a), { ...wire, s: wire.s.slice(1) }), /shape/);
  assert.throws(() => unpackState(a, schemaOf(a), { ...wire, s: wire.s.map(() => 7) }), /shape/);
  assert.throws(() => unpackState(a, schemaOf(a), { ...wire, r: 'x' }), /shape/);
  assert.throws(() => unpackState(a, schemaOf(a), null), /shape/);
  assert.doesNotThrow(() => unpackState(a, schemaOf(a), wire));
});

test('input frames reach the host as the player\'s device used them', () => {
  const raw = [inp({ mx: 0.731, mz: -0.2, shoot: 1 }), inp({ mx: 3, mz: 4, trick: 1, pass: 1 }), inp({ hold: SHOT.PERFECT }), inp({ mx: NaN, mz: 'x', hold: 99 })];
  const used = raw.map(quantize);
  assert.ok(Math.abs(used[0].mx - 0.731) < 1 / 127 && Math.abs(used[0].mz + 0.2) < 1 / 127);
  assert.ok(Math.abs(Math.hypot(used[1].mx, used[1].mz) - 1) < 0.02, 'a stick pushed past the edge is a full push');
  assert.ok(Math.abs(used[2].hold - SHOT.PERFECT) <= 0.0005, 'hold time keeps its milliseconds');
  assert.deepEqual([used[3].mx, used[3].mz], [0, 0]);
  assert.ok(used[3].hold <= 2.5, 'nonsense is clamped');
  const wire = JSON.parse(JSON.stringify(packFrames(used)));
  assert.ok(wire.every(Number.isInteger));
  assert.deepEqual(unpackFrames(wire), used, 'the host reads exactly what the device applied');
  assert.deepEqual(unpackFrames([1, 2, 3]), [], 'a torn packet is no frames');
  assert.deepEqual(unpackFrames('nope'), []);
  assert.equal(unpackFrames(new Array(4000).fill(1)).length, 16, 'never more frames than a packet may carry');
});

// ---- sessions: a host and one remote player on a network with 80 ms each way, jitter, and 5% loss ----
import { createHost, createClient } from '../src/net/session.js';
import { loopback } from '../src/net/transports.js';
import { SILENT_S } from '../src/net/protocol.js';

const where = (g) => [...g.players.map((p) => [p.x, p.y, p.z]), [g.ball.x, g.ball.y, g.ball.z]];
const hostPlay = (i) => inp({ mx: Math.sin(i / 23), mz: Math.cos(i / 31), trick: i % 180 < 40 ? 1 : 0, shoot: i % 240 < 18 ? 1 : 0, pass: i % 410 < 3 ? 1 : 0 });
const awayPlay = (i) => inp({ mx: -Math.sin(i / 19), mz: Math.cos(i / 37), trick: i % 150 < 30 ? 1 : 0, shoot: i % 300 < 20 ? 1 : 0 });

function table(o = {}) {
  const net = loopback({ delay: 0.08, loss: 0.05, jitter: 0.015, seed: 3, ...o });
  const seats = [{ peer: null, team: 0, mode: 'team' }, { peer: 'c1', team: 1, mode: 'team' }];
  const host = createHost(net.host, { tokens: TOKENS, seats, level: 0.6, seed: 5 });
  const client = createClient(net.join('c1'), { tokens: TOKENS, seats: seats.map(({ team, mode }) => ({ team, mode })), seat: 1, level: 0.6 });
  const truth = new Map(), guess = new Map(), mine = new Map();
  /** Run both ends for `secs`. An end given null stops running (a frozen tab). */
  const run = (secs, hostIn = hostPlay, clientIn = awayPlay, each) => {
    for (let i = 0; i < Math.round(secs / TICK); i++) {
      if (hostIn) { host.advance(hostIn(host.game.tick)); truth.set(host.game.tick, where(host.game)); }
      if (clientIn) {
        const before = client.tick;
        client.advance(clientIn(client.tick));
        if (client.tick > before) { guess.set(client.tick, where(client.sim)); mine.set(client.tick, client.me); }
      }
      net.advance(TICK);
      if (each) each(i);
    }
  };
  /** How far the remote player's guess for each tick was from what the host then played, from tick `from` on. */
  const errors = (from) => {
    const all = [], ball = [], own = [];
    for (const [t, g] of guess) {
      const h = truth.get(t);
      if (!h || t < from) continue;
      g.forEach((p, k) => { const e = Math.hypot(p[0] - h[k][0], p[1] - h[k][1], p[2] - h[k][2]); (k === 6 ? ball : all).push(e); if (k === mine.get(t)) own.push(e); });
    }
    const stat = (a) => { const s = [...a].sort((x, y) => x - y); return { n: s.length, mean: s.reduce((x, y) => x + y, 0) / (s.length || 1), p95: s[Math.floor(s.length * 0.95)] ?? 0, max: s[s.length - 1] ?? 0 }; };
    return { players: stat(all), ball: stat(ball), own: stat(own) };
  };
  return { net, host, client, run, errors, truth, guess };
}

test('the remote player sees the host\'s present, not its past: his game runs ahead of the snapshots and lands where the host does', () => {
  const { host, client, run, errors } = table();
  run(2);                                                 // settle in
  const from = host.game.tick;
  let ahead = 0, n = 0;
  run(40, hostPlay, awayPlay, () => { ahead += client.tick - host.game.tick; n++; });
  assert.equal(client.status, 'ok');
  // 80 ms up means his inputs must be stamped at least five ticks ahead of the host to arrive in time
  assert.ok(ahead / n > 5 && ahead / n < 12, `he runs ${(ahead / n).toFixed(1)} ticks ahead of the host`);
  const e = errors(from);
  assert.ok(e.players.n > 10000);
  assert.ok(e.players.mean < 0.12 && e.players.p95 < 0.6, `players: mean ${e.players.mean.toFixed(3)} p95 ${e.players.p95.toFixed(3)} max ${e.players.max.toFixed(2)}`);
  assert.ok(e.ball.mean < 0.25 && e.ball.p95 < 1.0, `ball: mean ${e.ball.mean.toFixed(3)} p95 ${e.ball.p95.toFixed(3)} max ${e.ball.max.toFixed(2)}`);
  assert.ok(e.own.mean < 0.05, `his own Meebit: mean ${e.own.mean.toFixed(3)} p95 ${e.own.p95.toFixed(3)}`);
});

test('his own Meebit answers the stick on the very next tick, long before the host can have heard', () => {
  const { client, run } = table();
  run(3, hostPlay, () => inp());
  const ready = () => { const p = client.game.players[client.me]; return p.st === 'free' && p.y === 0 && Math.abs(p.vz) < 0.5; };
  for (let i = 0; i < 600 && !ready(); i++) run(TICK, hostPlay, () => inp());
  assert.ok(ready(), 'he is standing free');
  const me = client.me, z0 = client.game.players[me].z, v0 = client.game.players[me].vz;
  assert.ok(me >= 3, 'he drives someone on his own team');
  client.advance(inp({ mz: 1 })); client.advance(inp({ mz: 1 }));     // two ticks: 33 ms, against 160 ms there and back
  assert.equal(client.me, me);
  assert.ok(client.game.players[me].vz > v0 + 0.5 && client.game.players[me].z > z0, 'he is already moving up court');
});

test('the host plays each of his inputs on the tick he played it', () => {
  const { host, client, run } = table();
  run(3);
  const sent = new Map(), played = new Map();
  let release = -1;
  const send = (t) => {
    const f = quantize(inp({ mx: Math.sin(t * 0.7), mz: Math.cos(t * 1.3), shoot: t % 90 < 20 ? 1 : 0, hold: t % 90 === 20 ? 0.307 : 0 }));
    sent.set(t + 1, f); if (f.hold) release = t + 1;
    return f;
  };
  run(20, hostPlay, send, () => { const io = host.game.controllers[1].io; played.set(host.game.tick, { mx: io.mx, shoot: io.shoot, hold: io.hold }); });
  let same = 0, n = 0, holds = 0, releases = 0;
  for (const [t, f] of sent) {
    const p = played.get(t);
    if (!p) continue;
    n++; if (Math.abs(p.mx - f.mx) < 0.01 && p.shoot === f.shoot) same++;
    if (f.hold) { releases++; if (Math.abs(p.hold - f.hold) < 0.001) holds++; }
  }
  assert.ok(n > 1000);
  assert.ok(same / n > 0.97, `${(100 * same / n).toFixed(1)}% of his inputs were played on their own tick`);
  assert.ok(releases >= 10 && holds >= releases - 1, `${holds} of ${releases} shot releases carried their hold time on the right tick`);
  assert.ok(release > 0 && client.status === 'ok');
});

test('a tap that reaches the host late is still played once', () => {
  const { net, host, client, run } = table({ loss: 0, jitter: 0 });
  run(3, hostPlay, () => inp());
  let presses = 0, was = 0;
  const watch = () => { const s = host.game.controllers[1].io.pass; if (s && !was) presses++; was = s; };
  // every packet is now stuck for longer than his lead: the two-tick tap arrives after its ticks have gone by
  net.hold(0.25);
  let i = 0;
  run(0.6, hostPlay, () => inp({ pass: i++ < 2 ? 1 : 0 }), watch);
  net.hold(0);
  run(1.5, hostPlay, () => inp(), watch);
  assert.equal(presses, 1);
});

test('every event reaches the remote player once, in order', () => {
  const { host, client, run } = table();
  const sent = [], got = [];
  run(40, hostPlay, awayPlay, () => { host.drain((e) => sent.push(e.seq)); client.drain((e) => got.push(e.seq)); });
  assert.ok(sent.length > 25, `the host saw ${sent.length} events`);
  for (let i = 1; i < got.length; i++) assert.ok(got[i] > got[i - 1], 'no repeats, no going back');
  assert.deepEqual(got, sent.filter((s) => s <= got[got.length - 1]), 'nothing missing up to the latest one received');
  assert.ok(sent.length - got.length < 8, 'and he is nearly up to date');
});

test('a player who goes silent is handed to a bot within two seconds, and gets his Meebit back when he returns', () => {
  const { host, client, run } = table();
  run(1.5);
  assert.equal(host.game.controllers[1].off, false);
  assert.ok(host.game.players.some((p) => p.ctrl === 1));
  run(SILENT_S + 0.2, hostPlay, null);                    // his tab freezes
  assert.equal(host.game.controllers[1].off, true);
  assert.ok(host.game.players.every((p) => p.ctrl !== 1), 'nobody is waiting on his input');
  run(1.5);                                               // and wakes
  assert.equal(host.game.controllers[1].off, false);
  assert.equal(client.status, 'ok');
  assert.ok(client.tick > host.game.tick, 'he is ahead of the host again');
});

test('a late or repeated snapshot never turns his game back', () => {
  const { net, host, client, run, errors } = table({ loss: 0 });
  let old = null;
  net.tap((to, msg) => { if (to === 'c1' && msg.k === 's' && !old) old = structuredClone(msg); });
  run(2);
  assert.ok(old && old.t < host.game.tick - 60);
  const from = host.game.tick, base = client.base, score = [...client.game.scores];
  net.inject('c1', old); net.inject('c1', old);
  run(1);
  assert.ok(client.base > base);
  assert.ok(client.game.scores[0] >= score[0] && client.game.scores[1] >= score[1]);
  assert.ok(errors(from).players.p95 < 0.6);
});

test('when the host goes quiet he waits instead of playing on alone, and picks up when it returns', () => {
  const { host, client, run, errors } = table();
  run(2);
  run(3, null, awayPlay);                                 // the host's tab is in the background
  assert.equal(client.status, 'waiting');
  assert.ok(client.tick - host.game.tick < 60, `he stopped ${client.tick - host.game.tick} ticks ahead`);
  run(2);
  assert.equal(client.status, 'ok');
  const from = host.game.tick;
  run(4);
  assert.ok(errors(from).players.p95 < 0.6);
  assert.ok(client.tick - host.game.tick < 14);
});

test('a snapshot from another build stops him with a reason instead of scrambling his game', () => {
  const { net, client, run } = table({ loss: 0 });
  run(1);
  net.inject('c1', { k: 's', t: 1e6, n: new ArrayBuffer(16), s: [], r: 1, e: [], m: 3 });
  run(0.2);
  assert.equal(client.status, 'mismatch');
});

test('junk from a stranger does not stop the host', () => {
  const { net, host, run } = table({ loss: 0 });
  run(1);
  for (const junk of [null, 7, 'x', {}, { k: 'i' }, { k: 'i', t: 'soon', f: [1, 2, 3, 4] }, { k: 'i', t: 1e12, f: 'f', a: {} }, { k: 'i', t: -5, f: [NaN, {}, [], 9e99], a: -1 }, { k: 's', t: 1 }]) {
    net.inject('host', junk, 'c1'); net.inject('host', junk, 'nobody');
  }
  const t = host.game.tick;
  run(1);
  assert.equal(host.game.tick, t + 60);
  assert.ok(host.game.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z)));
});

test('a wild timing report from the host cannot send him off replaying thousands of ticks', () => {
  const { net, host, client, run } = table({ loss: 0 });
  run(2);
  let last = null;
  net.tap((to, msg) => { if (to === 'c1' && msg.k === 's') last = structuredClone(msg); });
  run(0.2);
  for (const m of [-100000, 100000]) {
    net.inject('c1', { ...structuredClone(last), t: last.t + 3, m });
    client.advance(inp());
    assert.ok(client.tick - client.base >= 1 && client.tick - client.base <= 50, `with a report of ${m} he is ${client.tick - client.base} ticks ahead of the host's word`);
    last = { ...last, t: last.t + 3 };
  }
  run(3);
  assert.equal(client.status, 'ok');
  assert.ok(client.tick - host.game.tick < 14 && client.tick > host.game.tick, 'and he settles back to a few ticks ahead');
});
