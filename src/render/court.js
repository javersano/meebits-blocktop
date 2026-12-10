// The blacktop: a caged street court at golden hour, built from boxes to sit with voxel players.
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace,
  TorusGeometry, Vector3,
} from 'three';
import { HALF_L, HALF_W, BOUND_X, BOUND_Z, RIM, BOARD, THREE_R } from '../sim/constants.js';

export const PAL = { asphalt: '#252933', court: '#1c6674', paint: '#f2552c', line: '#f6f1e7', home: '#ff6a2b', away: '#2f7bff', heat: '#ffd23f' };

/** A small seeded generator so the court looks the same on every screen. */
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function texture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function groundTexture(W) {
  const H = Math.round((W * BOUND_Z) / BOUND_X), k = W / (2 * BOUND_X), r = lcg(7);
  const X = (x) => (x + BOUND_X) * k, Z = (z) => (z + BOUND_Z) * k;
  return texture(W, H, (g) => {
    g.fillStyle = PAL.asphalt; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`; g.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2); }
    g.fillStyle = PAL.court; g.fillRect(X(-HALF_L), Z(-HALF_W), 2 * HALF_L * k, 2 * HALF_W * k);
    g.save(); g.beginPath(); g.rect(X(-HALF_L), Z(-HALF_W), 2 * HALF_L * k, 2 * HALF_W * k); g.clip();
    for (let i = 0; i < 260; i++) {                    // roller marks and wear in the paint
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '8,20,30'},${0.015 + r() * 0.03})`;
      g.fillRect(r() * W, r() * H, 40 + r() * 260, 3 + r() * 14);
    }
    g.lineWidth = 5; g.strokeStyle = PAL.line;
    for (const s of [1, -1]) {
      g.fillStyle = PAL.paint;                         // the key
      g.fillRect(Math.min(X(s * HALF_L), X(s * (HALF_L - 4.6))), Z(-1.8), 4.6 * k, 3.6 * k);
      g.strokeRect(Math.min(X(s * HALF_L), X(s * (HALF_L - 4.6))), Z(-1.8), 4.6 * k, 3.6 * k);
      g.beginPath(); g.arc(X(s * (HALF_L - 4.6)), Z(0), 1.8 * k, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(X(s * RIM.X), Z(0), THREE_R * k, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(X(s * RIM.X), Z(0), 1.25 * k, 0, Math.PI * 2); g.stroke();
    }
    g.beginPath(); g.moveTo(X(0), Z(-HALF_W)); g.lineTo(X(0), Z(HALF_W)); g.stroke();
    g.fillStyle = PAL.paint; g.beginPath(); g.arc(X(0), Z(0), 1.8 * k, 0, Math.PI * 2); g.fill(); g.stroke();
    // centre mark: a block face, two eyes on a square
    const u = 0.42 * k;
    g.fillStyle = PAL.line; g.fillRect(X(0) - 2 * u, Z(0) - 2 * u, 4 * u, 4 * u);
    g.fillStyle = PAL.asphalt; g.fillRect(X(0) - 1.2 * u, Z(0) - 0.9 * u, 0.7 * u, 1.3 * u); g.fillRect(X(0) + 0.5 * u, Z(0) - 0.9 * u, 0.7 * u, 1.3 * u);
    g.restore();
    g.lineWidth = 6; g.strokeStyle = PAL.line; g.strokeRect(X(-HALF_L), Z(-HALF_W), 2 * HALF_L * k, 2 * HALF_W * k);
  });
}

const chainLink = () => {
  const t = texture(32, 32, (g) => {
    g.clearRect(0, 0, 32, 32); g.strokeStyle = '#ffffff'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-2, -2); g.lineTo(34, 34); g.moveTo(34, -2); g.lineTo(-2, 34); g.stroke();
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
};

function windows(seed, wall, lit) {
  const r = lcg(seed);
  return texture(64, 128, (g) => {
    g.fillStyle = wall; g.fillRect(0, 0, 64, 128);
    for (let y = 6; y < 122; y += 12) for (let x = 5; x < 58; x += 11) {
      g.fillStyle = r() < lit ? (r() < 0.5 ? '#ffd98a' : '#ffb35c') : '#141a2c';
      g.fillRect(x, y, 6, 7);
    }
  });
}

function hoop(s) {
  const g = new Group(), steel = new MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.5, metalness: 0.6 });
  const box = (w, h, d, x, y, z, m = steel) => { const b = new Mesh(new BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  box(0.24, 3.7, 0.24, s * (HALF_L + 1.0), 1.85, 0);
  box(1.3, 0.18, 0.18, s * (HALF_L + 0.45), 3.55, 0);
  const face = texture(256, 160, (c) => {
    c.fillStyle = '#f6f1e7'; c.fillRect(0, 0, 256, 160);
    c.strokeStyle = PAL.paint; c.lineWidth = 8; c.strokeRect(4, 4, 248, 152); c.strokeRect(92, 78, 72, 56);
  });
  const board = box(0.07, BOARD.TOP - BOARD.BOTTOM, BOARD.HALF_W * 2, s * (BOARD.X + 0.035), (BOARD.TOP + BOARD.BOTTOM) / 2, 0,
    new MeshStandardMaterial({ map: face, roughness: 0.35 }));
  const iron = new MeshStandardMaterial({ color: 0xff4a1f, roughness: 0.4, metalness: 0.3 });
  box(BOARD.X - RIM.X - RIM.R + 0.02, 0.04, 0.1, s * (BOARD.X - (BOARD.X - RIM.X - RIM.R) / 2), RIM.H, 0, iron);
  const rim = new Mesh(new TorusGeometry(RIM.R, 0.02, 8, 28), iron);
  rim.rotation.x = Math.PI / 2; rim.position.set(s * RIM.X, RIM.H, 0); rim.castShadow = true; g.add(rim);
  const mesh = texture(64, 64, (c) => {
    c.clearRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 5;
    c.beginPath(); for (let i = -64; i < 128; i += 21) { c.moveTo(i, 0); c.lineTo(i + 64, 64); c.moveTo(i + 64, 0); c.lineTo(i, 64); } c.stroke();
  });
  mesh.wrapS = mesh.wrapT = RepeatWrapping; mesh.repeat.set(4, 1.4);
  const net = new Mesh(new CylinderGeometry(RIM.R, 0.14, 0.46, 14, 3, true),
    new MeshStandardMaterial({ color: 0xf6f1e7, alphaMap: mesh, alphaTest: 0.35, side: DoubleSide, roughness: 0.9 }));
  net.position.set(s * RIM.X, RIM.H - 0.23, 0); g.add(net);
  return { group: g, rim, net, board };
}

/** Returns { group, hoops: [team 0's target, team 1's target], crowd, sun, update(t, hype) }. */
export function buildCourt(scene, { low = false } = {}) {
  const group = new Group(), r = lcg(42);
  scene.background = texture(16, 256, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#16224a'); sky.addColorStop(0.45, '#4b3f78'); sky.addColorStop(0.72, '#c9657a'); sky.addColorStop(0.86, '#f6935a'); sky.addColorStop(1, '#fbd38a');
    g.fillStyle = sky; g.fillRect(0, 0, 16, 256);
  });
  scene.fog = new Fog(new Color('#c9778a'), 55, 190);

  const street = new Mesh(new PlaneGeometry(400, 400), new MeshStandardMaterial({ color: 0x1b1e27, roughness: 1 }));
  street.rotation.x = -Math.PI / 2; street.position.y = -0.02; group.add(street);
  const ground = new Mesh(new PlaneGeometry(2 * BOUND_X, 2 * BOUND_Z), new MeshStandardMaterial({ map: groundTexture(low ? 1024 : 2048), roughness: 0.92 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; group.add(ground);

  const hoops = [hoop(1), hoop(-1)];
  for (const h of hoops) group.add(h.group);

  // the cage: far side and both ends; the near side stays open to the camera
  const link = chainLink(), post = new MeshStandardMaterial({ color: 0x59606c, roughness: 0.5, metalness: 0.7 });
  const fence = (w, x, z, ry) => {
    const t = link.clone(); t.needsUpdate = true; t.repeat.set(w / 0.16, 4.4 / 0.16);
    // blended, not cut out: far off the wires thin to a light veil instead of a speckle, and the crowd behind reads through
    const m = new Mesh(new PlaneGeometry(w, 4.4), new MeshStandardMaterial({ color: 0xaeb6c2, alphaMap: t, transparent: true, opacity: 0.62, alphaTest: 0.03, depthWrite: false, side: DoubleSide, roughness: 0.5, metalness: 0.7 }));
    m.renderOrder = -1;
    m.position.set(x, 2.2, z); m.rotation.y = ry; group.add(m);
    const n = Math.round(w / 3.65);
    for (let i = 0; i <= n; i++) {
      const p = new Mesh(new BoxGeometry(0.09, 4.5, 0.09), post), o = -w / 2 + (w * i) / n;
      p.position.set(x + Math.cos(ry) * o, 2.25, z - Math.sin(ry) * o); p.castShadow = true; group.add(p);
    }
    const rail = new Mesh(new BoxGeometry(w, 0.07, 0.07), post);
    rail.position.set(x, 4.45, z); rail.rotation.y = ry; group.add(rail);
  };
  fence(2 * BOUND_X, 0, -BOUND_Z, 0);
  fence(2 * BOUND_Z, BOUND_X, 0, Math.PI / 2);
  fence(2 * BOUND_Z, -BOUND_X, 0, Math.PI / 2);

  // the block behind: buildings with their lights coming on
  const walls = ['#3b3558', '#4a3a55', '#2f3a5e', '#55405a', '#3a4468'];
  const tower = (x, z, w, d, h) => {
    const b = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial({ map: windows((r() * 1e6) | 0, walls[(r() * walls.length) | 0], 0.25 + r() * 0.3), roughness: 0.9, emissive: 0xffc27a, emissiveIntensity: 0.0 }));
    b.material.map.repeat.set(Math.max(1, Math.round(w / 5)), Math.max(1, Math.round(h / 10)));
    b.material.map.wrapS = b.material.map.wrapT = RepeatWrapping;
    b.position.set(x, h / 2, z); group.add(b);
  };
  for (let x = -62; x < 62;) { const w = 7 + r() * 8; tower(x + w / 2, -BOUND_Z - 16 - r() * 5, w, 10, 9 + r() * 20); x += w + 0.6; }
  for (let x = -70; x < 70;) { const w = 9 + r() * 10; tower(x + w / 2, -BOUND_Z - 34 - r() * 6, w, 12, 20 + r() * 26); x += w + 1; }
  for (const s of [1, -1]) for (let z = -18; z < 10;) { const d = 7 + r() * 7; tower(s * (BOUND_X + 14 + r() * 4), z + d / 2, 10, d, 8 + r() * 16); z += d + 0.8; }

  // bleachers on the far side, and the people on them
  const concrete = new MeshStandardMaterial({ color: 0x6c6f7a, roughness: 0.95 });
  for (let i = 0; i < 3; i++) {
    const s = new Mesh(new BoxGeometry(20, 0.5 + i * 0.5, 1.1), concrete);
    s.position.set(0, (0.5 + i * 0.5) / 2, -BOUND_Z - 1.3 - i * 1.1); s.receiveShadow = true; group.add(s);
  }
  const seats = [];
  for (let row = 0; row < 3; row++) for (let i = 0; i < 26; i++) if (r() < 0.82) seats.push([-9.4 + i * 0.75 + (r() - 0.5) * 0.2, 0.5 + row * 0.5, -BOUND_Z - 1.3 - row * 1.1, r() * 6.28, 0.7 + r() * 0.6]);
  const crowdMat = new MeshStandardMaterial({ roughness: 0.8, flatShading: true });
  const bodies = new InstancedMesh(new BoxGeometry(0.42, 0.62, 0.3), crowdMat, seats.length);
  const heads = new InstancedMesh(new BoxGeometry(0.4, 0.38, 0.38), crowdMat, seats.length);
  const shirts = [0xff6a2b, 0x2f7bff, 0xffd23f, 0xf6f1e7, 0x3ccf91, 0xd14bd1, 0x8a94a8], skins = [0xf1c9a5, 0xd9a273, 0xb07a4d, 0x8a5a36, 0xf3b6c1, 0xa9d8c2];
  const c = new Color();
  seats.forEach((_, i) => { bodies.setColorAt(i, c.setHex(shirts[(r() * shirts.length) | 0])); heads.setColorAt(i, c.setHex(skins[(r() * skins.length) | 0])); });
  group.add(bodies, heads);

  // light: a warm low sun from behind the camera's left shoulder, sky fill from above
  group.add(new HemisphereLight(0x9db2ff, 0x4a3a32, 1.15));
  const sun = new DirectionalLight(0xffc890, 3.1);
  sun.position.set(-16, 13, 17); sun.target.position.set(0, 0, -1);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 13, bottom: -13, near: 1, far: 70 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  group.add(sun, sun.target);

  const m = new Matrix4(), v = new Vector3();
  /** t: seconds. hype 0..1: how hard the crowd is bouncing. */
  function update(t, hype) {
    seats.forEach(([x, y, z, ph, amp], i) => {
      const hop = Math.max(0, Math.sin(t * (5 + amp * 2) + ph)) * (0.03 + hype * 0.28) * amp;
      m.makeTranslation(v.set(x, y + 0.31 + hop, z)); bodies.setMatrixAt(i, m);
      m.makeTranslation(v.set(x, y + 0.82 + hop * 1.15, z + 0.02)); heads.setMatrixAt(i, m);
    });
    bodies.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
  }
  update(0, 0);
  scene.add(group);
  return { group, hoops, sun, update };
}
