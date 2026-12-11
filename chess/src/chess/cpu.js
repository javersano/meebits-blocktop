// The computer opponent. Anything with `think(fen, { drawish })` that resolves to { from, to, promotion }
// (or null when there is no move) can sit in this seat, so another engine can replace this one whole.
import { createEngine, INF, MATE } from './engine.js';

// depth: plies it looks ahead at most. timeMs: its thinking time. slack: it picks among moves this
// close (hundredths of a pawn) to the best, so games differ. wild: how often it plays a lesser move.
export const LEVELS = {
  rookie: { name: 'Rookie', depth: 2, timeMs: 500, slack: 60, wild: 0.2 },
  club: { name: 'Club', depth: 3, timeMs: 900, slack: 15, wild: 0 },
  shark: { name: 'Shark', depth: 6, timeMs: 1600, slack: 0, wild: 0 },
};
const SLICE_MS = 10;

export function createCpu({ level = 'club', rnd = Math.random, now = () => performance.now(), pause = () => new Promise((go) => setTimeout(go, 0)) } = {}) {
  const L = LEVELS[level] || LEVELS.club, E = createEngine({ now });
  return {
    level, name: L.name, last: null,
    async think(fen, { drawish = () => false } = {}) {
      E.load(fen);
      const moves = E.legal();
      if (!moves.length) return null;
      const plain = ({ from, to, promotion }) => ({ from, to, promotion });
      if (moves.length === 1) return plain(moves[0]);
      const opening = (+fen.split(' ')[5] || 1) <= 4;
      const slack = L.slack || (opening ? 12 : 0);
      const exact = slack > 0 || L.wild > 0;                 // every move needs its true score, not just a bound
      // a won game is not to be thrown away by repeating moves: such a move counts as level, no more
      const draws = new Set(moves.filter((move) => drawish(plain(move))).map((move) => move.m));
      const t0 = now();
      E.begin(t0 + L.timeMs);
      let ranked = moves.map((move) => ({ move, score: 0 })), last = now(), reached = 0;
      for (let depth = 1; depth <= L.depth; depth++) {
        const round = [];
        let alpha = -INF;
        for (const { move } of ranked) {
          let score = exact ? E.score(move.m, depth) : E.score(move.m, depth, alpha, INF);
          if (E.stopped) break;
          if (score > 80 && draws.has(move.m)) score = 0;
          round.push({ move, score });
          if (score > alpha) alpha = score;
          if (now() - last > SLICE_MS) { await pause(); last = now(); }
        }
        // A round cut short still counts if it got past the move that was best before. The sort keeps
        // equal scores in the order they were searched, so the first of them is the one that earned it.
        if (round.length) {
          ranked = round.concat(ranked.filter((r) => !round.some((x) => x.move === r.move)).map((r) => ({ move: r.move, score: -INF }))).sort((x, y) => y.score - x.score);
          reached = depth;
        }
        if (E.stopped || alpha > MATE - 200 || now() - t0 > L.timeMs * 0.5) break;
      }
      this.last = { depth: reached, nodes: E.nodes, ms: now() - t0 };
      // When pruning, every move but the best only comes back as "no better than the best", which is not a tie.
      const top = ranked[0].score;
      let pool = exact ? ranked.filter((r) => r.score >= top - slack) : [ranked[0]];
      if (L.wild && rnd() < L.wild) pool = ranked.filter((r) => r.score >= top - 220);
      return plain(pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))].move);
    },
  };
}
