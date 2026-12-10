// The ball: in a hand, in the air on a shot or a pass, or loose and bouncing.
import { G, BOUND_X, BOUND_Z, RIM, BOARD, BALL_R, THREE_R, SHOT, LAYUP, PASS, STEAL, HEAT, P, OFF_REBOUND_CLOCK } from './constants.js';
import { rand, clamp, lerp, dist, dirOf, rimOf, emit, dunkAt } from './core.js';
import { contestOf, shotChance, PERFECT_Q, addHeat, giveBall, scoreBasket } from './rules.js';

const tmp = [0, 0, 0];

export function loosen(g, vx, vy, vz, free = 0.15) {
  const b = g.ball;
  b.st = 'loose'; b.holder = -1; b.vx = vx; b.vy = vy; b.vz = vz; b.free = free; b.dead = false; b.fromShot = false;
}

/** A made basket: the ball drops out of the net and is dead until the inbound. */
export function dropThrough(g, team) {
  const b = g.ball, rim = rimOf(team);
  b.st = 'loose'; b.holder = -1; b.dead = true; b.fromShot = false;
  b.x = rim.x; b.z = rim.z; b.y = RIM.H - 0.12; b.vx = -dirOf(team) * 0.4; b.vz = 0; b.vy = -2.5;
}

/**
 * Release a shot. The outcome is decided here and the flight is drawn to match: a make drops
 * through the centre of the rim, a miss comes down on the iron and bounces live.
 */
export function launchShot(g, p, kind, q, moving) {
  const b = g.ball, rim = rimOf(p.team), dir = dirOf(p.team);
  const d = Math.hypot(rim.x - p.x, rim.z - p.z);
  const heat = g.heated[p.team] > 0;
  const chance = kind === 'layup' ? clamp(LAYUP.CHANCE * (1 - 0.5 * contestOf(g, p)), 0.05, 0.97) : shotChance(g, p, q, moving);
  const make = rand(g) < chance || heat;
  const pts = (kind === 'jump' && d > THREE_R ? 3 : 2) * (heat ? 2 : 1);
  if (heat) { g.heat[p.team] = 0; g.heated[p.team] = 0; }
  b.st = 'shot'; b.holder = -1; b.t = 0; b.kind = kind; b.make = make; b.pts = pts; b.heat = heat;
  b.shooter = p.id; b.lastTeam = p.team; b.dead = false; b.fromShot = false;
  b.sx = p.x + Math.sin(p.face) * SHOT.RELEASE_FWD; b.sz = p.z + Math.cos(p.face) * SHOT.RELEASE_FWD; b.sy = p.y + SHOT.RELEASE_H;
  if (make) { b.tx = rim.x; b.tz = rim.z; b.ty = RIM.H + 0.02; } else {
    // somewhere on the iron; angle 0 is the front of the rim as the court sees it
    const a = (rand(g) - 0.5) * Math.PI * 1.5, r = RIM.R + 0.02 + rand(g) * 0.09;
    b.tx = rim.x - dir * Math.cos(a) * r; b.tz = rim.z + Math.sin(a) * r; b.ty = RIM.H + BALL_R * 0.7;
  }
  b.T = kind === 'layup' ? 0.36 : clamp(0.5 + 0.085 * d, 0.55, 1.75);
  b.x = b.sx; b.y = b.sy; b.z = b.sz;
  emit(g, 'shot', { by: p.id, kind, pts, q, perfect: q >= PERFECT_Q, heat, d });
}

/** Throw to a teammate. A lob is timed to meet a receiver who is already flying at the rim. */
export function launchPass(g, p, to, lob) {
  const b = g.ball;
  b.st = 'pass'; b.holder = -1; b.t = 0; b.to = to.id; b.from = p.id; b.lob = !!lob; b.lastTeam = p.team; b.fromShot = false;
  b.sx = p.x + Math.sin(p.face) * 0.35; b.sz = p.z + Math.cos(p.face) * 0.35; b.sy = p.y + 1.25;
  if (lob) {
    b.T = Math.max(0.3, to.dur - to.t - 0.08);
    dunkAt(to, to.t + b.T, tmp);
    b.tx = tmp[0]; b.ty = tmp[1] + P.REACH - 0.1; b.tz = tmp[2];
  } else b.T = Math.max(0.12, dist(p, to) / PASS.SPEED);
  b.x = b.sx; b.y = b.sy; b.z = b.sz;
  emit(g, 'pass', { by: p.id, to: to.id, lob: !!lob });
}

function tryBlock(g) {
  const b = g.ball;
  for (const d of g.players) {
    if (d.team === b.lastTeam || d.st !== 'block' || d.y < 0.2) continue;
    if (Math.hypot(d.x - b.x, d.z - b.z) > 0.8 || b.y < d.y + P.REACH - 0.7 || b.y > d.y + P.REACH + 0.35) continue;
    emit(g, 'block', { by: d.id, on: b.shooter });
    addHeat(g, d.team, HEAT.BLOCK);
    const rim = rimOf(b.lastTeam), ax = b.x - rim.x, az = b.z - rim.z, al = Math.hypot(ax, az) || 1;
    const out = 3 + rand(g) * 3, up = 1.5 + rand(g) * 2, wide = (rand(g) - 0.5) * 4;
    loosen(g, (ax / al) * out, up, (az / al) * out + wide, 0.2);
    return true;
  }
  return false;
}

function flyShot(g, dt) {
  const b = g.ball;
  b.t += dt;
  const u = Math.min(b.t / b.T, 1), t = u * b.T, vy0 = (b.ty - b.sy + 0.5 * G * b.T * b.T) / b.T;
  b.x = lerp(b.sx, b.tx, u); b.z = lerp(b.sz, b.tz, u); b.y = b.sy + vy0 * t - 0.5 * G * t * t;
  b.vx = (b.tx - b.sx) / b.T; b.vz = (b.tz - b.sz) / b.T; b.vy = vy0 - G * t;
  if (b.t <= SHOT.BLOCK_WINDOW && tryBlock(g)) return;
  if (u < 1) return;
  const team = b.lastTeam;
  if (b.make) {
    scoreBasket(g, team, b.pts, b.shooter, b.kind, { heat: b.heat });
    dropThrough(g, team);
    return;
  }
  emit(g, 'miss', { by: b.shooter });
  const rim = rimOf(team), ox = b.tx - rim.x, oz = b.tz - rim.z, ol = Math.hypot(ox, oz) || 1;
  const h = 1.6 + rand(g) * 2.6, up = 2.2 + rand(g) * 3;
  let vx = (ox / ol) * h;
  if (vx * dirOf(team) > 0) vx = -vx * 0.7;            // back iron: it comes off toward the court
  loosen(g, vx, up, (oz / ol) * h, 0.12);
  b.fromShot = true; b.y = RIM.H + BALL_R + 0.02;
}

function flyPass(g, dt) {
  const b = g.ball, to = g.players[b.to];
  b.t += dt;
  const u = Math.min(b.t / b.T, 1), px = b.x, py = b.y, pz = b.z;
  // a pass homes on its receiver, so a moving target is still hit in stride
  const tx = b.lob ? b.tx : to.x, tz = b.lob ? b.tz : to.z, ty = b.lob ? b.ty : to.y + 1.25;
  const flat = Math.hypot(tx - b.sx, tz - b.sz), arc = b.lob ? 0.9 + 0.12 * flat : 0.035 * flat;
  b.x = lerp(b.sx, tx, u); b.z = lerp(b.sz, tz, u); b.y = lerp(b.sy, ty, u) + arc * 4 * u * (1 - u);
  b.vx = (b.x - px) / dt; b.vy = (b.y - py) / dt; b.vz = (b.z - pz) / dt;
  if (!b.lob) {
    for (const o of g.players) {
      if (o.team === b.lastTeam) continue;
      const reaching = o.st === 'steal' && o.t >= STEAL.FROM && o.t <= STEAL.TO + 0.1;
      if (!(o.st === 'free' || o.st === 'block' || reaching)) continue;
      if (b.t < 0.06 && !reaching) continue;
      if (Math.hypot(o.x - b.x, o.z - b.z) >= (reaching ? PASS.REACH_R : PASS.PICK_R) || b.y > o.y + P.REACH + 0.2) continue;
      emit(g, 'steal', { by: o.id, from: b.from, pick: true });
      addHeat(g, o.team, HEAT.STEAL);
      giveBall(g, o);
      return;
    }
  }
  if (u < 1) return;
  const ready = b.lob ? to.st === 'dunk' && to.oop === 1 : to.st === 'free' || to.st === 'block';
  if (ready && Math.hypot(to.x - b.x, to.z - b.z) < PASS.CATCH_R) {
    giveBall(g, to);
    emit(g, 'catch', { by: to.id, from: b.from, lob: b.lob });
  } else loosen(g, b.vx * 0.5, 0, b.vz * 0.5, 0.05);
}

function fall(g, dt) {
  const b = g.ball;
  b.vy -= G * dt;
  let nx = b.x + b.vx * dt, ny = b.y + b.vy * dt, nz = b.z + b.vz * dt;
  if (ny < BALL_R) {
    ny = BALL_R;
    if (b.vy < -1.2) { emit(g, 'bounce', { v: -b.vy }); b.vy = -b.vy * 0.72; } else b.vy = 0;
    b.vx *= 0.985; b.vz *= 0.985;
  }
  if (b.vy === 0 && ny <= BALL_R) {                    // rolling
    const k = Math.max(0, 1 - 1.3 * dt);
    b.vx *= k; b.vz *= k;
    if (Math.hypot(b.vx, b.vz) < 0.05) b.vx = b.vz = 0;
  }
  if (Math.abs(nx) > BOUND_X - BALL_R) { nx = Math.sign(nx) * (BOUND_X - BALL_R); if (Math.abs(b.vx) > 1.5) emit(g, 'fence', {}); b.vx = -b.vx * 0.5; }
  if (Math.abs(nz) > BOUND_Z - BALL_R) { nz = Math.sign(nz) * (BOUND_Z - BALL_R); if (Math.abs(b.vz) > 1.5) emit(g, 'fence', {}); b.vz = -b.vz * 0.5; }
  for (let s = 1; s >= -1; s -= 2) {
    // backboard: a thin pane facing the court
    const d0 = (b.x - s * BOARD.X) * s, d1 = (nx - s * BOARD.X) * s;
    if (Math.abs(nz) < BOARD.HALF_W + BALL_R && ny > BOARD.BOTTOM - BALL_R && ny < BOARD.TOP + BALL_R) {
      if (d0 <= -BALL_R && d1 > -BALL_R) { nx = s * (BOARD.X - BALL_R); b.vx = -b.vx * 0.6; emit(g, 'board', {}); }
      else if (d0 >= BALL_R && d1 < BALL_R) { nx = s * (BOARD.X + BALL_R); b.vx = -b.vx * 0.6; }
    }
    if (b.dead) continue;
    // rim: a ring of iron; push the ball off the nearest point of it
    const cx = s * RIM.X, hx = nx - cx, h = Math.hypot(hx, nz);
    if (h > 1e-4) {
      const rx = cx + (hx / h) * RIM.R, rz = (nz / h) * RIM.R;
      const dx = nx - rx, dy = ny - RIM.H, dz = nz - rz, dd = Math.hypot(dx, dy, dz), min = BALL_R + 0.015;
      if (dd < min && dd > 1e-5) {
        const ux = dx / dd, uy = dy / dd, uz = dz / dd, vn = b.vx * ux + b.vy * uy + b.vz * uz;
        nx = rx + ux * min; ny = RIM.H + uy * min; nz = rz + uz * min;
        if (vn < 0) { b.vx -= 1.55 * vn * ux; b.vy -= 1.55 * vn * uy; b.vz -= 1.55 * vn * uz; if (vn < -1) emit(g, 'rim', {}); }
      }
    }
    // and now and then it rattles in
    if (b.y > RIM.H && ny <= RIM.H && h < RIM.R - 0.04 && g.phase === 'live') {
      const team = s === 1 ? 0 : 1;
      scoreBasket(g, team, 2, b.lastTeam === team ? b.shooter : -1, 'tip', {});
      b.dead = true;
    }
  }
  b.x = nx; b.y = ny; b.z = nz;
}

function pickUp(g) {
  const b = g.ball;
  if (b.free > 0 || b.dead || g.phase !== 'live') return;
  let best = null, bd = Infinity;
  for (const p of g.players) {
    const air = p.st === 'block';
    if (!(p.st === 'free' || air)) continue;
    if (b.y > (air ? p.y + P.REACH + 0.3 : P.REACH - 0.2) || b.y < p.y - 0.2) continue;
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    if (d < (air ? 0.8 : 0.6) && d < bd) { bd = d; best = p; }
  }
  if (!best) return;
  const board = b.fromShot, off = best.team === b.lastTeam;
  giveBall(g, best);
  if (board) { emit(g, 'rebound', { by: best.id, off }); if (off) g.shotClock = OFF_REBOUND_CLOCK; } else emit(g, 'pickup', { by: best.id });
}

export function stepBall(g, dt) {
  const b = g.ball;
  if (b.free > 0) b.free -= dt;
  if (b.st === 'held') {
    const p = g.players[b.holder];
    b.x = p.x + Math.sin(p.face) * 0.3; b.z = p.z + Math.cos(p.face) * 0.3; b.y = p.y + 1;
  } else if (b.st === 'shot') flyShot(g, dt);
  else if (b.st === 'pass') flyPass(g, dt);
  else { fall(g, dt); pickUp(g); }
}
