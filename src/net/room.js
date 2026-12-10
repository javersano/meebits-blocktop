// A room: the host and up to five friends, before, during and between games.
//
// The host owns the room. Whenever anything changes it sends each friend the whole room as it now stands,
// numbered, so a message that arrives late or twice is simply older news. A friend's device works out what
// happened from the difference: a game it has not seen means tip-off, no game means back to the room.
import { PROTO } from './protocol.js';
import { createHost, createClient } from './session.js';

export const MAX_MEMBERS = 6;
const SIDE = 3;

const isToken = (t) => Number.isInteger(t) && t >= 1 && t <= 20000;
const cleanSquad = (s) => (Array.isArray(s) && s.length === 3 && s.every(isToken) && new Set(s).size === 3 ? s.slice() : null);

/**
 * Who plays where. members: [{ id, team, squad }] in the order they joined. fill(n, avoid) gives n tokens for
 * places no human's Meebit takes. Returns { tokens: six, team 0 then team 1; seats: [{ member, team, mode, player? }] }.
 *
 * Alone on a side you bring your three and play whoever has the ball ('team'). With company you each keep
 * to your own Meebit ('lock'). Everyone gets the first of their Meebits that nobody ahead of them has.
 */
export function seatsFor(members, fill) {
  const tokens = new Array(6).fill(0), used = new Set();
  const take = (m) => { const t = m.squad.find((x) => !used.has(x)); if (t !== undefined) used.add(t); return t || 0; };
  const sides = [0, 1].map((team) => members.filter((m) => m.team === team).slice(0, SIDE));
  const seated = members.filter((m) => sides[m.team] && sides[m.team].includes(m));
  for (const m of seated) tokens[m.team * 3 + (sides[m.team].length > 1 ? sides[m.team].indexOf(m) : 0)] = take(m);
  sides.forEach((side, team) => {                        // the places beside them, from the same squads in turn
    for (let slot = team * 3, turn = 0; slot < team * 3 + 3; slot++) {
      for (let tries = 0; !tokens[slot] && tries < side.length; tries++) tokens[slot] = take(side[turn++ % side.length]);
    }
  });
  for (let slot = 0; slot < 6; slot++) {
    if (!tokens[slot]) { tokens[slot] = fill(1, [...used])[0]; used.add(tokens[slot]); }
  }
  const seats = seated.map((m) => {
    const side = sides[m.team];
    return side.length > 1 ? { member: m.id, team: m.team, mode: 'lock', player: m.team * 3 + side.indexOf(m) } : { member: m.id, team: m.team, mode: 'team' };
  });
  return { tokens, seats };
}

/**
 * The line-up a tip-off would give right now: two sides of three { token, who }. `who` is the place in
 * `members` of whoever drives that Meebit, or -1 for the CPU. A token of 0 is a CPU Meebit not chosen yet.
 */
export function lineupFor(members) {
  const { tokens, seats } = seatsFor(members, (n) => new Array(n).fill(0));
  return [0, 1].map((team) => [0, 1, 2].map((i) => {
    const slot = team * 3 + i, seat = seats.find((s) => (s.mode === 'lock' ? s.player === slot : s.team === team));
    return { token: tokens[slot], who: seat ? members.findIndex((m) => m.id === seat.member) : -1 };
  }));
}

/**
 * Open a room on the host's device.
 * opts: { code, squad, level, fill(n, avoid), seed?(), onChange(state), onGame(session | null) }.
 */
export function hostRoom(transport, { code, squad, level = 0.6, fill, seed = () => (Math.random() * 2 ** 31) | 0, onChange = () => {}, onGame = () => {} }) {
  const members = [{ id: 0, peer: null, pid: '', squad: squad.slice(), team: 0, here: true }];
  let nextId = 1, rev = 0, games = 0, game = null, session = null;

  const state = (you = 0) => ({
    code, you, isHost: you === 0, playing: !!game, lineup: lineupFor(members),
    members: members.map((m) => ({ token: m.squad[0], team: m.team, host: m.id === 0, here: m.here })),
  });
  const seatOf = (m) => (game ? game.seats.findIndex((s) => s.member === m.id) : -1);

  /** Tell everyone how the room stands now. */
  function push() {
    rev++;
    members.forEach((m, i) => {
      if (!m.peer || !m.here) return;
      const s = state(i);
      transport.send(m.peer, {
        k: 'room', rev, code, you: i, members: s.members, lineup: s.lineup,
        game: game ? { n: game.n, tokens: game.tokens, level: game.level, seat: seatOf(m), seats: game.seats.map(({ team, mode, player }) => ({ team, mode, player })) } : null,
      });
    });
    onChange(state());
  }

  const room = (team) => members.filter((m) => m.team === team).length;
  function setTeam(m, team) {
    if ((team !== 0 && team !== 1) || m.team === team || room(team) >= SIDE) return;
    m.team = team;
    push();
  }

  function leave(peer) {
    const i = members.findIndex((m) => m.peer === peer);
    if (i <= 0) return;
    if (game) { members[i].here = false; session.drop(peer); } else members.splice(i, 1);
    push();
  }

  function hello(peer, m) {
    if (m.v !== PROTO) { transport.send(peer, { k: 'no', why: 'version' }); return; }
    const sq = cleanSquad(m.squad);
    if (!sq || typeof m.pid !== 'string' || !m.pid || m.pid.length > 64) return;
    let who = members.find((x) => x.peer === peer) || members.find((x) => x.id !== 0 && x.pid === m.pid);
    if (who) {
      // someone we know: a change of squad, or the same friend back on a new connection
      const old = who.peer;
      who.peer = peer; who.here = true;
      if (!game) who.squad = sq;
      if (session && old !== peer) { if (old) session.drop(old); session.bind(peer, seatOf(who)); }
    } else {
      if (members.length >= MAX_MEMBERS) { transport.send(peer, { k: 'no', why: 'full' }); return; }
      who = { id: nextId++, peer, pid: m.pid, squad: sq, team: room(1) < room(0) ? 1 : 0, here: true };
      members.push(who);
      if (session) session.bind(peer, -1);               // mid-game: watch this one, play the next
    }
    push();
  }

  const stopMsg = transport.onMessage((peer, m) => {
    if (!m || typeof m.k !== 'string') return;
    if (m.k === 'hello') hello(peer, m);
    else if (m.k === 'bye') leave(peer);
    else if (m.k === 'team') { const who = members.find((x) => x.peer === peer); if (who) setTeam(who, m.team); }
  });
  const stopPeer = transport.onPeer((peer, what) => { if (what === 'close') leave(peer); });

  const gone = () => { for (let i = members.length - 1; i > 0; i--) if (!members[i].here) members.splice(i, 1); };

  return {
    code,
    state: () => state(),
    get session() { return session; },
    setTeam(team) { setTeam(members[0], team); },
    setSquad(sq) { const c = cleanSquad(sq); if (c) { members[0].squad = c; push(); } },
    setLevel(l) { level = l; },
    /** Tip off a game with everyone in the room. A second call starts the next game. */
    start() {
      gone();
      if (session) session.close();
      const { tokens, seats } = seatsFor(members, fill);
      const peerOf = (id) => members.find((m) => m.id === id).peer;
      game = { n: ++games, tokens, seats, level };
      session = createHost(transport, {
        tokens, level, seed: seed(),
        seats: seats.map((s) => ({ peer: peerOf(s.member), team: s.team, mode: s.mode, player: s.player })),
        watchers: members.filter((m) => m.peer && !seats.some((s) => s.member === m.id)).map((m) => m.peer),
      });
      push();
      onGame(session);
      return session;
    },
    /** Stop the game and bring everyone back to the room. */
    end() {
      if (!session) return;
      session.close(); session = null; game = null;
      gone();
      push();
      onGame(null);
    },
    close() {
      for (const m of members) if (m.peer) transport.send(m.peer, { k: 'no', why: 'host' });
      if (session) session.close();
      session = null; game = null;
      stopMsg(); stopPeer();
      transport.close();
    },
  };
}

const validGame = (g) => g && Number.isInteger(g.n) && Array.isArray(g.tokens) && g.tokens.length === 6 && g.tokens.every(isToken)
  && Array.isArray(g.seats) && g.seats.length <= MAX_MEMBERS && Number.isInteger(g.seat) && g.seat >= -1 && g.seat < g.seats.length
  && g.seats.every((s) => s && (s.team === 0 || s.team === 1) && (s.mode === 'team' || (s.mode === 'lock' && Number.isInteger(s.player) && s.player >= 0 && s.player < 6)))
  && typeof g.level === 'number';

/**
 * Join a room from a friend's device.
 * opts: { pid, squad, onChange(state), onGame(session | null), onClosed(why) }. pid is this device's own
 * made-up name, so the host knows it again after a dropped connection. why is 'host' (the room closed),
 * 'full', 'version' (the host runs another build) or 'closed'.
 */
export function joinRoom(transport, { pid, squad, proto = PROTO, onChange = () => {}, onGame = () => {}, onClosed = () => {} }) {
  let rev = -1, n = 0, session = null, over = false;
  const cpu = () => [0, 1, 2].map(() => ({ token: 0, who: -1 }));
  let state = { code: '', you: -1, isHost: false, playing: false, members: [], lineup: [cpu(), cpu()] };
  const hello = () => transport.send('host', { k: 'hello', v: proto, pid, squad });

  function finish(why) {
    if (over) return;
    over = true;
    if (session) { session.close(); session = null; }
    stopMsg(); stopPeer();
    if (why) onClosed(why);
  }

  const stopMsg = transport.onMessage((peer, m) => {
    if (over || !m) return;
    if (m.k === 'no') { finish(['full', 'version', 'host'].includes(m.why) ? m.why : 'closed'); return; }
    if (m.k !== 'room' || !Number.isInteger(m.rev) || m.rev <= rev || !Array.isArray(m.members) || m.members.length > MAX_MEMBERS) return;
    rev = m.rev;
    const g = validGame(m.game) ? m.game : null;
    const side = (t) => (Array.isArray(m.lineup) && Array.isArray(m.lineup[t]) ? m.lineup[t] : []);
    const place = (x) => ({ token: x && isToken(x.token) ? x.token : 0, who: x && Number.isInteger(x.who) && x.who >= 0 && x.who < m.members.length ? x.who : -1 });
    state = {
      code: String(m.code || '').slice(0, 8), you: m.you | 0, isHost: false, playing: !!g,
      lineup: [0, 1].map((t) => [0, 1, 2].map((i) => place(side(t)[i]))),
      members: m.members.map((x) => ({ token: isToken(x && x.token) ? x.token : 0, team: x && x.team === 1 ? 1 : 0, host: !!(x && x.host), here: !!(x && x.here) })),
    };
    if (g && g.n !== n) {
      n = g.n;
      if (session) session.close();
      session = createClient(transport, { tokens: g.tokens, seats: g.seats, seat: g.seat, level: g.level });
      onGame(session);
    } else if (!g && session) {
      session.close(); session = null; n = 0;
      onGame(null);
    }
    onChange(state);
  });
  const stopPeer = transport.onPeer((peer, what) => { if (what === 'open') hello(); else finish('host'); });
  if (transport.peers().length) hello();

  return {
    state: () => state,
    get session() { return session; },
    setTeam(team) { transport.send('host', { k: 'team', team }); },
    setSquad(sq) { squad = sq; hello(); },
    close() {
      if (over) return;
      transport.send('host', { k: 'bye' });
      finish('');
      transport.close();
    },
  };
}
