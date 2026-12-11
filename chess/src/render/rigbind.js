// Binds a model's bones to the pose layer, the way the kit's motion.py does it in Blender:
// a pose says how far each bone has turned from the T-pose in the Meebit's own space, and here
// that becomes each bone's local rotation under its parent. Nothing is assumed about how a
// model's bones are oriented at rest, or about what sits between them in the hierarchy.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { BONES, NB, makeRig } from '../anim/skeleton.js';

/**
 * root: the Object3D the model hangs under; its local space is character space.
 * find(name): the model's bone for a mannequin bone name.
 * Call it with the model in its T-pose. Returns { rig, bones, apply(pose) }.
 */
export function bindRig(root, find) {
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const bones = BONES.map(find);
  const missing = BONES.filter((_, i) => !bones[i]);
  if (missing.length) throw new Error(`The model has no bone called ${missing.join(', ')}`);

  const index = new Map(bones.map((b, i) => [b, i]));
  const m = new Matrix4(), p = new Vector3(), q = new Quaternion(), s = new Vector3();
  const restPos = {}, restQ = [], parentInvQ = [], nearest = new Int8Array(NB).fill(-1);
  let pelvisParentScale = 1;
  bones.forEach((bone, i) => {
    m.multiplyMatrices(toRoot, bone.matrixWorld).decompose(p, q, s);
    restPos[BONES[i]] = [p.x, p.y, p.z];
    restQ.push(q.clone());
    m.multiplyMatrices(toRoot, bone.parent.matrixWorld).decompose(p, q, s);
    parentInvQ.push(q.clone().invert());
    if (i === 0) pelvisParentScale = s.x || 1;
    let a = bone.parent;                               // nearest ancestor among the 25
    while (a && a !== root && !index.has(a)) a = a.parent;
    if (a && index.has(a)) nearest[i] = index.get(a);
  });
  const rig = makeRig(restPos, nearest);
  const pelvisRest = bones[0].position.clone();
  const D = new Quaternion(), A = new Quaternion(), L = new Quaternion(), v = new Vector3();

  function apply(pose) {
    const pq = pose.q, parent = rig.parent;
    for (let i = 0; i < NB; i++) {
      // local = parentRest^-1 * ancestorTurn^-1 * turn * rest
      L.copy(parentInvQ[i]);
      const a = parent[i];
      if (a >= 0) L.multiply(A.set(-pq[a * 4], -pq[a * 4 + 1], -pq[a * 4 + 2], pq[a * 4 + 3]));
      L.multiply(D.set(pq[i * 4], pq[i * 4 + 1], pq[i * 4 + 2], pq[i * 4 + 3])).multiply(restQ[i]);
      bones[i].quaternion.copy(L);
    }
    v.set(pose.off[0], pose.off[1], pose.off[2]).applyQuaternion(parentInvQ[0]).divideScalar(pelvisParentScale);
    bones[0].position.copy(pelvisRest).add(v);
  }
  return { rig, bones, apply };
}
