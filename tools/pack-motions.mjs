// Packs Bailey's motions (MeebCo meebits-kit, MIT) into one small binary for the game.
//
//   node tools/pack-motions.mjs [path/to/meebits-kit/blender/meebits_kit/motions]
//
// Kit format: per frame, 25 bones as [w, x, y, z] world-space turns from the T-pose in Blender
// axes (Z up, facing -Y), plus pelvis_offset in metres. We convert to glTF axes (Y up, facing +Z):
// quaternion (w,x,y,z) -> (x, z, -y, w), vector (x,y,z) -> (x, z, -y), and store int16.
// Output: public/assets/motions.json: the index, with the Int16 frames as base64 in `data`, so the
// whole library is one plain JSON file any static host will serve.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BONES } from '../src/anim/skeleton.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.argv[2] || path.resolve(here, '../../vendor/meebits-kit/blender/meebits_kit/motions');
const outDir = path.resolve(here, '../public/assets');

// name -> keep every Nth frame. Locomotion stays at 30 fps; one-shots are halved.
const CLIPS = {
  idle3: 2, idle5: 1, walk4: 1, run3: 1, run2: 1, run1: 1,
  greet1: 2, greet2: 2, greet3: 2, greet4: 2, present1: 2,
};
export const STRIDE = BONES.length * 4 + 3;
const Q = 32767, MM = 10000; // quaternion scale; offsets in 0.1 mm

const chunks = [];
let cursor = 0;
const index = { by: 'Bailey, MeebCo (meebits-kit, MIT)', bones: BONES, stride: STRIDE, clips: {} };

for (const [name, step] of Object.entries(CLIPS)) {
  const clip = JSON.parse(fs.readFileSync(path.join(src, `${name}.json`), 'utf8'));
  const entry = { fps: clip.fps / step, loop: !!clip.loop, travel: !!clip.travel, category: clip.category, types: {} };
  for (const [type, data] of Object.entries(clip.types)) {
    const rows = data.frames.filter((_, i) => i % step === 0 || i === data.frames.length - 1);
    const out = new Int16Array(rows.length * STRIDE);
    const prev = new Float64Array(BONES.length * 4);
    rows.forEach((row, f) => {
      BONES.forEach((bone, b) => {
        const [w, x, y, z] = row[bone];
        let q = [x, z, -y, w];
        const n = Math.hypot(...q) || 1;
        q = q.map((v) => v / n);
        // keep neighbouring frames on the same side so interpolation takes the short way
        if (f > 0 && q[0] * prev[b * 4] + q[1] * prev[b * 4 + 1] + q[2] * prev[b * 4 + 2] + q[3] * prev[b * 4 + 3] < 0) q = q.map((v) => -v);
        for (let k = 0; k < 4; k++) { prev[b * 4 + k] = q[k]; out[f * STRIDE + b * 4 + k] = Math.round(q[k] * Q); }
      });
      const [ox, oy, oz] = row.pelvis_offset || [0, 0, 0];
      const o = [ox, oz, -oy];
      for (let k = 0; k < 3; k++) out[f * STRIDE + BONES.length * 4 + k] = Math.round(o[k] * MM);
    });
    entry.types[type] = { frames: rows.length, speed: data.speed || 0, at: cursor };
    chunks.push(out);
    cursor += out.length;
  }
  index.clips[name] = entry;
}

const all = new Int16Array(cursor);
let at = 0;
for (const c of chunks) { all.set(c, at); at += c.length; }
fs.mkdirSync(outDir, { recursive: true });
index.data = Buffer.from(all.buffer).toString('base64');
fs.writeFileSync(path.join(outDir, 'motions.json'), JSON.stringify(index));
console.log(`packed ${Object.keys(CLIPS).length} clips, ${(all.byteLength / 1024).toFixed(0)} KB`);
