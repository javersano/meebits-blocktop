// One piece on the stage: a Meebit, the team disc it stands on, and the badge over its head that
// says which piece it is. The Meebit can leave its disc (a jump, a knock-back) and come back.
import { CanvasTexture, CircleGeometry, FrontSide, Group, Mesh, MeshBasicMaterial, RingGeometry, SRGBColorSpace, Sprite, SpriteMaterial } from 'three';
import { createAvatar } from '../render/avatar.js';
import { Puppet } from './puppet.js';

export const SIZE = { p: 0.82, n: 0.95, b: 0.98, r: 1.02, q: 1.08, k: 1.15 };
export const TEAM = {
  w: { disc: 0xf3ecdc, rim: 0xf2b632, plate: '#f6efe0', ink: '#191a20', edge: '#f2b632' },
  b: { disc: 0x15161b, rim: 0xe5383b, plate: '#15161b', ink: '#f6efe0', edge: '#e5383b' },
};
export const DISC_R = 0.5;
const HEAD_TOP = 2.0;                       // the top of a Meebit's head, hat and all, at size 1
const TAU = Math.PI * 2;

// ---- the badge: a chess piece's outline on a small round plate ---------------------------------
const ICON = {
  p: (g) => { dot(g, 50, 31, 14); poly(g, [[39, 47], [61, 47], [69, 76], [31, 76]]); },
  r: (g) => poly(g, [[27, 18], [39, 18], [39, 28], [45, 28], [45, 18], [55, 18], [55, 28], [61, 28], [61, 18], [73, 18], [73, 40], [66, 46], [69, 76], [31, 76], [34, 46], [27, 40]]),
  n: (g) => poly(g, [[33, 76], [36, 58], [45, 45], [31, 48], [26, 39], [43, 21], [49, 11], [55, 20], [67, 29], [73, 48], [70, 76]]),
  b: (g) => { dot(g, 50, 12, 5); g.beginPath(); g.ellipse(50, 36, 15, 20, 0, 0, TAU); g.fill(); poly(g, [[40, 54], [60, 54], [69, 76], [31, 76]]); },
  q: (g) => { poly(g, [[23, 28], [36, 52], [39, 24], [50, 50], [61, 24], [64, 52], [77, 28], [68, 76], [32, 76]]); for (const [x, y] of [[23, 24], [39, 20], [61, 20], [77, 24], [50, 44]]) dot(g, x, y, 5); },
  k: (g) => { g.fillRect(46, 6, 8, 28); g.fillRect(37, 13, 26, 8); poly(g, [[25, 42], [42, 35], [50, 44], [58, 35], [75, 42], [68, 76], [32, 76]]); },
};
function dot(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
function poly(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }
/** Draw a piece's outline in a 100 x 100 box at (x, y), `size` across, in the current fill colour. */
export function drawIcon(g, type, x, y, size) {
  g.save(); g.translate(x, y); g.scale(size / 100, size / 100);
  ICON[type](g);
  g.fillRect(24, 77, 52, 11);
  g.restore();
}
const badges = new Map();
function badgeTexture(color, type) {
  const key = color + type;
  if (!badges.has(key)) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), T = TEAM[color];
    c.width = c.height = 128;
    g.fillStyle = T.edge; dot(g, 64, 64, 62);
    g.fillStyle = T.plate; dot(g, 64, 64, 54);
    g.fillStyle = T.ink; drawIcon(g, type, 23, 20, 82);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
    badges.set(key, t);
  }
  return badges.get(key);
}

// ---- the disc ------------------------------------------------------------------------------------
const discGeo = new CircleGeometry(DISC_R - 0.05, 36).rotateX(-Math.PI / 2), rimGeo = new RingGeometry(DISC_R - 0.07, DISC_R, 44).rotateX(-Math.PI / 2);
const flat = (color) => new MeshBasicMaterial({ color, toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });

// ---- the Dissected: their outer shell is drawn as faint glass, so the anatomy inside shows ------
function glass(root) {
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material) || !/dissected/i.test(o.name)) return;
    const make = (shell) => {
      const m = o.material.clone();
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          { float hi = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b), lo = min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
            bool shell = hi - lo < 0.03 && hi > 0.06 && hi < 0.4;
            ${shell ? 'if (!shell) discard; diffuseColor.a = 0.2;' : 'if (shell) discard;'} }`);
      };
      m.customProgramCacheKey = () => `glass-${shell}`;
      m.alphaTest = 0;
      if (shell) { m.transparent = true; m.depthWrite = false; m.side = FrontSide; }
      return m;
    };
    const n = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
    o.geometry.clearGroups(); o.geometry.addGroup(0, n, 0); o.geometry.addGroup(0, n, 1);
    o.material = [make(false), make(true)];
  });
}

/** A handful of the figure's own colours, for the cubes it breaks into. */
function paletteOf(root) {
  const out = [], c = document.createElement('canvas');
  c.width = c.height = 6;
  const g = c.getContext('2d', { willReadFrequently: true });
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      const img = m.map && m.map.image;
      if (!img) { if (m.color) out.push(m.color.getHex()); continue; }
      try {
        g.clearRect(0, 0, 6, 6); g.drawImage(img, 0, 0, 6, 6);
        const d = g.getImageData(0, 0, 6, 6).data;
        for (let i = 0; i < d.length; i += 28) if (d[i + 3] > 128) out.push((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
      } catch { /* a picture that cannot be read back just gives no colours */ }
    }
  });
  return out.length ? out : [0x8a8f9a];
}

let count = 0;
/** color 'w' | 'b', type 'p' .. 'k'. Stands at (x, z) facing `yaw`; everything else is offsets from there. */
export function createActor({ id, color, type, token, lib, detail }) {
  const av = createAvatar({ token, team: color === 'w' ? 0 : 1, detail }), T = TEAM[color];
  const holder = new Group(), disc = new Mesh(discGeo, flat(T.disc)), rim = new Mesh(rimGeo, flat(T.rim));
  const badge = new Sprite(new SpriteMaterial({ map: badgeTexture(color, type), transparent: true, depthWrite: false, toneMapped: false }));
  disc.position.y = 0.024; rim.position.y = 0.028; disc.renderOrder = 2; rim.renderOrder = 3;
  holder.add(disc, rim, av.root, badge);
  const pup = new Puppet(lib, ++count);
  pup.bind(av.rig);
  let version = av.version;
  const a = {
    id, color, type, token, holder, av, pup,
    x: 0, z: 0, yaw: 0, goal: 0,            // where it stands; which way it faces and is turning to face
    ox: 0, oy: 0, oz: 0, spin: 0,           // the Meebit's own offset from its disc, and extra turn
    size: SIZE[type], grow: 1, squash: 1,   // grow scales all of it, squash only its height
    shown: true, mark: true, state: 'board', badges: true,
    palette: paletteOf(av.root),
    /** Turn to look along (dx, dz), smoothly. */
    face(dx, dz) { if (dx || dz) a.goal = Math.atan2(dx, dz); },
    /** Put it somewhere at once, facing `yaw`, with every offset cleared. */
    place(x, z, yaw = a.goal) { a.x = x; a.z = z; a.yaw = a.goal = yaw; a.ox = a.oy = a.oz = a.spin = 0; a.grow = a.squash = 1; },
    get height() { return HEAD_TOP * a.size * a.grow * a.squash; },
    update(dt) {
      if (av.version !== version) { version = av.version; pup.bind(av.rig); glass(av.root); a.palette = paletteOf(av.root); }
      const d = ((a.goal - a.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
      a.yaw += d * Math.min(1, dt * 14);
      av.apply(pup.update(dt));
      const s = a.size * a.grow, onBoard = a.state === 'board';
      holder.visible = a.state !== 'gone';
      holder.position.set(a.x, 0, a.z);
      av.root.visible = a.shown;
      av.root.position.set(a.ox, a.oy, a.oz);
      av.root.rotation.y = a.yaw + a.spin;
      av.root.scale.set(s, s * a.squash, s);
      disc.visible = rim.visible = onBoard && a.mark;
      badge.visible = onBoard && a.shown && a.badges && type !== 'p' && a.grow > 0.5;      // no badge means a pawn
      badge.position.set(a.ox, a.oy + a.height + 0.3, a.oz);
      badge.scale.setScalar(0.72);
    },
  };
  return a;
}
