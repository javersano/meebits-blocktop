// The Meebit skeleton as the motion layer sees it.
//
// A pose is the kit's own representation: for each of 25 bones, how far it has turned from the
// T-pose, measured in the Meebit's space (not the bone's), plus how far the pelvis has moved.
// Character space is glTF's: +Y up, +Z the way the Meebit faces, +X its left side.
// Because turns are world-space, a child does not inherit its parent's turn: every bone says
// where it points. That makes poses blend bone by bone and makes them independent of how a
// given model's bones are oriented at rest.
import { qident, qrot, qslerp } from './qmath.js';

/** The 25 bones Bailey's motions drive, parents before children, UE mannequin names. */
export const BONES = [
  'pelvis', 'spine_01', 'spine_02', 'spine_03', 'spine_04', 'spine_05', 'neck_01', 'neck_02', 'head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
  'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l',
  'thigh_r', 'calf_r', 'foot_r', 'ball_r',
];
export const NB = BONES.length;
export const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
export const PARENT = Int8Array.from([-1, 0, 1, 2, 3, 4, 5, 6, 7, 5, 9, 10, 11, 5, 13, 14, 15, 0, 17, 18, 19, 0, 21, 22, 23]);

/** Shoulder-to-wrist lengths the kit uses to tell the three skeletons apart, in metres. */
export const ARM_LENGTH = { female: 0.336, male: 0.37, visitor: 0.652 };

export function bodyTypeFromArm(len) {
  let best = 'male', err = Infinity;
  for (const [type, l] of Object.entries(ARM_LENGTH)) {
    const e = Math.abs(l - len);
    if (e < err) { err = e; best = type; }
  }
  return best;
}

const half = {
  clavicle: [0.03, 1.25, 0], upperarm: [0.19, 1.25, 0], lowerarm: [0.375, 1.25, 0], hand: [0.56, 1.25, 0],
  thigh: [0.1, 0.9, 0], calf: [0.1, 0.48, 0], foot: [0.1, 0.08, 0], ball: [0.1, 0.02, 0.13],
};
/** T-pose joint positions of the block stand-in, sized like a male Meebit. Metres. */
export const STANDIN_REST = {
  // A Meebit has no neck to speak of: the cube head sits on the shoulders.
  pelvis: [0, 0.92, 0], spine_01: [0, 0.95, 0], spine_02: [0, 1.0, 0], spine_03: [0, 1.08, 0],
  spine_04: [0, 1.16, 0], spine_05: [0, 1.22, 0], neck_01: [0, 1.27, 0], neck_02: [0, 1.28, 0], head: [0, 1.29, 0],
  ...Object.fromEntries(Object.entries(half).flatMap(([n, [x, y, z]]) => [[`${n}_l`, [x, y, z]], [`${n}_r`, [-x, y, z]]])),
};

/**
 * Measure a rig from its T-pose joint positions (character space, metres).
 * `parent` is each bone's nearest ancestor among the 25; pass it when a model's hierarchy differs.
 */
export function makeRig(restPos, parent = PARENT) {
  const rest = new Float32Array(NB * 3);
  BONES.forEach((n, i) => rest.set(restPos[n], i * 3));
  for (let b = 1; b < NB; b++) if (!(parent[b] >= 0 && parent[b] < b)) parent = PARENT;
  const len = (a, b) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const armLen = len(B.hand_l, B.upperarm_l);
  return {
    rest, parent, armLen,
    upperLen: len(B.lowerarm_l, B.upperarm_l), foreLen: len(B.hand_l, B.lowerarm_l),
    thighLen: len(B.calf_l, B.thigh_l), calfLen: len(B.foot_l, B.calf_l),
    hipH: rest[B.pelvis * 3 + 1], shoulderH: rest[B.upperarm_l * 3 + 1], shoulderW: rest[B.upperarm_l * 3],
    headH: rest[B.head * 3 + 1],
    bodyType: bodyTypeFromArm(armLen),
  };
}

export function newPose() {
  const q = new Float32Array(NB * 4);
  for (let b = 0; b < NB; b++) qident(q, b * 4);
  return { q, off: new Float32Array(3) };
}

export function copyPose(dst, src) { dst.q.set(src.q); dst.off.set(src.off); return dst; }

/** out = a blended toward b by t (0..1), bone by bone. `mask` (per-bone 0..1) scales t when given. */
export function blendPose(out, a, b, t, mask) {
  for (let i = 0; i < NB; i++) qslerp(out.q, i * 4, a.q, i * 4, b.q, i * 4, mask ? t * mask[i] : t);
  const k = mask ? t * mask[0] : t;
  for (let i = 0; i < 3; i++) out.off[i] = a.off[i] + (b.off[i] - a.off[i]) * k;
  return out;
}

/** Joint positions of a pose in character space: out is Float32Array(75). */
export function fk(rig, pose, out) {
  const { rest, parent } = rig, q = pose.q;
  out[0] = rest[0] + pose.off[0]; out[1] = rest[1] + pose.off[1]; out[2] = rest[2] + pose.off[2];
  for (let b = 1; b < NB; b++) {
    const p = parent[b], i = b * 3, j = p * 3;
    qrot(out, i, q, p * 4, rest[i] - rest[j], rest[i + 1] - rest[j + 1], rest[i + 2] - rest[j + 2]);
    out[i] += out[j]; out[i + 1] += out[j + 1]; out[i + 2] += out[j + 2];
  }
  return out;
}
