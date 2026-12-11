// The board: where the squares are, how it looks, and the marks drawn on it (the selected square,
// where a piece may go, the last move, a king in check).
import { CanvasTexture, CircleGeometry, BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RingGeometry, SRGBColorSpace } from 'three';
import { DISC_R } from './actor.js';

export const S = 1.4;                          // a square's side, metres
export const HALF = 4 * S;
const MARGIN = 0.55, FULL = 8 * S + 2 * MARGIN;
/** The middle of a square: [x, z]. White's side is +z, the a-file is -x. */
export const squareXZ = (sq) => [(sq.charCodeAt(0) - 97 - 3.5) * S, (3.5 - (sq.charCodeAt(1) - 49)) * S];
/** The square under a point of the board, or null off it. */
export function squareAt(x, z) {
  const f = Math.floor(x / S + 4), r = Math.floor(4 - z / S);
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? String.fromCharCode(97 + f) + (r + 1) : null;
}

function topTexture(px) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), k = px / FULL, m = MARGIN * k, s = S * k;
  c.width = c.height = px;
  g.fillStyle = '#23252e'; g.fillRect(0, 0, px, px);
  let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    const dark = (f + r) % 2 === 0, x = m + f * s, y = m + (7 - r) * s, v = (rnd() - 0.5) * 9;
    g.fillStyle = dark ? `rgb(${78 + v},${88 + v},${104 + v})` : `rgb(${203 + v},${205 + v},${199 + v})`;
    g.fillRect(x, y, s + 0.5, s + 0.5);
    g.fillStyle = dark ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)';
    g.fillRect(x, y, s, s * 0.06); g.fillRect(x, y, s * 0.06, s);
  }
  g.strokeStyle = '#f2b632'; g.lineWidth = Math.max(2, px / 340); g.strokeRect(m - g.lineWidth, m - g.lineWidth, 8 * s + 2 * g.lineWidth, 8 * s + 2 * g.lineWidth);
  g.fillStyle = '#8e95a3'; g.font = `700 ${Math.round(m * 0.52)}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const label = (t, x, y, flip) => { g.save(); g.translate(x, y); if (flip) g.rotate(Math.PI); g.fillText(t, 0, 0); g.restore(); };
  for (let i = 0; i < 8; i++) {
    const at = m + (i + 0.5) * s;
    label('ABCDEFGH'[i], at, px - m / 2, false); label('ABCDEFGH'[i], at, m / 2, true);
    label(String(8 - i), m / 2, at, false); label(String(8 - i), px - m / 2, at, true);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function createBoard(scene, { low = false } = {}) {
  const group = new Group();
  const top = new Mesh(new PlaneGeometry(FULL, FULL).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: topTexture(low ? 1024 : 2048), roughness: 0.62, metalness: 0.05 }));
  top.receiveShadow = true;
  const frame = new Mesh(new BoxGeometry(FULL + 0.3, 0.5, FULL + 0.3), new MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.5, metalness: 0.2 }));
  frame.position.y = -0.28;                    // its top well under the squares: two surfaces at one height flicker from afar frame.receiveShadow = true;
  group.add(frame, top);

  // onTop: drawn over the pieces, so a place to go is never hidden behind one
  const mark = (geo, color, opacity, y, order, onTop = false) => {
    const m = new Mesh(geo, new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: !onTop, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    m.position.y = y; m.renderOrder = order; m.visible = false; group.add(m);
    return m;
  };
  const tile = new PlaneGeometry(S, S).rotateX(-Math.PI / 2), dotGeo = new CircleGeometry(0.17, 24).rotateX(-Math.PI / 2);
  const ringGeo = new RingGeometry(DISC_R + 0.02, DISC_R + 0.13, 40).rotateX(-Math.PI / 2);
  const last = [mark(tile, 0xf2b632, 0.3, 0.01, 1), mark(tile, 0xf2b632, 0.3, 0.01, 1)];
  const sel = mark(tile, 0x3fe0c5, 0.45, 0.014, 1), check = mark(tile, 0xff2d2d, 0.5, 0.018, 1);
  const dots = Array.from({ length: 28 }, () => mark(dotGeo, 0x3fe0c5, 0.92, 0.02, 30, true));
  const rings = Array.from({ length: 10 }, () => mark(ringGeo, 0xff4a4a, 0.95, 0.02, 30, true));
  const put = (m, sq) => { const [x, z] = squareXZ(sq); m.position.x = x; m.position.z = z; m.visible = true; };
  scene.add(group);
  let time = 0, checked = false;
  return {
    group,
    /** selected: a square or null. targets: [{ to, capture }]. */
    select(selected, targets = []) {
      sel.visible = false; dots.forEach((d) => (d.visible = false)); rings.forEach((r) => (r.visible = false));
      if (selected) put(sel, selected);
      let d = 0, r = 0;
      for (const t of targets) { const m = t.capture ? rings[r++] : dots[d++]; if (m) put(m, t.to); }
    },
    /** The two squares of the last move, or nothing. */
    lastMove(from, to) { last[0].visible = last[1].visible = false; if (from) { put(last[0], from); put(last[1], to); } },
    /** The square of a king in check, or null. */
    inCheck(sq) { checked = !!sq; check.visible = false; if (sq) put(check, sq); },
    update(dt) { time += dt; if (checked) check.material.opacity = 0.3 + 0.25 * Math.sin(time * 7); },
  };
}
