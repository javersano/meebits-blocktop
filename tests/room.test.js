import test from 'node:test';
import assert from 'node:assert/strict';
import { TICK } from '../src/sim/constants.js';
import { loopback } from '../src/net/transports.js';
import { PROTO } from '../src/net/protocol.js';
import { hostRoom, joinRoom, seatsFor } from '../src/net/room.js';

const inp = (o = {}) => ({ mx: 0, mz: 0, shoot: 0, pass: 0, trick: 0, hold: 0, ...o });
const SQUADS = { host: [9382, 8506, 2785], a: [101, 102, 103], b: [201, 202, 203], c: [301, 302, 303] };
let spare = 9000;
const fill = (n, avoid) => { const out = []; while (out.length < n) { spare++; if (!avoid.includes(spare)) out.push(spare); } return out; };

/** A room on a quick network, and a way to add friends and to let time pass with everyone holding still or pushing a stick. */
function party() {
  const net = loopback({ delay: 0.03, jitter: 0.01, loss: 0.02, seed: 8 });
  const seen = { host: { games: [], states: [] } };
  const host = hostRoom(net.host, { code: 'ABCD', squad: SQUADS.host, level: 0.6, fill, onChange: (s) => seen.host.states.push(s), onGame: (g) => seen.host.games.push(g) });
  const friends = {};
  const join = (name, o = {}) => {
    const log = seen[name] = { games: [], states: [], closed: [] };
    friends[name] = joinRoom(net.join(o.peer || name), { pid: o.pid || `pid-${name}`, squad: o.squad || SQUADS[name] || SQUADS.a, proto: o.proto, onChange: (s) => log.states.push(s), onGame: (g) => log.games.push(g), onClosed: (why) => log.closed.push(why) });
    return friends[name];
  };
  const sticks = {};
  const run = (secs) => {
    for (let i = 0; i < Math.round(secs / TICK); i++) {
      if (host.session) host.session.advance(sticks.host || inp());
      for (const [name, f] of Object.entries(friends)) if (f.session) f.session.advance(sticks[name] || inp());
      net.advance(TICK);
    }
  };
  return { net, host, friends, join, run, seen, sticks };
}

test('friends who join are spread across the two sides, and everyone sees the same room', () => {
  const { host, join, run } = party();
  const a = join('a'); run(0.2);
  const b = join('b'); run(0.2);
  const hs = host.state(), as = a.state(), bs = b.state();
  assert.equal(hs.code, 'ABCD');
  assert.deepEqual(hs.members.map((m) => [m.token, m.team, m.host]), [[9382, 0, true], [101, 1, false], [201, 0, false]]);
  for (const s of [as, bs]) assert.deepEqual(s.members.map((m) => [m.token, m.team, m.host]), hs.members.map((m) => [m.token, m.team, m.host]));
  assert.deepEqual([hs.you, as.you, bs.you], [0, 1, 2]);
  assert.ok(hs.isHost && !as.isHost && !hs.playing && !as.playing);
  assert.equal(as.code, 'ABCD');
  // the room shows the line-up a tip-off would give: who is on the court, and who drives each Meebit
  const want = [
    [{ token: 9382, who: 0 }, { token: 201, who: 2 }, { token: 8506, who: -1 }],
    [{ token: 101, who: 1 }, { token: 102, who: 1 }, { token: 103, who: 1 }],
  ];
  assert.deepEqual(hs.lineup, want);
  assert.deepEqual(as.lineup, want);
  assert.deepEqual(bs.lineup, want);
});

test('two friends who own the same Meebit see who actually gets it, and a side with nobody on it is the CPU\'s', () => {
  const { host, join, run } = party();
  const a = join('a', { squad: SQUADS.host }); run(0.2);
  a.setTeam(0); run(0.2);
  const want = [
    [{ token: 9382, who: 0 }, { token: 8506, who: 1 }, { token: 2785, who: -1 }],
    [{ token: 0, who: -1 }, { token: 0, who: -1 }, { token: 0, who: -1 }],
  ];
  assert.deepEqual(host.state().lineup, want);
  assert.deepEqual(a.state().lineup, want);
});

test('tip-off seats everyone: alone on a side you run all three of your Meebits, together you each keep your own', () => {
  const { host, friends, join, run, seen, sticks } = party();
  join('a'); run(0.2); join('b'); run(0.2);
  host.start(); run(3);
  const hg = host.session.game, ag = friends.a.session, bg = friends.b.session;
  assert.ok(seen.host.games.length === 1 && seen.a.games.length === 1 && seen.b.games.length === 1, 'each device was handed one game');
  assert.deepEqual(hg.players.map((p) => p.token), [9382, 201, 8506, 101, 102, 103]);
  assert.deepEqual(ag.game.players.map((p) => p.token), hg.players.map((p) => p.token));
  assert.deepEqual(hg.controllers.map((c) => [c.team, c.mode]), [[0, 'lock'], [1, 'team'], [0, 'lock']]);
  assert.equal(host.session.me, 0);
  assert.equal(bg.me, 1, 'the friend on the host\'s side plays his own Meebit');
  assert.ok(ag.me >= 3 && ag.team === 1 && bg.team === 0);
  assert.ok(ag.status === 'ok' && bg.status === 'ok');
  assert.ok(host.state().playing && friends.a.state().playing);
  const x0 = hg.players[1].x;
  sticks.b = inp({ mx: -1 }); run(1);
  assert.ok(hg.players[1].x < x0 - 1.5, 'his stick moves his Meebit in the host\'s game');
});

test('the same Meebit never takes the court twice', () => {
  const members = [{ id: 0, team: 0, squad: [5, 6, 7] }, { id: 1, team: 1, squad: [5, 6, 7] }, { id: 2, team: 0, squad: [5, 6, 8] }];
  const { tokens, seats } = seatsFor(members, fill);
  assert.equal(new Set(tokens).size, 6);
  assert.deepEqual([tokens[0], tokens[3], tokens[1]], [5, 6, 8], 'each brings the first of his Meebits that nobody ahead of him has');
  assert.equal(tokens[2], 7, 'the place beside them comes from the same squads');
  assert.ok(tokens.every((t) => Number.isInteger(t)));
  assert.deepEqual(seats.map((s) => [s.member, s.team, s.mode, s.player]), [[0, 0, 'lock', 0], [1, 1, 'team', undefined], [2, 0, 'lock', 1]]);
  const solo = seatsFor([{ id: 0, team: 1, squad: [5, 6, 7] }], fill);
  assert.deepEqual(solo.tokens.slice(3), [5, 6, 7]);
  assert.equal(new Set(solo.tokens).size, 6, 'an empty side is filled with other Meebits');
  const three = seatsFor([{ id: 0, team: 0, squad: [1, 2, 3] }, { id: 1, team: 0, squad: [4, 5, 6] }, { id: 2, team: 0, squad: [7, 8, 9] }, { id: 3, team: 0, squad: [10, 11, 12] }], fill);
  assert.deepEqual(three.tokens.slice(0, 3), [1, 4, 7]);
  assert.equal(three.seats.length, 3, 'a side seats three; a fourth waits');
});

test('anyone can switch sides until a side is full', () => {
  const { host, friends, join, run } = party();
  join('a'); run(0.2); join('b'); run(0.2); join('c'); run(0.2);
  assert.deepEqual(host.state().members.map((m) => m.team), [0, 1, 0, 1]);
  friends.a.setTeam(0); run(0.2);
  assert.deepEqual(host.state().members.map((m) => m.team), [0, 0, 0, 1]);
  friends.c.setTeam(0); run(0.2);
  assert.deepEqual(host.state().members.map((m) => m.team), [0, 0, 0, 1], 'three is a full side');
  host.setTeam(1); run(0.2);
  assert.deepEqual(friends.c.state().members.map((m) => m.team), [1, 0, 0, 1]);
  friends.b.setTeam(7); run(0.2);
  assert.deepEqual(host.state().members.map((m) => m.team), [1, 0, 0, 1], 'nonsense is ignored');
});

test('a seventh player and an old build are turned away with a reason', () => {
  const { host, join, run, seen } = party();
  for (const n of ['a', 'b', 'c', 'd', 'e']) { join(n); run(0.1); }
  assert.equal(host.state().members.length, 6);
  join('f'); run(0.3);
  assert.deepEqual(seen.f.closed, ['full']);
  assert.equal(host.state().members.length, 6);
  const { host: h2, join: j2, run: r2, seen: s2 } = party();
  j2('old', { proto: PROTO - 1 }); r2(0.3);
  assert.deepEqual(s2.old.closed, ['version']);
  assert.equal(h2.state().members.length, 1);
});

test('someone who drops mid-game leaves his Meebit to a bot, and gets it back when he reconnects', () => {
  const { net, host, friends, join, run, seen } = party();
  join('a'); run(0.2);
  host.start(); run(2);
  assert.equal(host.session.game.controllers[1].off, false);
  friends.a.close(); delete friends.a; run(0.3);
  assert.equal(host.session.game.controllers[1].off, true, 'a bot has his Meebits at once');
  assert.deepEqual(host.state().members.map((m) => m.here), [true, false]);
  const back = join('a2', { pid: 'pid-a', squad: SQUADS.a }); run(2.5);
  assert.equal(host.state().members.length, 2, 'he is the same member, not a new one');
  assert.equal(seen.host.games.length, 1, 'the game did not restart');
  assert.equal(back.session.team, 1);
  assert.equal(back.session.status, 'ok');
  assert.equal(host.session.game.controllers[1].off, false);
  assert.ok(back.session.me >= 3);
});

test('a late joiner watches this game and plays the next', () => {
  const { host, friends, join, run, seen } = party();
  join('a'); run(0.2);
  host.start(); run(1.5);
  const b = join('b'); run(2);
  assert.equal(seen.host.games.length, 1);
  assert.equal(b.session.me, -1);
  assert.equal(b.session.status, 'ok');
  assert.ok(b.session.game.tick > 100, 'he is watching the live game');
  assert.equal(host.session.game.controllers.length, 2);
  host.start(); run(2);
  assert.equal(seen.host.games.length, 2);
  assert.equal(host.session.game.controllers.length, 3);
  assert.ok(b.session.me >= 0 && b.session.status === 'ok');
  assert.ok(friends.a.session.status === 'ok' && friends.a.session.game.tick < 200, 'everyone moved to the new game');
});

test('ending the game brings everyone back to the room, and closing the room tells them it is over', () => {
  const { host, friends, join, run, seen } = party();
  join('a'); run(0.2);
  host.start(); run(1);
  host.end(); run(0.3);
  assert.equal(host.session, null);
  assert.equal(friends.a.session, null);
  assert.equal(seen.a.games[seen.a.games.length - 1], null);
  assert.ok(!friends.a.state().playing);
  host.close(); run(0.3);
  assert.deepEqual(seen.a.closed, ['host']);
});

test('a friend who leaves the lobby is taken off the list', () => {
  const { host, friends, join, run } = party();
  join('a'); run(0.2); join('b'); run(0.2);
  friends.a.close(); run(0.3);
  assert.deepEqual(host.state().members.map((m) => m.token), [9382, 201]);
  assert.deepEqual(friends.b.state().members.map((m) => m.token), [9382, 201]);
  assert.equal(friends.b.state().you, 1);
});

test('junk sent to a room changes nothing', () => {
  const { net, host, join, run } = party();
  join('a'); run(0.2);
  for (const junk of [null, 'x', { k: 'hello' }, { k: 'hello', v: PROTO, pid: {}, squad: 'me' }, { k: 'team' }, { k: 'team', team: '1' }, { k: 'room', rev: 99, members: [] }]) {
    net.inject('host', junk, 'a'); net.inject('host', junk, 'stranger');
  }
  run(0.2);
  assert.deepEqual(host.state().members.map((m) => [m.token, m.team]), [[9382, 0], [101, 1]]);
});
