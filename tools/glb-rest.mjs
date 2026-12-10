// Reads a GLB's node tree (no meshes, no decoding) and rebuilds it as bare Three.js objects.
// Enough to measure a model's skeleton, and to test the rig code on a real Meebit in Node.
import fs from 'node:fs';
import { Bone, Group } from 'three';

export function glbJson(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${file} is not a GLB file`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
}

/** Returns { root, byName }: the scene's nodes as Bones under one Group, in their rest pose. */
export function skeletonOf(file) {
  const g = glbJson(file), root = new Group(), made = g.nodes.map((n) => {
    const o = new Bone();
    o.name = n.name || '';
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  const child = new Set();
  g.nodes.forEach((n, i) => (n.children || []).forEach((c) => { made[i].add(made[c]); child.add(c); }));
  made.forEach((o, i) => { if (!child.has(i)) root.add(o); });
  return { root, byName: Object.fromEntries(made.map((o) => [o.name, o])), json: g };
}
