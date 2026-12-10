// Boot, menus and the frame loop.
import { createGame, step, controlled } from './sim/sim.js';
import { TICK } from './sim/constants.js';
import { botInput } from './sim/bots.js';
import { loadMotions } from './anim/motions.js';
import { createScene } from './render/scene.js';
import { createHud } from './render/hud.js';
import { createControls } from './input/controls.js';
import { createAudio } from './audio/audio.js';
import { validToken, pad, LAST_TOKEN } from './render/avatar.js';
import { crowdTokens } from './render/crowd.js';

const cfg = window.BLOCKTOP || {}, query = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const stage = $('stage'), hudEl = $('hud'), menuEl = $('menu');
const store = {
  get(k, d) { try { const v = localStorage.getItem(`blocktop.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`blocktop.${k}`, JSON.stringify(v)); } catch { /* storage is a convenience here */ } },
};
const DEFAULT_SQUAD = [9382, 8506, 2785];
let squad = store.get('squad', DEFAULT_SQUAD);
if (!Array.isArray(squad) || squad.length !== 3 || !squad.every(validToken)) squad = DEFAULT_SQUAD;
let skill = +store.get('skill', 0.6) || 0.6;
const speed = Math.min(16, Math.max(0.1, +query.get('speed') || 1));
let pool = [];                                         // models shipped with this build; the whole collection when the CDN is in reach
let crowd = [];                                        // Meebits standing at the fence: never also on the court
const randomToken = () => (!cfg.cdn && pool.length >= 6 ? pool[Math.floor(Math.random() * pool.length)] : 1 + Math.floor(Math.random() * LAST_TOKEN));
const randomThree = (avoid = []) => { const out = []; while (out.length < 3) { const t = randomToken(); if (!out.includes(t) && !avoid.includes(t) && !crowd.includes(t)) out.push(t); } return out; };

let scene, hud, controls, audio, session = null, view = null, paused = false, acc = 0, last = 0, games = 0, overTimer = 0;

/** A game on this device: one human at most, bots for everyone else. */
function localSession({ tokens, humans, level, seed, demo }) {
  const game = createGame({ seed, tokens, controllers: humans });
  const bot = (g, id) => botInput(g, id, level);
  let seen = 0;
  return {
    game, demo, tokens, level,
    team: humans.length ? humans[0].team : -1,
    get me() { return humans.length ? controlled(game, 0) : -1; },
    advance(input) { step(game, humans.length ? [input] : [], bot); },
    drain(fn) { for (const e of game.events) if (e.seq > seen) { seen = e.seq; fn(e); } },
    close() {},
  };
}

function begin(next) {
  if (session) session.close();
  session = next; view = Object.create(next.game); acc = 0; paused = false; clearTimeout(overTimer);
  scene.setPlayers(next.game.players.map((p) => ({ token: p.token, team: p.team })));
  hudEl.hidden = !!next.demo;
  games++;
}
const seedNow = () => (query.has('seed') ? +query.get('seed') + games : (Math.random() * 2 ** 31) | 0);
const startDemo = () => begin(localSession({ tokens: [...squad, ...randomThree(squad)], humans: [], level: 0.7, seed: seedNow(), demo: true }));
function startCpu(tokens = [...squad, ...randomThree(squad)]) {
  begin(localSession({ tokens, humans: [{ team: 0, mode: 'team' }], level: skill, seed: seedNow(), demo: false }));
  show(null);
  audio.unlock();
}

/** Show one menu panel, or none (null) to play. */
function show(id) {
  menuEl.hidden = id === null;
  for (const p of menuEl.querySelectorAll('.panel')) p.hidden = p.id !== id;
}

function onEvent(e) {
  scene.react(e);
  audio.event(e, session.team);
  if (session.demo) return;
  hud.event(e, view, session.team);
  if (e.type !== 'win') return;
  const won = e.team === session.team;
  overTimer = setTimeout(() => {
    $('over-title').textContent = session.team < 0 ? 'FINAL' : won ? 'YOU WIN' : 'THEY GOT YOU';
    $('f0').textContent = session.game.scores[0]; $('f1').textContent = session.game.scores[1];
    show('p-over');
  }, 2400);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.25);       // a tab coming back from the background does not fast-forward
  last = now;
  if (!session) return;
  if (!paused) {
    acc += dt * speed;
    const input = controls.read();
    let n = 0;
    for (; acc >= TICK && n < 40; n++, acc -= TICK) { session.advance(input); input.hold = 0; }
    if (acc >= TICK) acc = 0;
    if (session.demo && session.game.phase === 'over' && session.game.phaseT > 4) startDemo();
  }
  session.drain(onEvent);
  view.me = session.me;
  if (!session.demo) hud.update(view);
  scene.update(view, paused ? 0 : dt * speed);
}

function layout() {
  const w = window.innerWidth, h = window.innerHeight, turn = h > w * 1.1;
  const W = turn ? h : w, H = turn ? w : h;
  stage.style.width = `${W}px`; stage.style.height = `${H}px`;
  stage.style.transform = turn ? `translateX(${w}px) rotate(90deg)` : '';
  stage.style.setProperty('--u', `${H / 100}px`);
  stage.classList.toggle('turned', turn);
  $('turn').hidden = !turn;
  controls.setRotated(turn);
  scene.resize(W, H, window.devicePixelRatio || 1);
}

function wireMenus() {
  const on = (id, fn) => $(id).addEventListener('click', fn);
  const pause = (v) => { if (!session || session.demo || session.game.phase === 'over') return; paused = v; show(v ? 'p-pause' : null); };
  on('go-cpu', () => startCpu());
  on('go-how', () => show('p-how'));
  on('how-ok', () => show('p-title'));
  on('go-friends', () => {
    // rooms need a page that may open connections to other players; a preview host that blocks them says so
    const can = !!cfg.rooms;
    $('room-make').hidden = $('room-enter').hidden = !can;
    if (!can) $('room-msg').textContent = 'Rooms open once the game is on its own web link. This preview plays against the CPU.';
    show('p-friends');
  });
  on('friends-back', () => show('p-title'));
  on('again', () => startCpu(session.tokens));
  on('to-title', () => { startDemo(); show('p-title'); });
  on('pause', () => pause(true));
  on('resume', () => pause(false));
  on('quit', () => { startDemo(); show('p-title'); });
  on('sound', (e) => { audio.setOn(!audio.on); e.currentTarget.setAttribute('aria-pressed', String(audio.on)); });
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyP' || e.code === 'Escape') pause(!paused); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

  // squad: three token numbers and the CPU's level
  const inputs = [0, 1, 2].map((i) => $(`tok${i}`)), msg = $('squad-msg');
  const levels = [...$('levels').querySelectorAll('button')];
  const paint = () => { inputs.forEach((el, i) => { el.value = squad[i]; el.classList.remove('bad'); }); levels.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.skill === skill))); msg.textContent = ''; };
  on('go-squad', () => { paint(); show('p-squad'); });
  levels.forEach((b) => b.addEventListener('click', () => { skill = +b.dataset.skill; store.set('skill', skill); paint(); }));
  on('squad-random', () => { squad = randomThree(); paint(); });
  on('squad-ok', () => {
    const picked = inputs.map((el) => (/^\d{1,5}$/.test(el.value.trim()) ? +el.value.trim() : NaN));
    const bad = picked.findIndex((t) => !validToken(t));
    inputs.forEach((el, i) => el.classList.toggle('bad', !validToken(picked[i])));
    if (bad >= 0) { msg.textContent = `"${inputs[bad].value}" is not a Meebit. Tokens run from 1 to ${LAST_TOKEN}.`; inputs[bad].focus(); return; }
    if (new Set(picked).size < 3) { msg.textContent = 'Pick three different Meebits.'; return; }
    squad = picked; store.set('squad', squad);
    startDemo(); show('p-title');
    const absent = cfg.cdn ? [] : picked.filter((t) => !pool.includes(t));
    $('boot-msg').textContent = absent.length ? `Meebit ${absent.join(', ')} is not packed into this preview, so it plays as a block stand-in here.` : '';
  });
}

/**
 * Pose lab (?lab=0..3): six players frozen mid-move, to look at the animation without playing.
 * Each entry: state, whether he has the ball, and the fields that place him in the move.
 */
const LAB = [
  [['free', 1, {}], ['free', 1, { vx: 4.4 }], ['shoot', 1, { t: 0.1 }], ['shoot', 1, { t: 0.3, y: 0.5 }], ['shoot', 0, { t: 0.46, y: 0.45, rel: 1 }], ['layup', 1, { t: 0.4, y: 0.9 }]],
  [['dunk', 1, { v: 0, t: 0.33, y: 1 }], ['dunk', 1, { v: 1, t: 0.52, y: 1.3 }], ['dunk', 1, { v: 2, t: 0.58, y: 1.3 }], ['hang', 0, { t: 0.1, y: 1.3 }], ['dunk', 1, { v: 3, t: 0.3, y: 0.9 }], ['pass', 1, { t: 0.06 }]],
  [['free', 0, { team: 1 }], ['steal', 0, { t: 0.16, team: 1 }], ['block', 0, { t: 0.3, y: 0.95, team: 1 }], ['trick', 1, { v: 0, t: 0.17 }], ['trick', 1, { v: 2, t: 0.2 }], ['trick', 1, { v: 4, t: 0.12 }]],
  [['stun', 0, { v: 1, t: 0.5, dur: 1, team: 1 }], ['trick', 1, { v: 3, t: 0.24 }], ['cele', 0, {}], ['sad', 0, { team: 1 }], ['stun', 0, { v: 2, t: 0.3, dur: 0.7, y: 0.8 }], ['free', 0, { vx: 6.2, tb: 1 }]],
];
function lab(page) {
  const turn = +query.get('face') || 0.5;
  if (query.get('lab') === 'roster') return roster();
  const players = LAB[page % LAB.length].map(([st, has, o], id) => ({ id, team: 0, token: squad[id % 3], x: -5 + id * 2, z: 1.5, y: 0, vx: 0, vz: 0, face: turn, st, t: 0, v: 0, dur: 0.6, rel: 0, tb: 0, turbo: 1, has, ...o }));
  const game = { players, ball: { st: 'loose', holder: -1, x: 0, y: 0.12, z: 0, vx: 0, vz: 0 }, scores: [0, 0], heat: [0, 0], heated: [0, 0], poss: 0, phase: 'live', shotClock: 20, tick: 0, events: [] };
  game.lab = players.map((p) => ({ ...game, ball: { st: p.has ? 'held' : 'loose', holder: p.has ? p.id : -1 } }));
  const tokens = [...squad, ...randomThree(squad)];
  players.forEach((p, i) => { p.token = tokens[i]; });
  session = { game, demo: true, team: -1, me: -1, tokens, advance() { game.tick++; }, drain() {}, close() {} };
  view = Object.create(game); acc = 0;
  scene.setPlayers(players.map((p) => ({ token: p.token, team: p.team })));
  hudEl.hidden = true;
}

/** ?lab=roster&page=0: the models shipped with this build, twelve to a page, standing in a row. */
function roster() {
  const from = (+query.get('page') || 0) * 12, shown = pool.slice(from, from + 12);
  const players = shown.map((token, id) => ({ id, team: id % 2, token, x: -7.7 + id * 1.4, z: 2.5, y: 0, vx: 0, vz: 0, face: 0, st: 'free', t: 0, v: 0, dur: 0.6, rel: 0, tb: 0, turbo: 1 }));
  const game = { players, ball: { st: 'loose', holder: -1, x: 0, y: 0.12, z: 6, vx: 0, vz: 0 }, scores: [0, 0], heat: [0, 0], heated: [0, 0], poss: -1, phase: 'live', shotClock: 20, tick: 0, events: [] };
  game.lab = players.map(() => game);
  session = { game, demo: true, team: -1, me: -1, tokens: shown, advance() { game.tick++; }, drain() {}, close() {} };
  view = Object.create(game); acc = 0;
  scene.setPlayers(players.map((p) => ({ token: p.token, team: p.team })));
  hudEl.hidden = true;
}

async function boot() {
  const [packed, listed] = await Promise.all([
    fetch('assets/motions.json').then((r) => r.json()),
    fetch('models/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  const lib = loadMotions(packed);
  // models/index.json is a list of tokens whose files sit beside it, or a map of token to url
  const local = Array.isArray(listed) ? Object.fromEntries(listed.map((t) => [t, `models/${pad(t)}.glb`])) : listed;
  pool = Object.keys(local).map(Number);
  const low = Math.min(window.innerWidth, window.innerHeight) < 520 || query.has('low');
  scene = createScene($('view'), lib, { low, models: { local, cdn: cfg.cdn || '' } });
  hud = createHud(hudEl); controls = createControls(stage); audio = createAudio();
  scene.onDribble = () => { if (session && !session.demo) audio.event({ type: 'dribble' }); };
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => audio.unlock(), { passive: true });
  wireMenus(); layout();
  window.addEventListener('resize', layout);
  $('boot-msg').textContent = pool.length || cfg.cdn ? '' : 'This preview has no Meebit models with it, so the players are block stand-ins on the Meebit skeleton.';
  if (query.has('lab')) { lab(+query.get('lab') || 0); show(null); } else if (query.has('play')) startCpu(); else { startDemo(); if (query.has('demo')) show(null); }
  // Meebits at the fence: after the players, so their models load first; none if the device asks to save data
  const saver = navigator.connection && navigator.connection.saveData;
  const want = query.has('crowd') ? Math.max(0, Math.min(20, +query.get('crowd') || 0)) : saver || query.has('lab') ? 0 : low ? 6 : 14;
  crowd = crowdTokens(want, { pool, cdn: cfg.cdn, avoid: session.tokens });
  scene.fillCrowd(crowd);
  last = performance.now();
  requestAnimationFrame(frame);
  window.__bt = {
    ready: true,
    state: () => ({ tick: session.game.tick, points: session.game.scores[0] + session.game.scores[1], games, avatars: Math.min(6, scene.avatars), all: scene.avatars, models: scene.modelsLoaded, crowd: scene.crowdLoaded, crowdSize: scene.crowdSize, texMB: scene.textureMB(), phase: session.game.phase, me: session.me }),
    get session() { return session; }, get scene() { return scene; },
  };
}

boot().catch((e) => { $('boot-msg').textContent = `The court could not load: ${e.message}`; console.error(e); });
