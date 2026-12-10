// Small shared helpers for the simulation.
import { RIM, DUNK } from './constants.js';

export { rand } from './rng.js';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** +1 for the team attacking the +X rim, -1 for the other. */
export const dirOf = (team) => (team === 0 ? 1 : -1);
const RIMS = [Object.freeze({ x: RIM.X, z: 0 }), Object.freeze({ x: -RIM.X, z: 0 })];
/** The rim a team shoots at. */
export const rimOf = (team) => RIMS[team];

/** A facing angle f points along (sin f, cos f) on XZ, so 0 faces +Z and pi/2 faces +X. */
export const faceTo = (dx, dz) => Math.atan2(dx, dz);
export function angDiff(a, b) {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

export const holds = (g, p) => g.ball.st === 'held' && g.ball.holder === p.id;

/** Record something that happened this tick. Views and sound play events once each, by seq. */
export function emit(g, type, data) {
  const e = { seq: ++g.seq, tick: g.tick, type, ...data };
  g.events.push(e);
  if (g.events.length > 96) g.events.splice(0, g.events.length - 96);
  return e;
}

/** Where a dunking player is `t` seconds into his dunk: [x, y, z]. He runs the whole way and rises after the gather. */
export function dunkAt(p, t, out) {
  const u = clamp(t / p.dur, 0, 1), lift = 0.22;
  const v = clamp((t - lift) / Math.max(p.dur - lift, 0.05), 0, 1);
  out[0] = lerp(p.sx, p.ax, u);
  out[1] = DUNK.HEIGHT * (1 - (1 - v) * (1 - v)) * (1 + 0.18 * Math.sin(Math.PI * v));
  out[2] = lerp(p.sz, p.az, u);
  return out;
}
