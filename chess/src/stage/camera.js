// The camera circles the board. A drag turns it, a pinch or the wheel moves it in and out, and it
// always starts from the distance at which the whole board fits the window, whatever its shape.
// During a fight it comes down beside the two pieces, then goes back to where the player had it.
import { PerspectiveCamera } from 'three';

const TAU = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const EL_MIN = 0.38, EL_TOP = 1.5, EL_HOME = 0.9;

/** Where the camera sits, looking at `target` from `dist` away: az around the board (0 = White's side), el above the floor. */
export function orbit(az, el, dist, target) {
  const c = Math.cos(el);
  return [target[0] + dist * Math.sin(az) * c, target[1] + dist * Math.sin(el), target[2] + dist * Math.cos(az) * c];
}

/**
 * The nearest distance from which every point is inside the window, less its padding.
 * fov: vertical, radians. aspect: width / height. pad: the share of the window kept clear on each side (l, r, t, b).
 */
export function fitDistance({ az, el, fov, aspect, points, target = [0, 0, 0], pad = { l: 0.03, r: 0.03, t: 0.03, b: 0.03 } }) {
  const ce = Math.cos(el), se = Math.sin(el), sa = Math.sin(az), ca = Math.cos(az), th = Math.tan(fov / 2);
  const f = [-sa * ce, -se, -ca * ce], r = [ca, 0, -sa], u = [-sa * se, ce, -ca * se];      // forward, right, up
  const x0 = -1 + 2 * pad.l, x1 = 1 - 2 * pad.r, y0 = -1 + 2 * pad.b, y1 = 1 - 2 * pad.t;
  const fits = (dist) => {
    const p = orbit(az, el, dist, target);
    for (const [x, y, z] of points) {
      const dx = x - p[0], dy = y - p[1], dz = z - p[2], depth = dx * f[0] + dy * f[1] + dz * f[2];
      if (depth < 0.5) return false;
      const sx = (dx * r[0] + dy * r[1] + dz * r[2]) / (depth * th * aspect), sy = (dx * u[0] + dy * u[1] + dz * u[2]) / (depth * th);
      if (sx < x0 || sx > x1 || sy < y0 || sy > y1) return false;
    }
    return true;
  };
  let lo = 2, hi = 400;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
  return hi;
}

export function createCamera(dom, { fov = 30, onTap = () => {} } = {}) {
  const cam = new PerspectiveCamera(fov, 1, 2, 300);
  const user = { az: 0, el: EL_HOME, zoom: 1 };
  const cur = { az: 0, el: EL_HOME, dist: 30, x: 0, y: 0.5, z: 0 };
  let points = [[0, 0, 0]], pad, aspect = 1, fight = null, shake = 0, first = true, time = 0;

  // ---- touch and mouse --------------------------------------------------------------------------
  const fingers = new Map();
  let moved = 0, downAt = 0, pinch = 0;
  dom.addEventListener('pointerdown', (e) => {
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) { moved = 0; downAt = performance.now(); }
    if (fingers.size === 2) { const [a, b] = [...fingers.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); moved = 99; }
    try { dom.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
  });
  dom.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 8) { user.az -= dx * 0.0075; user.el = clamp(user.el + dy * 0.006, EL_MIN, EL_TOP); fight = null; }
    } else if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch > 0) user.zoom = clamp(user.zoom * pinch / d, 0.4, 1.5);
      pinch = d;
    }
  });
  const up = (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    if (e.type === 'pointerup' && fingers.size === 0 && moved <= 8 && performance.now() - downAt < 600) onTap(e.clientX, e.clientY);
  };
  dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
  dom.addEventListener('wheel', (e) => { e.preventDefault(); user.zoom = clamp(user.zoom * Math.exp(e.deltaY * 0.0012), 0.4, 1.5); }, { passive: false });

  return {
    cam, user,
    /** What must stay in view, and how much of the window the controls cover. */
    frame(pts, padding) { points = pts; pad = padding; },
    resize(w, h) { aspect = w / h; cam.aspect = aspect; cam.updateProjectionMatrix(); },
    /** Look from White's side (false) or Black's (true). */
    side(black) { user.az = black ? Math.PI : 0; },
    flip() { user.az += Math.PI; },
    /** Straight down, or back to the usual slant. Returns whether it is now looking down. */
    top() { user.el = user.el > 1.3 ? EL_HOME : EL_TOP; return user.el > 1.3; },
    /** Come down beside a fight at (x, z) that runs along (dx, dz). */
    fight(x, z, dx, dz) {
      let az = Math.atan2(-dz, dx);
      const off = ((az - user.az + Math.PI) % TAU + TAU) % TAU - Math.PI;
      if (Math.abs(off) > Math.PI / 2) az += Math.PI;                    // the side nearer to where the player is looking from
      fight = { az, el: 0.6, dist: aspect < 1 ? 12.5 : 9.5, x, y: 1, z };
    },
    release() { fight = null; },
    shake(amount) { shake = Math.max(shake, amount); },
    update(dt) {
      time += dt;
      const fit = fitDistance({ az: user.az, el: user.el, fov: cam.fov * Math.PI / 180, aspect, points, target: [0, 0.5, 0], pad });
      const g = fight || { az: user.az, el: user.el, dist: fit * user.zoom, x: 0, y: 0.5, z: 0 };
      const k = first ? 1 : 1 - Math.exp(-dt * (fight ? 4.5 : 6));
      first = false;
      cur.az += (((g.az - cur.az + Math.PI) % TAU + TAU) % TAU - Math.PI) * k;
      cur.el += (g.el - cur.el) * k; cur.dist += (g.dist - cur.dist) * k;
      cur.x += (g.x - cur.x) * k; cur.y += (g.y - cur.y) * k; cur.z += (g.z - cur.z) * k;
      const p = orbit(cur.az, cur.el, cur.dist, [cur.x, cur.y, cur.z]);
      shake *= Math.exp(-dt * 9);
      cam.position.set(p[0] + Math.sin(time * 61) * shake, p[1] + Math.sin(time * 53) * shake, p[2] + Math.sin(time * 47) * shake);
      cam.lookAt(cur.x, cur.y, cur.z);
    },
  };
}
