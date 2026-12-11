// Quaternions are [x, y, z, w] and vectors [x, y, z], read and written in flat arrays at an
// offset. Every function is safe when its output aliases an input.

export function qident(o, oi) { o[oi] = 0; o[oi + 1] = 0; o[oi + 2] = 0; o[oi + 3] = 1; }

export function qcopy(o, oi, a, ai) { o[oi] = a[ai]; o[oi + 1] = a[ai + 1]; o[oi + 2] = a[ai + 2]; o[oi + 3] = a[ai + 3]; }

/** o = a * b: turn by b first, then by a. */
export function qmul(o, oi, a, ai, b, bi) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** Inverse of a unit quaternion. */
export function qinv(o, oi, a, ai) { o[oi] = -a[ai]; o[oi + 1] = -a[ai + 1]; o[oi + 2] = -a[ai + 2]; o[oi + 3] = a[ai + 3]; }

export function qnorm(o, oi) {
  const n = Math.hypot(o[oi], o[oi + 1], o[oi + 2], o[oi + 3]) || 1;
  o[oi] /= n; o[oi + 1] /= n; o[oi + 2] /= n; o[oi + 3] /= n;
}

/** Turn of `angle` radians about the unit axis (ax, ay, az). */
export function qaxis(o, oi, ax, ay, az, angle) {
  const s = Math.sin(angle / 2);
  o[oi] = ax * s; o[oi + 1] = ay * s; o[oi + 2] = az * s; o[oi + 3] = Math.cos(angle / 2);
}

/** Rotate the vector (vx, vy, vz) by q, into o[oi..oi+2]. */
export function qrot(o, oi, q, qi, vx, vy, vz) {
  const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  o[oi] = vx + w * tx + (y * tz - z * ty);
  o[oi + 1] = vy + w * ty + (z * tx - x * tz);
  o[oi + 2] = vz + w * tz + (x * ty - y * tx);
}

/** Shortest turn that takes unit vector u onto unit vector v. */
export function qarc(o, oi, ux, uy, uz, vx, vy, vz) {
  const d = ux * vx + uy * vy + uz * vz;
  if (d < -0.999999) {
    // opposite: any axis square to u will do; pick the steadier of two candidates
    let ax = 0, ay = -uz, az = uy;
    if (Math.abs(ux) < 0.7) { ax = 0; ay = -uz; az = uy; } else { ax = -uy; ay = ux; az = 0; }
    const n = Math.hypot(ax, ay, az) || 1;
    o[oi] = ax / n; o[oi + 1] = ay / n; o[oi + 2] = az / n; o[oi + 3] = 0;
    return;
  }
  o[oi] = uy * vz - uz * vy; o[oi + 1] = uz * vx - ux * vz; o[oi + 2] = ux * vy - uy * vx; o[oi + 3] = 1 + d;
  qnorm(o, oi);
}

/** Spherical blend from a to b by t, the short way round. */
export function qslerp(o, oi, a, ai, b, bi, t) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  let bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let ka = 1 - t, kb = t;
  if (d < 0.9995) {
    const th = Math.acos(d), s = Math.sin(th);
    ka = Math.sin((1 - t) * th) / s; kb = Math.sin(t * th) / s;
  }
  o[oi] = ax * ka + bx * kb; o[oi + 1] = ay * ka + by * kb; o[oi + 2] = az * ka + bz * kb; o[oi + 3] = aw * ka + bw * kb;
  if (d >= 0.9995) qnorm(o, oi);
}
