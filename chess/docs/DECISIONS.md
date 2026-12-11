# Calls made while building Meebits Chess

The brief: Meebits 3D chess with animated moves when a piece is taken, the species as the pieces from rook
to king, and suits against skulls (or jerseys) to tell the sides apart. Everything below was decided
while building, without stopping to ask. Each line says what it costs if it was the wrong call.
The game was built by Claude; the final review was a self-review, not a separate reviewer's.

## Approaches considered

- **Dress the sides by recolouring shirts in the game** (any Meebit, any piece). Rejected: it invents
  Meebits that do not exist. **Use only real Meebits that own the outfit** was chosen.
- **A full engine (Stockfish in WebAssembly)** against **a small engine written for this game**. The small
  one was chosen: 250 lines, no download, runs anywhere including inside a Claude preview, and the seat is
  swappable. Cost: its top level is a club player, not a master.
- **Slide the pieces and puff the loser away** against **a fight for each species**. The fights were the brief.

## The cast

1. Species by rarity: Dissected kings (5 exist), Visitor queens (18), Elephant rooks, Skeleton bishops,
   Robot knights, Human pawns. Elephants are the rooks for their weight, not their rarity. Pigs sit out:
   six species, five kinds of piece. If wrong: one line each in `src/chess/lineup.js` and the fight table.
2. "Suits" means the Suit shirt, not the Suit Jacket: all 493 Suit Jackets are on Humans, none on any
   other species (searched on the Meebits archive). If wrong: the Suits' back rank must change outfit.
3. Tokens: the lowest-numbered match for each piece, swapped where another looked cleaner (full suit and
   suit trousers; skull not hidden under a jacket). If wrong: holders may prefer other tokens; it is a list.
4. Which Meebits a public game may show is MeebCo's call. The game is a private preview until then.
5. Both outfits are black, so they do not tell the sides apart from across the board. Each piece stands on
   a disc in its side's colours (ivory and gold, black and red) and the back-rank pieces carry a badge.
   Pawns carry none: no badge means a pawn. If wrong: BADGES can be switched off, or pawns given one.
6. The Dissected models have an opaque grey shell around the anatomy. It is drawn as faint glass so the
   anatomy shows. If wrong: the kings should be plain grey blocks, and one function in `actor.js` goes.

## Play

7. Fights take 1.5 to 3 seconds and the camera comes down beside them. FIGHTS: QUICK keeps the walk and
   the burst without the camera; OFF moves pieces at once. If wrong: full fights slow a serious game.
8. A taken piece bursts into cubes of its own colours and then stands beside the board (behind it on a
   tall window), half size. If wrong: clutter at the edges.
9. Touch: marks for where a piece may go are drawn over the pieces, and a touch that lands on both a mark
   and a body goes to whichever was nearer its middle; where bodies overlap, the nearer to the camera wins.
   If wrong: the odd mis-touch in a crowd. UNDO takes any move back (against the computer, its reply too).
10. A draw by repetition, fifty moves or bare kings ends the game at once, without a claim.
11. A promoted pawn becomes a different Meebit: each side has a second Visitor waiting. Later promotions
    reuse the regulars' models. A captured queen is not brought back for it.
12. The computer: ROOKIE looks 2 plies and plays a lesser move one time in five; CLUB 3 plies; SHARK up to
    6 plies in 1.6 seconds. No opening book, no clocks, no resigning. If wrong: levels are one table in `cpu.js`.
13. Two players share one screen. Playing over the internet is not in this version; Blocktop's room code
    could carry it (a chess move is tiny). If wrong: that is the next thing to build.

## Under the hood

14. Squares are 1.4 m and a king 2.3 m tall, near a real set's proportions; the camera starts 52 degrees up.
    Pieces still hide part of the square behind them, as in any 3D set. TOP gives a flat view.
15. On a phone: 128-pixel textures, no shadows. On a big screen: 256 and shadows. Measured at the start
    position on a big screen: 565 draw calls, 379,000 triangles a frame. If wrong: slow on old phones.
16. Model files are fetched from MeebCo's CDN one piece at a time, kings first; block stand-ins play until
    each arrives. All 32 are about 15 MB.
17. The two typefaces are bundled (Open Font License) so the game looks the same inside a preview.
18. Building started without a design review, and the stage was shaped by looking at it in a browser; its
    unit tests (camera fit, timeline, squares) were written afterwards and each shown to fail when the code
    is broken. The rules, engine and line-up were written test first.

## Checked

- `npm test`: 31 tests. The engine reproduces the published perft counts for five positions and agrees
  with chess.js on every legal move through 30 random games.
- A real fault found by playing the levels against each other: SHARK lost to ROOKIE, because moves that
  the search had only bounded were treated as ties. Fixed with a test that fails without the fix.
- `npm run check`, in headless Chrome at 960x540 and at 390x844 with touch: castling both ways, en passant,
  promotion and its undo, fool's mate and its undo, and a finger picking up, putting down, moving and taking.
- Looked at by eye in headless Chrome: every species' fight, the menu, the cast sheet, the promotion
  choice, checkmate, a tall phone and a phone on its side.

## Not checked

- A real phone or a real graphics card: frame rate is unmeasured. Sound was never heard.
- The build that fetches from MeebCo's CDN (the same loader does so in Blocktop).
- The 3D picture inside Claude's own preview viewer.
