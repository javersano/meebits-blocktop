// What a room's players agree on: how a game state and input frames are written for the wire.
// Nothing here touches a network; transports carry these values as plain objects and ArrayBuffers.
export const PROTO = 1;                 // bump when anything on the wire changes
export const SILENT_S = 2;              // a player unheard for this long is handed to a bot
export const SNAP_EVERY = 3;            // host ticks between snapshots: 20 a second
export const FRAMES_PER_PACKET = 6;     // each input packet repeats the last few frames, so a lost packet costs nothing
export const MAX_FRAMES = 16;

const NUM = 0, BOOL = 1, STR = 2;

/**
 * The shape of a game state, as a tree of [key, child] pairs with a leaf type at the tips.
 * Both ends derive it from a game they created the same way, so a state can cross as bare values in this order.
 * Events are left out: they travel on their own, each once.
 */
export function schemaOf(v) {
  if (typeof v === 'number') return NUM;
  if (typeof v === 'boolean') return BOOL;
  if (typeof v === 'string') return STR;
  if (v === null || typeof v !== 'object') throw new Error(`a game state cannot hold ${v === null ? 'null' : typeof v}`);
  return Object.keys(v).filter((k) => k !== 'events').map((k) => [k, schemaOf(v[k])]);
}

function count(schema, c) {
  if (schema === STR) c.s++; else if (!Array.isArray(schema)) c.n++; else for (const [, child] of schema) count(child, c);
  return c;
}
const sizes = new WeakMap();
const sizeOf = (schema) => { let c = sizes.get(schema); if (!c) sizes.set(schema, c = count(schema, { n: 0, s: 0 })); return c; };

function write(v, schema, out) {
  if (schema === NUM) out.n[out.i++] = v;
  else if (schema === BOOL) out.n[out.i++] = v ? 1 : 0;
  else if (schema === STR) out.s.push(v);
  else for (const [k, child] of schema) write(v[k], child, out);
}

function read(obj, schema, src) {
  for (const [k, child] of schema) {
    if (child === NUM) obj[k] = src.n[src.i++];
    else if (child === BOOL) obj[k] = src.n[src.i++] !== 0;
    else if (child === STR) obj[k] = src.s[src.j++];
    else read(obj[k], child, src);
  }
}

/**
 * Pack game `g` as { n: ArrayBuffer of float32, s: its strings, r: the generator's 32 bits }, and round `g`
 * itself to what was packed. The sender then plays on from exactly the state the receiver gets, so a
 * receiver that replays the same inputs stays on the sender's line instead of near it.
 */
export function snapState(g, schema) {
  const out = { n: new Float32Array(sizeOf(schema).n), s: [], i: 0 }, r = g.rng >>> 0;
  write(g, schema, out);
  read(g, schema, { n: out.n, s: out.s, i: 0, j: 0 });
  g.rng = r;
  return { n: out.n.buffer, s: out.s, r };
}

/** Write a packed state into game `g`, in place. Throws if it was packed from a differently shaped game. */
export function unpackState(g, schema, wire) {
  const size = sizeOf(schema), n = wire && wire.n, s = wire && wire.s;
  if (!(n instanceof ArrayBuffer) || n.byteLength !== size.n * 4 || !Array.isArray(s) || s.length !== size.s
    || !s.every((x) => typeof x === 'string') || !Number.isInteger(wire.r)) {
    throw new Error('state shape does not match this game');
  }
  read(g, schema, { n: new Float32Array(n), s, i: 0, j: 0 });
  g.rng = wire.r >>> 0;
  return g;
}

const i8 = (v) => Math.max(-127, Math.min(127, Math.round((+v || 0) * 127)));

/**
 * The input frame a device actually plays: stick in 127ths, buttons 0 or 1, hold in milliseconds.
 * A player's own game and the host both use this form, so they compute the same thing.
 */
export function quantize(raw) {
  let mx = +raw.mx || 0, mz = +raw.mz || 0;
  const m = Math.hypot(mx, mz);
  if (m > 1) { mx /= m; mz /= m; }
  const hold = Math.max(0, Math.min(2.5, +raw.hold || 0));
  return { mx: i8(mx) / 127, mz: i8(mz) / 127, shoot: raw.shoot ? 1 : 0, pass: raw.pass ? 1 : 0, trick: raw.trick ? 1 : 0, hold: Math.round(hold * 1000) / 1000 };
}

/** Frames as four small integers each: stick x, stick z, button bits, hold ms. */
export function packFrames(frames) {
  const out = [];
  for (const f of frames) out.push(i8(f.mx), i8(f.mz), (f.shoot ? 1 : 0) | (f.pass ? 2 : 0) | (f.trick ? 4 : 0), Math.round(f.hold * 1000));
  return out;
}

/** Read frames packed by packFrames. Anything malformed gives no frames: this is what a stranger's packet meets. */
export function unpackFrames(a) {
  if (!Array.isArray(a) || a.length % 4 !== 0) return [];
  const out = [];
  for (let i = 0; i + 3 < a.length && out.length < MAX_FRAMES; i += 4) {
    const bits = a[i + 2] | 0;
    out.push({
      mx: Math.max(-127, Math.min(127, a[i] | 0)) / 127, mz: Math.max(-127, Math.min(127, a[i + 1] | 0)) / 127,
      shoot: bits & 1, pass: (bits >> 1) & 1, trick: (bits >> 2) & 1, hold: Math.max(0, Math.min(2500, a[i + 3] | 0)) / 1000,
    });
  }
  return out;
}

/** Copy every value the schema names from game `src` into game `dst`, in place. */
export function copyState(dst, src, schema) {
  for (const [k, child] of schema) {
    if (Array.isArray(child)) copyState(dst[k], src[k], child); else dst[k] = src[k];
  }
  return dst;
}
