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
