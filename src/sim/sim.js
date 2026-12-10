// The game. `createGame` makes the state, `step` advances it one tick of 1/60 s.
// Humans and bots both drive players with the same input frame:
//   { mx, mz, shoot, pass, trick, hold? }   stick in court axes, buttons 0 or 1.
// State is plain data: it serializes with JSON and replays exactly from the same seed and inputs.
import { TICK, BOUND_X, BOUND_Z, P, SHOT_CLOCK, SCORED_PAUSE, GRACE } from './constants.js';
import { dist, emit } from './core.js';
import { setPossession, updateMarks, inbound, violation } from './rules.js';
import { stepPlayer } from './players.js';
import { stepBall } from './ball.js';

export { rimOf, dirOf } from './core.js';
export { shotChance, contestOf } from './rules.js';
export { passTarget } from './players.js';

export const NEUTRAL = Object.freeze({ mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, hold: 0 });

const source = () => ({ ps: 0, pp: 0, pt: 0, tt: 0, io: { mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, hold: 0, pS: 0, pP: 0, pT: 0, rT: 0, tT: 0 } });

const START = [[-1.2, 0], [-3.6, -4], [-3.6, 4], [2.4, 0], [5, -3.4], [5, 3.4]];

/**
 * tokens: six Meebit token numbers, team 0 then team 1.
 * controllers: one per human. mode 'lock' ties him to `player`; mode 'team' moves him to whoever
 * on his team has the ball, or is guarding it. A controller with `off` set drives nobody.
 */
export function createGame({ seed = 1, tokens = [1, 2, 3, 4, 5, 6], controllers = [] } = {}) {
  const g = {
    tick: 0, time: 0, rng: (seed >>> 0) || 1, seq: 0,
    phase: 'live', phaseT: 0, scores: [0, 0], winner: -1, inbound: -1,
    shotClock: SHOT_CLOCK, grace: GRACE, poss: 0,
    heat: [0, 0], heated: [0, 0], marks: [-1, -1, -1, -1, -1, -1],
    players: [], controllers: [], events: [],
    ball: {
      st: 'held', holder: 0, x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, free: 0, dead: false, fromShot: false, lastTeam: 0,
      t: 0, T: 0, sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0, make: false, pts: 0, heat: false, kind: '', shooter: -1,
      to: -1, from: -1, lob: false,
    },
  };
  for (let id = 0; id < 6; id++) {
    const team = id < 3 ? 0 : 1;
    g.players.push({
      id, team, slot: id % 3, token: tokens[id], x: START[id][0], z: START[id][1], y: 0, vx: 0, vz: 0, vy: 0,
      face: team === 0 ? Math.PI / 2 : -Math.PI / 2, st: 'free', t: 0, v: 0, dur: 0, ctrl: -1,
      turbo: 1, tb: 0, slow: 0, call: 0, urge: 0, rel: 0, air: 0, q: 0, sp0: 0, sx: 0, sz: 0, ax: 0, az: 0,
      to: -1, lob: 0, oop: 0, weak: 0, combo: 0, comboAt: -99, lastTrick: -1, bot: source(),
    });
  }
  for (const c of controllers) {
    g.controllers.push({ team: c.team, mode: c.mode, player: c.mode === 'lock' ? c.player : -1, pend: -1, pendT: 0, off: false, ...source() });
  }
  updateMarks(g);
  return g;
}

/** The player a controller is driving right now. */
export const controlled = (g, c) => g.controllers[c].player;

function nearestTo(g, team, x, z) {
  let best = -1, bd = Infinity;
  for (const p of g.players) {
    if (p.team !== team || p.st === 'stun') continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = p.id; }
  }
  return best;
}

/** Who a team-mode controller should be driving, and whether the switch should be instant. */
function wanted(g, c) {
  const b = g.ball, team = c.team;
  const target = b.st === 'held' ? g.players[b.holder] : b.st === 'pass' ? g.players[b.to] : null;
  if (target) {
    if (target.team === team) return [target.id, true];
    const d = g.marks[target.id];
    return [d >= 0 && g.players[d].st !== 'stun' ? d : nearestTo(g, team, target.x, target.z), false];
  }
  if (b.st === 'shot') return [c.player >= 0 ? c.player : nearestTo(g, team, b.x, b.z), false];
  return [nearestTo(g, team, b.x, b.z), false];
}

function assignControllers(g, dt) {
  for (const p of g.players) p.ctrl = -1;
  g.controllers.forEach((c, i) => {
    if (c.off) { if (c.mode === 'team') { c.player = -1; c.pend = -1; } return; }   // his player goes to the bots
    if (c.mode === 'team') {
      const [want, now] = wanted(g, c);
      if (want >= 0 && want !== c.player) {
        if (now || c.player < 0) { c.player = want; c.pend = -1; }
        else if (c.pend !== want) { c.pend = want; c.pendT = 0; }
        else if ((c.pendT += dt) >= 0.22) { c.player = want; c.pend = -1; }
      } else c.pend = -1;
    }
    const p = g.players[c.player];
    if (p && p.ctrl < 0) p.ctrl = i;
  });
}

/** Turn a raw input frame into one with button edges, remembered per source (a controller or a bot). */
function read(src, raw, dt) {
  const o = src.io;
  const mx = +raw.mx || 0, mz = +raw.mz || 0, m = Math.hypot(mx, mz);
  o.mx = m > 1 ? mx / m : mx; o.mz = m > 1 ? mz / m : mz;
  o.shoot = raw.shoot ? 1 : 0; o.pass = raw.pass ? 1 : 0; o.trick = raw.trick ? 1 : 0; o.hold = +raw.hold || 0;
  o.pS = o.shoot && !src.ps ? 1 : 0; o.pP = o.pass && !src.pp ? 1 : 0; o.pT = o.trick && !src.pt ? 1 : 0;
  o.rT = !o.trick && src.pt ? 1 : 0;
  o.tT = src.tt;                                       // how long TRICK had been held before this tick
  src.tt = o.trick ? src.tt + dt : 0;
  src.ps = o.shoot; src.pp = o.pass; src.pt = o.trick;
  return o;
}

const give = (p) => (p.st === 'stun' ? 3 : Math.hypot(p.vx, p.vz) * (p.st === 'trick' ? 0.3 : 1));

function separate(g) {
  const ps = g.players, min = 2 * P.R, solid = (p) => p.st !== 'dunk' && p.st !== 'layup' && p.st !== 'hang';
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      if (!solid(a) || !solid(b) || Math.abs(a.y - b.y) > 1) continue;
      let dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= min) continue;
      if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
      // whoever is moving gives way: a set player is solid, a stunned one is not, a trick is hard to stop
      const wa = give(a), wb = give(b), share = wa + wb > 0.2 ? wa / (wa + wb) : 0.5;
      const over = min - d, ux = dx / d, uz = dz / d;
      a.x -= ux * over * share; a.z -= uz * over * share; b.x += ux * over * (1 - share); b.z += uz * over * (1 - share);
    }
  }
  const bx = BOUND_X - P.R, bz = BOUND_Z - P.R;
  for (const p of ps) { p.x = Math.max(-bx, Math.min(bx, p.x)); p.z = Math.max(-bz, Math.min(bz, p.z)); }
}

/**
 * Advance one tick. `inputs[i]` is controller i's frame. `botFn(g, playerId)` supplies a frame for
 * every player no human is driving; without it they stand still.
 */
export function step(g, inputs, botFn) {
  const dt = TICK, b = g.ball;
  g.tick++; g.time = g.tick * dt;
  if (b.st === 'held' && g.poss !== g.players[b.holder].team) setPossession(g, g.players[b.holder].team);
  assignControllers(g, dt);
  const over = g.phase === 'over';
  for (const p of g.players) {
    const human = p.ctrl >= 0;
    const raw = over ? NEUTRAL : human ? inputs[p.ctrl] || NEUTRAL : botFn ? botFn(g, p.id) : NEUTRAL;
    stepPlayer(g, p, read(human ? g.controllers[p.ctrl] : p.bot, raw, dt), dt);
  }
  separate(g);
  stepBall(g, dt);

  if (g.grace > 0) g.grace = Math.max(0, g.grace - dt);
  for (let t = 0; t < 2; t++) {
    if (g.heated[t] <= 0) continue;
    g.heated[t] -= dt;
    if (g.heated[t] <= 0) { g.heated[t] = 0; g.heat[t] = 0; emit(g, 'heatEnd', { team: t }); }
  }
  if (g.phase === 'live') {
    if (b.st === 'held' || b.st === 'pass') { g.shotClock -= dt; if (g.shotClock <= 0) violation(g); }
  } else {
    g.phaseT += dt;
    if (g.phase === 'scored' && g.phaseT >= SCORED_PAUSE) inbound(g);
  }
  return g;
}

export { dist };
