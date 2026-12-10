// Bots drive every player no human is driving. A bot reads the game and answers with the same
// input frame a human sends, so it can do nothing a player could not. Its memory lives on the
// player (p.bot.m) and its chance comes from the game's generator, so games replay exactly.
import { TICK, P, SHOT, DUNK, LAYUP } from './constants.js';
import { rand, clamp, dist, dirOf, rimOf } from './core.js';
import { contestOf } from './rules.js';

const SPOTS = [[7.2, 0], [4.8, -5], [4.8, 5]];          // out from the rim, across: top and two wings
const BACK_COURT = 12.5;                                // farther than this from the rim along the court

function mem(p) {
  const s = p.bot;
  if (!s.m) {
    s.m = {
      out: { mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, hold: 0 },
      think: 0, plan: 'probe', to: -1, release: SHOT.PERFECT, side: p.slot === 1 ? -1 : 1,
      tapN: 0, tapX: 0, tapZ: 0, after: '',
      spotT: 0, sx: p.x, sz: p.z, jumpCd: 0, stealCd: 1, seen: -1, contest: '',
    };
  }
  return s.m;
}

/** Push the stick toward (x, z), stepping round anyone in the way and easing off over the last stride. Returns the distance left. */
function go(g, out, p, x, z, slack = 0.25) {
  const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
  if (d < slack) return d;
  let ux = dx / d, uz = dz / d;
  for (const o of g.players) {
    if (o.id === p.id) continue;
    const ax = o.x - p.x, az = o.z - p.z, along = ax * ux + az * uz;
    if (along <= 0 || along > Math.min(d, 1.3)) continue;
    const off = ax * uz - az * ux;                     // which side of my path he stands on
    if (Math.abs(off) > 0.8) continue;
    // turn away from his side, harder the more squarely he blocks; dead centre, each bot has its own way round
    const turn = (off > 0.02 ? 1 : off < -0.02 ? -1 : p.id % 2 ? 1 : -1) * (1 - Math.abs(off) / 0.8) * 1.2;
    const c = Math.cos(turn), s = Math.sin(turn), nx = ux * c - uz * s;
    uz = ux * s + uz * c; ux = nx;
    break;
  }
  const k = Math.min(1, d / 1.2);
  out.mx = ux * k; out.mz = uz * k;
  return d;
}

/** How far along the straight path from p to (x, z) the first opponent stands, or Infinity if it is clear. */
function blocked(g, p, x, z, width = 1.1) {
  const dx = x - p.x, dz = z - p.z, len = Math.hypot(dx, dz) || 1e-3, ux = dx / len, uz = dz / len;
  let best = Infinity;
  for (const o of g.players) {
    if (o.team === p.team || o.st === 'stun') continue;
    const ax = o.x - p.x, az = o.z - p.z, along = ax * ux + az * uz;
    if (along < 0.2 || along > len || Math.abs(ax * uz - az * ux) > width) continue;
    if (along < best) best = along;
  }
  return best;
}

function nearestFoe(g, p) {
  let best = null, bd = Infinity;
  for (const o of g.players) {
    if (o.team === p.team) continue;
    const d = dist(o, p);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function passTo(out, p, t) {
  const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz) || 1;
  out.mx = dx / d; out.mz = dz / d; out.pass = 1;
}

/** A tap of TRICK with the stick held at (x, z): press one tick, release the next. */
function tap(p, m, x, z, after) {
  m.tapN = p.bot.pt ? 3 : 2; m.tapX = x; m.tapZ = z; m.after = after;
}

const pickRelease = (g, skill) => SHOT.PERFECT + (rand(g) + rand(g) - 1) * 0.16 * (1.05 - skill);

function decide(g, p, m, skill, d, lane) {
  const rim = rimOf(p.team), open = 1 - contestOf(g, p), r = rand(g);
  const foe = nearestFoe(g, p), fd = foe ? dist(foe, p) : 99;
  const late = g.shotClock < 6;
  if (d < 7.6 && open > 0.72 && r < (0.22 + 0.4 * skill) * (d < 4.6 ? 1.5 : 1) * (late ? 1.6 : 1)) { m.plan = 'shoot'; return; }
  if (lane > d - 1) { m.plan = 'drive'; return; }
  // a teammate who is open, with a clear passing lane, and no worse placed than I am
  let best = null, bs = 1.7 - (late ? 0.5 : 0);
  for (const t of g.players) {
    if (t.team !== p.team || t.id === p.id || t.st !== 'free') continue;
    if (blocked(g, p, t.x, t.z, 0.8) < Infinity) continue;
    let o = 4;
    for (const q of g.players) if (q.team !== p.team) o = Math.min(o, dist(q, t));
    const td = Math.hypot(t.x - rim.x, t.z - rim.z);
    const s = o * 0.6 + (d - td) * 0.3 + (td < 3.2 ? 1.2 : 0);
    if (s > bs) { bs = s; best = t; }
  }
  if (best && r < 0.7) { m.plan = 'pass'; m.to = best.id; return; }
  if (foe && fd < 1.7 && p.turbo > 0.15 && r < 0.18 + 0.2 * skill) {
    // shake him: cross away from his side, or step back into a jumper
    const rx = (rim.x - p.x) / (d || 1), rz = (rim.z - p.z) / (d || 1);
    // facing the rim, my right is (-rz, rx); go to the side he is not on
    const away = (foe.x - p.x) * -rz + (foe.z - p.z) * rx > 0 ? -1 : 1;
    const k = rand(g);
    if (k < 0.3 && d < 7) tap(p, m, -rx, -rz, 'shoot');
    else if (k < 0.45) tap(p, m, 0, 0, '');
    else tap(p, m, -rz * away, rx * away, 'drive');
    m.plan = 'trick';
    return;
  }
  if (r > 0.9) m.side = -m.side;
  m.plan = 'probe';
}

function handle(g, p, m, out, skill) {
  const rim = rimOf(p.team), dir = dirOf(p.team), dx = rim.x - p.x, dz = rim.z - p.z, d = Math.hypot(dx, dz);
  if (m.tapN > 0) {                                    // in the middle of tapping out a trick
    out.mx = m.tapX; out.mz = m.tapZ; out.trick = m.tapN === 2 ? 1 : 0;
    if (--m.tapN === 0) { m.plan = m.after || 'probe'; m.think = 0.5; }
    return;
  }
  for (const t of g.players) {
    if (t.team !== p.team || t.id === p.id || t.ctrl < 0) continue;
    if (t.call > 0 && t.st === 'free') { passTo(out, p, t); return; }      // a human asked for it
    if (t.urge > 0) m.plan = 'shoot';                                      // a human said take it
  }
  const lane = blocked(g, p, rim.x, rim.z), hurry = g.shotClock < 2.2, front = dx * dir > 0.3;
  // at the rim: finish. Turbo makes it a dunk; without any left, run through a layup.
  if (front && d < DUNK.RANGE - 0.5 && d > DUNK.MIN + 0.3 && (lane > d - 0.8 || hurry || m.plan === 'shoot')) {
    out.mx = dx / d; out.mz = dz / d;
    if (p.turbo > 0.1) { out.trick = 1; if (p.bot.tt >= P.TAP + TICK) out.shoot = 1; return; }
    if (d < LAYUP.RANGE) { out.shoot = 1; m.release = pickRelease(g, skill); return; }
  }
  if (hurry) m.plan = 'shoot';
  m.think -= TICK;
  if (m.think <= 0) {
    m.think = 0.18 + rand(g) * 0.22;
    if (m.plan !== 'shoot') {
      if (dx * dir > BACK_COURT) m.plan = lane > 5 ? 'drive' : 'probe';    // bring it up the floor
      else decide(g, p, m, skill, d, lane);
    }
  }
  if (m.plan === 'shoot') {
    if (d > 9.5 && !hurry) m.plan = 'drive';
    else { out.shoot = 1; m.release = pickRelease(g, skill); m.plan = 'probe'; return; }
  }
  if (m.plan === 'pass') {
    const t = g.players[m.to];
    m.plan = 'probe';
    if (t && t.st === 'free') { passTo(out, p, t); return; }
  }
  if (m.plan === 'drive') {
    // straight at the rim, stepping round a defender who gets in the way
    let tx = rim.x - dir * 0.8, tz = rim.z;
    if (lane < 2.2) { tx = p.x + (dx / d) * 1.5 - (dz / d) * 1.6 * m.side; tz = p.z + (dz / d) * 1.5 + (dx / d) * 1.6 * m.side; }
    go(g, out, p, tx, tz, 0.3);
    if (d > 3.2 && lane > 2.2 && p.turbo > 0.25) out.trick = 1;
    return;
  }
  // probe: work round the arc on one side, looking for something
  const px = rim.x - dir * 4.8, pz = clamp(rim.z + m.side * 3.6, -5.5, 5.5);
  if (go(g, out, p, px, pz, 0.6) < 0.8) m.side = -m.side;
}

function offBall(g, p, m, out) {
  const rim = rimOf(p.team), dir = dirOf(p.team);
  m.spotT -= TICK;
  if (m.spotT <= 0) {
    const r = rand(g);
    if (r < 0.2) {                                     // cut to the rim
      m.sx = rim.x - dir * 1.9; m.sz = (rand(g) < 0.5 ? -1.3 : 1.3); m.spotT = 1.5;
    } else {
      const s = SPOTS[(p.slot + (r < 0.7 ? 0 : 1)) % 3];
      m.sx = rim.x - dir * (s[0] + rand(g) - 0.5); m.sz = s[1] + (rand(g) - 0.5) * 1.6; m.spotT = 2.4 + rand(g) * 3;
    }
  }
  if (go(g, out, p, m.sx, m.sz, 0.5) > 6) out.trick = 1;  // run the floor
}

function retreat(g, p, m, out) {
  const own = rimOf(1 - p.team);                        // the rim we protect is the one they shoot at
  if (go(g, out, p, own.x * 0.45, (p.slot - 1) * 4, 1) > 6) out.trick = 1;
}

function defend(g, p, m, out, skill) {
  const b = g.ball, own = rimOf(1 - p.team);
  const man = g.marks[p.id] >= 0 ? g.players[g.marks[p.id]] : nearestFoe(g, p);
  const h = b.st === 'held' ? g.players[b.holder] : null;
  const onBall = h !== null && h.id === man.id;
  const gx = own.x - man.x, gz = own.z - man.z, gl = Math.hypot(gx, gz) || 1;
  const gap = Math.min(onBall ? 1.05 : clamp(1.2 + Math.hypot(b.x - man.x, b.z - man.z) * 0.22, 1.2, 3.4), gl * 0.8);
  let tx = man.x + (gx / gl) * gap, tz = man.z + (gz / gl) * gap;
  if (!onBall) { tx += (b.x - tx) * 0.15; tz += (b.z - tz) * 0.15; }
  if (h && !onBall && h.team !== p.team) {
    // help: the handler is loose near our rim and I am the nearest man to it
    const hd = dist(h, own);
    if (hd < 6 && blocked(g, h, own.x, own.z) === Infinity) {
      let nearest = true;
      for (const t of g.players) if (t.team === p.team && t.id !== p.id && dist(t, own) < dist(p, own)) nearest = false;
      if (nearest) { tx = own.x + (h.x - own.x) * 0.3; tz = own.z + (h.z - own.z) * 0.3; }
    }
  }
  if (go(g, out, p, tx, tz, 0.2) > 5) out.trick = 1;      // sprint back
  if (!h || h.team === p.team) return;
  const hd = dist(h, p), since = g.tick - Math.round(h.t / TICK);          // the tick his move began
  if (h.st === 'shoot' || h.st === 'dunk' || h.st === 'layup') {
    // one decision per shot: leave the floor, or just stay in front of him
    if (m.seen !== since) {
      m.seen = since;
      const near = h.st === 'shoot' ? hd < 1.5 : dist(p, own) < 2.6;
      m.contest = near && rand(g) < (h.st === 'shoot' ? 0.12 + 0.2 * skill : 0.2 + 0.5 * skill) ? 'jump' : 'stay';
    }
    const when = h.st === 'shoot' ? 0.05 + (1 - skill) * 0.12 : h.dur - 0.38;
    if (m.contest === 'jump' && h.t >= when && m.jumpCd <= 0) { out.shoot = 1; m.jumpCd = 1; m.contest = 'stay'; }
  } else if (onBall && h.st === 'free' && hd < 1.15 && m.stealCd <= 0 && g.grace <= 0) {
    if (rand(g) < 0.55) out.pass = 1;                  // reach
    m.stealCd = 1.1 + rand(g) * (3.4 - 2.2 * skill);
  }
}

/** Go and get a loose ball if I am one of my team's two nearest to it. */
function chase(g, p, m, out) {
  const b = g.ball, d = Math.hypot(b.x - p.x, b.z - p.z);
  let nearer = 0;
  for (const t of g.players) if (t.team === p.team && t.id !== p.id && Math.hypot(b.x - t.x, b.z - t.z) < d) nearer++;
  if (nearer >= 2) return false;
  const lead = b.y > 1 ? 0.35 : 0.12;
  go(g, out, p, b.x + b.vx * lead, b.z + b.vz * lead, 0.1);
  if (d > 3) out.trick = 1;
  if (d < 1 && b.y > 2 && b.y < 3.5 && b.vy < 1 && m.jumpCd <= 0) { out.shoot = 1; m.jumpCd = 0.9; }
  return true;
}

/** A shot is in the air: the two nearest of each team go to the glass, the others stay home. */
function crash(g, p, m, out) {
  const b = g.ball, rim = rimOf(b.lastTeam), dir = dirOf(b.lastTeam), d = dist(p, rim);
  let nearer = 0;
  for (const t of g.players) if (t.team === p.team && t.id !== p.id && dist(t, rim) < d) nearer++;
  if (nearer >= 2) { if (p.team === b.lastTeam) go(g, out, p, rim.x - dir * 8, (p.slot - 1) * 3, 1); return; }
  go(g, out, p, rim.x - dir * (1.3 + nearer * 0.9), (p.slot - 1) * 1.1, 0.3);
}

/** The input frame bot `id` wants this tick. `skill` runs 0 (hopeless) to 1 (sharp). */
export function botInput(g, id, skill = 0.6) {
  const p = g.players[id], m = mem(p), out = m.out, b = g.ball;
  out.mx = 0; out.mz = 0; out.shoot = 0; out.pass = 0; out.trick = 0;
  if (g.phase === 'over') return out;
  if (m.jumpCd > 0) m.jumpCd -= TICK;
  if (m.stealCd > 0) m.stealCd -= TICK;
  if (p.st === 'shoot') { out.shoot = p.t < m.release ? 1 : 0; return out; }   // hold SHOOT to the release I chose
  if (p.st !== 'free') return out;
  if (b.st !== 'held' || b.holder !== id) m.tapN = 0;
  if (g.phase === 'scored') { if (g.inbound === p.team) offBall(g, p, m, out); else retreat(g, p, m, out); return out; }
  if (b.st === 'held' && b.holder === id) handle(g, p, m, out, skill);
  else if (b.st === 'loose') { if (!chase(g, p, m, out)) { if (g.poss === p.team) offBall(g, p, m, out); else defend(g, p, m, out, skill); } }
  else if (b.st === 'shot') crash(g, p, m, out);
  else if (g.poss === p.team) offBall(g, p, m, out);
  else defend(g, p, m, out, skill);
  return out;
}

/** Give every player his bot memory now, so the game state has one shape from the first tick. Returns the game. */
export function primeBots(g) { for (const p of g.players) mem(p); return g; }
