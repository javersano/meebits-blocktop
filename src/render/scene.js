// Everything drawn in 3D: the court, six players, the ball, the camera that follows the play.
import {
  AgXToneMapping, CanvasTexture, Color, ConeGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFSoftShadowMap,
  PerspectiveCamera, RingGeometry, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { BALL_R, BOUND_Z } from '../sim/constants.js';
import { buildCourt, PAL } from './court.js';
import { createAvatar, modelUrls, detailFor, setLoadLimit } from './avatar.js';
import { createCrowd } from './crowd.js';
import { Animator } from '../anim/animator.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function ballTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#e9731c'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#2a1a12'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64);
  for (const x of [0, 128, 256]) { g.moveTo(x, 0); g.lineTo(x, 128); }
  for (const x of [64, 192]) { g.moveTo(x - 34, 0); g.bezierCurveTo(x + 22, 40, x + 22, 88, x - 34, 128); g.moveTo(x + 34, 0); g.bezierCurveTo(x - 22, 40, x - 22, 88, x + 34, 128); }
  g.stroke();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** canvas: where to draw. lib: the motion library. models: { local: {token: url}, cdn: string } for modelUrls. low: a small screen. */
export function createScene(canvas, lib, { low = false, models = {} } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping; renderer.toneMappingExposure = 1.08;   // the kit's house look: AgX and a warm low sun
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene(), camera = new PerspectiveCamera(32, 16 / 9, 0.5, 420);
  const court = buildCourt(scene, { low });
  const crowd = createCrowd(scene, lib, { models, low }), playerDetail = detailFor({ low, role: 'player' });
  setLoadLimit(low ? 2 : 4);
  court.sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);

  const ballMat = new MeshStandardMaterial({ map: ballTexture(), roughness: 0.7, emissive: new Color(PAL.heat), emissiveIntensity: 0 });
  const ball = new Mesh(new SphereGeometry(BALL_R, 20, 14), ballMat);
  ball.castShadow = true; scene.add(ball);

  const ringGeo = new RingGeometry(0.44, 0.56, 28), youGeo = new RingGeometry(0.5, 0.7, 28);
  const teamColor = [new Color(PAL.home), new Color(PAL.away)], heatColor = new Color(PAL.heat), chalk = new Color(PAL.line);
  const marker = new Mesh(new ConeGeometry(0.17, 0.3, 4), new MeshBasicMaterial({ color: PAL.line }));
  marker.rotation.x = Math.PI; scene.add(marker);

  let actors = [], time = 0, shake = 0, punch = 0, hype = 0, loaded = 0, ballMode = '', onDribble = null, onMiss = null;
  const carry = new Vector3(), ballAt = new Vector3();
  const focus = new Vector3(0, 1.5, 0), want = new Vector3(), fxNet = [0, 0], fxRim = [0, 0];

  /** Put six players on the court. players: [{ token, team }]. */
  function setPlayers(players) {
    for (const a of actors) { scene.remove(a.av.root, a.ring); if (a.ball) scene.remove(a.ball); }
    loaded = 0;
    crowd.hide(players.map((p) => p.token));
    actors = players.map(({ token, team }) => {
      const av = createAvatar({ token, team, detail: playerDetail });
      const ring = new Mesh(ringGeo, new MeshBasicMaterial({ color: teamColor[team], transparent: true, opacity: 0.85 }));
      ring.rotation.x = -Math.PI / 2;
      scene.add(av.root, ring);
      const actor = { av, ring, anim: new Animator(av.rig, lib, av.scale), ver: 0 };
      const urls = modelUrls(token, models);
      if (urls.length) av.loadModel(urls).then((ok) => { if (ok) loaded++; else if (onMiss) onMiss(token); });
      return actor;
    });
  }

  /** Something happened worth a reaction: called with the sim's events. */
  function react(e) {
    if (e.type === 'score') { fxNet[e.team] = 0.6; hype = Math.min(1, hype + (e.pts >= 3 ? 0.7 : 0.45)); }
    else if (e.type === 'dunk') { shake = 0.32; punch = 1; hype = 1; }
    else if (e.type === 'block' || e.type === 'ankle') { shake = Math.max(shake, 0.14); hype = Math.min(1, hype + 0.5); }
    else if (e.type === 'rim' || e.type === 'miss') fxRim[0] = fxRim[1] = 0.35;
    else if (e.type === 'heat') hype = 1;
  }

  function update(view, dt) {
    time += dt;
    const b = view.ball, holder = b.st === 'held' ? b.holder : -1;
    view.players.forEach((p, i) => {
      const a = actors[i];
      if (!a) return;
      if (a.ver !== a.av.version) { a.anim = new Animator(a.av.rig, lib, a.av.scale); a.ver = a.av.version; }
      const out = a.anim.update(p, dt, view.lab ? view.lab[i] : view);
      a.av.apply(out.pose);
      a.av.root.position.set(p.x, p.y, p.z);
      a.av.root.rotation.y = p.face + (out.yaw || 0);
      const hot = view.heated[p.team] > 0, you = i === view.me;
      a.ring.geometry = you ? youGeo : ringGeo;
      a.ring.position.set(p.x, 0.025, p.z);
      a.ring.material.color.copy(hot ? heatColor : you ? chalk : teamColor[p.team]);
      a.ring.material.opacity = hot ? 0.75 + 0.25 * Math.sin(time * 14) : you ? 1 : 0.8;
      const holds = out.ball && (view.lab ? true : i === holder);
      if (view.lab) { a.ball ??= ball.clone(); scene.add(a.ball); a.ball.visible = !!holds; }
      if (holds) (view.lab ? a.ball.position : ballAt).set(out.ball[0], out.ball[1], out.ball[2]).multiplyScalar(a.av.scale).applyAxisAngle(Y, a.av.root.rotation.y).add(a.av.root.position);
      if (holds && !view.lab && p.st === 'free') { const n = Math.floor(a.anim.drib + 0.5); if (n !== a.bounces) { a.bounces = n; if (onDribble) onDribble(p); } }
    });
    if (holder < 0 || !actors[holder] || !actors[holder].anim.ball) ballAt.set(b.x, b.y, b.z);
    // when the ball changes hands or leaves one, ease from where it was drawn onto its new path
    const mode = holder >= 0 ? `h${holder}` : b.st;
    if (mode !== ballMode) { ballMode = mode; carry.copy(ball.position).sub(ballAt); if (carry.length() > 2.5) carry.set(0, 0, 0); }
    carry.multiplyScalar(Math.exp(-16 * dt));
    ball.position.copy(ballAt).add(carry);
    ball.visible = !view.lab;
    ball.rotation.z -= b.vx * dt * 4; ball.rotation.x += b.vz * dt * 4;
    const hotBall = holder >= 0 ? view.heated[view.players[holder].team] > 0 : b.heat && b.st === 'shot';
    ballMat.emissiveIntensity += ((hotBall ? 1.6 : 0) - ballMat.emissiveIntensity) * Math.min(1, dt * 8);

    const me = view.players[view.me];
    marker.visible = !!me;
    if (me) { marker.position.set(me.x, me.y + 2.72 + Math.sin(time * 5) * 0.06, me.z); marker.rotation.y = time * 2; }

    // hoops: the net snaps on a make, the iron shudders on a miss or a dunk
    court.hoops.forEach((h, t) => {
      fxNet[t] = Math.max(0, fxNet[t] - dt); fxRim[t] = Math.max(0, fxRim[t] - dt);
      const n = fxNet[t] / 0.6;
      h.net.scale.set(1 - 0.25 * Math.sin(n * Math.PI) * n, 1 + 0.5 * Math.sin(n * Math.PI * 3) * n, 1 - 0.25 * Math.sin(n * Math.PI) * n);
      h.rim.rotation.y = Math.sin(time * 60) * fxRim[t] * 0.12;
    });
    hype = Math.max(0, hype - dt * 0.35);
    court.update(time, hype);
    crowd.update(dt, time, hype, ball.position, camera);

    // camera: from the near sideline, panning with the ball and leaning the way the play is going
    const lead = view.poss === 0 ? 1.5 : view.poss === 1 ? -1.5 : 0;
    want.set(clamp(b.x + lead, -9.8, 9.8), 1.5, clamp(b.z * 0.35, -2.2, 2.2) - 0.5);
    focus.lerp(want, 1 - Math.exp(-3.6 * dt));
    shake = Math.max(0, shake - dt * 0.9); punch = Math.max(0, punch - dt * 1.6);
    const j = () => (Math.random() - 0.5) * shake;
    camera.position.set(focus.x * 0.97 + j(), 6.3 + j(), BOUND_Z + 7.4 + focus.z * 0.25);
    camera.lookAt(focus.x + j(), 1.45, focus.z);
    camera.fov = baseFov - punch * punch * 3.5;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  const Y = new Vector3(0, 1, 0);
  let baseFov = 32;

  function resize(w, h, dpr = 1) {
    renderer.setPixelRatio(Math.min(dpr, low ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // hold about 58 degrees across whatever the screen's shape, within reason
    baseFov = clamp((2 * Math.atan(Math.tan((29 * Math.PI) / 180) / camera.aspect) * 180) / Math.PI, 26, 52);
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
  }

  /** Megabytes of texture the scene's meshes hold, mip chains included. The browser checks watch this. */
  function textureMB() {
    const seen = new Set();
    let bytes = 0;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
          const t = m[k];
          if (t && t.image && !seen.has(t.source)) { seen.add(t.source); bytes += (t.image.width || 0) * (t.image.height || 0) * 4 * 1.33; }
        }
      }
    });
    return Math.round(bytes / 1048576);
  }

  return {
    setPlayers, update, resize, react, textureMB, fillCrowd: crowd.fill,
    set onDribble(fn) { onDribble = fn; },
    /** fn(token): a player's model could not be had, and his stand-in plays on. */
    set onMiss(fn) { onMiss = fn; },
    get actors() { return actors; }, get avatars() { return actors.length; }, get modelsLoaded() { return loaded; },
    get crowdLoaded() { return crowd.loaded; }, get crowdSize() { return crowd.size; },
    renderer, camera, scene,
  };
}
