// Building blocks for hand-made moves, in the same terms as Bailey's clips: each bone's turn from
// the T-pose in the Meebit's own space. Limbs are aimed by two-bone IK, so a move is written as
// "the pelvis is here, the torso leans so, the feet and wrists go there".
import { B, NB } from './skeleton.js';
import { qarc, qcopy, qmul, qrot } from './qmath.js';

/** Wrist to the middle of the palm. A wrist this far (plus the ball's radius) from the ball's centre is a hand on the ball. Model metres. */
export const HAND = 0.07;

const LIMB = {
  arm: { l: [B.upperarm_l, B.lowerarm_l, B.hand_l], r: [B.upperarm_r, B.lowerarm_r, B.hand_r] },
  leg: { l: [B.thigh_l, B.calf_l, B.foot_l], r: [B.thigh_r, B.calf_r, B.foot_r] },
};
const TORSO = [B.pelvis, B.spine_01, B.spine_02, B.spine_03, B.spine_04, B.spine_05, B.neck_01, B.neck_02, B.clavicle_l, B.clavicle_r];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
export const mix = (a, b, t) => a + (b - a) * t;

/**
 * Aim a two-bone limb so its end joint lands on (tx, ty, tz), or as near as its length allows.
 * J: joint positions from fk() for the pose as it stands (the root joint of the limb is read from it).
 * (px, py, pz): the way the middle joint should bend, roughly.
 */
function limbIK(rig, pose, J, up, lo, end, la, lb, tx, ty, tz, px, py, pz) {
  const r = rig.rest, s = up * 3;
  let dx = tx - J[s], dy = ty - J[s + 1], dz = tz - J[s + 2], d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) { dx = 0; dy = -1; dz = 0; d = 1; }
  const ux = dx / d, uy = dy / d, uz = dz / d;
  const reach = clamp(d, Math.abs(la - lb) + 1e-4, la + lb - 1e-5);
  const along = (la * la - lb * lb + reach * reach) / (2 * reach), out = Math.sqrt(Math.max(0, la * la - along * along));
  let k = px * ux + py * uy + pz * uz, qx = px - k * ux, qy = py - k * uy, qz = pz - k * uz, ql = Math.hypot(qx, qy, qz);
  if (ql < 1e-4) { k = uz; qx = -k * ux; qy = -k * uy; qz = 1 - k * uz; ql = Math.hypot(qx, qy, qz) || 1; }   // pole along the limb: bend forward
  const ex = ux * along + (qx / ql) * out, ey = uy * along + (qy / ql) * out, ez = uz * along + (qz / ql) * out;
  const fx = ux * reach - ex, fy = uy * reach - ey, fz = uz * reach - ez;
  const ax = r[lo * 3] - r[s], ay = r[lo * 3 + 1] - r[s + 1], az = r[lo * 3 + 2] - r[s + 2], al = Math.hypot(ax, ay, az);
  const bx = r[end * 3] - r[lo * 3], by = r[end * 3 + 1] - r[lo * 3 + 1], bz = r[end * 3 + 2] - r[lo * 3 + 2], bl = Math.hypot(bx, by, bz);
  qarc(pose.q, up * 4, ax / al, ay / al, az / al, ex / la, ey / la, ez / la);
  qarc(pose.q, lo * 4, bx / bl, by / bl, bz / bl, fx / lb, fy / lb, fz / lb);
}

/** Put a wrist at (tx, ty, tz). The elbow bends down, back and out unless told otherwise. The hand follows the forearm. */
export function armIK(rig, pose, J, side, tx, ty, tz, px = side === 'l' ? 0.5 : -0.5, py = -1, pz = -0.5) {
  const [up, lo, hand] = LIMB.arm[side];
  limbIK(rig, pose, J, up, lo, hand, rig.upperLen, rig.foreLen, tx, ty, tz, px, py, pz);
  qcopy(pose.q, hand * 4, pose.q, lo * 4);
}

/** Put an ankle at (tx, ty, tz), knee forward. The foot stays flat on its sole. */
export function legIK(rig, pose, J, side, tx, ty, tz) {
  const [up, lo, foot] = LIMB.leg[side];
  limbIK(rig, pose, J, up, lo, foot, rig.thighLen, rig.calfLen, tx, ty, tz, side === 'l' ? 0.15 : -0.15, 0.1, 1);
  const f = foot * 4, t = (foot + 1) * 4;
  pose.q[f] = pose.q[f + 1] = pose.q[f + 2] = 0; pose.q[f + 3] = 1;
  pose.q[t] = pose.q[t + 1] = pose.q[t + 2] = 0; pose.q[t + 3] = 1;
}

/** Turn the whole trunk as one piece: pelvis, spine, neck and collarbones take q. The head takes h, or q. */
export function setTorso(pose, q, h = q) {
  for (const b of TORSO) qcopy(pose.q, b * 4, q, 0);
  qcopy(pose.q, B.head * 4, h, 0);
}

const v3 = [0, 0, 0];
/** Tip the whole figure by q about the point on the floor under it: every bone turns, and the pelvis swings with them. */
export function tiltAll(rig, pose, q) {
  for (let b = 0; b < NB; b++) qmul(pose.q, b * 4, q, 0, pose.q, b * 4);
  const r = rig.rest;
  qrot(v3, 0, q, 0, r[0] + pose.off[0], r[1] + pose.off[1], r[2] + pose.off[2]);
  pose.off[0] = v3[0] - r[0]; pose.off[1] = v3[1] - r[1]; pose.off[2] = v3[2] - r[2];
}
