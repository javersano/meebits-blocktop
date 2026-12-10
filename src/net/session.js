// A game played across devices.
//
// The host runs the one true game. Every other player runs the same game on his own device a few ticks
// AHEAD of the host: his inputs are stamped with the tick he played them on, reach the host before the
// host gets to that tick, and are played there on that same tick. Twenty times a second the host sends its
// whole state; the player rewinds to it and replays his own inputs on top. Bots and the ball follow the
// same rules on both devices, so the replay lands where the host does, and only other people's changes of
// mind need correcting. Those corrections are eased onto the screen instead of jumping.
import { createGame, step, NEUTRAL } from '../sim/sim.js';
import { TICK } from '../sim/constants.js';
import { botInput, primeBots } from '../sim/bots.js';
import { SILENT_S, SNAP_EVERY, FRAMES_PER_PACKET, schemaOf, snapState, unpackState, copyState, quantize, packFrames, unpackFrames } from './protocol.js';

const SILENT_TICKS = Math.round(SILENT_S / TICK);
const FUTURE = 30;      // the host keeps a player's inputs at most this many ticks ahead of its own
const TARGET = 3;       // a player's newest input should reach the host this many ticks before it is due
const MAX_AHEAD = 45;   // a player stops playing ahead this far past the host's last word
const RESET = 12;       // ticks off target beyond which a player sets his clock outright instead of easing it
const EASE = 0.86;      // share of a correction still on screen one tick later
const JUMP = 3;         // metres: a correction larger than this is shown at once
const EVENTS_PER_SNAP = 40;

const newGame = (cfg, seed = 1) => primeBots(createGame({
  seed, tokens: cfg.tokens, controllers: cfg.seats.map(({ team, mode, player }) => ({ team, mode, player })),
}));

/**
 * The host's end. cfg: { tokens, seats: [{ peer, team, mode, player? }], level, seed, watchers? }.
 * A seat with peer null is the host's own. Returns a session with the same face as a local game.
 */
export function createHost(transport, cfg) {
  const game = newGame(cfg, cfg.seed), schema = schemaOf(game);
  const bot = (g, id) => botInput(g, id, cfg.level);
  const local = cfg.seats.findIndex((s) => s.peer === null);
  const links = new Map(), log = [], inputs = cfg.seats.map(() => NEUTRAL);
  let logged = 0, seen = 0;
  const link = (seat) => ({ seat, frames: new Map(), gen: -1, newest: -1, done: 0, last: NEUTRAL, carry: 0, quiet: 0, ack: game.seq, gone: false });
  cfg.seats.forEach((s, i) => { if (s.peer !== null) links.set(s.peer, link(i)); });
  for (const peer of cfg.watchers || []) links.set(peer, link(-1));

  const stop = transport.onMessage((peer, m) => {
    const l = links.get(peer);
    if (!l || l.gone || !m || m.k !== 'i' || !Number.isInteger(m.t) || !Number.isInteger(m.g) || m.g < l.gen) return;
    if (m.g > l.gen) { l.gen = m.g; l.newest = -1; l.frames.clear(); }      // he reset his clock: what he sent before is void
    l.quiet = 0;
    if (Number.isInteger(m.a) && m.a > l.ack && m.a <= game.seq) l.ack = m.a;
    if (m.t > l.newest) l.newest = m.t;
    const fs = unpackFrames(m.f);
    for (let j = 0; j < fs.length; j++) {
      const t = m.t - j;
      if (t > l.done && t <= game.tick + FUTURE) l.frames.set(t, fs[j]);
    }
  });

  /** The frame player `l` plays on tick T: the one he stamped for it, or what is left of any that came late. */
  function take(l, T) {
    let top = -1, f = null, down = 0, hold = l.carry;
    for (const [t, fr] of l.frames) {
      if (t > T) continue;
      if (t > top) { top = t; f = fr; }
      down |= (fr.shoot ? 1 : 0) | (fr.pass ? 2 : 0) | (fr.trick ? 4 : 0);
      if (fr.hold > hold) hold = fr.hold;
      l.frames.delete(t);
    }
    l.carry = 0;
    if (!f) return (l.last = l.last.hold ? { ...l.last, hold: 0 } : l.last);   // nothing new: he keeps doing what he was doing
    l.done = top;
    const was = l.last;
    // a button that went down and up between two frames the host played is still played, as one tick down
    const key = (bit, now, before) => (now || (down & bit && !before) ? 1 : 0);
    const out = { mx: f.mx, mz: f.mz, shoot: key(1, f.shoot, was.shoot), pass: key(2, f.pass, was.pass), trick: key(4, f.trick, was.trick), hold };
    if (out.shoot && !f.shoot) { l.carry = hold; out.hold = 0; }             // that tap's release comes next tick, with its hold time
    return (l.last = out);
  }

  function broadcast() {
    const wire = snapState(game, schema);
    for (const [peer, l] of links) {
      if (l.gone) continue;
      const e = [];
      for (const ev of log) if (ev.seq > l.ack && e.push(ev) >= EVENTS_PER_SNAP) break;
      const heard = l.newest >= 0 && l.quiet < 30;
      transport.send(peer, { k: 's', t: game.tick, n: wire.n, s: wire.s, r: wire.r, e, g: l.gen, m: heard ? l.newest - game.tick : null }, true);
    }
  }

  return {
    game, online: true, isHost: true, demo: false, tokens: cfg.tokens, level: cfg.level,
    team: local >= 0 ? cfg.seats[local].team : -1,
    get me() { return local >= 0 ? game.controllers[local].player : -1; },
    get status() { return 'ok'; },
    advance(input) {
      const T = game.tick + 1;
      for (const l of links.values()) {
        if (l.seat < 0) continue;
        const c = game.controllers[l.seat];
        c.off = l.gone || ++l.quiet > SILENT_TICKS;
        inputs[l.seat] = c.off ? NEUTRAL : take(l, T);
      }
      if (local >= 0) inputs[local] = input || NEUTRAL;
      step(game, inputs, bot);
      for (const e of game.events) if (e.seq > logged) { logged = e.seq; log.push(e); }
      if (log.length > 256) log.splice(0, log.length - 256);
      if (links.size && game.tick % SNAP_EVERY === 0) broadcast();
    },
    drain(fn) { for (const e of log) if (e.seq > seen) { seen = e.seq; fn(e); } },
    /** Give `peer` a seat, or -1 to watch. Used when someone joins or comes back mid-game. */
    bind(peer, seat) {
      for (const [id, l] of links) if (seat >= 0 && l.seat === seat && id !== peer) links.delete(id);
      links.set(peer, link(seat));
    },
    /** `peer` has left: his Meebit goes to a bot now, and his seat stays his if he returns. */
    drop(peer) { const l = links.get(peer); if (l) { l.gone = true; if (l.seat < 0) links.delete(peer); } },
    seatOf(peer) { const l = links.get(peer); return l ? l.seat : -1; },
    close() { stop(); },
  };
}

/**
 * A player's end. cfg: { tokens, seats: [{ team, mode, player? }], seat, level }; seat -1 only watches.
 * `game` is what to draw; `sim` is the bare prediction behind it.
 */
export function createClient(transport, cfg) {
  const sim = newGame(cfg), shown = newGame(cfg), schema = schemaOf(sim);
  const bot = (g, id) => botInput(g, id, cfg.level);
  const seat = cfg.seat, inputs = cfg.seats.map(() => NEUTRAL);
  const frames = new Map(), events = [];
  const N = 7, ox = new Float64Array(N), oy = new Float64Array(N), oz = new Float64Array(N);
  const px = new Float64Array(N), py = new Float64Array(N), pz = new Float64Array(N);
  let tick = 0, base = -1, pending = null, lead = 6, gen = 0, steer = 0, skew = 0, status = 'joining';
  let seen = 0, given = 0, carry = 0, rest = NEUTRAL;

  const stop = transport.onMessage((peer, m) => {
    if (!m || m.k !== 's' || !Number.isInteger(m.t)) return;
    if (Array.isArray(m.e)) {
      for (const e of m.e) if (e && Number.isInteger(e.seq) && typeof e.type === 'string' && e.seq > seen) { seen = e.seq; events.push(e); }
    }
    if (m.t > base && (!pending || m.t > pending.t)) pending = m;          // only the newest state is worth replaying from
  });

  const body = (i) => (i < 6 ? sim.players[i] : sim.ball);

  function play(t) {
    if (seat >= 0) inputs[seat] = frames.get(t) || rest;
    step(sim, inputs, bot);
    sim.events.length = 0;                                                 // what happened is the host's to say
  }

  /** Rewind to the host's newest state and replay my own inputs on top of it. */
  function reconcile() {
    const m = pending;
    pending = null;
    for (let i = 0; i < N; i++) { const q = body(i); px[i] = q.x; py[i] = q.y; pz[i] = q.z; }
    try { unpackState(sim, schema, m); } catch { status = 'mismatch'; return; }
    sim.events.length = 0;
    const first = base < 0, steady = m.g === gen && Number.isFinite(m.m), err = steady ? TARGET - m.m : 0;
    base = m.t;
    let hard = true;
    if (first || status === 'waiting' || tick <= base) tick = base + Math.round(lead);   // I have no clock, or mine stopped
    else if (Math.abs(err) > RESET) tick = Math.min(base + MAX_AHEAD - 4, Math.max(base + 1, tick + err));   // my clock is far off: set it, within reason
    else hard = false;
    if (hard) { frames.clear(); gen++; steer = 0; skew = 0; }
    else {
      // otherwise run a touch fast or slow until my inputs reach the host just before they are due
      steer = Math.abs(err) <= 1 ? 0 : Math.max(-0.1, Math.min(0.1, err * 0.02));
      // remember how far ahead works, for the next time my clock has to be set from nothing; only a settled reading counts
      if (steady && Math.abs(err) <= 1) lead = Math.max(2, Math.min(30, lead + (tick - base - lead) * 0.1));
    }
    sim.controllers.forEach((c, i) => {
      if (i !== seat) inputs[i] = { mx: c.io.mx, mz: c.io.mz, shoot: c.io.shoot, pass: c.io.pass, trick: c.io.trick, hold: 0 };
    });
    while (sim.tick < tick) play(sim.tick + 1);
    for (const t of frames.keys()) if (t <= base) frames.delete(t);
    for (let i = 0; i < N; i++) {
      const q = body(i);
      if (hard) { ox[i] = oy[i] = oz[i] = 0; continue; }
      ox[i] += px[i] - q.x; oy[i] += py[i] - q.y; oz[i] += pz[i] - q.z;
      if (Math.hypot(ox[i], oy[i], oz[i]) > JUMP) ox[i] = oy[i] = oz[i] = 0;
    }
  }

  function show() {
    copyState(shown, sim, schema);
    for (let i = 0; i < N; i++) {
      const q = i < 6 ? shown.players[i] : shown.ball;
      q.x += ox[i]; q.y = Math.max(0, q.y + oy[i]); q.z += oz[i];
    }
  }

  function send() {
    const fs = [];
    for (let j = 0; j < FRAMES_PER_PACKET && seat >= 0; j++) { const f = frames.get(tick - j); if (!f) break; fs.push(f); }
    transport.send('host', { k: 'i', g: gen, t: tick, f: packFrames(fs), a: seen }, true);
  }

  return {
    game: shown, sim, online: true, isHost: false, demo: false, tokens: cfg.tokens, level: cfg.level,
    team: seat >= 0 ? cfg.seats[seat].team : -1,
    get me() { return seat >= 0 ? sim.controllers[seat].player : -1; },
    /** 'joining' until the host's first word, then 'ok'; 'waiting' while the host is quiet; 'mismatch' if it runs another build. */
    get status() { return status; },
    get tick() { return tick; },
    get base() { return base; },
    advance(raw) {
      const f = quantize(raw || NEUTRAL);
      if (carry > f.hold) f.hold = carry;
      if (pending && status !== 'mismatch') reconcile();
      if (base < 0 || status === 'mismatch') return;
      if (tick - base >= MAX_AHEAD) { status = 'waiting'; return; }
      status = 'ok';
      skew += steer;
      let n = 1;
      if (skew >= 1) { n = 2; skew -= 1; } else if (skew <= -1) { n = 0; skew += 1; }
      carry = n ? 0 : f.hold;                                              // a skipped tick must not swallow a shot's hold time
      for (let i = 0; i < n; i++) {
        tick++;
        const fr = i ? { ...f, hold: 0 } : f;
        frames.set(tick, fr);
        rest = fr.hold ? { ...fr, hold: 0 } : fr;
        play(tick);
      }
      if (n) send();
      for (let i = 0; i < N; i++) {
        ox[i] *= EASE; oy[i] *= EASE; oz[i] *= EASE;
        if (Math.abs(ox[i]) + Math.abs(oy[i]) + Math.abs(oz[i]) < 1e-3) ox[i] = oy[i] = oz[i] = 0;   // done: draw the prediction itself
      }
      show();
    },
    drain(fn) {
      while (given < events.length) fn(events[given++]);
      if (given > 128) { events.splice(0, given); given = 0; }
    },
    close() { stop(); },
  };
}
