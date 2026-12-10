// One player on screen: a Meebit's own model when it can be had, the block stand-in until then.
import { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildStandin } from './standin.js';
import { bindRig } from './rigbind.js';

export const FIRST_TOKEN = 1, LAST_TOKEN = 20000;
/** Every player's head joint is set to this height, so all Meebits play at one size: about 2 m tall. Metres. */
export const HEAD_JOINT = 1.44;
const TIMEOUT_MS = 15000;

export const validToken = (t) => Number.isInteger(t) && t >= FIRST_TOKEN && t <= LAST_TOKEN;
const pad = (t) => String(t).padStart(5, '0');

let loader = null;
const getLoader = () => (loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder));

/**
 * Where a Meebit's model may be: copies shipped with the game first (public/models/index.json lists
 * them), then the MeebCo CDN when the page is allowed to reach it.
 */
export function modelUrls(token, { local = [], cdn = '' } = {}) {
  const urls = [];
  if (local.includes(token)) urls.push(`models/${pad(token)}.glb`);
  if (cdn) urls.push(cdn.replace('{token}', pad(token)));
  return urls;
}

export function createAvatar({ token, team }) {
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
        try {
          const gltf = await Promise.race([
            getLoader().loadAsync(url),
            new Promise((_, no) => setTimeout(() => no(new Error('timed out')), TIMEOUT_MS)),
          ]);
          const model = gltf.scene, stage = new Group();
          stage.add(model);
          const next = bindRig(stage, (n) => model.getObjectByName(n));      // throws if it is not a Meebit rig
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
        }
      }
      return false;
    },
  };
  function fit() { av.scale = HEAD_JOINT / av.rig.headH; body.scale.setScalar(av.scale); }
  fit();
  return av;
}
