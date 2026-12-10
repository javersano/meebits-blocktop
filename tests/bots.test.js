import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, rimOf, dirOf } from '../src/sim/sim.js';
import { TICK, BOUND_X, BOUND_Z } from '../src/sim/constants.js';
import { botInput } from '../src/sim/bots.js';

const TOKENS = [1, 2, 3, 4, 5, 6];
const inp = (o = {}) => ({ mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, ...o });
const bots = (skill = 0.6) => (g, id) => botInput(g, id, skill);
const lock = (...ids) => ids.map((player) => ({ team: player < 3 ? 0 : 1, mode: 'lock', player }));
const place = (g, id, x, z) => Object.assign(g.players[id], { x, z, vx: 0, vz: 0 });
const ev = (g, type) => g.events.filter((e) => e.type === type);
const sane = (g, i) => {
  for (const p of g.players) {
    assert.ok(Number.isFinite(p.x + p.z + p.y + p.vx + p.vz + p.face + p.turbo), `player ${p.id} is finite at tick ${i}`);
    assert.ok(Math.abs(p.x) <= BOUND_X && Math.abs(p.z) <= BOUND_Z && p.y >= 0, `player ${p.id} is inside at tick ${i}`);
  }
  assert.ok(Number.isFinite(g.ball.x + g.ball.y + g.ball.z), `ball is finite at tick ${i}`);
};

test('six bots play five minutes: baskets get made, nobody leaves the cage, nothing goes NaN', () => {
  let g = createGame({ seed: 3, tokens: TOKENS }), baskets = 0, last = 0, seed = 3;
  for (let i = 0; i < 18000; i++) {
    step(g, [], bots());
    sane(g, i);
    const s = g.scores[0] + g.scores[1];
    if (s > last) baskets++;
    last = s;
    if (g.phase === 'over' && g.phaseT > 2) { g = createGame({ seed: ++seed, tokens: TOKENS }); last = 0; }
  }
  assert.ok(baskets >= 8, `baskets made: ${baskets}`);
});

test('both teams score over a long run, so neither side of the bot logic is broken', () => {
  const pts = [0, 0];
  for (let seed = 11; seed < 15; seed++) {
    const g = createGame({ seed, tokens: TOKENS });
    for (let i = 0; i < 9000 && g.phase !== 'over'; i++) step(g, [], bots());
    pts[0] += g.scores[0]; pts[1] += g.scores[1];
  }
  assert.ok(pts[0] >= 10 && pts[1] >= 10, `points: ${pts}`);
});

test('a bot with the ball and an open lane takes it to the rim within 6 seconds', () => {
  const g = createGame({ seed: 4, tokens: TOKENS, controllers: lock(3, 4, 5) });
  [3, 4, 5].forEach((id, k) => place(g, id, -13, -6 + k * 6));
  place(g, 0, -2, 0);
  const rim = rimOf(0);
  let closest = Infinity;
  for (let i = 0; i < 6 / TICK && g.scores[0] === 0; i++) {
    step(g, [], bots());
    if (g.ball.st !== 'loose') closest = Math.min(closest, Math.hypot(g.ball.x - rim.x, g.ball.z - rim.z));
  }
  assert.ok(g.scores[0] > 0 || closest < 4.5, `closest the ball got to the rim: ${closest}`);
});

test('a bot guarding the ball stays close and on the hoop side of his man', () => {
  const g = createGame({ seed: 4, tokens: TOKENS, controllers: lock(0, 1, 2) });
  place(g, 0, 3, 0); place(g, 1, -6, -6); place(g, 2, -6, 6);
  g.grace = 99;                                        // no steals: this test is about position
  for (let i = 0; i < 3 / TICK; i++) step(g, [], bots());
  const man = g.players[0], d = g.players[g.marks[0]];
  assert.equal(d.team, 1);
  assert.ok(Math.hypot(d.x - man.x, d.z - man.z) < 3, 'within 3 m');
  assert.ok((d.x - man.x) * dirOf(0) > 0, 'between him and the rim');
});

test('a bot handler passes to a human teammate who calls for the ball', () => {
  const g = createGame({ seed: 4, tokens: TOKENS, controllers: lock(1, 3, 4, 5) });
  [3, 4, 5].forEach((id, k) => place(g, id, -13, -6 + k * 6));
  place(g, 0, 0, 0); place(g, 1, 3, 3);
  let got = false;
  for (let i = 0; i < 1.5 / TICK && !got; i++) {
    step(g, [inp({ pass: i % 30 === 0 ? 1 : 0 })], bots());
    got = g.ball.st === 'held' && g.ball.holder === 1;
  }
  assert.ok(got, 'the human got the ball');
});

test('a bot shoots before the shot clock runs out', () => {
  const g = createGame({ seed: 4, tokens: TOKENS, controllers: lock(3, 4, 5) });
  [3, 4, 5].forEach((id, k) => place(g, id, -13, -6 + k * 6));
  place(g, 0, 2, 0);
  g.shotClock = 1.4;
  for (let i = 0; i < 2.5 / TICK; i++) step(g, [], bots());
  assert.equal(ev(g, 'violation').length, 0);
  assert.ok(ev(g, 'shot').length + ev(g, 'dunk').length >= 1);
});

test('weak and strong bots both play clean games', () => {
  for (const skill of [0.1, 1]) {
    const g = createGame({ seed: 21, tokens: TOKENS });
    for (let i = 0; i < 6000; i++) { step(g, [], bots(skill)); sane(g, i); }
  }
});
