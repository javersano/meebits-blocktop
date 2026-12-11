// Meebits Chess: the game around the stage. It owns the position (rules.js), who is playing, which
// Meebit stands on which square, and the page's controls; the stage only plays out what it is told.
import { createGame } from './chess/rules.js';
import { createCpu, LEVELS } from './chess/cpu.js';
import { LINEUP, SIDES, SPECIES, PIECE, startingCast, promoToken } from './chess/lineup.js';
import { loadMotions } from './anim/motions.js';
import { pad } from './render/avatar.js';
import { createStage } from './stage/stage.js';
import { drawIcon } from './stage/actor.js';
import { squareAt, squareXZ } from './stage/board.js';
import { createAudio } from './audio/audio.js';

const $ = (id) => document.getElementById(id), Q = new URLSearchParams(location.search), CFG = window.MEEBITS_CHESS || {};
const store = {
  get(k, d) { try { const v = localStorage.getItem(`meebits-chess.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`meebits-chess.${k}`, JSON.stringify(v)); } catch { /* a browser that keeps nothing still plays */ } },
};
const pick = (v, list, d) => (list.includes(v) ? v : d);
const opt = {
  mode: 'cpu',
  level: pick(Q.get('level') || store.get('level'), Object.keys(LEVELS), 'club'),
  human: pick(store.get('human'), ['w', 'b'], 'w'),
  fights: pick(Q.get('fights') || store.get('fights'), ['full', 'quick', 'off'], 'full'),
  badges: store.get('badges', true) !== false,
  sound: store.get('sound', true) !== false,
};
const DEMO = Q.has('demo'), low = Q.has('low') || matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
const CAST = startingCast(), wait = (ms) => new Promise((go) => setTimeout(go, ms));

let stage, audio, game, cpu, rival;
let where = { board: {}, bench: { w: [], b: [] } }, counts = { w: {}, b: {} };      // which actor is where; promotions so far
let past = [], selected = null, targets = [], busy = false, thinking = false, over = null, epoch = 0, playing = false;

// ---- who stands where ------------------------------------------------------------------------------
const snapshot = () => JSON.parse(JSON.stringify({ where, counts }));
const squareOf = (id) => Object.keys(where.board).find((sq) => where.board[sq] === id) || null;
const kingSquare = (color) => Object.keys(where.board).find((sq) => where.board[sq].startsWith(`${color}k`));
function promoted(color, type) {
  const n = counts[color][type] || 0, id = `${color}${type}+${n}`;
  counts[color][type] = n + 1;
  stage.spawn({ id, color, type, token: promoToken(color, type, n) });
  return id;
}
/** Give every piece of the position a Meebit: the cast for the pieces a game starts with, spares for any more. */
function seat() {
  const pool = {};
  for (const p of CAST) (pool[p.color + p.type] ||= []).push(p.id);
  where = { board: {}, bench: { w: [], b: [] } }; counts = { w: {}, b: {} };
  for (let r = 1; r <= 8; r++) for (const f of 'abcdefgh') {
    const p = game.piece(f + r);
    if (p) where.board[f + r] = (pool[p.color + p.type] || []).shift() || promoted(p.color, p.type);
  }
}

// ---- the game ----------------------------------------------------------------------------------------
const humanToMove = () => playing && !over && !DEMO && (opt.mode === 'two' || game.turn() === opt.human);

function newGame(fen) {
  epoch++;
  game = createGame(fen || undefined);
  cpu = createCpu({ level: opt.level });
  rival = createCpu({ level: 'rookie' });                  // only plays in the demo
  past = []; over = null; busy = thinking = false; selected = null; targets = [];
  seat();
  stage.layout(where); stage.fx.clear();
  stage.board.select(null); stage.board.lastMove(null); stage.board.inCheck(null);
  stage.camera.side(opt.mode === 'cpu' && opt.human === 'b' && !DEMO);
  hide('over');
  marks(); paint();
  if (playing && !humanToMove()) think();
}

function select(sq) {
  selected = sq; targets = sq ? game.movesFrom(sq) : [];
  stage.board.select(sq, targets);
  if (sq) audio.play('select');
}

/**
 * A touch on the board. hit: the piece whose body was touched, the square of the floor under the finger,
 * and where on the window it was. The marks of where a piece may go are drawn over everything, so a
 * mark and a body can share a spot: whichever the finger was nearer the middle of is the one meant.
 */
function tap(hit) {
  audio.unlock();
  if (busy || thinking || !humanToMove()) return;
  const mine = (sq) => { const p = sq && game.piece(sq); return !!p && p.color === game.turn(); };
  const go = (to) => { const t = targets.find((x) => x.to === to); if (!t) return false; if (t.promotion) askPromotion(selected, to); else play({ from: selected, to }); return true; };
  const body = hit.id ? squareOf(hit.id) : null;
  const mark = selected ? stage.near(hit.x, hit.y, targets.map((t) => t.to)) : null;
  if (mark && (!body || mark.square === body || mark.off <= hit.off)) return go(mark.square);
  if (mine(body)) return select(body === selected ? null : body);
  if (selected && (go(body) || go(hit.square))) return;
  select(mine(hit.square) && hit.square !== selected ? hit.square : null);
}

async function play(move) {
  const before = snapshot(), rec = game.move(move);
  if (!rec) { audio.play('no'); return false; }
  past.push(before);
  const my = epoch, foe = rec.color === 'w' ? 'b' : 'w', actor = where.board[rec.from];
  const victim = rec.captured ? where.board[rec.capturedSquare] : null;
  let rook = null, fresh = null;
  delete where.board[rec.from];
  if (victim) { delete where.board[rec.capturedSquare]; where.bench[foe].push(victim); }
  where.board[rec.to] = actor;
  if (rec.castle) { rook = where.board[rec.castle.rookFrom]; delete where.board[rec.castle.rookFrom]; where.board[rec.castle.rookTo] = rook; }
  if (rec.promotion) { fresh = promoted(rec.color, rec.promotion); where.board[rec.to] = fresh; }
  select(null); stage.board.lastMove(rec.from, rec.to); stage.board.inCheck(null);
  busy = true; paint();
  if (opt.fights === 'off') audio.play(victim ? 'hit' : 'step');
  else await stage.play({ ...rec, actor, victim, rook, promoted: fresh }, where);
  if (my !== epoch) return true;
  stage.layout(where);
  busy = false;
  const st = game.status();
  marks(st);
  if (st.check) { stage.check(where.board[kingSquare(game.turn())]); if (!st.mate) { audio.play('check'); toast('Check'); } }
  if (st.over) finish(st);
  paint();
  if (!over && !humanToMove()) think();
  return true;
}

async function think() {
  const my = epoch, brain = DEMO && game.turn() === 'b' ? rival : cpu;
  thinking = true; paint();
  const [move] = await Promise.all([brain.think(game.fen(), { drawish: game.drawish }), wait(DEMO ? 250 : 550)]);
  if (my !== epoch) return;
  thinking = false;
  if (move) play(move);
}

function marks(st = game.status()) {
  stage.board.inCheck(st.check ? kingSquare(game.turn()) : null);
}

function finish(st) {
  const my = epoch;
  over = st;
  if (st.mate) {
    const loser = st.winner === 'w' ? 'b' : 'w';
    stage.mate(where.board[kingSquare(loser)], st.winner);
    audio.play(opt.mode === 'cpu' && st.winner !== opt.human ? 'lose' : 'win');
    toast('Checkmate');
  } else audio.play('draw');
  $('over-title').textContent = st.mate ? 'Checkmate' : 'Draw';
  $('over-note').textContent = st.mate ? `${SIDES[st.winner].name} win` : st.reason;
  setTimeout(() => { if (my === epoch && over) show('over'); }, st.mate ? 2600 : 900);
  if (DEMO) setTimeout(() => { if (my === epoch) newGame(); }, 6000);
}

function undo() {
  if (busy || thinking || !past.length) return;
  do {
    game.undo();
    ({ where, counts } = past.pop());
  } while (past.length && opt.mode === 'cpu' && game.turn() !== opt.human);
  over = null; hide('over');
  stage.layout(where); stage.fx.clear();
  select(null); stage.board.lastMove(null); marks(); paint();
  if (!humanToMove() && playing) think();
}

// ---- the page ----------------------------------------------------------------------------------------
const show = (id) => $(id).classList.add('open'), hide = (id) => $(id).classList.remove('open');
let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1300);
}

function paint() {
  const turn = game.turn(), st = over || game.status();
  $('turn').className = (over && over.mate ? over.winner : turn) + (st.check && !over ? ' alert' : '');
  $('turn-name').textContent = over && over.mate ? SIDES[over.winner].name : SIDES[turn].name;
  $('turn-note').textContent = over ? (over.mate ? 'win' : 'draw') : thinking ? 'thinking' : st.check ? 'in check' : 'to move';
  const moves = game.history(), n = moves.length;
  $('last').innerHTML = n ? `${Math.ceil(n / 2)}${n % 2 ? '.' : '…'} <b>${moves[n - 1]}</b>` : '';
  $('b-undo').disabled = !past.length || busy || thinking;
}

function askPromotion(from, to) {
  const list = $('promo-list'), color = game.turn();
  list.textContent = '';
  for (const type of ['q', 'r', 'b', 'n']) {
    const b = document.createElement('button'), c = document.createElement('canvas'), label = document.createElement('span');
    b.className = type === 'q' ? 'go gold' : 'go';
    c.width = c.height = 76;
    const g = c.getContext('2d');
    g.fillStyle = '#15161b'; drawIcon(g, type, 0, 0, 76);
    label.innerHTML = `${PIECE[type]}<small>${SPECIES[type]} #${promoToken(color, type, counts[color][type] || 0)}</small>`;
    b.append(c, label);
    b.onclick = () => { hide('promo'); play({ from, to, promotion: type }); };
    list.append(b);
  }
  show('promo');
}

function segment(id, key, onChange) {
  const el = $(id), sync = () => { for (const b of el.children) b.classList.toggle('on', b.dataset.v === String(opt[key])); };
  el.onclick = (e) => {
    const v = e.target.dataset && e.target.dataset.v;
    if (v === undefined) return;
    opt[key] = v === 'true' ? true : v === 'false' ? false : v;
    store.set(key, opt[key]); sync(); audio.unlock();
    if (onChange) onChange(opt[key]);
  };
  sync();
}

function start(mode) {
  audio.unlock();
  opt.mode = mode; playing = true;
  hide('menu'); $('m-back').style.display = '';
  newGame();
}

function castTable() {
  const rows = $('cast-rows'), nums = (list) => list.map((t) => `#${t}`).join(' ');
  for (const type of ['k', 'q', 'r', 'b', 'n', 'p']) {
    const tr = document.createElement('tr');
    // the queens' second Meebits only come on when a pawn is promoted
    const cell = (list) => (type === 'q' ? `#${list[0]}<small>a promoted pawn: ${nums(list.slice(1))}</small>` : nums(list));
    tr.innerHTML = `<td>${PIECE[type]}<small>${SPECIES[type]}</small></td><td>${cell(LINEUP.w[type])}</td><td>${cell(LINEUP.b[type])}</td>`;
    rows.append(tr);
  }
}

async function boot() {
  audio = createAudio(); audio.setOn(opt.sound);
  const [motions, index] = await Promise.all([
    fetch('assets/motions.json').then((r) => r.json()),
    fetch('models/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  // models shipped with the page: a list of tokens (files in models/), or a map of token to address
  const local = Array.isArray(index) ? Object.fromEntries(index.map((t) => [t, `models/${pad(t)}.glb`])) : index;
  const canvas = $('view');
  stage = createStage(canvas, loadMotions(motions), { low, local, cdn: CFG.cdn && !CFG.cdn.startsWith('%') ? CFG.cdn : '', onTap: tap, sfx: (name) => audio.play(name) });
  stage.setFights(opt.fights); stage.setBadges(opt.badges);
  stage.cast(CAST);
  const size = () => {
    stage.resize(window.innerWidth, window.innerHeight);
    stage.setPad($('top').offsetHeight, $('bottom').offsetHeight);
  };
  window.addEventListener('resize', size); size();

  segment('s-level', 'level', () => { cpu = createCpu({ level: opt.level }); });
  segment('s-human', 'human', () => {                        // changing sides in the middle of a game: the computer takes over the other one
    if (!playing || opt.mode !== 'cpu') return;
    stage.camera.side(opt.human === 'b'); select(null);
    if (!over && !busy && !thinking && !humanToMove()) think();
  });
  segment('s-fights', 'fights', (v) => stage.setFights(v));
  segment('s-badges', 'badges', (v) => stage.setBadges(v));
  segment('s-sound', 'sound', (v) => audio.setOn(v));
  $('m-cpu').onclick = () => start('cpu');
  $('m-two').onclick = () => start('two');
  $('m-cast').onclick = () => show('cast');
  $('cast-close').onclick = () => hide('cast');
  $('m-back').onclick = () => hide('menu');
  $('promo').onclick = (e) => { if (e.target.id === 'promo') { hide('promo'); select(null); } };      // a touch outside the choices takes the move back
  $('b-menu').onclick = () => { audio.unlock(); show('menu'); };
  $('b-undo').onclick = undo;
  $('b-flip').onclick = () => stage.camera.flip();
  $('b-top').onclick = () => $('b-top').classList.toggle('on', stage.camera.top());
  $('o-again').onclick = () => newGame();
  $('o-menu').onclick = () => { hide('over'); show('menu'); };
  castTable();

  newGame(Q.get('fen'));
  if (DEMO || Q.has('play')) { playing = true; hide('menu'); if (Q.get('play') === 'two') opt.mode = 'two'; if (!humanToMove()) think(); }

  // for the checks in tools/: what the game is doing, and a finger for them to use
  window.__chess = {
    ready: true, stage,
    state: () => ({ fen: game.fen(), turn: game.turn(), busy, thinking, over: over && over.reason, selected, targets: targets.map((t) => t.to), models: stage.models, bench: where.bench, moves: game.history().length, fx: stage.fx.live }),
    /** Touch the middle of a square (at `up` metres above the board), as a finger would. */
    touch(sq, up = 0) {
      const [x, z] = squareXZ(sq), v = stage.camera.cam.position.clone().set(x, up, z).project(stage.camera.cam);
      const hit = stage.pick((v.x + 1) / 2 * window.innerWidth, (1 - v.y) / 2 * window.innerHeight);
      tap(hit);
      return hit;
    },
    move: (from, to, promotion) => play({ from, to, promotion }),
    undo, newGame,
    /** Where the game says a piece is, and where it is actually standing on the stage. */
    where: (id) => squareOf(id) || (where.bench.w.concat(where.bench.b).includes(id) ? 'bench' : 'gone'),
    seen(id) { const a = stage.actors.get(id); return !a ? 'none' : a.state === 'board' ? squareAt(a.x, a.z) : a.state; },
    /** With hold set the picture stands still, and step(seconds) moves it on by exactly that much. */
    hold: false,
    step(seconds) { const n = Math.max(1, Math.round(seconds * 60)); for (let i = 1; i <= n; i++) stage.update(1 / 60, i === n); },
  };

  let last = performance.now(), shownLoad = -1;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!window.__chess.hold) stage.update(dt);
    const m = stage.models;
    if (m.have + m.missed.length !== shownLoad) {
      shownLoad = m.have + m.missed.length;
      const el = $('load'), left = m.want - shownLoad;
      el.textContent = left > 0 ? `Meebits arriving · ${shownLoad} of ${m.want}` : m.missed.length ? `${m.missed.length} Meebits could not be loaded: stand-ins are playing` : '';
      el.classList.toggle('hide', left <= 0 && !m.missed.length);
      if (left <= 0 && m.missed.length) setTimeout(() => el.classList.add('hide'), 6000);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  const el = $('load');
  el.textContent = `The game could not start: ${e.message || e}`; el.classList.remove('hide');
});
