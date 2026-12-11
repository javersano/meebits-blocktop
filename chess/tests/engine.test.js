import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createEngine, START, MATE } from '../src/chess/engine.js';
import { createCpu, LEVELS } from '../src/chess/cpu.js';

// Known counts of every line of play to a given depth (chessprogramming.org "Perft Results").
const PERFT = [
  ['the start', START, [20, 400, 8902, 197281]],
  ['castling, pins and en passant', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['an endgame with en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['a promotion with check', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
for (const [name, fen, counts] of PERFT) {
  test(`the engine counts every legal line: ${name}`, () => {
    const e = createEngine(); e.load(fen);
    counts.forEach((n, i) => assert.equal(e.perft(i + 1), n, `depth ${i + 1}`));
  });
}

const key = (m) => m.from + m.to + (m.promotion || '');
test('the engine and chess.js agree on the legal moves all through 30 random games', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const e = createEngine();
  for (let g = 0; g < 30; g++) {
    const c = new Chess();
    for (let ply = 0; ply < 120 && !c.isGameOver(); ply++) {
      e.load(c.fen());
      const mine = e.legal().map(key).sort(), theirs = c.moves({ verbose: true }).map(key).sort();
      assert.deepEqual(mine, theirs, c.fen());
      c.move(theirs.length ? c.moves({ verbose: true })[Math.floor(rnd() * theirs.length)] : null);
    }
  }
});

const best = async (fen, level = 'shark', extra = {}) => createCpu({ level, rnd: () => 0.5, ...extra }).think(fen);
test('the computer takes a mate in one', async () => {
  assert.deepEqual(await best('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), { from: 'a1', to: 'a8', promotion: undefined });
});
const matesNext = (c) => c.moves({ verbose: true }).some((r) => { c.move(r); const mate = c.isCheckmate(); c.undo(); return mate; });
test('the computer finds a mate in two', async () => {
  const fen = '6k1/8/R7/1R6/8/8/8/7K w - - 0 1';           // two rooks against a bare king: no mate in one
  const c = new Chess(fen);
  assert.ok(!matesNext(c));
  c.move(await best(fen));
  const replies = c.moves({ verbose: true });
  assert.ok(replies.length > 0);
  for (const r of replies) { c.move(r); assert.ok(matesNext(c), `no mate after ${r.san}`); c.undo(); }
});
test('the computer takes a queen left hanging', async () => {
  assert.equal(key(await best('rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1', 'club')), 'f3h4');
});
test('the strongest level plays the one best move, whatever the dice say', async () => {
  // past the opening it prunes, so most moves only come back as "no better than the best": those are not ties
  for (const dice of [0, 0.5, 0.999]) assert.equal(key(await best('rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 9', 'shark', { rnd: () => dice })), 'f3h4', `dice ${dice}`);
});
test('the computer does not walk into a mate in one, even at the lowest level', async () => {
  // Black must answer the threat of Ra8 mate.
  const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1';
  for (let i = 0; i < 12; i++) {
    const m = await createCpu({ level: 'rookie', rnd: () => (i * 0.083) % 1 }).think(fen);
    const c = new Chess(fen); c.move(m);
    assert.ok(!matesNext(c), `${key(m)} allows mate in one`);
  }
});
test('the computer answers within its time, give or take one slice', async () => {
  let t = 0; const now = () => (t += 5);            // every look at the clock costs 5 ms
  const cpu = createCpu({ level: 'shark', now, pause: async () => {} });
  const m = await cpu.think(START);
  assert.ok(m && m.from && m.to);
  assert.ok(t < LEVELS.shark.timeMs * 2, `took ${t} ms of clock`);
});
test('the computer returns nothing when there is no move to make', async () => {
  assert.equal(await best('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), null);       // stalemate
});
test('a mate score outranks any material', () => { assert.ok(MATE > 20000); });
