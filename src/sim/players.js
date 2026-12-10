// One player for one tick: movement, and the action he is in the middle of.
// States: free, shoot, layup, dunk, hang, pass, steal, block (any jump), trick, stun, cele, sad.
import { BOUND_X, BOUND_Z, P, SHOT, DUNK, LAYUP, PASS, STEAL, STUN, TRICK, HEAT } from './constants.js';
import { rand, clamp, lerp, dist, dirOf, rimOf, faceTo, angDiff, holds, emit, dunkAt } from './core.js';
import { qualityOf, addHeat, giveBall, scoreBasket } from './rules.js';
import { launchShot, launchPass, loosen, dropThrough } from './ball.js';

const tmp = [0, 0, 0];

function toFree(g, p) {
  p.st = g.phase === 'over' ? (p.team === g.winner ? 'cele' : 'sad') : 'free';
  p.t = 0; p.rel = 0; p.air = 0; p.oop = 0;
}

function stun(g, p, secs, why) {
  p.st = 'stun'; p.t = 0; p.dur = secs; p.v = why; p.rel = 0; p.air = 0; p.oop = 0;
}

function ankle(g, d, by) {
  stun(g, d, STUN.ANKLE, 1);
  d.vx = d.vz = 0;
  emit(g, 'ankle', { by: by.id, on: d.id });
  addHeat(g, by.team, HEAT.ANKLE);
}

const turboOn = (p, inp, mine) => inp.trick === 1 && p.turbo > 0.02 && (!mine || inp.tT >= P.TAP);

function freeMove(g, p, inp, dt, mine, turbo) {
  let max = turbo ? P.TURBO : P.SPEED;
  if (mine) max *= P.BALL_SLOW;
  if (p.slow > 0) max *= 0.6;
  const m = Math.hypot(inp.mx, inp.mz), k = m > 1 ? 1 / m : 1;
  const ax = inp.mx * k * max - p.vx, az = inp.mz * k * max - p.vz, a = Math.hypot(ax, az);
  const lim = P.ACCEL * dt;
  if (a > lim) { p.vx += (ax / a) * lim; p.vz += (az / a) * lim; } else { p.vx += ax; p.vz += az; }
  const b = g.ball, sp = Math.hypot(p.vx, p.vz);
  let want = p.face;
  if (g.poss !== p.team && b.st !== 'loose' && !turbo) want = faceTo(b.x - p.x, b.z - p.z);   // a defender watches the ball
  else if (sp > 0.4) want = faceTo(p.vx, p.vz);
  p.face += clamp(angDiff(want, p.face), -P.TURN * dt, P.TURN * dt);
}

function startDunk(g, p, v) {
  const rim = rimOf(p.team), dir = dirOf(p.team);
  p.st = 'dunk'; p.t = 0; p.v = v; p.rel = 0; p.oop = 0;
  p.sx = p.x; p.sz = p.z; p.ax = rim.x - dir * 0.42; p.az = rim.z;
  p.dur = 0.34 + 0.085 * Math.hypot(p.ax - p.sx, p.az - p.sz);
  p.vx = p.vz = 0;
}

function startShot(g, p, turbo) {
  const rim = rimOf(p.team), dir = dirOf(p.team), dx = rim.x - p.x, dz = rim.z - p.z, d = Math.hypot(dx, dz);
  const front = dx * dir > -0.2;                       // not from behind the backboard
  const heat = g.heated[p.team] > 0;
  if (front && d < DUNK.RANGE && d > DUNK.MIN && (turbo || heat)) {
    const crowd = g.players.some((o) => o.team !== p.team && Math.hypot(o.x - rim.x, o.z - rim.z) < 1.8);
    startDunk(g, p, heat ? 3 : crowd ? 2 : p.turbo > 0.5 ? 1 : 0);
    return;
  }
  const toward = d > 1e-3 ? (p.vx * dx + p.vz * dz) / d : 0;
  p.sp0 = Math.hypot(p.vx, p.vz); p.rel = 0; p.air = 0; p.t = 0;
  if (front && d < LAYUP.RANGE && toward > 1) {
    p.st = 'layup';
    p.sx = p.x; p.sz = p.z; p.ax = rim.x - dir * 0.8; p.az = rim.z + clamp(p.z - rim.z, -0.6, 0.6);
    p.vx = p.vz = 0;
    return;
  }
  p.st = 'shoot';
  if (d > 0.3) p.face = faceTo(dx, dz);
}

/** The teammate a pass goes to: the one the stick points at, or failing that the most open man upcourt. */
export function passTarget(g, p, mx, mz) {
  const m = Math.hypot(mx, mz), dir = dirOf(p.team);
  let best = null, bs = -Infinity;
  for (const t of g.players) {
    if (t.team !== p.team || t.id === p.id || t.st === 'stun') continue;
    const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz) || 1e-3;
    let s;
    if (m > 0.3) s = (dx * mx + dz * mz) / (d * m) - d * 0.004;
    else {
      let open = 4;
      for (const o of g.players) if (o.team !== p.team) open = Math.min(open, dist(o, t));
      s = open + 0.35 * dx * dir - 0.05 * d;
    }
    if (s > bs) { bs = s; best = t; }
  }
  return best;
}

function startPass(g, p, inp) {
  const to = passTarget(g, p, inp.mx, inp.mz);
  if (!to) return;
  const rim = rimOf(p.team), d = Math.hypot(to.x - rim.x, to.z - rim.z);
  // PASS with turbo held, to a teammate near the rim, is an alley-oop: he takes off now
  const lob = inp.trick === 1 && to.st === 'free' && d < 6.5 && d > 1 && (rim.x - to.x) * dirOf(p.team) > -0.2;
  if (lob) { startDunk(g, to, 4); to.oop = 1; to.dur = Math.max(to.dur, 0.6); }
  p.st = 'pass'; p.t = 0; p.rel = 0; p.to = to.id; p.lob = lob ? 1 : 0;
  p.face = faceTo(to.x - p.x, to.z - p.z);
}

function startTrick(g, p, inp) {
  // The stick is read against the line to the rim, not the way he happens to be facing:
  // toward the hoop is a spin, away is a step-back, across is a crossover that way.
  const rim = rimOf(p.team), rx = rim.x - p.x, rz = rim.z - p.z, far = Math.hypot(rx, rz) > 0.5;
  const m = Math.hypot(inp.mx, inp.mz), frame = far ? faceTo(rx, rz) : p.face, s = Math.sin(frame), c = Math.cos(frame);
  let kind = 4;
  if (m > 0.35) {
    const fwd = inp.mx * s + inp.mz * c, right = -inp.mx * c + inp.mz * s;
    kind = Math.abs(right) >= Math.abs(fwd) ? (right > 0 ? 1 : 0) : fwd > 0 ? 2 : 3;
  }
  const side = TRICK.SIDE[kind], f = TRICK.FWD[kind];
  p.ax = s * f - c * side; p.az = c * f + s * side;
  p.st = 'trick'; p.t = 0; p.v = kind; p.dur = TRICK.T[kind]; p.rel = 0;
  p.weak = p.turbo < TRICK.COST ? 1 : 0;
  p.turbo = Math.max(0, p.turbo - TRICK.COST);
  p.combo = g.time - p.comboAt <= TRICK.COMBO_GAP && p.lastTrick >= 0 && p.lastTrick !== kind ? p.combo + 1 : 1;
  p.comboAt = g.time; p.lastTrick = kind;
  emit(g, 'trick', { by: p.id, kind, combo: p.combo });
  addHeat(g, p.team, HEAT.TRICK + HEAT.COMBO * Math.min(p.combo, 5));
}

/** At the change of direction, a defender who reached or was running the wrong way may lose his feet. */
function ankleCheck(g, p) {
  const chance = TRICK.ANKLE[p.v];
  if (p.weak || !chance) return;
  const dl = Math.hypot(p.ax, p.az) || 1;
  for (const d of g.players) {
    if (d.team === p.team || d.st === 'stun' || d.y > 0.2 || dist(d, p) > 1.5) continue;
    const reaching = d.st === 'steal';
    const along = (d.vx * p.ax + d.vz * p.az) / dl;
    if (!reaching && !(Math.hypot(d.vx, d.vz) > 2.2 && along < -0.8)) continue;
    if (rand(g) < chance + (reaching ? 0.25 : 0)) ankle(g, d, p);
  }
}

function resolveSteal(g, p) {
  const b = g.ball;
  if (b.st !== 'held') return;
  const h = g.players[b.holder];
  if (h.team === p.team || dist(p, h) > STEAL.RANGE) return;
  if (Math.abs(angDiff(faceTo(h.x - p.x, h.z - p.z), p.face)) > 1.25) return;
  p.rel = 1;                                           // one try per reach
  if (g.grace > 0 || h.y > 0.25 || h.st === 'dunk' || h.st === 'layup' || h.st === 'hang') return;
  let chance = STEAL.BASE;
  if (h.st === 'trick') {
    if (h.t < h.dur * TRICK.SAFE) { if (rand(g) < 0.55) ankle(g, p, h); return; }
    chance = 0.6;                                      // caught the ball exposed at the end of the move
  } else if (h.st === 'shoot') chance = 0.3;
  else {
    if (h.tb) chance += 0.16;                          // sprinting with it
    if (Math.abs(angDiff(faceTo(p.x - h.x, p.z - h.z), h.face)) > 1.75) chance += 0.14;   // from behind
    if (Math.hypot(h.vx, h.vz) < 0.5) chance -= 0.04;  // standing over it
  }
  if (rand(g) >= chance) return;
  emit(g, 'steal', { by: p.id, from: h.id });
  addHeat(g, p.team, HEAT.STEAL);
  giveBall(g, p);
  h.slow = 0.5;
}

function slam(g, p, mine) {
  p.st = 'hang'; p.t = 0;
  if (!mine) { p.t = DUNK.HANG; return; }              // the lob never arrived, or he was stripped
  const team = p.team, heat = g.heated[team] > 0;
  let stuffer = null;
  for (const d of g.players) {
    if (d.team !== team && d.st === 'block' && d.y > 0.3 && Math.hypot(d.x - p.ax, d.z - p.az) < 1.3) { stuffer = d; break; }
  }
  if (stuffer && !heat && rand(g) < DUNK.STUFF) {
    emit(g, 'block', { by: stuffer.id, on: p.id, stuff: true });
    addHeat(g, stuffer.team, HEAT.BLOCK);
    const out = 3 + rand(g) * 3, up = 2 + rand(g) * 2, wide = (rand(g) - 0.5) * 6;
    loosen(g, -dirOf(team) * out, up, wide, 0.25);
    stun(g, p, STUN.STUFFED, 2);
    return;
  }
  if (heat) { g.heat[team] = 0; g.heated[team] = 0; }
  const poster = g.players.some((d) => d.team !== team && d.st !== 'stun' && Math.hypot(d.x - p.ax, d.z - p.az) < 1.5);
  emit(g, 'dunk', { by: p.id, v: p.v, poster, oop: p.oop === 1 });
  addHeat(g, team, HEAT.DUNK + (poster ? HEAT.POSTER : 0) + (p.oop ? HEAT.OOP : 0));
  scoreBasket(g, team, heat ? 4 : 2, p.id, 'dunk', { heat });
  dropThrough(g, team);
  p.st = 'hang'; p.oop = 0;
}

function act(g, p, inp, mine, turbo) {
  if (mine) {
    if (inp.pS) startShot(g, p, turbo);
    else if (inp.pP) startPass(g, p, inp);
    else if (inp.rT && inp.tT < P.TAP) startTrick(g, p, inp);
    return;
  }
  const b = g.ball, ours = g.poss === p.team && b.st !== 'loose';
  if (inp.pS) {
    // off the ball on offense, SHOOT tells the handler to take it; otherwise it is a jump
    if (ours && b.st === 'held') p.urge = 0.5;
    else { p.st = 'block'; p.t = 0; p.vy = P.JUMP_VY; p.y = Math.max(p.y, 0.001); p.vx *= 0.6; p.vz *= 0.6; emit(g, 'jump', { by: p.id }); }
  } else if (inp.pP) {
    if (ours) p.call = 0.7;                            // "pass it here"
    else { p.st = 'steal'; p.t = 0; p.rel = 0; p.vx += Math.sin(p.face) * 1.5; p.vz += Math.cos(p.face) * 1.5; }
  }
}

export function stepPlayer(g, p, inp, dt) {
  p.t += dt;
  if (p.slow > 0) p.slow -= dt;
  if (p.call > 0) p.call -= dt;
  if (p.urge > 0) p.urge -= dt;
  const mine = holds(g, p), turbo = turboOn(p, inp, mine);
  p.tb = turbo ? 1 : 0;
  if (turbo && (inp.mx !== 0 || inp.mz !== 0)) p.turbo = Math.max(0, p.turbo - P.TURBO_DRAIN * dt);
  else if (!inp.trick) p.turbo = Math.min(1, p.turbo + P.TURBO_REGEN * dt);
  const drag = (k) => { const f = 1 - Math.min(1, k * dt); p.vx *= f; p.vz *= f; };

  switch (p.st) {
    case 'free':
      freeMove(g, p, inp, dt, mine, turbo);
      act(g, p, inp, mine, turbo);
      break;
    case 'shoot':
      drag(7);
      if (!p.air && p.t >= SHOT.JUMP) { p.air = 1; p.vy = SHOT.VY; p.y = Math.max(p.y, 0.001); }
      if (!p.rel && ((!inp.shoot && p.t >= SHOT.MIN) || p.t >= SHOT.MAX)) {
        p.rel = 1;
        if (mine) {
          // a remote player's own measure of how long he held SHOOT beats ours, which lag can smear
          p.q = qualityOf(inp.hold > 0 ? clamp(inp.hold, SHOT.MIN, SHOT.MAX) : p.t);
          launchShot(g, p, 'jump', p.q, p.sp0);
        }
      }
      if (p.air && p.y <= 0 && p.t > SHOT.JUMP + 0.1) toFree(g, p);
      break;
    case 'layup': {
      const u = clamp(p.t / LAYUP.T, 0, 1), e = u * (2 - u);
      p.x = lerp(p.sx, p.ax, e); p.z = lerp(p.sz, p.az, e); p.y = 0.95 * Math.sin(Math.PI * u); p.vx = p.vz = 0;
      if (!p.rel && p.t >= LAYUP.RELEASE) { p.rel = 1; if (mine) launchShot(g, p, 'layup', 1, 0); }
      if (u >= 1) { p.y = 0; p.vy = 0; toFree(g, p); }
      break;
    }
    case 'dunk': {
      dunkAt(p, p.t, tmp);
      p.x = tmp[0]; p.y = tmp[1]; p.z = tmp[2]; p.vx = p.vz = 0;
      const rim = rimOf(p.team);
      if (Math.abs(rim.x - p.x) + Math.abs(rim.z - p.z) > 0.3) p.face = faceTo(rim.x - p.x, rim.z - p.z);
      if (p.t >= p.dur) slam(g, p, mine);
      break;
    }
    case 'hang':
      p.vx = p.vz = 0;
      if (p.t >= DUNK.HANG) {
        p.vy -= P.G * dt; p.y += p.vy * dt;
        if (p.y <= 0) { p.y = 0; p.vy = 0; toFree(g, p); }
      } else p.vy = 0;
      break;
    case 'pass':
      drag(3);
      if (!p.rel && p.t >= PASS.RELEASE) { p.rel = 1; if (mine) launchPass(g, p, g.players[p.to], p.lob === 1); }
      if (p.t >= PASS.T) toFree(g, p);
      break;
    case 'steal':
      drag(4);
      if (!p.rel && p.t >= STEAL.FROM && p.t <= STEAL.TO) resolveSteal(g, p);
      if (p.t >= STEAL.T) toFree(g, p);
      break;
    case 'block':
      drag(0.8);
      if (p.y <= 0 && p.t > 0.1) toFree(g, p);
      break;
    case 'trick':
      p.vx = p.ax / p.dur; p.vz = p.az / p.dur;
      if (!p.rel && p.t >= p.dur * 0.4) { p.rel = 1; ankleCheck(g, p); }
      if (p.t >= p.dur) { p.vx *= 0.6; p.vz *= 0.6; toFree(g, p); }
      break;
    case 'stun':
      drag(6);
      if (p.t >= p.dur && p.y <= 0) toFree(g, p);
      break;
    default:                                           // cele, sad
      drag(8);
  }

  if (p.st !== 'dunk' && p.st !== 'layup' && p.st !== 'hang' && (p.y > 0 || p.vy > 0)) {
    p.vy -= P.G * dt; p.y += p.vy * dt;
    if (p.y <= 0) { p.y = 0; p.vy = 0; }
  }
  p.x += p.vx * dt; p.z += p.vz * dt;
  const bx = BOUND_X - P.R, bz = BOUND_Z - P.R;
  if (p.x > bx) { p.x = bx; if (p.vx > 0) p.vx = 0; } else if (p.x < -bx) { p.x = -bx; if (p.vx < 0) p.vx = 0; }
  if (p.z > bz) { p.z = bz; if (p.vz > 0) p.vz = 0; } else if (p.z < -bz) { p.z = -bz; if (p.vz < 0) p.vz = 0; }
}
