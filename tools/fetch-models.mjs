// Downloads Meebit models from the MeebCo CDN into public/models, for builds that ship their own
// copies (a host that blocks other origins, or playing offline). The game lists them from
// public/models/index.json. Models stay under the Meebits NFT License Terms; they are not committed.
//
//   node tools/fetch-models.mjs 9382 8506 2785     these tokens
//   node tools/fetch-models.mjs --random 20        twenty at random
// Behind a proxy that Node should read from the environment: NODE_USE_ENV_PROXY=1 node tools/fetch-models.mjs ...
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { skeletonOf } from './glb-rest.mjs';
import { bodyTypeFromArm } from '../src/anim/skeleton.js';

const CDN = (t) => `https://cdn.meebco.com/meebco-site/glb/${String(t).padStart(5, '0')}.glb`;
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/models');
fs.mkdirSync(dir, { recursive: true });

const args = process.argv.slice(2), tokens = new Set();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--random') { const n = +args[++i]; while (tokens.size < n) tokens.add(1 + Math.floor(Math.random() * 20000)); } else tokens.add(+args[i]);
}
for (const t of tokens) {
  if (!Number.isInteger(t) || t < 1 || t > 20000) { console.error(`Meebits run from 1 to 20000, so there is no Meebit ${t}`); continue; }
  const file = path.join(dir, `${String(t).padStart(5, '0')}.glb`);
  if (fs.existsSync(file)) continue;
  try {
    const r = await fetch(CDN(t), { headers: { 'user-agent': 'meebits-blocktop/0.1' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = Buffer.from(await r.arrayBuffer());
    if (data.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a GLB file');
    fs.writeFileSync(file, data);
  } catch (e) { console.error(`Could not download Meebit ${t}: ${e.message}`); }
}

/** What a model is, read from its skeleton and the names of its parts. */
export function describe(file) {
  const { byName, root } = skeletonOf(file);
  root.updateMatrixWorld(true);
  const p = (n) => byName[n].getWorldPosition(byName[n].position.clone());
  const arm = p('hand_l').distanceTo(p('upperarm_l'));
  const parts = Object.keys(byName).filter((n) => n.startsWith('meebits_')).map((n) => n.replace('meebits_', ''));
  return { type: bodyTypeFromArm(arm), arm, headJoint: p('head').y, parts };
}

const have = fs.readdirSync(dir).filter((f) => /^\d{5}\.glb$/.test(f)).sort();
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(have.map((f) => +f.slice(0, 5))));
for (const f of have) {
  const d = describe(path.join(dir, f));
  console.log(`${f.slice(0, 5)}  ${(fs.statSync(path.join(dir, f)).size / 1024).toFixed(0).padStart(4)} KB  ${d.type.padEnd(7)} arm ${d.arm.toFixed(3)}  head joint ${d.headJoint.toFixed(2)}  ${d.parts.join(' ').slice(0, 110)}`);
}
console.log(`${have.length} models in public/models`);
