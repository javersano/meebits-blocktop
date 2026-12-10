// The block stand-in: a Meebit-shaped figure of boxes on the same 25 bones. It plays while a
// Meebit's model downloads, and stays if the model cannot be had.
import { Bone, BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { BONES, PARENT, STANDIN_REST } from '../anim/skeleton.js';

const SKINS = [0xf1c9a5, 0xd9a273, 0xb07a4d, 0x8a5a36, 0xf3b6c1, 0xa9d8c2, 0x9fb3c8];
// [bone, centre x, y, z, size x, y, z, part]; one side only for limbs, mirrored below
const BOXES = [
  ['pelvis', 0, 0.62, 0, 0.34, 0.13, 0.21, 'pants'],
  ['spine_03', 0, 0.94, 0, 0.36, 0.52, 0.22, 'shirt'],
  ['head', 0, 1.41, 0.01, 0.44, 0.42, 0.42, 'skin'],
  ['head', 0, 1.645, -0.01, 0.46, 0.07, 0.46, 'cap'],
  ['head', 0, 1.62, 0.27, 0.4, 0.03, 0.14, 'cap'],
  ['head', 0.1, 1.44, 0.221, 0.05, 0.1, 0.02, 'ink'],
  ['head', -0.1, 1.44, 0.221, 0.05, 0.1, 0.02, 'ink'],
];
const LIMBS = [
  ['upperarm', 0.3225, 1.126, 0, 0.185, 0.1, 0.1, 'shirt'],
  ['lowerarm', 0.5075, 1.126, 0, 0.185, 0.09, 0.09, 'skin'],
  ['hand', 0.64, 1.126, 0, 0.08, 0.09, 0.09, 'skin'],
  ['thigh', 0.125, 0.4425, 0, 0.15, 0.285, 0.16, 'pants'],
  ['calf', 0.125, 0.2, 0, 0.14, 0.2, 0.15, 'pants'],
  ['foot', 0.125, 0.045, 0.05, 0.15, 0.09, 0.27, 'shoes'],
];

/**
 * Returns { object, bones: {name: Bone}, materials }.
 * twist: give each bone an odd orientation at rest and hang the pelvis under a turned root bone,
 * as real models do. The figure looks the same; it exists to prove the rig code does not care.
 */
export function buildStandin({ twist = false, team = 0, token = 1 } = {}) {
  const teamColor = team === 0 ? 0xff6a2b : 0x2f7bff;
  const mat = (color, rough = 0.75) => new MeshStandardMaterial({ color, roughness: rough, metalness: 0, flatShading: true });
  const materials = {
    skin: mat(SKINS[token % SKINS.length]), shirt: mat(teamColor), pants: mat(team === 0 ? 0x2a2d3a : 0x1f2733),
    shoes: mat(0xf4f1ea, 0.5), cap: mat(team === 0 ? 0x7a1f12 : 0x112a66), ink: mat(0x14141c, 0.4),
  };
  const object = new Group();
  const bones = {}, worldQ = {}, worldP = {};
  const restQ = (i) => (twist ? new Quaternion().setFromAxisAngle(new Vector3(Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1)).normalize(), 0.6 + (i % 5) * 0.5) : new Quaternion());

  let top = object, topQ = new Quaternion(), topP = new Vector3();
  if (twist) {
    top = new Bone(); top.name = 'root';
    topQ = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    top.quaternion.copy(topQ);
    object.add(top);
  }
  BONES.forEach((name, i) => {
    const bone = new Bone();
    bone.name = name;
    const q = restQ(i + 1), p = new Vector3(...STANDIN_REST[name]);
    const pi = PARENT[i], pq = pi < 0 ? topQ : worldQ[BONES[pi]], pp = pi < 0 ? topP : worldP[BONES[pi]];
    const inv = pq.clone().invert();
    bone.position.copy(p).sub(pp).applyQuaternion(inv);
    bone.quaternion.copy(inv).multiply(q);
    (pi < 0 ? top : bones[BONES[pi]]).add(bone);
    bones[name] = bone; worldQ[name] = q; worldP[name] = p;
  });

  const add = (boneName, cx, cy, cz, sx, sy, sz, part) => {
    const mesh = new Mesh(new BoxGeometry(sx, sy, sz), materials[part]);
    const inv = worldQ[boneName].clone().invert();
    mesh.position.set(cx, cy, cz).sub(worldP[boneName]).applyQuaternion(inv);
    mesh.quaternion.copy(inv);
    mesh.castShadow = true;
    bones[boneName].add(mesh);
  };
  for (const b of BOXES) add(...b);
  for (const [bone, cx, ...rest] of LIMBS) { add(`${bone}_l`, cx, ...rest); add(`${bone}_r`, -cx, ...rest); }
  return { object, bones, materials };
}
