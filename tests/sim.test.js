import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, controlled, rimOf, shotChance, NEUTRAL } from '../src/sim/sim.js';
import { TICK, BOUND_X, BOUND_Z, P, SHOT, WIN, SHOT_CLOCK, BALL_R } from '../src/sim/constants.js';

const inp = (o = {}) => ({ mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, ...o });
const LOCK0 = [{ team: 0, mode: 'lock', player: 0 }];
const mk = (o = {}) => createGame({ seed: 7, tokens: [1, 2, 3, 4, 5, 6], controllers: LOCK0, ...o });
const run = (g, secs, f = () => [inp()]) => { const n = Math.round(secs / TICK); for (let i = 0; i < n; i++) step(g, f(i, g)); return g; };
const place = (g, id, x, z, face) => Object.assign(g.players[id], { x, z, vx: 0, vz: 0, ...(face === undefined ? {} : { face }) });
/** Send everyone but `keep` to the far corners so they stay out of the play. */
const park = (g, keep = []) => g.players.forEach((p, i) => { if (!keep.includes(p.id)) place(g, p.id, -13.5 + i * 0.9, (BOUND_Z - 0.6) * (i % 2 ? 1 : -1)); });
const ev = (g, type) => g.events.filter((e) => e.type === type);
const EAST = Math.PI / 2; // facing +X, toward team 0's rim
/** Player 0 presses SHOOT for `hold` seconds, then lets go. */
const shoot = (g, hold = SHOT.PERFECT) => { run(g, hold, () => [inp({ shoot: 1 })]); step(g, [inp()]); };
/** First seed (1..80) for which `setup(seed)` returns a game satisfying `want`. */
const findSeed = (setup, want) => { for (let seed = 1; seed <= 80; seed++) { const g = setup(seed); if (want(g)) return g; } return null; };
const shotFrom = (x, hold) => (seed) => { const g = mk({ seed }); park(g, [0]); place(g, 0, x, 0, EAST); shoot(g, hold); place(g, 0, -13, 0); run(g, 3.6); return g; };

test('the same seed and inputs give the same game', () => {
  const play = () => {
    const g = createGame({ seed: 99, tokens: [1, 2, 3, 4, 5, 6], controllers: [0, 1, 2, 3, 4, 5].map((i) => ({ team: i < 3 ? 0 : 1, mode: 'lock', player: i })) });
    let s = 12345;
    const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 3000; i++) {
      if (i % 20 === 0) g._in = [0, 1, 2, 3, 4, 5].map(() => inp({ mx: r() * 2 - 1, mz: r() * 2 - 1, shoot: r() < 0.3 ? 1 : 0, pass: r() < 0.2 ? 1 : 0, trick: r() < 0.3 ? 1 : 0 }));
      step(g, g._in);
    }
    delete g._in;
    return JSON.stringify(g);
  };
  assert.equal(play(), play());
});

test('random play never leaves the cage or produces NaN', () => {
  const g = createGame({ seed: 5, tokens: [1, 2, 3, 4, 5, 6], controllers: [0, 1, 2, 3, 4, 5].map((i) => ({ team: i < 3 ? 0 : 1, mode: 'lock', player: i })) });
  let s = 777, ins = [];
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  let last = 0;
  for (let i = 0; i < 9000; i++) {
    if (i % 15 === 0) ins = [0, 1, 2, 3, 4, 5].map(() => inp({ mx: r() * 2 - 1, mz: r() * 2 - 1, shoot: r() < 0.35 ? 1 : 0, pass: r() < 0.25 ? 1 : 0, trick: r() < 0.4 ? 1 : 0 }));
    step(g, ins);
    for (const p of g.players) {
      assert.ok(Number.isFinite(p.x + p.z + p.y + p.vx + p.vz + p.face), `player ${p.id} is finite at tick ${i}`);
      assert.ok(Math.abs(p.x) <= BOUND_X && Math.abs(p.z) <= BOUND_Z && p.y >= 0, `player ${p.id} is inside at tick ${i}`);
    }
    const b = g.ball;
    assert.ok(Number.isFinite(b.x + b.y + b.z), `ball is finite at tick ${i}`);
    assert.ok(Math.abs(b.x) <= BOUND_X + 0.01 && Math.abs(b.z) <= BOUND_Z + 0.01 && b.y >= 0, `ball is inside at tick ${i}`);
    assert.ok(g.scores[0] + g.scores[1] >= last); last = g.scores[0] + g.scores[1];
  }
});

test('a player runs up to top speed and is stopped by the fence', () => {
  const g = mk(); park(g, [0]); place(g, 0, 0, 0);
  run(g, 1, () => [inp({ mx: 1 })]);
  assert.ok(Math.abs(g.players[0].vx - P.SPEED * P.BALL_SLOW) < 0.05, `speed with the ball is ${g.players[0].vx}`);
  run(g, 6, () => [inp({ mx: 1 })]);
  assert.ok(g.players[0].x <= BOUND_X - P.R + 1e-6 && g.players[0].x > BOUND_X - P.R - 0.05);
});

test('a make from beyond the arc is worth 3, and the other team then gets the ball', () => {
  const g = findSeed(shotFrom(3.5), (x) => x.scores[0] > 0);
  assert.ok(g, 'some seed makes the shot');
  assert.equal(g.scores[0], 3);
  assert.equal(ev(g, 'score')[0].pts, 3);
  assert.equal(g.phase, 'live');
  assert.equal(g.players[g.ball.holder].team, 1);
  assert.equal(g.poss, 1);
});

test('a make from inside the arc is worth 2', () => {
  const g = findSeed(shotFrom(7.4), (x) => x.scores[0] > 0);
  assert.equal(g.scores[0], 2);
});

test('a miss leaves the ball loose, and it comes to rest inside the cage', () => {
  const setup = (seed) => { const g = mk({ seed }); park(g, [0]); place(g, 0, 2, 0, EAST); shoot(g, 0.14); place(g, 0, -13, 0); run(g, 1.6); return g; };
  const g = findSeed(setup, (x) => ev(x, 'miss').length > 0);
  assert.ok(g, 'some seed misses');
  assert.equal(g.scores[0], 0);
  assert.equal(g.ball.st, 'loose');
  run(g, 9);
  const b = g.ball;
  assert.ok(Math.abs(b.x) <= BOUND_X && Math.abs(b.z) <= BOUND_Z);
  if (b.st === 'loose') assert.ok(Math.hypot(b.vx, b.vy, b.vz) < 0.6 && b.y < BALL_R + 0.05, 'the ball has settled');
});

test('an open, well-timed shot from 4 m usually goes in; a smothered one usually does not', () => {
  const g = mk(); park(g, [0, 3]);
  const rim = rimOf(0);
  place(g, 0, rim.x - 4, 0, EAST);
  assert.ok(shotChance(g, g.players[0], 1) > 0.7);
  place(g, 3, rim.x - 3.5, 0);
  Object.assign(g.players[3], { st: 'block', y: 0.6 });
  assert.ok(shotChance(g, g.players[0], 1) < 0.4);
});

test('a pass aimed at an open teammate reaches him', () => {
  const g = mk(); park(g, [0, 1]); place(g, 0, 0, 0, EAST); place(g, 1, 4, 3);
  step(g, [inp({ mx: 0.8, mz: 0.6, pass: 1 })]);
  run(g, 1);
  assert.equal(g.ball.st, 'held');
  assert.equal(g.ball.holder, 1);
  assert.equal(ev(g, 'pass').length, 1);
});

test('a defender standing in the passing lane picks the pass off', () => {
  const g = mk(); park(g, [0, 1, 3]); place(g, 0, 0, 0, EAST); place(g, 1, 6, 0); place(g, 3, 3, 0);
  step(g, [inp({ mx: 1, pass: 1 })]);
  run(g, 1);
  assert.equal(g.ball.holder, 3);
  assert.equal(g.poss, 1);
});

test('holding the ball for the whole shot clock turns it over', () => {
  const g = mk(); park(g, [0]); place(g, 0, 0, 0);
  run(g, SHOT_CLOCK + 0.2);
  assert.equal(ev(g, 'violation').length, 1);
  assert.equal(g.players[g.ball.holder].team, 1);
  assert.ok(g.shotClock > SHOT_CLOCK - 1);
});

test('with Heat Check on, the next shot cannot miss, counts double and empties the meter', () => {
  const g = mk(); park(g, [0]);
  g.heat[0] = 100; g.heated[0] = 10;
  place(g, 0, 0, 0, EAST);
  shoot(g, 0.14);
  run(g, 3);
  assert.equal(g.scores[0], 6);
  assert.equal(g.heat[0] < 100, true);
  assert.equal(g.heated[0], 0);
});

test('the Heat meter fills from big plays and switches Heat Check on at 100', () => {
  const g = mk(); park(g, [0]); place(g, 0, 0, 0, EAST);
  g.heat[0] = 98;
  step(g, [inp({ mz: 1, trick: 1 })]); step(g, [inp({ mz: 1 })]); // tap TRICK: a crossover
  run(g, 0.5);
  assert.equal(ev(g, 'trick').length, 1);
  assert.equal(g.heat[0], 100);
  assert.ok(g.heated[0] > 0);
  assert.equal(ev(g, 'heat').length, 1);
});

test('first to 21 ends the game', () => {
  const g = mk(); park(g, [0]);
  g.scores = [WIN - 1, 5]; g.heat[0] = 100; g.heated[0] = 10;
  place(g, 0, 6, 0, EAST);
  shoot(g);
  run(g, 3);
  assert.equal(g.phase, 'over');
  assert.equal(g.winner, 0);
  assert.equal(ev(g, 'win').length, 1);
});

test('with turbo near the rim, SHOOT is a dunk worth 2', () => {
  const g = mk(); park(g, [0]); place(g, 0, rimOf(0).x - 6, 0, EAST);
  run(g, 0.5, () => [inp({ mx: 1, trick: 1 })]);
  step(g, [inp({ mx: 1, trick: 1, shoot: 1 })]);
  assert.equal(g.players[0].st, 'dunk');
  run(g, 2, () => [inp()]);
  assert.equal(g.scores[0], 2);
  assert.equal(ev(g, 'dunk').length, 1);
});

test('a defender in the air in front of the shooter blocks the shot', () => {
  const g = mk({ controllers: [{ team: 0, mode: 'lock', player: 0 }, { team: 1, mode: 'lock', player: 3 }] });
  park(g, [0, 3]);
  // player 3 (team 1) shoots at the west rim; player 0 stands between him and the rim
  place(g, 3, -6, 0, -EAST); place(g, 0, -6.9, 0, EAST);
  g.ball.holder = 3; g.poss = 1;
  const jumpAt = Math.round((SHOT.PERFECT - 0.27) / TICK);
  run(g, SHOT.PERFECT, (i) => [inp({ shoot: i >= jumpAt ? 1 : 0 }), inp({ shoot: 1 })]);
  run(g, 0.4, () => [inp(), inp()]);
  assert.equal(ev(g, 'block').length, 1);
  run(g, 2, () => [inp(), inp()]);
  assert.equal(g.scores[1], 0);
});

test('reaching for a steal sometimes works and hands over the ball', () => {
  const tryIt = (seed) => {
    const g = mk({ seed }); park(g, [0, 3]);
    place(g, 3, 0, 0, EAST); place(g, 0, 0.9, 0, -EAST);
    g.ball.holder = 3; g.poss = 1; g.grace = 0;
    step(g, [inp({ pass: 1 })]); run(g, 0.6);
    return g;
  };
  const won = findSeed(tryIt, (x) => x.ball.holder === 0);
  const lost = findSeed(tryIt, (x) => x.ball.holder === 3);
  assert.ok(won && lost, 'steals both succeed and fail across seeds');
  assert.equal(ev(won, 'steal').length, 1);
  assert.equal(won.poss, 0);
});

test('different tricks in a row build a combo', () => {
  const g = mk(); park(g, [0]); place(g, 0, 0, 0, EAST);
  const tap = (o) => { step(g, [inp({ ...o, trick: 1 })]); step(g, [inp(o)]); run(g, 0.7); };
  tap({ mz: 1 }); tap({ mx: -1 });
  const t = ev(g, 'trick');
  assert.equal(t.length, 2);
  assert.notEqual(t[0].kind, t[1].kind);
  assert.equal(t[1].combo, 2);
});

test('a lone human controls whoever has the ball, and on defense the man guarding it', () => {
  const g = mk({ controllers: [{ team: 0, mode: 'team' }] });
  park(g, [0, 1]); place(g, 0, 0, 0, EAST); place(g, 1, 4, 3);
  step(g, [inp()]);
  assert.equal(controlled(g, 0), 0);
  step(g, [inp({ mx: 0.8, mz: 0.6, pass: 1 })]);
  run(g, 1);
  assert.equal(g.ball.holder, 1);
  assert.equal(controlled(g, 0), 1);
  // hand the ball to the other team: control moves to the defender marking the new handler
  g.ball.holder = 4; g.ball.st = 'held'; g.poss = -1;
  run(g, 1);
  assert.equal(g.poss, 1);
  assert.equal(g.marks[controlled(g, 0)], 4);
});

test('a standing player is not shoved along by someone running into him', () => {
  const g = mk({ controllers: [{ team: 1, mode: 'lock', player: 3 }] });
  park(g, [0, 3]); place(g, 0, 0, 0); place(g, 3, -2.5, 0);
  run(g, 1.5, () => [inp({ mx: 1 })]);
  assert.ok(Math.abs(g.players[0].x) < 0.05, `the standing player moved to ${g.players[0].x}`);
  assert.ok(g.players[3].x < g.players[0].x - 2 * P.R + 0.02, 'and the runner did not pass through him');
});

test('a controller that is switched off leaves his Meebit to the bots', () => {
  const g = createGame({ seed: 4, tokens: [1, 2, 3, 4, 5, 6], controllers: [{ team: 0, mode: 'lock', player: 1 }, { team: 1, mode: 'team' }] });
  const asked = new Set();
  const bot = (gg, id) => { asked.add(id); return NEUTRAL; };
  step(g, [NEUTRAL, NEUTRAL], bot);
  assert.equal(g.players[1].ctrl, 0);
  assert.ok(g.players.some((p) => p.ctrl === 1), 'the team controller drives someone');
  assert.ok(!asked.has(1));
  g.controllers[0].off = true; g.controllers[1].off = true; asked.clear();
  step(g, [{ ...NEUTRAL, mx: 1 }, { ...NEUTRAL, mx: 1 }], bot);
  assert.ok(g.players.every((p) => p.ctrl === -1), 'nobody waits on a controller that is off');
  assert.equal(asked.size, 6, 'the bots are asked for all six');
  g.controllers[0].off = false; g.controllers[1].off = false;
  step(g, [NEUTRAL, NEUTRAL], bot);
  assert.equal(g.players[1].ctrl, 0, 'switched back on, he has his Meebit again');
  assert.ok(g.players.some((p) => p.ctrl === 1));
});
