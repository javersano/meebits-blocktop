// A transport moves plain messages between a room's host and its players. Sessions and rooms only see this:
//
//   id                      this end's name
//   isHost                  true on the room's host
//   send(peer, msg, loose)  to one peer; a player's only peer is the host, called 'host'
//   onMessage(fn(peer, msg))  returns a function that stops listening
//   onPeer(fn(peer, 'open' | 'close'))  likewise
//   peers()                 who is connected now
//   close()
//
// A `loose` message is one a newer one will replace (inputs, snapshots): a transport may drop it.
// Everything else arrives, though not always in the order sent.
import { rand } from '../sim/rng.js';

/** A list of listeners: on(fn) returns a function that stops listening. */
export function hub() {
  const fns = new Set();
  return { on(fn) { fns.add(fn); return () => fns.delete(fn); }, emit(...a) { for (const fn of [...fns]) fn(...a); }, clear() { fns.clear(); } };
}

/**
 * A network in memory for tests: every message is copied, delayed by `delay` (plus up to `jitter`) seconds,
 * and loose ones are lost with chance `loss`. Time moves only when `advance(dt)` is called.
 */
export function loopback({ delay = 0, loss = 0, jitter = 0, seed = 1 } = {}) {
  const clock = { rng: (seed >>> 0) || 1 }, ends = new Map(), queue = [], taps = [];
  let now = 0, n = 0, extra = 0;
  const post = (from, to, what, msg, loose) => {
    if (!ends.has(to) || !ends.has(from)) return;
    if (what === 'msg') for (const fn of taps) fn(to, msg, from);
    if (loose && rand(clock) < loss) return;
    queue.push({ at: now + delay + extra + jitter * rand(clock), n: n++, from, to, what, msg: what === 'msg' ? structuredClone(msg) : msg });
  };
  const end = (id, isHost) => {
    const msgs = hub(), links = hub(), known = new Set();
    const t = {
      id, isHost, msgs, links, known,
      send(peer, msg, loose = false) { post(id, isHost ? peer : 'host', 'msg', msg, loose); },
      onMessage: msgs.on, onPeer: links.on,
      peers: () => [...known],
      close() {
        for (const peer of known) post(id, peer, 'close');
        queue.push({ at: now + delay, n: n++, to: id, what: 'gone' });
      },
    };
    ends.set(id, t);
    return t;
  };
  return {
    host: end('host', true),
    /** A player connects. Both ends hear 'open' once the network has carried the hello. */
    join(id) { const t = end(id, false); post(id, 'host', 'open'); post('host', id, 'open'); return t; },
    advance(dt) {
      now += dt;
      queue.sort((a, b) => a.at - b.at || a.n - b.n);
      while (queue.length && queue[0].at <= now + 1e-9) {
        const m = queue.shift(), to = ends.get(m.to);
        if (!to) continue;
        if (m.what === 'msg') to.msgs.emit(m.from, m.msg);
        else if (m.what === 'gone') ends.delete(m.to);
        else { if (m.what === 'open') to.known.add(m.from); else to.known.delete(m.from); to.links.emit(m.from, m.what); }
      }
    },
    /** Hand `to` a message as if `from` had sent it, with no delay. */
    inject(to, msg, from = 'host') { const e = ends.get(to); if (e) e.msgs.emit(from, msg); },
    /** Watch every message as it is sent: fn(to, msg, from). */
    tap(fn) { taps.push(fn); },
    /** Hold every message sent from now on for `s` more seconds. */
    hold(s) { extra = s; },
  };
}
