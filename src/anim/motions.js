// Bailey's motions, as packed by tools/pack-motions.mjs: 25 quaternions and a pelvis offset per
// frame as Int16, already in character space, carried as base64 inside one JSON file.
import { NB } from './skeleton.js';

const MM = 1 / 10000;

/** packed: the parsed motions.json. */
export function loadMotions(packed) {
  const bin = atob(packed.data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { index: packed, data: new Int16Array(bytes.buffer), stride: packed.stride };
}

const entry = (lib, name, type) => {
  const clip = lib.index.clips[name];
  if (!clip) throw new Error(`There is no motion called ${name}`);
  return [clip, clip.types[type] || clip.types.male];
};

/** A clip of n frames closes on a copy of its first frame, so it lasts (n - 1) / fps. */
export function clipInfo(lib, name, type) {
  const [clip, t] = entry(lib, name, type);
  return { duration: (t.frames - 1) / clip.fps, speed: t.speed, loop: clip.loop, category: clip.category };
}

/** Write the clip's pose at `time` seconds into `pose`. Looping clips wrap; one-shots hold their ends. */
export function sampleClip(lib, name, type, time, pose) {
  const [clip, t] = entry(lib, name, type);
  const last = t.frames - 1;
  let f = time * clip.fps;
  if (clip.loop) { f %= last; if (f < 0) f += last; } else f = Math.min(Math.max(f, 0), last);
  const i0 = Math.min(Math.floor(f), Math.max(last - 1, 0)), u = f - i0;
  const d = lib.data, a = t.at + i0 * lib.stride, b = t.at + Math.min(i0 + 1, last) * lib.stride, q = pose.q;
  for (let i = 0; i < NB * 4; i += 4) {
    const x = d[a + i] + (d[b + i] - d[a + i]) * u, y = d[a + i + 1] + (d[b + i + 1] - d[a + i + 1]) * u;
    const z = d[a + i + 2] + (d[b + i + 2] - d[a + i + 2]) * u, w = d[a + i + 3] + (d[b + i + 3] - d[a + i + 3]) * u;
    const n = 1 / (Math.hypot(x, y, z, w) || 1);
    q[i] = x * n; q[i + 1] = y * n; q[i + 2] = z * n; q[i + 3] = w * n;
  }
  for (let k = 0; k < 3; k++) pose.off[k] = (d[a + NB * 4 + k] + (d[b + NB * 4 + k] - d[a + NB * 4 + k]) * u) * MM;
  return pose;
}
