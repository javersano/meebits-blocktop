// A small chess engine: a 0x88 board, legal move generation checked against known perft counts,
// and an alpha-beta search with a quiescence search at the leaves. It only thinks; the game's own
// rules are chess.js (rules.js). cpu.js drives it in slices so the picture never freezes.
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const MATE = 30000;
export const INF = 32000;

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const CODE = { p: P, n: N, b: B, r: R, q: Q, k: K }, LETTER = ' pnbrqk', FILES = 'abcdefgh';
const KNIGHT = [33, 31, 18, 14, -33, -31, -18, -14], KING = [1, -1, 16, -16, 17, 15, -17, -15];
const DIAG = [17, 15, -17, -15], LINE = [1, -1, 16, -16], CAP_W = [15, 17], CAP_B = [-15, -17];
const EP = 1, CK = 2, CQ = 3, DP = 4;                       // move flags
const VALUE = [0, 100, 320, 330, 500, 900, 0];
// Castling rights a move from or to each square leaves standing: white K 1, white Q 2, black k 4, black q 8.
const KEEP = new Uint8Array(128).fill(15);
KEEP[0] = 13; KEEP[7] = 14; KEEP[4] = 12; KEEP[112] = 7; KEEP[119] = 11; KEEP[116] = 3;

// Piece-square tables (Tomasz Michniewski's "simplified evaluation function"), from White's side, a8 first.
const PST = [null,
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
];
const KING_MID = [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20];
const KING_END = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];

const mv = (from, to, promo, flag) => from | (to << 7) | (promo << 14) | (flag << 17);
const name = (s) => FILES[s & 7] + ((s >> 4) + 1);

export function createEngine({ now = () => performance.now() } = {}) {
  const board = new Int8Array(128), king = [0, 0], stack = [];
  const killers = new Int32Array(128), hist = new Int32Array(32768);
  let side = 1, rights = 0, ep = -1, half = 0;
  let nodes = 0, deadline = Infinity, stop = false;

  function load(fen) {
    const [rows, turn, cast, epSq, hm] = fen.trim().split(/\s+/);
    board.fill(0); stack.length = 0;
    rows.split('/').forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') { f += +ch; continue; }
        const white = ch !== ch.toLowerCase(), t = CODE[ch.toLowerCase()], s = (7 - i) * 16 + f++;
        board[s] = white ? t : -t;
        if (t === K) king[white ? 0 : 1] = s;
      }
    });
    side = turn === 'b' ? -1 : 1;
    rights = (cast.includes('K') ? 1 : 0) | (cast.includes('Q') ? 2 : 0) | (cast.includes('k') ? 4 : 0) | (cast.includes('q') ? 8 : 0);
    ep = epSq && epSq !== '-' ? FILES.indexOf(epSq[0]) + (epSq[1] - 1) * 16 : -1;
    half = +hm || 0;
  }

  function attacked(sq, by) {
    let s;
    if (by === 1) { s = sq - 15; if (!(s & 0x88) && board[s] === P) return true; s = sq - 17; if (!(s & 0x88) && board[s] === P) return true; }
    else { s = sq + 15; if (!(s & 0x88) && board[s] === -P) return true; s = sq + 17; if (!(s & 0x88) && board[s] === -P) return true; }
    const n = by * N, k = by * K, b = by * B, r = by * R, q = by * Q;
    for (let i = 0; i < 8; i++) { s = sq + KNIGHT[i]; if (!(s & 0x88) && board[s] === n) return true; }
    for (let i = 0; i < 8; i++) { s = sq + KING[i]; if (!(s & 0x88) && board[s] === k) return true; }
    for (let i = 0; i < 4; i++) {
      const d = DIAG[i];
      for (s = sq + d; !(s & 0x88); s += d) { const p = board[s]; if (p) { if (p === b || p === q) return true; break; } }
    }
    for (let i = 0; i < 4; i++) {
      const d = LINE[i];
      for (s = sq + d; !(s & 0x88); s += d) { const p = board[s]; if (p) { if (p === r || p === q) return true; break; } }
    }
    return false;
  }

  /** Every move that obeys how the pieces move; make() refuses the ones that leave the king in check. */
  function gen(noisy) {
    const out = [], last = side === 1 ? 7 : 0, home = side === 1 ? 1 : 6, step = 16 * side;
    for (let from = 0; from < 120; from++) {
      if (from & 0x88) { from += 7; continue; }
      const p = board[from];
      if (p * side <= 0) continue;
      const t = p * side;
      if (t === P) {
        const fwd = from + step;
        if (!board[fwd]) {
          if ((fwd >> 4) === last) { out.push(mv(from, fwd, Q, 0)); if (!noisy) out.push(mv(from, fwd, R, 0), mv(from, fwd, B, 0), mv(from, fwd, N, 0)); }
          else if (!noisy) { out.push(mv(from, fwd, 0, 0)); if ((from >> 4) === home && !board[fwd + step]) out.push(mv(from, fwd + step, 0, DP)); }
        }
        const caps = side === 1 ? CAP_W : CAP_B;
        for (let i = 0; i < 2; i++) {
          const to = from + caps[i];
          if (to & 0x88) continue;
          if (board[to] * side < 0) {
            if ((to >> 4) === last) { out.push(mv(from, to, Q, 0)); if (!noisy) out.push(mv(from, to, R, 0), mv(from, to, B, 0), mv(from, to, N, 0)); }
            else out.push(mv(from, to, 0, 0));
          } else if (to === ep) out.push(mv(from, to, 0, EP));
        }
      } else if (t === N || t === K) {
        const steps = t === N ? KNIGHT : KING;
        for (let i = 0; i < 8; i++) {
          const to = from + steps[i];
          if (to & 0x88) continue;
          const c = board[to];
          if (c * side > 0) continue;
          if (c || !noisy) out.push(mv(from, to, 0, 0));
        }
        if (t === K && !noisy && from === (side === 1 ? 4 : 116)) {
          const ks = side === 1 ? 1 : 4, qs = side === 1 ? 2 : 8, rook = side * R, foe = -side;
          if ((rights & ks) && !board[from + 1] && !board[from + 2] && board[from + 3] === rook && !attacked(from, foe) && !attacked(from + 1, foe)) out.push(mv(from, from + 2, 0, CK));
          if ((rights & qs) && !board[from - 1] && !board[from - 2] && !board[from - 3] && board[from - 4] === rook && !attacked(from, foe) && !attacked(from - 1, foe)) out.push(mv(from, from - 2, 0, CQ));
        }
      } else {
        const dirs = t === B ? DIAG : t === R ? LINE : KING;
        for (let i = 0; i < dirs.length; i++) {
          const d = dirs[i];
          for (let to = from + d; !(to & 0x88); to += d) {
            const c = board[to];
            if (c) { if (c * side < 0) out.push(mv(from, to, 0, 0)); break; }
            if (!noisy) out.push(mv(from, to, 0, 0));
          }
        }
      }
    }
    return out;
  }

  function make(m) {
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flag = m >> 17, p = board[from];
    let cap = board[to];
    board[from] = 0; board[to] = promo ? side * promo : p;
    if (flag === EP) { const cs = to - 16 * side; cap = board[cs]; board[cs] = 0; }
    else if (flag === CK) { board[to - 1] = board[to + 1]; board[to + 1] = 0; }
    else if (flag === CQ) { board[to + 1] = board[to - 2]; board[to - 2] = 0; }
    stack.push(m, cap, rights, ep, half);
    if (p === side * K) king[side === 1 ? 0 : 1] = to;
    ep = flag === DP ? (from + to) >> 1 : -1;
    rights &= KEEP[from] & KEEP[to];
    half = p === side * P || cap ? 0 : half + 1;
    side = -side;
    if (attacked(king[side === 1 ? 1 : 0], side)) { unmake(); return false; }
    return true;
  }

  function unmake() {
    half = stack.pop(); ep = stack.pop(); rights = stack.pop();
    const cap = stack.pop(), m = stack.pop();
    side = -side;
    const from = m & 127, to = (m >> 7) & 127, flag = m >> 17, p = (m >> 14) & 7 ? side * P : board[to];
    board[from] = p; board[to] = 0;
    if (flag === EP) board[to - 16 * side] = cap;
    else {
      board[to] = cap;
      if (flag === CK) { board[to + 1] = board[to - 1]; board[to - 1] = 0; }
      else if (flag === CQ) { board[to - 2] = board[to + 1]; board[to + 1] = 0; }
    }
    if (p === side * K) king[side === 1 ? 0 : 1] = from;
  }

  function perft(depth) {
    if (depth === 0) return 1;
    let n = 0;
    for (const m of gen(false)) if (make(m)) { n += perft(depth - 1); unmake(); }
    return n;
  }

  /** Material and placement, in hundredths of a pawn, for the side to move. */
  function evaluate() {
    let score = 0, heavy = 0, wb = 0, bb = 0, wk = 0, bk = 0;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = board[s];
      if (!p) continue;
      const f = s & 7, r = s >> 4;
      if (p > 0) {
        if (p === K) { wk = (7 - r) * 8 + f; continue; }
        score += VALUE[p] + PST[p][(7 - r) * 8 + f];
        if (p > P) heavy += VALUE[p];
        if (p === B) wb++;
      } else {
        const t = -p;
        if (t === K) { bk = r * 8 + f; continue; }
        score -= VALUE[t] + PST[t][r * 8 + f];
        if (t > P) heavy += VALUE[t];
        if (t === B) bb++;
      }
    }
    const kt = heavy <= 2600 ? KING_END : KING_MID;
    score += kt[wk] - kt[bk] + (wb > 1 ? 30 : 0) - (bb > 1 ? 30 : 0);
    return side === 1 ? score : -score;
  }

  /** Best guesses first: captures by what they win, then moves that refuted a sibling, then moves that have worked before. */
  function order(moves, ply) {
    const n = moves.length, keys = new Int32Array(n), k1 = killers[ply * 2], k2 = killers[ply * 2 + 1], h = side === 1 ? 0 : 16384;
    for (let i = 0; i < n; i++) {
      const m = moves[i], from = m & 127, to = (m >> 7) & 127, c = board[to];
      keys[i] = c ? 100000 + 16 * Math.abs(c) - Math.abs(board[from]) : (m >> 17) === EP ? 100015 : (m >> 14) & 7 ? 90000 : m === k1 ? 80000 : m === k2 ? 79999 : hist[h + (from << 7) + to];
    }
    for (let i = 1; i < n; i++) {
      const m = moves[i], k = keys[i];
      let j = i - 1;
      while (j >= 0 && keys[j] < k) { moves[j + 1] = moves[j]; keys[j + 1] = keys[j]; j--; }
      moves[j + 1] = m; keys[j + 1] = k;
    }
    return moves;
  }

  const tick = () => { if ((++nodes & 2047) === 0 && now() > deadline) stop = true; return stop; };

  function quiesce(alpha, beta, ply) {
    if (tick()) return 0;
    const stand = evaluate();
    if (stand >= beta || ply > 60) return stand;
    if (stand > alpha) alpha = stand;
    const moves = order(gen(true), 0);
    for (let i = 0; i < moves.length; i++) {
      if (!make(moves[i])) continue;
      const score = -quiesce(-beta, -alpha, ply + 1);
      unmake();
      if (stop) return 0;
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function search(depth, alpha, beta, ply) {
    if (tick()) return 0;
    const check = attacked(king[side === 1 ? 0 : 1], -side);
    if (check && ply < 24) depth++;                          // never stop looking in the middle of a check
    if (depth <= 0) return quiesce(alpha, beta, ply);
    const moves = order(gen(false), ply < 60 ? ply : 0);
    let best = -INF, legal = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (!make(m)) continue;
      legal++;
      const score = -search(depth - 1, -beta, -alpha, ply + 1);
      unmake();
      if (stop) return 0;
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (!board[(m >> 7) & 127] && ply < 60) {
              if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
              const h = (side === 1 ? 0 : 16384) + ((m & 127) << 7) + ((m >> 7) & 127);
              if (hist[h] < 60000) hist[h] += depth * depth;
            }
            break;
          }
        }
      }
    }
    if (!legal) return check ? ply - MATE : 0;
    return half >= 100 ? 0 : best;
  }

  return {
    load, perft, evaluate,
    /** The legal moves: [{ m, from, to, promotion }]; `m` is what score() takes. */
    legal() {
      const out = [];
      for (const m of gen(false)) {
        if (!make(m)) continue;
        unmake();
        const promo = (m >> 14) & 7;
        out.push({ m, from: name(m & 127), to: name((m >> 7) & 127), promotion: promo ? LETTER[promo] : undefined });
      }
      return out;
    },
    /** Start a think that must stop by `until` (on the clock given as `now`). */
    begin(until = Infinity) { nodes = 0; stop = false; deadline = until; killers.fill(0); hist.fill(0); },
    /** How good a legal move is for the side making it, looking `depth` plies ahead in all. Meaningless once `stopped`. */
    score(m, depth, alpha = -INF, beta = INF) {
      make(m);
      const s = -search(depth - 1, -beta, -alpha, 1);
      unmake();
      return s;
    },
    get stopped() { return stop; },
    get nodes() { return nodes; },
  };
}
