// Meebits at the fence. A handful of real ones stand just outside the cage, behind the far sideline and
// both baskets. They idle, turn to watch the ball, and wave and jump when the crowd gets loud.
// A place stays empty until its Meebit's model is in: nobody here is a stand-in.
import { Frustum, Matrix4, Sphere, Vector3 } from 'three';
import { BOUND_X, BOUND_Z } from '../sim/constants.js';
import { angDiff } from '../sim/core.js';
import { newPose, blendPose, copyPose } from '../anim/skeleton.js';
import { sampleClip, clipInfo } from '../anim/motions.js';
import { createAvatar, detailFor, modelUrls, FIRST_TOKEN, LAST_TOKEN } from './avatar.js';

const GAP = 0.55;                                       // how far outside the fence they stand
const CHEERS = ['greet1', 'present1', 'greet2', 'greet3', 'greet4'];

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/** Spread `count` places along a line of `length`, each nudged inside its own slot so no two are closer than about a metre. */
function along(count, length, r) {
  const slot = length / Math.max(count, 1), out = [];
  for (let i = 0; i < count; i++) out.push(-length / 2 + (i + 0.5) * slot + (r() - 0.5) * Math.max(0, slot - 1) * 0.8);
  return out;
}

/**
 * `n` places { x, z, face } outside the cage: most along the far fence, one in five behind each basket.
 * Listed best seat first (mid-court on the far side, then outward, then the ends), so the first models to
 * arrive take the places the camera sees most. The open near side stays clear.
 */
export function crowdSpots(n) {
  const r = lcg(11), ends = Math.floor(n / 5), far = n - 2 * ends, out = [];
  const facing = (x, z) => ({ x, z, face: Math.atan2(-x, -z) });
  for (const x of along(far, 2 * (BOUND_X - 1.4), r).sort((a, b) => Math.abs(a) - Math.abs(b))) out.push(facing(x, -(BOUND_Z + GAP)));
  const zs = [1, -1].map(() => along(ends, 10.4, r).map((z) => z - 1.8).sort((a, b) => Math.abs(a + 1) - Math.abs(b + 1)));
  for (let i = 0; i < ends; i++) for (const [k, side] of [[0, 1], [1, -1]]) out.push(facing(side * (BOUND_X + GAP), zs[k][i]));
  return out;
}

/**
 * Up to `n` different tokens for the crowd, none of them in `avoid`. With the CDN in reach they come from the
 * whole collection; otherwise from the models packed with this build, leaving `keep` of those for the players.
 */
export function crowdTokens(n, { pool = [], cdn = '', avoid = [], rnd = Math.random, keep = 3 } = {}) {
  const taken = new Set(avoid), out = [];
  if (!(n > 0)) return out;
  if (cdn) {
    for (let tries = 0; out.length < n && tries < n * 50; tries++) {
      const t = FIRST_TOKEN + Math.floor(rnd() * (LAST_TOKEN - FIRST_TOKEN + 1));
      if (!taken.has(t)) { taken.add(t); out.push(t); }
    }
    return out;
  }
  const free = pool.filter((t) => !taken.has(t));
  for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
  return free.slice(0, Math.max(0, Math.min(n, free.length - keep)));
}

/** models: { local, cdn } as for modelUrls. Returns { fill, hide, update, size, loaded }. */
export function createCrowd(scene, lib, { models = {}, low = false } = {}) {
  const members = [], detail = detailFor({ low, role: 'crowd' }), r = lcg(23);
  const idle = newPose(), cheer = newPose(), pose = newPose();
  const frustum = new Frustum(), pv = new Matrix4(), body = new Sphere(new Vector3(), 1.7);
  let loaded = 0, frame = 0;

  /** Stand these Meebits around the court. Each appears when its model has loaded. */
  function fill(tokens) {
    const spots = crowdSpots(tokens.length);
    tokens.forEach((token, i) => {
      const av = createAvatar({ token, team: 0, detail }), s = spots[i];
      const m = { av, token, x: s.x, z: s.z, yaw: s.face, ph: r() * 6.28, amp: 0.7 + r() * 0.6, cheer: CHEERS[i % CHEERS.length], t: r() * 20, w: 0, grow: 0, ready: false, hidden: false };
      av.root.visible = false;
      av.root.position.set(s.x, 0, s.z);
      scene.add(av.root);
      members.push(m);
      const urls = modelUrls(token, models);
      if (!urls.length) return;
      av.loadModel(urls).then((ok) => {
        if (!ok) return;
        av.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });   // they stand outside the light's reach
        m.ready = true; loaded++;
      });
    });
  }

  /** Step aside, anyone who is on the court this game: a Meebit is one of one. */
  function hide(tokens) { for (const m of members) m.hidden = tokens.includes(m.token); }

  /** hype 0..1: how loud the crowd is. ball: where the ball is drawn. */
  function update(dt, time, hype, ball, camera) {
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    frame++;
    members.forEach((m, i) => {
      const root = m.av.root;
      body.center.set(m.x, 1.1, m.z);
      root.visible = m.ready && !m.hidden && frustum.intersectsSphere(body);
      if (!m.ready || m.hidden) return;
      m.t += dt;
      m.grow = Math.min(1, m.grow + dt * 2.5);
      m.w += ((hype > 0.3 ? 1 : 0) - m.w) * Math.min(1, dt * 5);
      m.yaw += angDiff(Math.atan2(ball.x - m.x, ball.z - m.z), m.yaw) * Math.min(1, dt * 2.2);
      if (!root.visible) return;
      const hop = Math.max(0, Math.sin(time * (5 + m.amp * 2) + m.ph)) * hype * 0.34 * m.amp;
      const g = m.grow * m.grow * (3 - 2 * m.grow);
      root.position.set(m.x, hop, m.z);
      root.rotation.y = m.yaw;
      root.scale.setScalar(0.4 + 0.6 * g);
      if (low && (i + frame) % 2 && m.grow === 1) return;                   // small screens pose half the crowd each frame
      const type = m.av.rig.bodyType;
      sampleClip(lib, 'idle3', type, m.t, idle);
      if (m.w > 0.01) {
        sampleClip(lib, m.cheer, type, m.t % clipInfo(lib, m.cheer, type).duration, cheer);
        blendPose(pose, idle, cheer, m.w * m.w * (3 - 2 * m.w));
      } else copyPose(pose, idle);
      m.av.apply(pose);
    });
  }

  return { fill, hide, update, get size() { return members.length; }, get loaded() { return loaded; }, get members() { return members; } };
}
