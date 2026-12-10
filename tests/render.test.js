import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { BONES, B, NB, STANDIN_REST, makeRig, newPose, fk } from '../src/anim/skeleton.js';
import { loadMotions, sampleClip } from '../src/anim/motions.js';
import { qmul } from '../src/anim/qmath.js';
import { buildStandin } from '../src/render/standin.js';
import { bindRig } from '../src/render/rigbind.js';

const lib = loadMotions(JSON.parse(fs.readFileSync(new URL('../public/assets/motions.json', import.meta.url), 'utf8')));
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

// ---- the texture diet, and Meebits in the crowd ----
import { detailFor, trimMaterials, validToken } from '../src/render/avatar.js';
import { crowdSpots, crowdTokens } from '../src/render/crowd.js';
import { BOUND_X, BOUND_Z, HALF_L, HALF_W } from '../src/sim/constants.js';

const MB = (d, materials = 9) => materials * [d.base, d.mr, d.normal].reduce((s, px) => s + px * px * 4 * 1.33, 0) / 1048576;

test('a phone carries six players in a few megabytes of textures, a big screen keeps the bevels', () => {
  const phone = detailFor({ low: true, role: 'player' }), desk = detailFor({ low: false, role: 'player' });
  assert.ok(phone.base >= 128 && phone.base <= 256 && phone.normal === 0, 'phones: small colour maps, no normal maps');
  assert.ok(phone.mr > 0 && desk.mr > 0, 'metal stays metal everywhere');
  assert.ok(desk.base >= 512 && desk.normal >= 256, 'big screens keep normal maps');
  assert.ok(6 * MB(phone) < 40, `six players on a phone: ${(6 * MB(phone)).toFixed(0)} MB`);
  assert.ok(6 * MB(desk) < 260, `six players on a big screen: ${(6 * MB(desk)).toFixed(0)} MB`);
  for (const low of [true, false]) {
    const crowd = detailFor({ low, role: 'crowd' }), player = detailFor({ low, role: 'player' });
    assert.equal(crowd.normal, 0);
    assert.ok(crowd.base <= player.base && crowd.base >= 128);
    assert.ok(14 * MB(crowd) < 60, `fourteen in the crowd: ${(14 * MB(crowd)).toFixed(0)} MB`);
  }
});

test('trimming a model\'s materials drops only the maps its detail level leaves out', () => {
  const json = () => ({ materials: [
    { name: 'body', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } }, normalTexture: { index: 2 }, occlusionTexture: { index: 1 }, alphaMode: 'MASK' },
    { name: 'plain' },
    { name: 'glow', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] }, emissiveTexture: { index: 3 }, normalTexture: { index: 4 } },
  ] });
  const full = trimMaterials(json(), { base: 512, mr: 256, normal: 512 });
  assert.deepEqual(full, json(), 'a level that keeps everything changes nothing');
  const lean = trimMaterials(json(), { base: 256, mr: 64, normal: 0 });
  assert.equal(lean.materials[0].normalTexture, undefined);
  assert.equal(lean.materials[2].normalTexture, undefined);
  assert.deepEqual(lean.materials[0].pbrMetallicRoughness, json().materials[0].pbrMetallicRoughness, 'colour and metal maps stay');
  assert.deepEqual(lean.materials[2].emissiveTexture, { index: 3 });
  assert.equal(lean.materials[0].alphaMode, 'MASK');
  const bare = trimMaterials(json(), { base: 256, mr: 0, normal: 0 });
  assert.equal(bare.materials[0].pbrMetallicRoughness.metallicRoughnessTexture, undefined);
  assert.equal(bare.materials[0].occlusionTexture, undefined);
  assert.equal(bare.materials[0].pbrMetallicRoughness.metallicFactor, 0, 'without its metal map a part is matte, not chrome');
  assert.ok(bare.materials[0].pbrMetallicRoughness.roughnessFactor >= 0.6);
  assert.deepEqual(bare.materials[0].pbrMetallicRoughness.baseColorTexture, { index: 0 });
  assert.equal(bare.materials[2].pbrMetallicRoughness.metallicFactor, undefined, 'a part that had no metal map keeps its own numbers');
  assert.deepEqual(trimMaterials({}, { base: 256, mr: 0, normal: 0 }), {}, 'a model with no materials is left alone');
});

test('crowd Meebits stand outside the cage, clear of the open side, apart from each other, facing the court', () => {
  for (const n of [0, 1, 4, 6, 14, 20]) {
    const spots = crowdSpots(n);
    assert.equal(spots.length, n);
    assert.deepEqual(crowdSpots(n), spots, 'the same places every time');
    spots.forEach((s, i) => {
      const outside = Math.abs(s.x) > BOUND_X + 0.3 || s.z < -BOUND_Z - 0.3;
      assert.ok(outside, `spot ${i} of ${n} is outside the cage`);
      assert.ok(Math.abs(s.x) < BOUND_X + 1.2 && s.z > -BOUND_Z - 1.2 && s.z < HALF_W - 2, `spot ${i} of ${n} is at the fence, away from the camera's side`);
      assert.ok(Math.sin(s.face) * -s.x + Math.cos(s.face) * -s.z > 0.5 * Math.hypot(s.x, s.z), `spot ${i} of ${n} faces the court`);
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(s.x - spots[j].x, s.z - spots[j].z) >= 0.95, `spots ${j} and ${i} of ${n} are apart`);
    });
  }
  const six = crowdSpots(6), many = crowdSpots(14);
  assert.ok(six.some((s) => s.x > BOUND_X) && six.some((s) => s.x < -BOUND_X) && six.filter((s) => s.z < -BOUND_Z).length >= 3, 'six cover the far side and both baskets');
  assert.ok(many.filter((s) => s.z < -BOUND_Z).length >= 8 && many.filter((s) => Math.abs(s.x) > BOUND_X).length >= 4);
  assert.ok(Math.abs(many[0].x) < HALF_L / 2 && many[0].z < -BOUND_Z, 'the first to arrive takes a place mid-court on the far side');
});

test('crowd Meebits are all different, never one of the players, and come from the packed models when the CDN is out of reach', () => {
  let seed = 5;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const avoid = [9382, 8506, 2785];
  const open = crowdTokens(14, { cdn: 'https://example.test/{token}.glb', pool: [], avoid, rnd });
  assert.equal(open.length, 14);
  assert.equal(new Set(open).size, 14);
  assert.ok(open.every((t) => validToken(t) && !avoid.includes(t)));
  const pool = [9382, 8506, 2785, 11, 12, 13, 14, 15, 16, 17, 18, 19];
  const packed = crowdTokens(14, { cdn: '', pool, avoid, rnd });
  assert.equal(new Set(packed).size, packed.length);
  assert.ok(packed.every((t) => pool.includes(t) && !avoid.includes(t)));
  assert.equal(packed.length, 6, 'three packed models are left for the other team');
  assert.deepEqual(crowdTokens(14, { cdn: '', pool: [9382, 8506, 2785, 11, 12, 13], avoid, rnd }), [], 'a small pack has none to spare');
  assert.deepEqual(crowdTokens(0, { cdn: 'x', pool, avoid, rnd }), []);
});

import { parseSquad } from '../src/render/avatar.js';

test('a squad is three different Meebits, however it is written; anything else is no squad', () => {
  assert.deepEqual(parseSquad('9382,8506,2785'), [9382, 8506, 2785]);
  assert.deepEqual(parseSquad(' 12, 00034 ,20000 '), [12, 34, 20000]);
  assert.deepEqual(parseSquad([1, 2, 3]), [1, 2, 3]);
  for (const bad of ['', null, undefined, '1,2', '1,2,3,4', '1,1,2', '0,1,2', '1,2,20001', '1,2,x', '1.5,2,3', [1, 2], [1, 2, '3x'], {}, 7]) assert.equal(parseSquad(bad), null, `${JSON.stringify(bad)} is not a squad`);
});
