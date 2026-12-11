// The stage: the scene, the 32 Meebits on it, and everything the game may ask of them.
// The game says what happened (a move record); the stage plays it out and says when it is done.
import { AgXToneMapping, CanvasTexture, CircleGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, PCFSoftShadowMap, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { detailFor, modelUrls } from '../render/avatar.js';
import { createActor } from './actor.js';
import { createBoard, squareAt, squareXZ, HALF, S } from './board.js';
import { createCamera } from './camera.js';
import { createFx } from './fx.js';
import { stageMove } from './fight.js';
import { flinch, defeat } from './moves.js';

const BENCH = 0.55, CHEERS = ['greet1', 'greet2', 'greet3', 'present1'];
const forward = (color) => (color === 'w' ? -1 : 1);            // White looks up the board, toward -z
const homeYaw = (color) => (color === 'w' ? Math.PI : 0);

export function createStage(canvas, lib, { low = false, local = {}, cdn = '', onTap = () => {}, sfx = () => {} } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1.5 : 2));
  renderer.toneMapping = AgXToneMapping; renderer.toneMappingExposure = 1.1; renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = !low; renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  scene.background = new Color(0x0c0d12); scene.fog = new Fog(0x0c0d12, 45, 120);
  scene.add(new HemisphereLight(0xe6ecff, 0x2a2622, 1.5));
  const sun = new DirectionalLight(0xfff0d8, 2.6);
  sun.position.set(7, 16, 9);
  if (!low) {
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 2, far: 40 });
  }
  const rim = new DirectionalLight(0x7fa4ff, 0.9);
  rim.position.set(-8, 7, -12);
  scene.add(sun, rim);
  // a pool of light on the floor around the board
  const glow = document.createElement('canvas'); glow.width = glow.height = 256;
  const gg = glow.getContext('2d'), grad = gg.createRadialGradient(128, 128, 20, 128, 128, 128);
  grad.addColorStop(0, '#2b2f3d'); grad.addColorStop(0.45, '#181a22'); grad.addColorStop(1, '#0c0d12');
  gg.fillStyle = grad; gg.fillRect(0, 0, 256, 256);
  const floorMap = new CanvasTexture(glow); floorMap.colorSpace = SRGBColorSpace;
  const floor = new Mesh(new CircleGeometry(70, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: floorMap, toneMapped: false }));
  floor.position.y = -0.5; scene.add(floor);

  const board = createBoard(scene, { low }), fx = createFx(scene, { low });
  const camera = createCamera(canvas, { onTap: (x, y) => onTap(pick(x, y)) });
  const actors = new Map(), detail = detailFor({ low, role: 'piece' }), later = [], misses = [];
  let W = 1, H = 1, portrait = false, tl = null, done = null, fights = 'full', badges = true, loaded = 0, pad = { top: 0, bottom: 0 };

  function add({ id, color, type, token }) {
    if (actors.has(id)) return actors.get(id);
    const a = createActor({ id, color, type, token, lib, detail });
    a.badges = badges; a.state = 'gone';
    actors.set(id, a); scene.add(a.holder);
    a.av.loadModel(modelUrls(token, { local, cdn })).then((ok) => { if (ok) loaded++; else misses.push(token); });
    return a;
  }

  /** Where the nth captured piece of a colour waits: beside the board on a wide window, behind it on a tall one. */
  function benchSpot(color, i) {
    const side = color === 'b' ? 1 : -1, along = (0.6 - HALF + i * (2 * HALF - 1.2) / 15) * side, off = (HALF + 1.2) * side;
    return portrait ? [along, off] : [off, -along];
  }
  function frame() {
    const e = HALF + 0.55, p = 3.5 * S, b = HALF + 1.55;
    const pts = [[e, 0, e], [-e, 0, e], [e, 0, -e], [-e, 0, -e], [p, 2.5, p], [-p, 2.5, p], [p, 2.5, -p], [-p, 2.5, -p]];
    const q = HALF - 0.4;
    if (portrait) pts.push([q, 1.25, b], [-q, 1.25, b], [q, 1.25, -b], [-q, 1.25, -b]);
    else pts.push([b, 1.25, q], [-b, 1.25, q], [b, 1.25, -q], [-b, 1.25, -q]);
    camera.frame(pts, { l: 0.012, r: 0.012, t: pad.top / H + 0.008, b: pad.bottom / H + 0.008 });
  }

  /** Put everything where the game says it is, at once. where: { board: { square: id }, bench: { w: [ids], b: [ids] } }. */
  function layout(where) {
    if (done) { const d = done; tl = null; done = null; d(); }
    later.length = 0; camera.release();
    const seen = new Set();
    for (const [sq, id] of Object.entries(where.board)) {
      const a = actors.get(id), [x, z] = squareXZ(sq);
      a.state = 'board'; a.place(x, z, homeYaw(a.color)); seen.add(id);
    }
    for (const color of ['w', 'b']) where.bench[color].forEach((id, i) => {
      const a = actors.get(id), [x, z] = benchSpot(color, i);
      a.state = 'bench'; a.place(x, z, Math.atan2(-x, -z)); a.grow = BENCH; seen.add(id);
    });
    for (const a of actors.values()) {
      if (!seen.has(a.id)) a.state = 'gone';
      a.shown = true; a.mark = true; a.pup.stop(); a.pup.stand();
    }
    current = where;
  }
  let current = { board: {}, bench: { w: [], b: [] } };

  const ctx = {
    fx, cam: camera, sfx, forward,
    get fights() { return fights; },
    at: squareXZ,
    shake: (k) => camera.shake(k),
    fightCam(t, at, center, dx, dz) { t.call(at, () => camera.fight(center[0], center[1], dx, dz)); },
    /** The piece breaks into cubes of its own colours, and a moment later is standing with the other captured ones. */
    shatter(v, { out = 2.4, up = 3, vx = 0, vz = 0, n, size } = {}) {
      const opts = { x: v.x + v.ox, z: v.z + v.oz, y0: v.oy + 0.05, y1: v.oy + Math.max(0.15, v.height * 0.95), r: 0.3 * v.size * v.grow, colors: v.palette, out, up, vx, vz };
      if (n) opts.n = n;
      if (size) opts.size = size;
      fx.burst(opts);
      sfx('burst');
      v.shown = false; v.mark = false;
      later.push({ t: 0.75, fn() {
        const i = current.bench[v.color].indexOf(v.id);
        if (i < 0) return;
        const [x, z] = benchSpot(v.color, i);
        v.state = 'bench'; v.place(x, z, Math.atan2(-x, -z)); v.grow = BENCH; v.shown = true; v.pup.stop(); v.pup.stand();
      } });
    },
  };

  const v3 = new Vector3(), right = new Vector3();
  const project = (x, y, z) => { v3.set(x, y, z).project(camera.cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H]; };
  /**
   * What is under a point of the window: { id: the piece whose body is there, off: how far from the
   * middle of that body (0) to its edge (1), square: the square of the floor there, x, y }.
   * Where bodies overlap, the one nearer the camera is the one that is seen.
   */
  function pick(px, py) {
    const cam = camera.cam;
    cam.updateMatrixWorld();
    right.setFromMatrixColumn(cam.matrixWorld, 0);
    let id = null, off = 1, nearest = Infinity;
    for (const a of actors.values()) {
      if (a.state !== 'board' || !a.shown) continue;
      const [x0, y0] = project(a.x, 0.1, a.z), [x1, y1] = project(a.x, a.height * 0.95, a.z), [xr, yr] = project(a.x + right.x * 0.3 * a.size, 0.1, a.z + right.z * 0.3 * a.size);
      const r = Math.max(11, Math.hypot(xr - x0, yr - y0)), ex = x1 - x0, ey = y1 - y0;
      const k = Math.max(0, Math.min(1, ((px - x0) * ex + (py - y0) * ey) / (ex * ex + ey * ey || 1)));
      const away = Math.hypot(px - x0 - ex * k, py - y0 - ey * k) / r;
      if (away > 1) continue;
      const d = cam.position.distanceToSquared(v3.set(a.x, 0, a.z));
      if (d < nearest) { nearest = d; id = a.id; off = away; }
    }
    v3.set(px / W * 2 - 1, 1 - py / H * 2, 0.5).unproject(cam).sub(cam.position);
    const t = v3.y < -1e-6 ? -cam.position.y / v3.y : -1;
    return { id, off, square: t > 0 ? squareAt(cam.position.x + v3.x * t, cam.position.z + v3.z * t) : null, x: px, y: py };
  }
  /** The one of these squares whose mark on the floor is under a point of the window: { square, off: 0 at its middle to 1 at its edge }, or null. */
  function near(px, py, squares) {
    camera.cam.updateMatrixWorld();
    right.setFromMatrixColumn(camera.cam.matrixWorld, 0);
    let found = null, best = 1;
    for (const sq of squares) {
      const [x, z] = squareXZ(sq), [cx, cy] = project(x, 0, z), [rx, ry] = project(x + right.x * S * 0.42, 0, z + right.z * S * 0.42);
      const d = Math.hypot(px - cx, py - cy) / Math.max(15, Math.hypot(rx - cx, ry - cy));
      if (d < best) { best = d; found = { square: sq, off: d }; }
    }
    return found;
  }

  return {
    board, camera, actors, fx,
    /** Bring the cast on: [{ id, color, type, token }], the important pieces' models first. */
    cast(list) { for (const p of [...list].sort((a, b) => 'kqrbnp'.indexOf(a.type) - 'kqrbnp'.indexOf(b.type))) add(p); },
    /** A piece that was not in the cast (a promotion). */
    spawn: add,
    layout,
    /** Play a move out. rec carries actor ids: actor, victim, rook, promoted. `after` is where everything ends up. Resolves when done. */
    play(rec, after) {
      current = after;
      const get = (id) => (id ? actors.get(id) : null);
      tl = stageMove(ctx, { ...rec, actor: get(rec.actor), victim: get(rec.victim), rook: get(rec.rook), promoted: get(rec.promoted) });
      return new Promise((go) => { done = go; });
    },
    get busy() { return !!tl; },
    /** A king flinches at check. */
    check(id) { const k = actors.get(id); if (k) k.pup.play(flinch, 0.7); },
    /** The loser's king sits down; the winners celebrate, one after another. */
    mate(loserKing, winner) {
      const k = actors.get(loserKing);
      if (k) k.pup.play(defeat, 1.2, { hold: true });
      let i = 0;
      for (const a of actors.values()) if (a.color === winner && a.state === 'board') { const n = i++; later.push({ t: 0.3 + n * 0.09, fn: () => a.pup.once(CHEERS[n % CHEERS.length]) }); }
    },
    setFights(mode) { fights = mode; },
    setBadges(on) { badges = on; for (const a of actors.values()) a.badges = on; },
    /** How many pixels the controls cover at the top and bottom of the window. */
    setPad(top, bottom) { pad = { top, bottom }; frame(); },
    resize(w, h) {
      W = w; H = h; portrait = w < h;
      renderer.setSize(w, h, false); camera.resize(w, h); frame();
      if (!tl) layout(current);
    },
    pick, near,
    /** Move everything on by dt seconds and, unless told not to, draw it. */
    update(dt, draw = true) {
      if (tl && tl.update(dt)) { const d = done; tl = null; done = null; if (d) d(); }
      for (let i = later.length - 1; i >= 0; i--) if ((later[i].t -= dt) <= 0) later.splice(i, 1)[0].fn();
      for (const a of actors.values()) a.update(dt);
      board.update(dt); fx.update(dt); camera.update(dt);
      if (draw) renderer.render(scene, camera.cam);
    },
    get models() { return { want: actors.size, have: loaded, missed: misses.slice() }; },
    /** What one frame costs to draw. */
    get cost() { const r = renderer.info; return { calls: r.render.calls, triangles: r.render.triangles, textures: r.memory.textures }; },
  };
}
