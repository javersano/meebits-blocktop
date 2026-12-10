// The rig code against real Meebit skeletons. These run when models have been fetched into
// public/models (node tools/fetch-models.mjs ...) and are skipped otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Vector3 } from 'three';
import { BONES, B, NB, newPose, fk } from '../src/anim/skeleton.js';
import { loadMotions, sampleClip } from '../src/anim/motions.js';
import { bindRig } from '../src/render/rigbind.js';
import { skeletonOf } from '../tools/glb-rest.mjs';

const dir = new URL('../public/models/', import.meta.url);
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.glb')) : [];
const lib = loadMotions(
  new Uint8Array(fs.readFileSync(new URL('../public/assets/motions.bin', import.meta.url))).buffer,
  JSON.parse(fs.readFileSync(new URL('../public/assets/motions.json', import.meta.url), 'utf8')),
);

test('every fetched Meebit binds, and poses land where FK says', { skip: files.length === 0 && 'no models in public/models' }, () => {
  const pose = newPose(), out = new Float32Array(NB * 3), v = new Vector3(), types = new Set();
  for (const f of files) {
    const { root, byName } = skeletonOf(new URL(f, dir));
    const bound = bindRig(root, (n) => byName[n]);
    types.add(bound.rig.bodyType);
    assert.ok(bound.rig.headH > 1 && bound.rig.headH < 1.4, `${f}: head joint at ${bound.rig.headH}`);
    for (const [clip, t] of [['run1', 0.2], ['idle3', 1.3], ['greet2', 2.2]]) {
      sampleClip(lib, clip, bound.rig.bodyType, t, pose);
      bound.apply(pose);
      root.updateMatrixWorld(true);
      fk(bound.rig, pose, out);
      for (const name of BONES) {
        byName[name].getWorldPosition(v);
        const i = B[name] * 3;
        assert.ok(Math.hypot(v.x - out[i], v.y - out[i + 1], v.z - out[i + 2]) < 1e-3, `${f} ${name} in ${clip}`);
      }
    }
    // standing in the idle, a real Meebit is upright with its feet on the floor
    sampleClip(lib, 'idle3', bound.rig.bodyType, 0.4, pose);
    fk(bound.rig, pose, out);
    assert.ok(out[B.head * 3 + 1] > bound.rig.headH - 0.08, `${f}: head stays up in the idle`);
    assert.ok(Math.abs(out[B.foot_l * 3 + 1] - bound.rig.rest[B.foot_l * 3 + 1]) < 0.06, `${f}: left foot stays down`);
  }
  assert.ok(types.has('male'));
});
