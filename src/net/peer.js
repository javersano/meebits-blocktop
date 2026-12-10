// Rooms over the open internet. Devices talk to each other directly over WebRTC data channels; a broker
// (PeerJS's public one unless a build names its own) only introduces them. A room's code is its host's name
// at the broker, so a friend who has the code can find the host and nobody else is listed anywhere.
import { Peer } from 'peerjs';
import { hub } from './transports.js';

const PREFIX = 'meebits-blocktop-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';        // no I, O, 0 or 1: codes get read out loud
const BACKED_UP = 64 * 1024;                               // bytes waiting on a connection before loose news is dropped
const MAX_LINKS = 12;
const JOIN_MS = 15000;

export const newCode = (rnd = Math.random) => Array.from({ length: 4 }, () => LETTERS[Math.floor(rnd() * LETTERS.length)]).join('');
/** What someone typed or pasted, as a room code: capitals and digits only. */
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

function carry(conn, msg, loose) {
  if (!conn || !conn.open) return;
  // the channel always delivers, so a line that is backing up would hand over stale snapshots late: skip them instead
  if (loose && conn.dataChannel && conn.dataChannel.bufferedAmount > BACKED_UP) return;
  try { conn.send(msg); } catch { /* the connection is closing */ }
}

const reason = (e) => Object.assign(new Error(e && e.message ? e.message : String(e)), { type: (e && e.type) || 'network' });

/**
 * Open a room as its host. Resolves with a transport that also carries the room's `code`.
 * broker: { host, port, path, secure } for a private broker; leave out for the public one.
 */
export function hostTransport({ broker = {}, rnd = Math.random } = {}) {
  return new Promise((resolve, reject) => {
    const msgs = hub(), links = hub(), conns = new Map();
    let peer = null, tries = 0, settled = false, closed = false;

    function wire(conn) {
      if (conns.size >= MAX_LINKS) { conn.close(); return; }
      const gone = () => { if (conns.get(conn.peer) === conn) { conns.delete(conn.peer); links.emit(conn.peer, 'close'); } };
      conn.on('open', () => { conns.set(conn.peer, conn); links.emit(conn.peer, 'open'); });
      conn.on('data', (d) => msgs.emit(conn.peer, d));
      conn.on('close', gone);
      conn.on('error', gone);
    }

    function open() {
      const code = newCode(rnd);
      peer = new Peer(PREFIX + code, { debug: 0, ...broker });
      peer.on('open', () => {
        settled = true;
        resolve({
          id: 'host', isHost: true, code,
          send(to, msg, loose = false) { carry(conns.get(to), msg, loose); },
          onMessage: msgs.on, onPeer: links.on,
          peers: () => [...conns.keys()],
          close() { closed = true; peer.destroy(); msgs.clear(); links.clear(); },
        });
      });
      peer.on('connection', wire);
      // losing the broker does not touch the players already here; go back to it so new ones can still find the room
      peer.on('disconnected', () => { setTimeout(() => { if (!closed && !peer.destroyed) peer.reconnect(); }, 2000); });
      peer.on('error', (e) => {
        if (settled) return;
        peer.destroy();
        if (e.type === 'unavailable-id' && ++tries < 6) open();          // someone has that code: roll another
        else { settled = true; reject(reason(e)); }
      });
    }
    open();
  });
}

/** Join the room with this code. Resolves once the host has answered; rejects with .type 'no-room' if nobody holds the code. */
export function guestTransport({ code, broker = {} } = {}) {
  return new Promise((resolve, reject) => {
    const msgs = hub(), links = hub();
    const peer = new Peer({ debug: 0, ...broker });
    let conn = null, settled = false, up = false;
    const fail = (e) => { if (settled) return; settled = true; clearTimeout(timer); peer.destroy(); reject(e); };
    const timer = setTimeout(() => fail(Object.assign(new Error('the host did not answer'), { type: 'timeout' })), JOIN_MS);
    const down = () => { if (up) { up = false; links.emit('host', 'close'); } };
    peer.on('open', () => {
      conn = peer.connect(PREFIX + cleanCode(code), { reliable: false, serialization: 'binary' });
      conn.on('open', () => {
        if (settled) return;
        settled = true; up = true; clearTimeout(timer);
        resolve({
          id: peer.id, isHost: false,
          send(to, msg, loose = false) { carry(conn, msg, loose); },
          onMessage: msgs.on, onPeer: links.on,
          peers: () => (up ? ['host'] : []),
          close() { up = false; peer.destroy(); msgs.clear(); links.clear(); },
        });
      });
      conn.on('data', (d) => msgs.emit('host', d));
      conn.on('close', down);
      conn.on('error', down);
    });
    peer.on('error', (e) => {
      if (!settled) fail(e.type === 'peer-unavailable' ? Object.assign(new Error('no such room'), { type: 'no-room' }) : reason(e));
      else if (e.type !== 'disconnected' && e.type !== 'network' && e.type !== 'server-error' && e.type !== 'socket-error' && e.type !== 'socket-closed') down();
    });
  });
}
