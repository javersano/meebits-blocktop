// The rules of chess, by chess.js. Everything else asks this what is legal and what happened.
import { Chess } from 'chess.js';

const ROOKS = { g1: ['h1', 'f1'], c1: ['a1', 'd1'], g8: ['h8', 'f8'], c8: ['a8', 'd8'] };

export function createGame(fen) {
  const c = fen ? new Chess(fen) : new Chess();
  const record = (m) => {
    const flags = m.flags || '', ep = flags.includes('e');
    return {
      color: m.color, piece: m.piece, from: m.from, to: m.to, san: m.san,
      captured: m.captured || null,
      capturedSquare: m.captured ? (ep ? m.to[0] + m.from[1] : m.to) : null,
      promotion: m.promotion || null,
      castle: flags.includes('k') || flags.includes('q') ? { rookFrom: ROOKS[m.to][0], rookTo: ROOKS[m.to][1] } : null,
    };
  };
  return {
    fen: () => c.fen(),
    turn: () => c.turn(),
    piece: (sq) => c.get(sq) || null,
    /** Where the piece on `sq` may go: [{ to, capture, promotion }], one entry per square. Empty when it is not that side's turn. */
    movesFrom(sq) {
      const seen = new Map();
      for (const m of c.moves({ square: sq, verbose: true })) if (!seen.has(m.to)) seen.set(m.to, { to: m.to, capture: !!m.captured, promotion: !!m.promotion });
      return [...seen.values()];
    },
    /** Make a move. Returns what happened, or null if it is not legal (a promotion needs its piece). */
    move({ from, to, promotion }) {
      try { return record(c.move({ from, to, promotion })); } catch { return null; }
    },
    undo() { const m = c.undo(); return m ? record(m) : null; },
    /** Would this move let the game be drawn by repetition, the fifty-move rule or bare kings? */
    drawish(move) {
      try { c.move(move); } catch { return false; }
      const d = c.isDraw() || c.isThreefoldRepetition(); c.undo(); return d;
    },
    status() {
      const check = c.isCheck(), mate = c.isCheckmate();
      let reason = '';
      if (mate) reason = 'checkmate';
      else if (c.isStalemate()) reason = 'stalemate';
      else if (c.isInsufficientMaterial()) reason = 'not enough pieces to mate';
      else if (c.isThreefoldRepetition()) reason = 'the same position three times';
      else if (c.isDraw()) reason = 'fifty moves without a capture or a pawn move';
      return { over: !!reason, check, mate, draw: !!reason && !mate, reason, winner: mate ? (c.turn() === 'w' ? 'b' : 'w') : null };
    },
    history: () => c.history(),
    pgn: () => c.pgn(),
  };
}
