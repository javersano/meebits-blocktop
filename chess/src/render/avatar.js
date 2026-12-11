// One Meebit on screen: its own model when it can be had, the block stand-in until then.
import { Group, Source } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildStandin } from './standin.js';
import { bindRig } from './rigbind.js';

export const FIRST_TOKEN = 1, LAST_TOKEN = 20000;
/** Every player's head joint is set to this height, so all Meebits play at one size: about 2 m tall. Metres. */
export const HEAD_JOINT = 1.44;
const TIMEOUT_MS = 15000;

export const validToken = (t) => Number.isInteger(t) && t >= FIRST_TOKEN && t <= LAST_TOKEN;
export const pad = (t) => String(t).padStart(5, '0');
/** Three different token numbers from an array or from text like "9382,8506,2785"; null for anything else. */
export function parseSquad(v) {
  const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  const out = parts.map((x) => (typeof x === 'number' ? x : /^\s*\d{1,5}\s*$/.test(x) ? +x : NaN));
  return out.length === 3 && out.every(validToken) && new Set(out).size === 3 ? out : null;
}

/**
 * How much texture a Meebit carries here. A model is light on triangles (about 5,000) but ships some 25
 * maps, most of them 1024 px: about 100 MB on the graphics card as delivered. On a court seen from the
 * sideline that detail is far below a pixel, so each kind of map is cut to a largest side, or left out (0):
 * `base` colour, `mr` metal and roughness, `normal` the bevels on the voxel edges.
 */
export function detailFor({ low = false, role = 'player' } = {}) {
  if (role === 'crowd') return { base: low ? 128 : 256, mr: 64, normal: 0 };
  if (role === 'piece') return low ? { base: 128, mr: 0, normal: 0 } : { base: 256, mr: 128, normal: 0 };      // 32 on screen at once
  return low ? { base: 256, mr: 128, normal: 0 } : { base: 512, mr: 256, normal: 512 };
}

/** Remove from a glTF's JSON the maps a detail level leaves out, so they are never decoded. Returns the JSON. */
export function trimMaterials(json, detail) {
  for (const m of json.materials || []) {
    if (!detail.normal) delete m.normalTexture;
    if (detail.mr) continue;
    delete m.occlusionTexture;
    const pbr = m.pbrMetallicRoughness;
    if (pbr && pbr.metallicRoughnessTexture) {
      delete pbr.metallicRoughnessTexture;
      pbr.metallicFactor = 0; pbr.roughnessFactor = 0.85;      // without its map a part is matte, not chrome
    }
  }
  return json;
}

const loaders = new Map();
function loaderFor(detail) {
  const key = `${detail.base}/${detail.mr}/${detail.normal}`;
  let l = loaders.get(key);
  if (!l) {
    l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    l.register((parser) => ({ name: 'BLOCKTOP_texture_diet', beforeRoot() { trimMaterials(parser.json, detail); return null; } }));
    loaders.set(key, l);
  }
  return l;
}

const LEGACY_MAX = 256;
const MAPS = { map: 'base', emissiveMap: 'base', alphaMap: 'base', roughnessMap: 'mr', metalnessMap: 'mr', aoMap: 'mr', normalMap: 'normal' };

/** Cut every texture on `model` down to its detail level, before any of them reaches the graphics card. */
async function shrink(model, detail) {
  const pictures = new Map();                                  // each picture once, with every texture that shows it
  model.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      for (const [slot, kind] of Object.entries(MAPS)) {
        const t = m[slot];
        if (!t || !t.image) continue;
        const p = pictures.get(t.source) || { max: 0, textures: new Set() };
        p.max = Math.max(p.max, detail[kind]); p.textures.add(t);
        pictures.set(t.source, p);
      }
    }
  });
  for (const [source, { max, textures }] of pictures) {
    const img = source.data, bitmap = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;
    // browsers the loader gives plain images to (older Safari) keep a canvas per texture, and cap how much canvas a page may hold
    const side = bitmap ? max : Math.min(max, LEGACY_MAX);
    const k = side / Math.max(img.width, img.height);
    if (!(k < 1)) continue;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    let data = c;
    if (bitmap) {
      try {
        data = await createImageBitmap(c, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        c.width = c.height = 0;
      } catch { data = c; }
      img.close();                                             // let the full-size picture go now, not at the next clean-up
    }
    const small = new Source(data);
    for (const t of textures) { t.source = small; t.needsUpdate = true; }
  }
}

// Decoding a model holds its full-size pictures for a moment: only a few at once, first asked first served.
// Fetching is never queued, so one slow download does not hold up the rest.
let limit = 4, active = 0;
const waiting = [];
export function setLoadLimit(n) { limit = Math.max(1, n | 0); }
function slot() {
  return new Promise((go) => {
    const run = () => { active++; go(() => { active--; const next = waiting.shift(); if (next) next(); }); };
    if (active < limit) run(); else waiting.push(run);
  });
}
const within = (ms, promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), ms))]);

/** A model file's bytes, or an error that says why not: refused, not found, or too slow. */
async function fetchModel(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    return await res.arrayBuffer();
  } catch (e) {
    throw new Error(stop.signal.aborted ? 'timed out' : e.message || String(e));
  } finally { clearTimeout(timer); }
}

/**
 * Where a Meebit's model may be: a copy shipped with the game first (`local` maps token to url),
 * then the MeebCo CDN when the page is allowed to reach it.
 */
export function modelUrls(token, { local = {}, cdn = '' } = {}) {
  const urls = [];
  if (local[token]) urls.push(local[token]);
  if (cdn) urls.push(cdn.replace('{token}', pad(token)));
  return urls;
}

export function createAvatar({ token, team, detail = detailFor() }) {
  const root = new Group();                 // the scene places and turns this
  const body = new Group();                 // scaled so the head joint sits at HEAD_JOINT
  root.add(body);
  let visual = buildStandin({ team, token }).object;
  body.add(visual);
  let bound = bindRig(body, (n) => visual.getObjectByName(n));
  const av = {
    root, token, team, rig: bound.rig, scale: 1, isModel: false, version: 0,
    apply(pose) { bound.apply(pose); },
    /** Try each url in turn; true once a model is in place. A failure leaves the stand-in playing. */
    async loadModel(urls) {
      for (const url of urls) {
        let release = null;
        try {
          const data = await fetchModel(url);
          release = await slot();
          const gltf = await within(TIMEOUT_MS, loaderFor(detail).parseAsync(data, ''));
          const model = gltf.scene, stage = new Group();
          stage.add(model);
          const next = bindRig(stage, (n) => model.getObjectByName(n));      // throws if it is not a Meebit rig
          await shrink(model, detail);
          model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
          body.remove(visual);
          body.add(model);
          visual = model; bound = next;
          av.rig = next.rig; av.isModel = true;
          fit();
          av.version++;                     // tells the animator to rebuild against the new rig
          return true;
        } catch (e) {
          av.error = `${url}: ${e.message || e}`;
        } finally { if (release) release(); }
      }
      return false;
    },
  };
  function fit() { av.scale = HEAD_JOINT / av.rig.headH; body.scale.setScalar(av.scale); }
  fit();
  return av;
}
