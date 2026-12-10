// Turns one player's simulation state into a pose, every frame.
//
// Bailey's clips carry the running, standing and celebrating. The basketball moves are made here,
// ball first: each move says where the ball is, the hands are put on it by IK, and the body is
// shaped around that. A Meebit's arms are short (0.37 m to the wrist, under a head 0.42 m wide), so
// the ball lives close: dribbled at the hip, shot from beside the ear, dunked at full stretch.
// Everything is in model metres in the Meebit's own space: +Y up, +Z forward, +X its left.
import { B, newPose, copyPose, blendPose, fk } from './skeleton.js';
import { sampleClip, clipInfo } from './motions.js';
import { qaxis, qmul } from './qmath.js';
import { HAND, armIK, legIK, setTorso, smooth, mix } from './poses.js';
import { BALL_R, SHOT, DUNK, LAYUP, PASS, STEAL } from '../sim/constants.js';

/** The ball's radius in model metres at the game's usual scale. */
export const BALL = BALL_R / 1.2;
const GAITS = ['walk4', 'run3', 'run2', 'run1'];
const CELEBRATE = ['greet1', 'greet2', 'greet3', 'present1'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const bell = (u) => Math.sin(Math.PI * clamp(u, 0, 1));

export class Animator {
  /** rig: from makeRig or bindRig. lib: loadMotions(). scale: world metres per model metre. */
  constructor(rig, lib, scale = 1.2) {
    this.rig = rig; this.lib = lib; this.scale = scale; this.r = BALL_R / scale;
    this.pose = newPose(); this.T = newPose(); this.from = newPose();
    this.J = new Float32Array(75); this.q = new Float32Array(12);
    this.clip = 'idle3'; this.time = 0; this.key = ''; this.fade = 1; this.stT = 0; this.relT = -1;
    this.ball = null; this.ballV = [0, 0, 0]; this.yaw = 0;
    this.side = -1; this.sideF = -1;        // which hand has the ball: -1 right, +1 left
    this.drib = 0; this.shuf = 0; this.ref = null;         // ref: the chest's place, smoothed, that the dribble hangs from
    const r = rig.rest;
    this.W = rig.shoulderW; this.SH = rig.shoulderH; this.A = rig.armLen;
    this.hipX = r[B.thigh_l * 3]; this.ankle = r[B.foot_l * 3 + 1];
    this.top = this.SH - 0.8 * this.A - HAND - this.r;       // the ball's centre at the top of a dribble, standing square
  }

  // ---- small tools ----------------------------------------------------------------------------

  /** A turn of the trunk: pitch forward, roll to the right, twist to the left. Written to this.q[0..3]. */
  turn(pitch, roll = 0, twist = 0) {
    const q = this.q;
    qaxis(q, 0, 1, 0, 0, pitch);
    if (roll) { qaxis(q, 4, 0, 0, 1, roll); qmul(q, 0, q, 0, q, 4); }
    if (twist) { qaxis(q, 4, 0, 1, 0, twist); qmul(q, 0, q, 4, q, 0); }
    return q;
  }
  /** Drop and shift the hips, lean the trunk, then work out where the shoulders and hips ended up. */
  body(drop, pitch, roll = 0, twist = 0, shiftX = 0, shiftZ = 0) {
    const T = this.T;
    T.off[0] = shiftX; T.off[1] = -drop; T.off[2] = shiftZ;
    setTorso(T, this.turn(pitch, roll, twist));
    fk(this.rig, T, this.J);
  }
  /** Ankles: each (out from the hip line, up from standing, forward). */
  feet(lOut, lUp, lFwd, rOut, rUp, rFwd) {
    legIK(this.rig, this.T, this.J, 'l', this.hipX + lOut, this.ankle + lUp, lFwd);
    legIK(this.rig, this.T, this.J, 'r', -this.hipX - rOut, this.ankle + rUp, rFwd);
  }
  wrist(side, x, y, z, px, py, pz) { armIK(this.rig, this.T, this.J, side, x, y, z, px, py, pz); }
  /** A hand on the ball: the wrist sits a palm and a radius from its centre, along (nx, ny, nz). */
  grip(side, bx, by, bz, nx, ny, nz) {
    const k = (this.r + HAND) / (Math.hypot(nx, ny, nz) || 1);
    this.wrist(side, bx + nx * k, by + ny * k, bz + nz * k);
  }
  hold(x, y, z) { this.ballV[0] = x; this.ballV[1] = Math.max(y, this.r); this.ballV[2] = z; this.ball = this.ballV; }
  clipPose(name, time) { sampleClip(this.lib, name, this.rig.bodyType, time, this.T); }
  refade() { copyPose(this.from, this.pose); this.fade = 0; }

  // ---- on his feet -----------------------------------------------------------------------------

  /** Pick the gait whose natural speed is nearest and play it at the rate that matches the feet to the floor. */
  loco(speed, dt) {
    const type = this.rig.bodyType;
    let clip = 'idle3', rate = 1;
    if (speed > 0.3) {
      let best = Infinity;
      for (const g of GAITS) {
        const s = clipInfo(this.lib, g, type).speed, e = Math.abs(Math.log(speed / s));
        if (e < best) { best = e; clip = g; rate = clamp(speed / s, 0.55, 1.9); }
      }
    }
    if (clip !== this.clip) { this.refade(); this.clip = clip; }
    this.time += dt * rate;
    this.clipPose(clip, this.time);
  }

  dribble(p, g, speed, dt) {
    // keep the ball on the side away from the nearest defender
    let lx = 0, nd = 2.6;
    for (const o of g.players) {
      if (o.team === p.team) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < nd) { nd = d; lx = (o.x - p.x) * Math.cos(p.face) - (o.z - p.z) * Math.sin(p.face); }
    }
    if (Math.abs(lx) > 0.35) this.side = lx > 0 ? -1 : 1;
    this.sideF += clamp(this.side - this.sideF, -dt * 7, dt * 7);
    this.drib += dt * (1.75 + 0.28 * speed);
    const bounce = Math.abs(Math.cos(Math.PI * this.drib)), J = this.J, l = B.upperarm_l * 3, r = B.upperarm_r * 3;
    fk(this.rig, this.T, J);
    // the bounce hangs from the chest, followed loosely so a pumping run does not shake the ball about
    const cx = (J[l] + J[r]) / 2, cy = (J[l + 1] + J[r + 1]) / 2, cz = (J[l + 2] + J[r + 2]) / 2;
    if (!this.ref) this.ref = [cx, cy, cz];
    const k = Math.min(1, dt * 9), ref = this.ref;
    ref[0] += (cx - ref[0]) * k; ref[1] += (cy - ref[1]) * k; ref[2] += (cz - ref[2]) * k;
    const top = ref[1] - 0.8 * this.A - HAND - this.r;
    let bx = ref[0] + this.sideF * (this.W + 0.1), by = this.r + (top - this.r) * bounce, bz = ref[2] + 0.11 + 0.02 * speed;
    // the hand rides the ball near the top of the bounce and waits for it the rest of the time
    let wx = bx, wy = Math.max(by, top - 0.09) + this.r + HAND, wz = bz;
    const s = this.sideF > 0 ? l : r, dx = wx - J[s], dy = wy - J[s + 1], dz = wz - J[s + 2], d = Math.hypot(dx, dy, dz), lim = 0.97 * this.A;
    if (d > lim) {
      // a swinging shoulder can carry the hand out of reach of the ball's line: near the top, the ball comes to the hand
      const f = lim / d, w = bounce * bounce, nx = J[s] + dx * f, ny = J[s + 1] + dy * f, nz = J[s + 2] + dz * f;
      bx += (nx - wx) * w; by += (ny - wy) * w; bz += (nz - wz) * w;
      wx = nx; wy = ny; wz = nz;
    }
    this.wrist(this.sideF > 0 ? 'l' : 'r', wx, wy, wz);
    this.hold(bx, by, bz);
  }

  /** Standing over the ball: knees bent, chest forward, ready to go either way. */
  threat(dt) {
    this.clipPose('idle3', this.time += dt);
    this.body(0.05, 0.16);
    this.feet(0.05, 0, 0.04, 0.05, 0, -0.05);
  }

  /** Defensive stance: low, wide, arms out, shuffling. */
  guard(speed, dt) {
    this.clipPose('idle3', this.time += dt);
    this.shuf += dt * (2 + speed * 3.2);
    const k = Math.min(1, speed / 1.5), a = Math.sin(this.shuf) * k, b = Math.cos(this.shuf) * k;
    this.body(0.07 + 0.015 * Math.abs(a), 0.2);
    this.feet(0.1 + 0.06 * a, 0.05 * Math.max(0, b), 0.02, 0.1 - 0.06 * a, 0.05 * Math.max(0, -b), 0.02);
    this.wrist('l', this.W + 0.27, this.SH - 0.2, 0.12);
    this.wrist('r', -this.W - 0.27, this.SH - 0.2, 0.12);
  }

  // ---- with the ball ----------------------------------------------------------------------------

  shoot(p, has) {
    const t = p.t, W = this.W, SH = this.SH, up = p.y / this.scale;
    if (p.rel && this.relT < 0) this.relT = t;
    this.clipPose('idle3', this.time);
    const e = smooth((t - 0.02) / (SHOT.PERFECT - 0.02)), tuck = Math.min(0.09, up * 0.3);
    this.body(up > 0.01 ? 0 : 0.09 * smooth(t / SHOT.JUMP), -0.1 * e);
    this.feet(0.02, tuck, -0.02, 0.02, tuck * 0.5, 0.05);
    if (this.relT < 0) {
      // the ball climbs from the chest to the set point by the right ear: right hand under, left hand steadying
      const wx = mix(-0.1, -(W - 0.08), e), wy = mix(0.86, SH + 0.27, e), wz = mix(0.2, 0.17, e), k = this.r + HAND;
      const bx = wx + 0.2 * k, by = wy + 0.78 * k, bz = wz + 0.59 * k;
      this.wrist('r', wx, wy, wz, -0.8, -0.5, 0.2);
      this.grip('l', bx, by, bz, 0.85, -0.35, 0.25);
      if (has) this.hold(bx, by, bz);
    } else {
      // follow through: the arm stays long toward the rim, then comes down
      const k = 1 - smooth((t - this.relT - 0.2) / 0.25);
      this.wrist('r', mix(-W - 0.05, -(W - 0.1), k), mix(SH - 0.3, SH + 0.25, k), mix(0.1, 0.27, k));
      this.wrist('l', W + 0.06, SH - 0.26, 0.12);
    }
  }

  layup(p, has) {
    const u = clamp(p.t / LAYUP.T, 0, 1), e = smooth(p.t / LAYUP.RELEASE), W = this.W, SH = this.SH, air = bell(u);
    this.clipPose('idle3', this.time);
    this.body(0, 0.18 * (1 - e));
    this.feet(0, 0.02 * air, -0.1 * air, 0.02, 0.26 * air, 0.2 * air);      // right knee drives, left leg trails
    const wx = -W + 0.03, wy = mix(0.8, SH + 0.32, e), wz = mix(0.16, 0.15, e), k = this.r + HAND;
    this.wrist('r', wx, wy, wz);
    this.wrist('l', W + 0.12, SH - 0.22, 0.14);
    if (has && !p.rel) this.hold(wx + 0.1 * k, wy + 0.9 * k, wz + 0.42 * k);
  }

  dunk(p, has) {
    const u = clamp(p.t / (p.dur || 0.6), 0, 1), v = p.v, W = this.W, SH = this.SH;
    const air = clamp((p.y / this.scale) / 0.5, 0, 1), cock = smooth(u / 0.45), slam = smooth((u - 0.72) / 0.26), k = this.r + HAND;
    this.clipPose('run1', this.time);
    this.body(0.06 * (1 - air), mix(-0.28 * cock, 0.3, slam));
    this.feet(0.03, 0.2 * air, mix(-0.1, 0.12, slam) * air, 0.03, 0.26 * air, mix(0.08, -0.14, slam) * air);
    if (v === 3) this.yaw = 2 * Math.PI * smooth(u / 0.92);                 // the Heat Check dunk turns all the way round
    if (v === 2 || v === 4) {
      // two hands: up in front of the face, then down through the rim. On an alley-oop they wait up there for the lob.
      const by = mix(mix(0.95, SH + 0.34, cock), SH + 0.22, slam), bz = mix(0.2, 0.34, slam);
      this.grip('l', 0, by, bz, 1, -0.15, -0.35);
      this.grip('r', 0, by, bz, -1, -0.15, -0.35);
      if (has) this.hold(0, by, bz);
      return;
    }
    // one hand: cocked back by the ear (further for the tomahawk), then thrown down
    const back = v >= 1 ? 0.2 : 0.08;
    const wx = mix(-W - 0.06, -W + 0.1, slam), wy = mix(mix(0.8, SH + 0.2, cock), SH + 0.3, slam), wz = mix(mix(0.15, -back, cock), 0.27, slam);
    this.wrist('r', wx, wy, wz, -0.7, -0.6, -0.3);
    this.wrist('l', W + 0.2, SH - 0.08 + 0.12 * cock, 0.12);
    if (has) this.hold(wx + 0.05 * k, wy + mix(0.92, 0.35, slam) * k, wz + mix(0.4, 0.93, slam) * k);
  }

  hang(p) {
    const t = p.t, W = this.W, SH = this.SH, on = t < DUNK.HANG ? 1 : 1 - smooth((t - DUNK.HANG) / 0.18), sw = Math.sin(t * 9) * Math.exp(-t * 2.5);
    this.clipPose('idle3', this.time);
    this.body(0, 0.25 * on + 0.2 * sw);
    this.feet(0.02, 0.1 * on, 0.14 * on + 0.16 * sw, 0.02, 0.14 * on, 0.06 * on + 0.16 * sw);
    this.wrist('r', mix(-W - 0.08, -W + 0.1, on), mix(SH - 0.3, SH + 0.3, on), mix(0.1, 0.27, on));
    this.wrist('l', W + 0.16, SH - 0.2 + 0.15 * on, 0.14);
  }

  pass(p, has) {
    const e = smooth(p.t / PASS.RELEASE), y = 0.97;
    this.clipPose('idle3', this.time);
    this.body(0.03, 0.12 * e);
    this.feet(0.04, 0, -0.06, 0.04, 0, 0.1 * e);
    const bz = mix(0.2, 0.38, e);
    this.grip('l', 0, y, bz, 1, 0, -0.45);
    this.grip('r', 0, y, bz, -1, 0, -0.45);
    if (has && !p.rel) this.hold(0, y, bz);
    else if (p.rel) { this.wrist('l', 0.1, y + 0.02, 0.36); this.wrist('r', -0.1, y + 0.02, 0.36); }
  }

  /** A reach for the ball: lunge on the right foot, swipe the right hand across low. */
  steal(p) {
    const u = clamp(p.t / STEAL.T, 0, 1), go = bell(u), sweep = smooth((p.t - STEAL.FROM * 0.5) / (STEAL.TO - STEAL.FROM * 0.5)), W = this.W, SH = this.SH;
    this.clipPose('idle3', this.time);
    this.body(0.1 * go, 0.42 * go, 0, -0.35 * go * (sweep - 0.5));
    this.feet(0.08, 0, -0.1 * go, 0.06, 0.03 * go, 0.26 * go);
    this.wrist('r', mix(-W - 0.2, -W + 0.3, sweep), SH - 0.3 - 0.06 * go, mix(0.12, 0.34, go), -0.6, -0.6, -0.4);
    this.wrist('l', W + 0.14, SH - 0.22, -0.14 * go);
  }

  /** Any jump without the ball: block, rebound. Arms as high as a Meebit's go, clear of the head. */
  jump(p) {
    const up = p.y / this.scale, air = clamp(up / 0.3, 0, 1), W = this.W, SH = this.SH;
    this.clipPose('idle3', this.time);
    this.body(0.09 * (1 - air), -0.06 * air);
    this.feet(0.02, 0.05 * air, -0.04 * air, 0.02, 0.02 * air, 0.03 * air);
    this.wrist('l', W + 0.11, SH + 0.34 * air - 0.2 * (1 - air), 0.09, 0.9, -0.2, -0.4);
    this.wrist('r', -W - 0.11, SH + 0.34 * air - 0.2 * (1 - air), 0.09, -0.9, -0.2, -0.4);
  }

  trick(p, has) {
    const u = clamp(p.t / (p.dur || 0.4), 0, 1), v = p.v, W = this.W, SH = this.SH, r = this.r, go = bell(u), e = smooth(u);
    this.clipPose('idle3', this.time);
    let bx, by, bz;
    if (v <= 1) {
      // crossover: the ball changes hands on one low bounce in front, the hips drop and lean the way he is going
      const to = v === 0 ? 1 : -1, x0 = this.sideF === to ? -to : this.sideF;
      this.side = to; if (u > 0.5) this.sideF = to;
      this.body(0.1 * go, 0.2, -0.3 * to * go, 0, 0.05 * to * go);
      this.feet(0.1 + (to > 0 ? 0.12 * go : 0), 0, 0.04, 0.1 + (to < 0 ? 0.12 * go : 0), 0, 0.04);
      bx = mix(x0, to, e) * (W + 0.1); by = r + (this.top - r) * Math.abs(Math.cos(Math.PI * u)); bz = 0.2 + 0.08 * go;
      const hy = Math.max(by, this.top - 0.09) + r + HAND;
      if (u < 0.4) this.wrist(x0 > 0 ? 'l' : 'r', bx, hy, bz); else if (u > 0.6) this.wrist(to > 0 ? 'l' : 'r', bx, hy, bz);
    } else if (v === 2) {
      // spin: a full turn with the ball tucked on the outside hip
      const s = this.sideF > 0 ? 1 : -1;
      this.yaw = -s * 2 * Math.PI * e;
      this.body(0.09 * go, 0.16, -0.12 * s * go);
      this.feet(0.06, 0.04 * go * (s > 0 ? 1 : 0), 0.03, 0.06, 0.04 * go * (s < 0 ? 1 : 0), 0.03);
      bx = s * (W + 0.08); by = r + (this.top - 0.06 - r) * Math.abs(Math.cos(Math.PI * u)); bz = 0.08;
      this.wrist(s > 0 ? 'l' : 'r', bx, Math.max(by, this.top - 0.12) + r + HAND, bz);
    } else if (v === 3) {
      // step-back: a hop away from him, the ball gathered up toward the shot
      this.body(0.04 - 0.05 * go, -0.2 * go, 0, 0, 0, 0);
      this.feet(0.05, 0.05 * go, 0.1 * (1 - e), 0.05, 0.1 * go, -0.14 * go);
      const s = this.sideF > 0 ? 1 : -1;
      bx = mix(s * (W + 0.1), -0.06, e); by = mix(this.top, 0.9, e); bz = mix(0.13, 0.22, e);
      this.grip('r', bx, by, bz, -0.6, -0.6, -0.5);
      this.grip('l', bx, by, bz, 0.85, -0.3, -0.3);
    } else {
      // showtime: through the legs and back, low and wide
      const half = u < 0.5 ? u * 2 : (u - 0.5) * 2, from = u < 0.5 ? -1 : 1;
      this.body(0.17, 0.3, 0.06 * Math.sin(u * 4 * Math.PI));
      this.feet(0.2, 0, 0.1, 0.2, 0, -0.1);
      bx = mix(from, -from, smooth(half)) * (W + 0.08); by = r + (0.34 - r) * Math.abs(Math.cos(Math.PI * half)); bz = u < 0.5 ? mix(0.14, -0.1, half) : mix(-0.1, 0.14, half);
      const near = half < 0.5 ? from : -from;
      this.wrist(near > 0 ? 'l' : 'r', near * (W + 0.08), Math.max(by, 0.26) + r + HAND, bz);
      this.wrist(near > 0 ? 'r' : 'l', -near * (W + 0.2), SH - 0.02, 0.1);
      this.sideF = this.side = near;
    }
    if (has) this.hold(bx, by, bz);
  }

  stun(p) {
    const u = clamp(p.t / (p.dur || 1), 0, 1), W = this.W, SH = this.SH;
    this.clipPose('idle3', this.time);
    if (p.v === 1) {
      // ankles gone: down on the seat of his pants, then back up
      const down = smooth(u / 0.3) * (1 - smooth((u - 0.7) / 0.3)), drop = (this.rig.hipH - 0.14) * down;
      this.body(drop, -0.55 * down, 0, 0, 0, -0.22 * down);
      this.feet(0.06, 0.02 * down, 0.34 * down, 0.06, 0.02 * down, 0.26 * down);
      this.wrist('l', W + 0.12, mix(SH - 0.3, 0.1, down), mix(0.05, -0.42, down), 0.5, 0.2, -1);
      this.wrist('r', -W - 0.12, mix(SH - 0.3, 0.1, down), mix(0.05, -0.42, down), -0.5, 0.2, -1);
      return;
    }
    // knocked out of the air: arms and legs everywhere
    const f = Math.sin(p.t * 16);
    this.body(0, -0.4);
    this.feet(0.1, 0.12 + 0.05 * f, 0.22, 0.1, 0.12 - 0.05 * f, 0.1);
    this.wrist('l', W + 0.3, SH + 0.1 + 0.08 * f, -0.05);
    this.wrist('r', -W - 0.3, SH + 0.1 - 0.08 * f, -0.05);
  }

  // ---- every frame -----------------------------------------------------------------------------

  /**
   * p: one player from the game state. g: the whole game state (for the ball and the other players).
   * Returns this, with .pose, .ball ([x, y, z] in his own space while he holds it, else null) and
   * .yaw (extra turn on top of his facing, for spins).
   */
  update(p, dt, g) {
    const has = g.ball.st === 'held' && g.ball.holder === p.id, speed = Math.hypot(p.vx, p.vz) / this.scale;
    const free = p.st === 'free';
    const mode = !free ? '' : has ? (speed < 0.3 ? 'T' : 'L') : g.poss !== p.team && g.ball.st !== 'loose' && g.phase === 'live' && !p.tb && speed < 3.6 ? 'G' : 'L';
    const key = `${p.st}${p.st === 'trick' || p.st === 'dunk' || p.st === 'stun' ? p.v : ''}${has ? '+' : ''}${mode}`;
    if (key !== this.key) { if (this.key) this.refade(); this.key = key; this.stT = 0; this.relT = -1; if (!has) this.ref = null; }
    this.stT += dt; this.yaw = 0; this.ball = null;
    switch (p.st) {
      case 'shoot': this.shoot(p, has); break;
      case 'layup': this.layup(p, has); break;
      case 'dunk': this.dunk(p, has); break;
      case 'hang': this.hang(p); break;
      case 'pass': this.pass(p, has); break;
      case 'steal': this.steal(p); break;
      case 'block': this.jump(p); break;
      case 'trick': this.trick(p, has); break;
      case 'stun': this.stun(p); break;
      case 'cele': this.clipPose(CELEBRATE[p.id % CELEBRATE.length], this.stT % clipInfo(this.lib, CELEBRATE[p.id % CELEBRATE.length], this.rig.bodyType).duration); break;
      case 'sad': this.clipPose('idle5', this.stT); break;
      default:
        if (mode === 'G') this.guard(speed, dt);
        else { if (mode === 'T') this.threat(dt); else this.loco(speed, dt); if (has) this.dribble(p, g, speed, dt); }
    }
    if (this.fade < 1) { this.fade = Math.min(1, this.fade + dt / 0.11); blendPose(this.pose, this.from, this.T, smooth(this.fade)); } else copyPose(this.pose, this.T);
    return this;
  }
}

