// The rules: who has the ball, what a shot is worth, how likely it is to go in, the Heat meter.
import { RIM, WIN, SHOT_CLOCK, GRACE, SHOT, HEAT } from './constants.js';
import { clamp, lerp, dist, dirOf, rimOf, emit } from './core.js';

/** How well the nearest defender is contesting this shooter, 0 (open) to 1 (smothered). */
export function contestOf(g, s) {
  const rim = rimOf(s.team), rx = rim.x - s.x, rz = rim.z - s.z, rl = Math.hypot(rx, rz) || 1;
  let c = 0;
  for (const d of g.players) {
    if (d.team === s.team || d.st === 'stun') continue;
    const dd = dist(d, s);
    if (dd > 2.2) continue;
    const front = dd < 1e-3 ? 1 : ((d.x - s.x) * rx + (d.z - s.z) * rz) / (rl * dd);
    let k = (1 - dd / 2.2) * (0.55 + 0.45 * clamp(front, 0, 1));
    if (d.st === 'block' && d.y > 0.15) k *= 1.5;      // a hand in his face
    if (k > c) c = k;
  }
  return clamp(c, 0, 1);
}

const BASE = [[0, 0.92], [2, 0.86], [4, 0.74], [6.4, 0.6], [8, 0.46], [10, 0.3], [14, 0.12], [22, 0.03]];
export const PERFECT_Q = 1 - SHOT.GREEN / SHOT.WINDOW;

/** Release quality from how long SHOOT was held: 1 at the top of the jump, 0 a full window away. */
export const qualityOf = (held) => clamp(1 - Math.abs(held - SHOT.PERFECT) / SHOT.WINDOW, 0, 1);

/** Chance a jump shot goes in: distance, release quality (0..1), contest, and how fast he was moving. */
export function shotChance(g, s, q, moving = 0) {
  const rim = rimOf(s.team), d = Math.hypot(rim.x - s.x, rim.z - s.z);
  let base = BASE[BASE.length - 1][1];
  for (let i = 1; i < BASE.length; i++) {
    if (d <= BASE[i][0]) { base = lerp(BASE[i - 1][1], BASE[i][1], (d - BASE[i - 1][0]) / (BASE[i][0] - BASE[i - 1][0])); break; }
  }
  const c = base * (0.55 + 0.45 * q) * (1 - 0.65 * contestOf(g, s)) + (q >= PERFECT_Q ? 0.08 : 0) - 0.1 * clamp(moving / 5, 0, 1);
  return clamp(c, 0.02, 0.97);
}

export function addHeat(g, team, n) {
  if (g.heated[team] > 0 || g.phase === 'over') return;
  g.heat[team] = Math.min(HEAT.FULL, g.heat[team] + n);
  if (g.heat[team] >= HEAT.FULL) { g.heated[team] = HEAT.TIME; emit(g, 'heat', { team }); }
}

/** Man-to-man: each defender takes the nearest unclaimed attacker. marks[defender] = attacker and back. */
export function updateMarks(g) {
  g.marks.fill(-1);
  const pairs = [];
  for (const d of g.players) {
    if (d.team === g.poss) continue;
    for (const o of g.players) if (o.team === g.poss) pairs.push([dist(d, o), d.id, o.id]);
  }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  for (const [, d, o] of pairs) {
    if (g.marks[d] >= 0 || g.marks[o] >= 0) continue;
    g.marks[d] = o; g.marks[o] = d;
  }
}

export function setPossession(g, team) {
  g.poss = team;
  g.shotClock = SHOT_CLOCK;
  updateMarks(g);
}

export function giveBall(g, p) {
  const b = g.ball;
  b.st = 'held'; b.holder = p.id; b.lastTeam = p.team;
  b.dead = false; b.fromShot = false; b.vx = b.vy = b.vz = 0;
  if (g.poss !== p.team) setPossession(g, p.team);
}

export function scoreBasket(g, team, pts, by, kind, extra) {
  g.scores[team] += pts;
  emit(g, 'score', { team, pts, by, kind, ...extra });
  addHeat(g, team, HEAT.BASKET + (pts === 3 ? HEAT.THREE : 0));
  g.phase = 'scored'; g.phaseT = 0; g.inbound = 1 - team;
  if (g.scores[team] >= WIN) {
    g.phase = 'over'; g.winner = team;
    emit(g, 'win', { team });
    for (const p of g.players) if (p.y <= 0) { p.st = p.team === team ? 'cele' : 'sad'; p.t = 0; }
  }
}

/** After a basket the team that was scored on gets the ball, with whoever is deepest under its own hoop. */
export function inbound(g) {
  const team = g.inbound, x0 = -dirOf(team) * (RIM.X - 1.2);
  let best = null, bd = Infinity;
  for (const p of g.players) {
    if (p.team !== team) continue;
    const d = Math.hypot(p.x - x0, p.z);
    if (d < bd) { bd = d; best = p; }
  }
  giveBall(g, best);
  g.phase = 'live'; g.grace = GRACE; g.shotClock = SHOT_CLOCK;
  emit(g, 'inbound', { team, by: best.id });
}

/** The shot clock ran out: the nearest opponent takes the ball. */
export function violation(g) {
  const team = g.poss, b = g.ball;
  emit(g, 'violation', { team });
  let best = null, bd = Infinity;
  for (const p of g.players) {
    if (p.team === team) continue;
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    if (d < bd) { bd = d; best = p; }
  }
  giveBall(g, best);
  g.grace = GRACE;
}
