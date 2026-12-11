// How a move is played out on the board: who walks where, and, when something is taken, the fight.
// Each kind of piece takes in its own way:
//   pawn    a straight right                      knight  lands on top of it
//   bishop  a roundhouse kick                     rook    runs straight through it
//   queen   lifts it off the board from afar      king    one backhand, and it falls apart
import { smooth } from '../anim/poses.js';
import { punch, kick, barge, leap, land, cast, flick, recoil, flail, float } from './moves.js';

const out = (u) => 1 - (1 - u) * (1 - u);
const glide = (u) => u + (smooth(u) - u) * 0.6;

/** Things that happen at set times. update(dt) plays them; it returns true once all are done. */
export class Timeline {
  constructor() { this.t = 0; this.tracks = []; this.end = 0; this.sorted = false; }
  /** From t0, for dur seconds, call fn(u) with u going 0..1. start and end run once each. Returns when it ends. */
  add(t0, dur, fn, { start, end } = {}) {
    this.tracks.push({ t0, t1: t0 + dur, fn, start, end, on: false, done: false });
    this.end = Math.max(this.end, t0 + dur); this.sorted = false;
    return t0 + dur;
  }
  call(t, fn) { return this.add(t, 0, null, { start: fn }); }
  update(dt) {
    if (!this.sorted) { this.tracks.sort((a, b) => a.t0 - b.t0); this.sorted = true; }
    this.t += dt;
    for (const k of this.tracks) {
      if (k.done || this.t < k.t0) continue;
      if (!k.on) { k.on = true; if (k.start) k.start(); }
      if (k.fn) k.fn(k.t1 > k.t0 ? Math.min(1, (this.t - k.t0) / (k.t1 - k.t0)) : 1);
      if (this.t >= k.t1) { k.done = true; if (k.end) k.end(); }
    }
    return this.t >= this.end;
  }
}

/** Walk or run in a straight line. Returns when it arrives. */
function walk(tl, a, x0, z0, x1, z1, t0, speed) {
  const d = Math.hypot(x1 - x0, z1 - z0);
  if (d < 0.02) return t0;
  return tl.add(t0, Math.max(0.16, d / speed), (u) => { const e = glide(u); a.x = x0 + (x1 - x0) * e; a.z = z0 + (z1 - z0) * e; }, {
    start() { a.face(x1 - x0, z1 - z0); a.pup.go(speed / a.size); },
    end() { a.pup.stand(); },
  });
}
/** Jump in an arc, `h` metres high at the top. Returns when it lands. */
function hop(ctx, tl, a, x0, z0, x1, z1, t0, dur, h) {
  return tl.add(t0, dur, (u) => {
    const air = Math.max(0, (u - 0.12) / 0.88);
    a.x = x0 + (x1 - x0) * air; a.z = z0 + (z1 - z0) * air; a.oy = 4 * h * air * (1 - air);
  }, {
    start() { a.face(x1 - x0, z1 - z0); a.pup.play(leap, dur, { hold: true }); },
    end() { a.oy = 0; a.pup.play(land, 0.4); ctx.fx.ring(x1, z1, 1.1, 0xffffff, 0.35); ctx.sfx('thud'); },
  });
}
const speedFor = (d) => Math.min(6.5, 2.4 + 0.42 * d);

/** The victim is thrown: `far` metres along (dx, dz), `h` high, and breaks up where it comes down. */
function thrown(ctx, tl, v, t, dx, dz, far, h, dur) {
  tl.add(t, dur, (u) => { v.ox = dx * far * u; v.oz = dz * far * u; v.oy = 4 * h * u * (1 - u) + 0.25 * u; v.spin = 7 * u; }, {
    start() { v.pup.play(flail, 9, { hold: true }); v.mark = false; },
    end() { ctx.shatter(v, { vx: dx * far / dur * 0.6, vz: dz * far / dur * 0.6, up: 2 }); },
  });
}

const STYLE = {
  // walk up, hit, step onto the square
  p(ctx, tl, a, v, A, B, T, move = punch, dur = 0.55, at = 0.42) {
    const [dx, dz] = unit(B[0] - A[0], B[1] - A[1]), sx = B[0] - dx * 0.9, sz = B[1] - dz * 0.9;
    let t = walk(tl, a, A[0], A[1], sx, sz, 0, 4.2);
    ctx.fightCam(tl, Math.max(0, t - 0.35), B, dx, dz);
    const hit = t + dur * at;
    tl.call(t, () => { a.face(dx, dz); a.pup.play(move, dur); });
    tl.add(hit, 0.28, (u) => { v.ox = dx * 0.45 * out(u); v.oz = dz * 0.45 * out(u); }, { start() { v.pup.play(recoil, 0.5, { hold: true }); ctx.sfx('hit'); ctx.shake(0.1); ctx.fx.ring(B[0], B[1], 0.9, 0xffe9a8, 0.3); } });
    tl.call(hit + 0.32, () => ctx.shatter(v, { vx: dx * 2.4, vz: dz * 2.4 }));
    return walk(tl, a, sx, sz, T[0], T[1], t + dur + 0.05, 2.6);
  },
  // a kick that sends it flying off to the side
  b(ctx, tl, a, v, A, B, T) {
    const [dx, dz] = unit(B[0] - A[0], B[1] - A[1]), sx = B[0] - dx * 0.95, sz = B[1] - dz * 0.95, dur = 0.7;
    let t = walk(tl, a, A[0], A[1], sx, sz, 0, speedFor(Math.hypot(B[0] - A[0], B[1] - A[1])));
    ctx.fightCam(tl, Math.max(0, t - 0.35), B, dx, dz);
    const hit = t + dur * 0.5, side = B[0] * dz - B[1] * dx >= 0 ? 1 : -1;       // away from the middle of the board
    tl.call(t, () => { a.face(dx, dz); a.pup.play(kick, dur); });
    tl.call(hit, () => { ctx.sfx('hit'); ctx.shake(0.16); ctx.fx.ring(B[0], B[1], 1, 0xffe9a8, 0.3); });
    thrown(ctx, tl, v, hit, (dz * side + dx * 0.4) * 0.93, (-dx * side + dz * 0.4) * 0.93, 3, 1.1, 0.55);
    return walk(tl, a, sx, sz, T[0], T[1], t + dur + 0.05, 2.6);
  },
  // never slows down
  r(ctx, tl, a, v, A, B, T) {
    const d = Math.hypot(B[0] - A[0], B[1] - A[1]), [dx, dz] = unit(B[0] - A[0], B[1] - A[1]), speed = 7.5, hit = Math.max(0, (d - 1) / speed);
    ctx.fightCam(tl, Math.max(0, hit - 0.5), B, dx, dz);
    const t = walk(tl, a, A[0], A[1], T[0], T[1], 0, speed);
    tl.call(Math.max(0, hit - 0.3), () => a.pup.play(barge, 9, { hold: true }));
    tl.call(hit, () => { ctx.sfx('slam'); ctx.shake(0.3); ctx.fx.ring(B[0], B[1], 1.5, 0xffffff, 0.4); });
    thrown(ctx, tl, v, hit, dx, dz, 4.6, 1.7, 0.75);
    tl.call(t, () => { a.pup.stop(); });
    return t + 0.25;
  },
  // comes down on top of it
  n(ctx, tl, a, v, A, B, T) {
    const [dx, dz] = unit(B[0] - A[0], B[1] - A[1]), dur = 0.85;
    ctx.fightCam(tl, 0.1, B, dx, dz);
    const t = hop(ctx, tl, a, A[0], A[1], T[0], T[1], 0, dur, 2.1);
    tl.add(t - 0.07, 0.08, (u) => { v.squash = 1 - 0.92 * u; }, { end() { ctx.shake(0.32); ctx.sfx('slam'); ctx.fx.ring(B[0], B[1], 1.8, 0xffffff, 0.45); ctx.shatter(v, { out: 4.2, up: 1.2 }); } });
    return t + 0.45;
  },
  // from a distance: up it goes
  q(ctx, tl, a, v, A, B, T) {
    const d = Math.hypot(B[0] - A[0], B[1] - A[1]), [dx, dz] = unit(B[0] - A[0], B[1] - A[1]), keep = Math.min(d, 2.3);
    const sx = B[0] - dx * keep, sz = B[1] - dz * keep;
    let t = walk(tl, a, A[0], A[1], sx, sz, 0, 3.4);
    ctx.fightCam(tl, Math.max(0, t - 0.3), [B[0] - dx * keep / 2, B[1] - dz * keep / 2], dx, dz);
    tl.call(t, () => { a.face(dx, dz); a.pup.play(cast, 1.55); });
    tl.add(t + 0.22, 1.1, (u) => { v.oy = 2.4 * u * u; v.spin = 10 * u * u; v.grow = 1 - 0.7 * u * u; }, {
      start() { ctx.fx.beam(B[0], B[1], 1.25); ctx.sfx('zap'); v.pup.play(float, 9, { hold: true }); v.mark = false; },
      end() { ctx.shatter(v, { out: 1.6, up: 5, n: 60, size: 0.05 }); },
    });
    return walk(tl, a, sx, sz, T[0], T[1], t + 1.6, 2.8);
  },
  // one backhand; it comes apart where it stands
  k(ctx, tl, a, v, A, B, T) {
    const [dx, dz] = unit(B[0] - A[0], B[1] - A[1]), sx = B[0] - dx * 0.95, sz = B[1] - dz * 0.95, dur = 0.75;
    let t = walk(tl, a, A[0], A[1], sx, sz, 0, 2.3);
    ctx.fightCam(tl, Math.max(0, t - 0.35), B, dx, dz);
    const hit = t + dur * 0.42;
    tl.call(t, () => { a.face(dx, dz); a.pup.play(flick, dur); });
    tl.call(hit, () => { v.pup.play(recoil, 0.4, { hold: true }); ctx.sfx('hit'); });
    tl.call(hit + 0.24, () => ctx.shatter(v, { out: 0.7, up: 0.3 }));
    return walk(tl, a, sx, sz, T[0], T[1], t + dur + 0.1, 2.3);
  },
};
function unit(x, z) { const d = Math.hypot(x, z) || 1; return [x / d, z / d]; }

/**
 * Lay out one move. rec: a move record from rules.js with its actors filled in: actor, victim,
 * rook (castling) and promoted (the new piece). ctx: what the stage offers (see stage.js).
 */
export function stageMove(ctx, rec) {
  const tl = new Timeline(), a = rec.actor, v = rec.victim, A = ctx.at(rec.from), T = ctx.at(rec.to);
  const d = Math.hypot(T[0] - A[0], T[1] - A[1]);
  let t;
  if (rec.castle) {
    const R0 = ctx.at(rec.castle.rookFrom), R1 = ctx.at(rec.castle.rookTo);
    t = walk(tl, a, A[0], A[1], T[0], T[1], 0, 3.2);
    t = hop(ctx, tl, rec.rook, R0[0], R0[1], R1[0], R1[1], t - 0.1, 0.6, 1.3) + 0.3;
    tl.call(t, () => rec.rook.face(0, ctx.forward(rec.rook.color)));
  } else if (v && ctx.fights === 'full') {
    t = STYLE[rec.captured && rec.capturedSquare !== rec.to ? 'p' : a.type](ctx, tl, a, v, A, ctx.at(rec.capturedSquare), T);
    tl.call(t, () => ctx.cam.release());
  } else {
    t = a.type === 'n' ? hop(ctx, tl, a, A[0], A[1], T[0], T[1], 0, 0.5 + 0.04 * d, 1.5) + 0.2 : walk(tl, a, A[0], A[1], T[0], T[1], 0, speedFor(d));
    if (v) tl.call(Math.max(0, t - (a.type === 'n' ? 0.25 : 0.12)), () => { ctx.sfx('hit'); ctx.shatter(v, {}); });
    else if (a.type !== 'n') tl.call(0, () => ctx.sfx('step'));
  }
  if (rec.promoted) {
    const n = rec.promoted;
    tl.add(t, 0.4, (u) => { a.grow = 1 - u; }, { start() { ctx.fx.beam(T[0], T[1], 1, 0xffe08a); ctx.sfx('promote'); a.mark = false; }, end() { a.state = 'gone'; } });
    t = tl.add(t + 0.35, 0.45, (u) => { n.grow = out(u); }, { start() { n.state = 'board'; n.place(T[0], T[1], a.yaw); n.grow = 0; }, end() { n.pup.once('greet4'); } });
    tl.call(t, () => n.face(0, ctx.forward(n.color)));
  }
  tl.call(t, () => a.face(0, ctx.forward(a.color)));
  tl.add(t, 0.25, null);                                       // a beat for the turn before the next move
  return tl;
}
