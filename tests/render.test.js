import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { BONES, B, NB, STANDIN_REST, makeRig, newPose, fk } from '../src/anim/skeleton.js';
import { loadMotions, sampleClip } from '../src/anim/motions.js';
import { qmul } from '../src/anim/qmath.js';
import { buildStandin } from '../src/render/standin.js';
import { bindRig } from '../src/render/rigbind.js';

const lib = loadMotions(
  new Uint8Array(fs.readFileSync(new URL('../public/assets/motions.bin', import.meta.url))).buffer,
  JSON.parse(fs.readFileSync(new URL('../public/assets/motions.json', import.meta.url), 'utf8')),
);
const worldPos = (o) => o.getWorldPosition(new THREE.Vector3());
const worldQuat = (o) => o.getWorldQuaternion(new THREE.Quaternion());

/** A stand-in bound for posing. `twist` gives every bone an odd rest orientation, like a real model's. */
function rigged(twist) {
  const model = buildStandin({ twist });
  const root = new THREE.Group();
  root.add(model.object);
  const bound = bindRig(root, (name) => model.bones[name]);
  return { root, model, bound };
}

test('binding measures the same T-pose whatever way the bones are oriented at rest', () => {
  for (const twist of [false, true]) {
    const { bound } = rigged(twist);
    const want = makeRig(STANDIN_REST);
    for (let i = 0; i < NB * 3; i++) assert.ok(Math.abs(bound.rig.rest[i] - want.rest[i]) < 1e-5, `rest value ${i}, twist ${twist}`);
    assert.equal(bound.rig.bodyType, 'male');
  }
});

test('a posed rig puts every joint where FK says, with plain or twisted rest orientations', () => {
  const pose = newPose(), out = new Float32Array(NB * 3);
  for (const twist of [false, true]) {
    const { root, model, bound } = rigged(twist);
    for (const [clip, t] of [['run1', 0.13], ['idle3', 0.7], ['greet1', 1.9]]) {
      sampleClip(lib, clip, 'male', t, pose);
      bound.apply(pose);
      root.updateMatrixWorld(true);
      fk(bound.rig, pose, out);
      for (const name of BONES) {
        const p = worldPos(model.bones[name]), i = B[name] * 3;
        assert.ok(Math.hypot(p.x - out[i], p.y - out[i + 1], p.z - out[i + 2]) < 1e-3, `${name} in ${clip}, twist ${twist}`);
      }
    }
  }
});

test('each bone ends up turned from its T-pose by exactly the pose\'s world turn', () => {
  const pose = newPose(), want = [0, 0, 0, 1];
  const { root, model, bound } = rigged(true);
  root.updateMatrixWorld(true);
  const rest = Object.fromEntries(BONES.map((n) => [n, worldQuat(model.bones[n])]));
  sampleClip(lib, 'run2', 'male', 0.31, pose);
  bound.apply(pose);
  root.updateMatrixWorld(true);
  for (const name of BONES) {
    const r = rest[name], q = worldQuat(model.bones[name]);
    qmul(want, 0, pose.q, B[name] * 4, [r.x, r.y, r.z, r.w], 0);       // turn * rest
    const dot = Math.abs(q.x * want[0] + q.y * want[1] + q.z * want[2] + q.w * want[3]);
    assert.ok(dot > 1 - 1e-5, `${name}: ${dot}`);
  }
});

test('the avatar root can sit anywhere and face any way: posing happens in its own space', () => {
  const pose = newPose(), out = new Float32Array(NB * 3);
  const { root, model, bound } = rigged(true);
  root.position.set(4, 0, -2); root.rotation.y = 1.1; root.scale.setScalar(1.2);
  sampleClip(lib, 'run1', 'male', 0.2, pose);
  bound.apply(pose);
  root.updateMatrixWorld(true);
  fk(bound.rig, pose, out);
  const hand = root.worldToLocal(worldPos(model.bones.hand_r)), i = B.hand_r * 3;
  assert.ok(Math.hypot(hand.x - out[i], hand.y - out[i + 1], hand.z - out[i + 2]) < 1e-3);
});
