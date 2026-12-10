import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BONES, B, STANDIN_REST, makeRig, bodyTypeFromArm, newPose, fk } from '../src/anim/skeleton.js';
import { loadMotions, sampleClip, clipInfo } from '../src/anim/motions.js';
import { qaxis } from '../src/anim/qmath.js';

const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const vec = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
const lib = () => loadMotions(
  new Uint8Array(fs.readFileSync(new URL('../public/assets/motions.bin', import.meta.url))).buffer,
  JSON.parse(fs.readFileSync(new URL('../public/assets/motions.json', import.meta.url), 'utf8')),
);

test('body type comes from shoulder-to-wrist length', () => {
  assert.equal(bodyTypeFromArm(0.37), 'male');
  assert.equal(bodyTypeFromArm(0.34), 'female');
  assert.equal(bodyTypeFromArm(0.6), 'visitor');
});

test('the stand-in rig measures as a male Meebit', () => {
  const rig = makeRig(STANDIN_REST);
  assert.ok(near(rig.armLen, 0.37, 1e-6));
  assert.equal(rig.bodyType, 'male');
});

test('FK of the untouched pose returns the T-pose', () => {
  const rig = makeRig(STANDIN_REST);
  const out = new Float32Array(75);
  fk(rig, newPose(), out);
  for (let i = 0; i < 75; i++) assert.ok(near(out[i], rig.rest[i], 1e-6), `joint value ${i}`);
});

test('turning the left arm 90 degrees down hangs the hand straight below the shoulder', () => {
  const rig = makeRig(STANDIN_REST);
  const pose = newPose();
  for (const name of ['upperarm_l', 'lowerarm_l', 'hand_l']) qaxis(pose.q, B[name] * 4, 0, 0, 1, -Math.PI / 2);
  const out = new Float32Array(75);
  fk(rig, pose, out);
  const s = vec(out, B.upperarm_l), h = vec(out, B.hand_l);
  assert.ok(near(h[0], s[0]) && near(h[2], s[2]), 'hand is under the shoulder');
  assert.ok(near(h[1], s[1] - rig.armLen), 'at arm\'s length');
});

test('a pelvis offset moves the whole body', () => {
  const rig = makeRig(STANDIN_REST);
  const pose = newPose();
  pose.off[1] = -0.2;
  const out = new Float32Array(75);
  fk(rig, pose, out);
  assert.ok(near(vec(out, B.head)[1], vec(rig.rest, B.head)[1] - 0.2));
});

test('run1 keeps the kit\'s timing: 17 frame steps at 30 fps and 3.52 m/s for male', () => {
  const info = clipInfo(lib(), 'run1', 'male');
  assert.ok(near(info.duration, 17 / 30, 1e-6));
  assert.ok(near(info.speed, 3.52, 1e-6));
  assert.equal(info.loop, true);
});

test('every sampled turn is a unit quaternion', () => {
  const L = lib();
  const pose = newPose();
  for (const name of Object.keys(L.index.clips)) {
    for (const type of ['male', 'female', 'visitor']) {
      const { duration } = clipInfo(L, name, type);
      for (let k = 0; k <= 7; k++) {
        sampleClip(L, name, type, (duration * k) / 7.3, pose);
        for (let b = 0; b < BONES.length; b++) {
          const n = Math.hypot(pose.q[b * 4], pose.q[b * 4 + 1], pose.q[b * 4 + 2], pose.q[b * 4 + 3]);
          assert.ok(near(n, 1, 2e-3), `${name}/${type} bone ${BONES[b]} length ${n}`);
        }
      }
    }
  }
});

test('looping clips wrap without a seam', () => {
  const L = lib();
  const a = newPose(), b = newPose();
  for (const name of ['idle3', 'idle5', 'walk4', 'run1', 'run2', 'run3']) {
    const { duration } = clipInfo(L, name, 'male');
    sampleClip(L, name, 'male', 0.123, a);
    sampleClip(L, name, 'male', 0.123 + duration * 3, b);
    for (let i = 0; i < 100; i++) assert.ok(near(a.q[i], b.q[i], 2e-3), `${name} value ${i}`);
  }
});

test('in the idle the arms hang down and the Meebit stands upright (axes converted correctly)', () => {
  const L = lib();
  const rig = makeRig(STANDIN_REST);
  const pose = newPose();
  const out = new Float32Array(75);
  sampleClip(L, 'idle3', 'male', 0.5, pose);
  fk(rig, pose, out);
  for (const side of ['l', 'r']) {
    assert.ok(vec(out, B[`hand_${side}`])[1] < vec(out, B[`upperarm_${side}`])[1] - 0.25, `hand_${side} hangs below its shoulder`);
    assert.ok(vec(out, B[`foot_${side}`])[1] < 0.2, `foot_${side} is on the floor`);
  }
  assert.ok(vec(out, B.head)[1] > vec(out, B.pelvis)[1] + 0.25, 'head is well above the hips');
  assert.ok(vec(out, B.hand_l)[0] > 0 && vec(out, B.hand_r)[0] < 0, 'left hand stays on the left (+X)');
});

test('in the run the feet swing fore and aft along Z, the way the Meebit faces', () => {
  const L = lib();
  const rig = makeRig(STANDIN_REST);
  const pose = newPose();
  const out = new Float32Array(75);
  const { duration } = clipInfo(L, 'run1', 'male');
  let zMin = Infinity, zMax = -Infinity, xSpread = 0;
  for (let k = 0; k < 16; k++) {
    sampleClip(L, 'run1', 'male', (duration * k) / 16, pose);
    fk(rig, pose, out);
    const f = vec(out, B.foot_l);
    zMin = Math.min(zMin, f[2]); zMax = Math.max(zMax, f[2]);
    xSpread = Math.max(xSpread, Math.abs(f[0] - rig.rest[B.foot_l * 3]));
  }
  assert.ok(zMax - zMin > 0.4, `stride along Z is ${zMax - zMin}`);
  assert.ok(xSpread < 0.25, `sideways drift is ${xSpread}`);
});

// ---- basketball moves ---------------------------------------------------------------------
import { armIK, HAND } from '../src/anim/poses.js';
import { Animator, BALL } from '../src/anim/animator.js';
import { SHOT, TRICK, DUNK, STEAL, LAYUP, PASS } from '../src/sim/constants.js';

const dist3 = (a, i, x, y, z) => Math.hypot(a[i * 3] - x, a[i * 3 + 1] - y, a[i * 3 + 2] - z);
const player = (o = {}) => ({ id: 0, team: 0, x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, face: 0, st: 'free', t: 0, v: 0, dur: 0.4, rel: 0, tb: 0, turbo: 1, ...o });
const world = (p, holder = 0, o = {}) => ({ players: [p, player({ id: 3, team: 1, x: 3, z: 3 })], ball: { st: holder >= 0 ? 'held' : 'loose', holder, x: 0, y: 1, z: 0 }, poss: 0, heated: [0, 0], phase: 'live', ...o });

test('arm IK puts the wrist on a target it can reach', () => {
  const rig = makeRig(STANDIN_REST), pose = newPose(), out = new Float32Array(75);
  for (const [side, x, y, z] of [['r', -0.3, 0.9, 0.2], ['l', 0.35, 1.2, 0.15], ['r', -0.1, 1.3, 0.25], ['l', 0.25, 0.8, -0.05]]) {
    fk(rig, pose, out);
    armIK(rig, pose, out, side, x, y, z);
    fk(rig, pose, out);
    assert.ok(dist3(out, B[`hand_${side}`], x, y, z) < 1e-3, `${side} wrist is ${dist3(out, B[`hand_${side}`], x, y, z)} from the target`);
  }
});

test('arm IK reaches as far as it can toward a target beyond the arm', () => {
  const rig = makeRig(STANDIN_REST), pose = newPose(), out = new Float32Array(75);
  fk(rig, pose, out);
  armIK(rig, pose, out, 'l', rig.shoulderW, 5, 0);                   // far overhead
  fk(rig, pose, out);
  assert.ok(near(out[B.hand_l * 3], rig.shoulderW, 3e-3), 'the wrist is over the shoulder');
  assert.ok(near(out[B.hand_l * 3 + 1], rig.shoulderH + rig.armLen, 3e-3), 'and the arm is straight up');
});

test('every move, at every moment, is a clean pose: unit turns, no NaN, feet not through the floor', () => {
  const rig = makeRig(STANDIN_REST), L = lib(), out = new Float32Array(75);
  const moves = [
    ['free', 2, {}, 0], ['free', 2, { vx: 4 }, 0], ['free', 2, { vx: 6, tb: 1 }, 0], ['free', 2, { vz: -3 }, -1], ['free', 2, { team: 0 }, 1],
    ['shoot', SHOT.MAX + 0.4, {}, 0], ['layup', LAYUP.T, {}, 0], ['pass', PASS.T, {}, 0], ['steal', STEAL.T, {}, 1], ['block', 0.7, { y: 0.8 }, 1],
    ['hang', 0.8, { y: DUNK.HEIGHT }, -1], ['stun', 1, { v: 1, dur: 1 }, 1], ['stun', 0.7, { v: 2, dur: 0.7, y: 1 }, -1], ['cele', 3, {}, -1], ['sad', 3, {}, -1],
    ...[0, 1, 2, 3, 4].map((v) => ['dunk', 0.7, { v, dur: 0.7, y: 0.6 }, 0]),
    ...[0, 1, 2, 3, 4].map((v) => ['trick', TRICK.T[v], { v, dur: TRICK.T[v] }, 0]),
  ];
  for (const [st, secs, extra, holder] of moves) {
    const anim = new Animator(rig, L, 1.2);
    for (let t = 0; t <= secs; t += 1 / 30) {
      const p = player({ st, t, ...extra });
      const o = anim.update(p, 1 / 30, world(p, holder));
      for (let b = 0; b < BONES.length; b++) {
        const n = Math.hypot(o.pose.q[b * 4], o.pose.q[b * 4 + 1], o.pose.q[b * 4 + 2], o.pose.q[b * 4 + 3]);
        assert.ok(near(n, 1, 2e-3), `${st}/${extra.v ?? ''} t=${t.toFixed(2)} ${BONES[b]} has length ${n}`);
      }
      assert.ok(Number.isFinite(o.pose.off[0] + o.pose.off[1] + o.pose.off[2] + (o.yaw || 0)), `${st} offset is finite`);
      if (holder === 0 && ['free', 'trick', 'dunk'].includes(st)) assert.ok(o.ball, `${st}: the man with the ball says where it is`);
      if (holder !== 0) assert.equal(o.ball, null, `${st}: nobody else does`);
      if (o.ball) assert.ok(Number.isFinite(o.ball[0] + o.ball[1] + o.ball[2]) && o.ball[1] > BALL * 0.5, `${st} ball is sane`);
      fk(rig, o.pose, out);
      if (st === 'free' || st === 'pass' || st === 'cele') for (const f of ['foot_l', 'foot_r']) assert.ok(out[B[f] * 3 + 1] > -0.08, `${st} t=${t.toFixed(2)} ${f} is at ${out[B[f] * 3 + 1]}`);
    }
  }
});

test('while dribbling, a hand is on the ball at the top of every bounce', () => {
  const rig = makeRig(STANDIN_REST), anim = new Animator(rig, lib(), 1.2), out = new Float32Array(75);
  let prev = 0, rising = false, tops = 0;
  for (let i = 0; i < 240; i++) {
    const p = player({ vx: i < 120 ? 0 : 4.4 });
    const o = anim.update(p, 1 / 60, world(p, 0));
    const y = o.ball[1];
    if (rising && y < prev - 1e-6 && i > 20) {                // the frame after a top
      fk(rig, anim.last, out);
      const d = Math.min(dist3(out, B.hand_r, ...anim.lastBall), dist3(out, B.hand_l, ...anim.lastBall));
      assert.ok(Math.abs(d - (BALL + HAND)) < 0.02, `at a top the nearer wrist is ${d} from the ball's centre`);
      tops++;
    }
    rising = y > prev; prev = y;
    anim.last = { q: Float32Array.from(o.pose.q), off: Float32Array.from(o.pose.off) }; anim.lastBall = [...o.ball];
  }
  assert.ok(tops >= 4, `saw ${tops} bounces`);
});

test('the spin move turns the player once around', () => {
  const rig = makeRig(STANDIN_REST), anim = new Animator(rig, lib(), 1.2);
  const yaw = (t) => { const p = player({ st: 'trick', v: 2, dur: TRICK.T[2], t }); return anim.update(p, 1 / 60, world(p, 0)).yaw; };
  assert.ok(Math.abs(yaw(0)) < 0.2);
  assert.ok(Math.abs(Math.abs(yaw(TRICK.T[2] / 2)) - Math.PI) < 0.5);
  assert.ok(Math.abs(Math.abs(yaw(TRICK.T[2])) - 2 * Math.PI) < 0.2);
});
