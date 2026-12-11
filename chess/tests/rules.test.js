import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/chess/rules.js';
import { LINEUP, SPECIES, startingCast, promoToken, allTokens } from '../src/chess/lineup.js';

test('a pawn on its first square may go one or two', () => {
  const g = createGame();
  assert.deepEqual(g.movesFrom('e2').map((m) => m.to).sort(), ['e3', 'e4']);
  assert.deepEqual(g.movesFrom('e7'), [], 'it is not Black\'s turn');
});
test('a capture says what was taken and where', () => {
  const g = createGame('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1');
  const r = g.move({ from: 'e4', to: 'd5' });
  assert.equal(r.captured, 'p'); assert.equal(r.capturedSquare, 'd5'); assert.equal(r.piece, 'p'); assert.equal(r.color, 'w');
});
test('en passant takes the pawn beside, not the square moved to', () => {
  const g = createGame('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  const r = g.move({ from: 'e5', to: 'd6' });
  assert.equal(r.captured, 'p'); assert.equal(r.capturedSquare, 'd5');
});
test('castling moves the rook too', () => {
  const g = createGame('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.deepEqual(g.move({ from: 'e1', to: 'g1' }).castle, { rookFrom: 'h1', rookTo: 'f1' });
  assert.deepEqual(g.move({ from: 'e8', to: 'c8' }).castle, { rookFrom: 'a8', rookTo: 'd8' });
});
test('a pawn reaching the end needs a choice, and one move per target is offered', () => {
  const g = createGame('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const ms = g.movesFrom('a7');
  assert.equal(ms.length, 1); assert.equal(ms[0].promotion, true);
  assert.equal(g.move({ from: 'a7', to: 'a8' }), null, 'no piece chosen');
  assert.equal(g.move({ from: 'a7', to: 'a8', promotion: 'n' }).promotion, 'n');
});
test('the game says how it ended', () => {
  const mate = createGame('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3').status();
  assert.deepEqual([mate.over, mate.mate, mate.winner, mate.reason], [true, true, 'b', 'checkmate']);
  const stale = createGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status();
  assert.deepEqual([stale.over, stale.draw, stale.reason], [true, true, 'stalemate']);
  const bare = createGame('7k/8/6K1/8/8/8/8/8 b - - 0 1').status();
  assert.deepEqual([bare.over, bare.reason], [true, 'not enough pieces to mate']);
  const live = createGame().status();
  assert.deepEqual([live.over, live.check], [false, false]);
});
test('undo puts the position back', () => {
  const g = createGame(), before = g.fen();
  g.move({ from: 'e2', to: 'e4' }); g.undo();
  assert.equal(g.fen(), before); assert.equal(g.undo(), null);
});
test('an illegal move changes nothing', () => {
  const g = createGame(), before = g.fen();
  assert.equal(g.move({ from: 'e2', to: 'e5' }), null); assert.equal(g.fen(), before);
});

test('the cast is 32 different Meebits, 16 a side, on the right squares', () => {
  const cast = startingCast();
  assert.equal(cast.length, 32); assert.equal(new Set(cast.map((p) => p.token)).size, 32); assert.equal(new Set(cast.map((p) => p.id)).size, 32);
  const g = createGame();
  for (const p of cast) { const on = g.piece(p.square); assert.deepEqual([on.color, on.type], [p.color, p.type], p.square); }
  for (const p of cast) assert.ok(Number.isInteger(p.token) && p.token >= 1 && p.token <= 20000);
});
test('each kind of piece is one species', () => {
  assert.deepEqual(Object.keys(SPECIES).sort(), ['b', 'k', 'n', 'p', 'q', 'r']);
  for (const side of ['w', 'b']) assert.deepEqual([LINEUP[side].k.length, LINEUP[side].p.length, LINEUP[side].r.length], [1, 8, 2]);
});
test('a promoted queen is a Meebit not already on the board, while spares last', () => {
  const used = new Set(startingCast().map((p) => p.token));
  assert.ok(!used.has(promoToken('w', 'q', 0))); assert.ok(!used.has(promoToken('b', 'q', 0)));
  assert.ok(allTokens().includes(promoToken('w', 'q', 0)));
  assert.ok(Number.isInteger(promoToken('w', 'n', 3)));
});
