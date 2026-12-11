// Turns what a piece is doing into a pose, every frame. Bailey's clips carry the standing, walking
// and cheering; the fighting is hand-made (moves.js) with the same tools the clips are written in:
// each bone's turn from the T-pose, limbs aimed by IK. Model metres: +Y up, +Z forward, +X its left.
import { B, newPose, copyPose, blendPose, fk } from '../anim/skeleton.js';
import { sampleClip, clipInfo } from '../anim/motions.js';
import { qaxis, qmul } from '../anim/qmath.js';
import { armIK, legIK, setTorso, smooth } from '../anim/poses.js';

const GAITS = ['walk4', 'run3', 'run2', 'run1'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Puppet {
  constructor(lib, seed = 0) {
    this.lib = lib; this.pose = newPose(); this.T = newPose(); this.from = newPose();
    this.J = new Float32Array(75); this.q = new Float32Array(12);
    this.idle = seed % 3 === 0 ? 'idle5' : 'idle3'; this.clip = this.idle;
    this.time = seed * 1.37; this.rate = 0.85 + (seed % 7) * 0.05;
    this.act = null; this.fade = 1; this.fadeT = 0.12; this.rig = null;
  }
  /** Call again whenever the figure's rig changes (its model arrived). */
  bind(rig) {
    const r = rig.rest;
    this.rig = rig; this.W = rig.shoulderW; this.SH = rig.shoulderH; this.A = rig.armLen; this.hipH = rig.hipH;
    this.hipX = r[B.thigh_l * 3]; this.ankle = r[B.foot_l * 3 + 1];
  }

  // ---- the tools a move is written with ---------------------------------------------------------
  /** A turn of the trunk: pitch forward, roll to the right, twist to the left. */
  turn(pitch, roll = 0, twist = 0) {
    const q = this.q;
    qaxis(q, 0, 1, 0, 0, pitch);
    if (roll) { qaxis(q, 4, 0, 0, 1, roll); qmul(q, 0, q, 0, q, 4); }
    if (twist) { qaxis(q, 4, 0, 1, 0, twist); qmul(q, 0, q, 4, q, 0); }
    return q;
  }
  /** Drop and shift the hips and lean the trunk; the limbs are placed after this. */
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
  /** Start this frame from a clip: the idle unless named. */
  base(name = this.idle) { sampleClip(this.lib, name, this.rig.bodyType, this.time, this.T); }

  // ---- what to do --------------------------------------------------------------------------------
  refade(t = 0.12) { copyPose(this.from, this.pose); this.fade = 0; this.fadeT = t; }
  stand() { if (this.clip !== this.idle) { this.refade(0.2); this.clip = this.idle; this.rate = 1; } }
  /** Walk or run at `speed` model metres a second: the nearest gait, played at the rate that keeps the feet on the floor. */
  go(speed) {
    let clip = GAITS[0], rate = 1, best = Infinity;
    for (const g of GAITS) {
      const s = clipInfo(this.lib, g, this.rig.bodyType).speed, e = Math.abs(Math.log(speed / s));
      if (e < best) { best = e; clip = g; rate = clamp(speed / s, 0.6, 2); }
    }
    if (clip !== this.clip) { this.refade(0.1); this.clip = clip; }
    this.rate = rate;
  }
  /** Play a hand-made move, fn(puppet, u 0..1, act), for `dur` seconds. hold: keep its last frame until stop(). */
  play(fn, dur, { hold = false, blend = 0.1 } = {}) { this.refade(blend); this.act = { fn, dur, t: 0, hold }; }
  /** Play one of Bailey's one-shot clips through, then go back to standing. */
  once(name) {
    const dur = clipInfo(this.lib, name, this.rig.bodyType).duration, lib = this.lib;
    this.play((P, u, a) => sampleClip(lib, name, P.rig.bodyType, a.t, P.T), dur, { blend: 0.2 });
  }
  stop() { if (this.act) { this.refade(0.18); this.act = null; } }

  update(dt) {
    this.time += dt * this.rate;
    const a = this.act;
    if (a) {
      a.t += dt;
      a.fn(this, clamp(a.t / a.dur, 0, 1), a);
      if (a.t >= a.dur && !a.hold) { this.act = null; this.refade(0.16); }
    } else sampleClip(this.lib, this.clip, this.rig.bodyType, this.time, this.T);
    if (this.fade < 1) { this.fade = Math.min(1, this.fade + dt / this.fadeT); blendPose(this.pose, this.from, this.T, smooth(this.fade)); }
    else copyPose(this.pose, this.T);
    return this.pose;
  }
}
