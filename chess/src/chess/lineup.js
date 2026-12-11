// Who plays what. Every piece is a real Meebit wearing its side's outfit, found on the Meebits
// archive (meebitsarchive.larvalabs.com): the Suits wear the "Suit" shirt, the Skulls the "Skull Tee".
// Species by rarity: the five Dissected are the kings, the eighteen Visitors the queens.
// To recast a piece, change its token number here; nothing else needs to know.
export const SIDES = {
  w: { name: 'Suits', outfit: 'Suit' },
  b: { name: 'Skulls', outfit: 'Skull Tee' },
};
export const SPECIES = { k: 'Dissected', q: 'Visitor', b: 'Skeleton', n: 'Robot', r: 'Elephant', p: 'Human' };
export const PIECE = { k: 'King', q: 'Queen', b: 'Bishop', n: 'Knight', r: 'Rook', p: 'Pawn' };

// Left to right as each side's own player sees its back rank; a second queen waits for a promotion.
export const LINEUP = {
  w: { k: [19421], q: [15481, 19729], b: [4091, 6337], n: [9452, 19501], r: [7, 179], p: [20, 39, 64, 117, 124, 138, 161, 165] },
  b: { k: [8369], q: [4683, 1990], b: [8841, 9700], n: [4570, 14792], r: [409, 4322], p: [23, 83, 84, 96, 102, 110, 169, 176] },
};
const BACK = [['r', 0], ['n', 0], ['b', 0], ['q', 0], ['k', 0], ['b', 1], ['n', 1], ['r', 1]];
const FILES = 'abcdefgh';

/** The 32 pieces at the start: [{ id, color, type, square, token }]. */
export function startingCast() {
  const cast = [];
  for (const color of ['w', 'b']) {
    const back = color === 'w' ? 1 : 8, front = color === 'w' ? 2 : 7, L = LINEUP[color];
    BACK.forEach(([type, i], f) => cast.push({ id: `${color}${type}${FILES[f]}`, color, type, square: FILES[f] + back, token: L[type][i] }));
    L.p.forEach((token, f) => cast.push({ id: `${color}p${FILES[f]}`, color, type: 'p', square: FILES[f] + front, token }));
  }
  return cast;
}

/** The Meebit for a side's nth promotion (from 0) to a kind of piece: spares first, then the regulars again. */
export function promoToken(color, type, n) {
  const list = LINEUP[color][type], spares = type === 'q' ? list.slice(1) : [];
  return n < spares.length ? spares[n] : list[(n - spares.length) % list.length];
}

/** Every Meebit the game may show. */
export function allTokens() {
  return [...new Set(['w', 'b'].flatMap((c) => Object.values(LINEUP[c]).flat()))];
}
