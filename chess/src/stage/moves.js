// The hand-made moves of the fights. Each is fn(P, u, act): P is the Puppet (its tools and its
// measurements: W half the shoulders, SH their height, A the arm's length), u runs 0..1 over the move.
import { smooth, mix } from '../anim/poses.js';

/** Pawn: a straight right, stepping in on the left foot. Lands at u = 0.42. */
export function punch(P, u) {
  const wind = smooth(u / 0.3), hit = smooth((u - 0.3) / 0.12), back = smooth((u - 0.6) / 0.4), go = hit * (1 - back), cock = wind * (1 - hit);
  P.base();
  P.body(0.05 * wind * (1 - back), 0.12 * go, 0, -0.5 * cock + 0.55 * go, 0, 0.07 * go);
  P.feet(0.06, 0, 0.04 + 0.14 * go, 0.06, 0, -0.1 * wind * (1 - back));
  P.wrist('r', mix(mix(-P.W - 0.1, -P.W - 0.04, wind), -0.03, go), mix(mix(P.SH - 0.3, P.SH + 0.04, wind), P.SH + 0.02, go), mix(mix(0.05, -0.12, wind), P.A + 0.2, go));
  P.wrist('l', P.W + 0.05, P.SH - 0.1, 0.02 + 0.14 * wind * (1 - back));
}

/** Bishop: a roundhouse with the right leg, leaning away. Lands at u = 0.5. */
export function kick(P, u) {
  const up = smooth(u / 0.38), snap = smooth((u - 0.38) / 0.12), down = smooth((u - 0.62) / 0.38), lift = up * (1 - down), go = snap * (1 - down);
  P.base();
  P.body(0.02 * lift, -0.22 * lift, -0.28 * lift, 0.35 * up * (1 - snap) + 0.95 * go, 0.05 * lift, 0);
  P.feet(0.04, 0, -0.05 * lift, mix(0.05, 0.2, lift), 0.52 * lift, 0.08 * lift + 0.4 * go);
  P.wrist('l', P.W + 0.24, P.SH + 0.05 * lift, 0.1);
  P.wrist('r', -P.W - 0.2, P.SH - 0.1, -0.16 * lift);
}

/** Rook: head down, left shoulder first, over whatever gait is playing. */
export function barge(P, u) {
  const k = smooth(u / 0.25);
  P.base(P.clip);
  P.body(0.06 * k, 0.55 * k, 0, 0.5 * k);
  P.wrist('l', 0.1, P.SH - 0.22, 0.2, 0.6, -0.4, 0.2);
  P.wrist('r', -P.W - 0.05, P.SH - 0.3, -0.05);
}

/** Knight: crouch, spring, tuck in the air. The feet leave the ground at u = 0.12. */
export function leap(P, u) {
  const crouch = u < 0.12 ? smooth(u / 0.12) : 0, tuck = Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.12) / 0.88)));
  const reach = P.SH + 0.3 * tuck - 0.25 * crouch;
  P.base();
  P.body(0.16 * crouch, 0.25 * crouch - 0.1 * tuck);
  P.feet(0.05, 0.22 * tuck, 0.1 * tuck, 0.05, 0.3 * tuck, -0.05 * tuck);
  P.wrist('l', P.W + 0.12, reach, 0.08, 0.9, -0.2, -0.4);
  P.wrist('r', -P.W - 0.12, reach, 0.08, -0.9, -0.2, -0.4);
}

/** Coming down hard: deep in the knees, then up. */
export function land(P, u) {
  const down = smooth(u / 0.18) * (1 - smooth((u - 0.3) / 0.7));
  P.base();
  P.body(0.24 * down, 0.3 * down);
  P.feet(0.04 + 0.12 * down, 0, 0.05, 0.04 + 0.12 * down, 0, 0.05);
  P.wrist('l', P.W + 0.2, P.SH - 0.3 - 0.1 * down, 0.12 * down);
  P.wrist('r', -P.W - 0.2, P.SH - 0.3 - 0.1 * down, 0.12 * down);
}

/** Queen: one long arm out at the victim, held, trembling with the effort. */
export function cast(P, u, a) {
  const k = smooth(u / 0.16) * (1 - smooth((u - 0.88) / 0.12)), w = Math.sin(a.t * 24) * 0.012;
  P.base();
  P.body(0.02 * k, -0.12 * k, 0, 0.25 * k);
  P.feet(0.05, 0, 0.08 * k, 0.05, 0, -0.1 * k);
  P.wrist('r', mix(-P.W - 0.1, -0.1, k), mix(P.SH - 0.3, P.SH + 0.22 + w, k), mix(0.05, 0.2 + P.A * 0.9, k), -0.5, -0.8, 0);
  P.wrist('l', P.W + 0.16, P.SH - 0.3 + 0.12 * k, -0.12 * k);
}

/** King: a backhand with the right, the other hand behind his back. Lands at u = 0.42. */
export function flick(P, u) {
  const wind = smooth(u / 0.34), hit = smooth((u - 0.34) / 0.12), back = smooth((u - 0.62) / 0.38), up = wind * (1 - back);
  P.base();
  P.body(0, 0.04 * up, 0, (0.35 * (1 - hit) - 0.45 * hit) * up);
  P.wrist('r', mix(-P.W - 0.1, mix(P.W * 0.5, -P.W - P.A * 0.85, hit), up), mix(P.SH - 0.3, P.SH - 0.02, up), mix(0.05, mix(0.22, 0.12, hit), up), -0.3, -0.9, 0.2);
  P.wrist('l', P.W + 0.08, P.SH - 0.34, -0.1 * up);
}

/** Hit from the front: the trunk snaps back, the arms fly up, a step backward. */
export function recoil(P, u) {
  const k = smooth(u / 0.15), f = Math.sin(u * 20) * (1 - u);
  P.base();
  P.body(0.05 * k, -0.5 * k, 0.1 * f, 0.2 * f, 0, -0.1 * k);
  P.feet(0.1, 0.04 * k, 0.12 * k, 0.06, 0, -0.14 * k);
  P.wrist('l', P.W + 0.26, P.SH + 0.12 * k + 0.06 * f, 0.1);
  P.wrist('r', -P.W - 0.26, P.SH + 0.12 * k - 0.06 * f, 0.1);
}

/** Knocked into the air: arms and legs everywhere. */
export function flail(P, u, a) {
  const f = Math.sin(a.t * 16);
  P.base();
  P.body(0, -0.4);
  P.feet(0.1, 0.12 + 0.05 * f, 0.22, 0.1, 0.12 - 0.05 * f, 0.1);
  P.wrist('l', P.W + 0.3, P.SH + 0.1 + 0.08 * f, -0.05);
  P.wrist('r', -P.W - 0.3, P.SH + 0.1 - 0.08 * f, -0.05);
}

/** Lifted off the ground by something unseen: limp, swaying. */
export function float(P, u, a) {
  const s = Math.sin(a.t * 5);
  P.base();
  P.body(-0.02, -0.25 + 0.05 * s, 0.06 * s);
  P.feet(0.06, 0.05 + 0.03 * s, 0.14, 0.06, 0.08 - 0.03 * s, 0.05);
  P.wrist('l', P.W + 0.3, P.SH - 0.1 + 0.04 * s, -0.1);
  P.wrist('r', -P.W - 0.3, P.SH - 0.1 - 0.04 * s, -0.1);
}

/** A king in check: a start, hands up, then back to standing. */
export function flinch(P, u) {
  const k = smooth(u / 0.15) * (1 - smooth((u - 0.45) / 0.55));
  P.base();
  P.body(0.03 * k, -0.2 * k, 0, 0, 0, -0.05 * k);
  P.wrist('l', P.W + 0.14, P.SH - 0.3 + 0.36 * k, 0.16 * k);
  P.wrist('r', -P.W - 0.14, P.SH - 0.3 + 0.36 * k, 0.16 * k);
}

/** A mated king: down on the seat of his pants, and he stays there. */
export function defeat(P, u) {
  const down = smooth(u / 0.45), slump = smooth((u - 0.5) / 0.5), drop = (P.hipH - 0.14) * down;
  P.base();
  P.body(drop, -0.45 * down + 0.75 * slump, 0, 0, 0, -0.22 * down);
  P.feet(0.06, 0.02 * down, 0.34 * down, 0.06, 0.02 * down, 0.26 * down);
  P.wrist('l', P.W + 0.12, mix(P.SH - 0.3, 0.1, down), mix(0.05, -0.3 + 0.4 * slump, down), 0.5, 0.2, -1);
  P.wrist('r', -P.W - 0.12, mix(P.SH - 0.3, 0.1, down), mix(0.05, -0.3 + 0.4 * slump, down), -0.5, 0.2, -1);
}
