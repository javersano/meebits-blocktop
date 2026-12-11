# Meebits Chess: Suits vs Skulls

Chess in 3D in the browser, with Meebits as the pieces. Every piece is a real Meebit wearing its side's
outfit, and each species takes pieces in its own way.

| Piece | Species | How it takes |
|---|---|---|
| King | Dissected (5 exist) | one backhand, and the other piece falls apart |
| Queen | Visitor | lifts it off the board from a distance |
| Rook | Elephant | runs straight through it |
| Bishop | Skeleton | a roundhouse kick |
| Knight | Robot | jumps, and lands on top of it |
| Pawn | Human | a straight right |

Play the computer (three levels) or a friend on the same screen. Touch a piece, then a mark on the board.
Drag to turn the board, pinch or scroll to zoom, FLIP for the other side, TOP for a flat view.

## Run it

```
npm install               # once, in the folder above: the two games share their packages
cd chess
node build.mjs            # dist/: Meebit models come from the MeebCo CDN
node build.mjs --no-cdn   # ships the cast's models from public/models (see below), asks no other server
npm test                  # from the folder above: both games' tests
npm run chess:check       # from the folder above: the special moves and a finger's touches, through the real page in headless Chrome
```

Serve `dist/` with any static server. Address options: `?play=1` or `?play=two` skips the menu,
`?level=rookie|club|shark`, `?fights=full|quick|off`, `?fen=...` starts from a position, `?demo=1` plays itself.

`--no-cdn` needs the models on disk, named by token: `public/models/08369.glb`. They are not in this
repository (see Rights).

## The cast

`src/chess/lineup.js` is the only place a token number appears. Change a number there to recast a piece.
The line-up was found on the Meebits archive: the Suits own the "Suit" shirt, the Skulls the "Skull Tee".
("Suit Jacket" exists on Humans only, so it could not dress a whole side.) Two of the five Dissected
happen to own one each: #19421 a Suit, #8369 a Skull Tee. They are the kings.

## The computer opponent

`src/chess/cpu.js` is the seat: anything with `think(fen) -> Promise<{ from, to, promotion }>` can sit in
it. The one that ships is `src/chess/engine.js`, about 250 lines: a 0x88 board, alpha-beta with a
quiescence search, checked against known perft counts and against chess.js move for move. The rules of
the game itself are chess.js (`src/chess/rules.js`).

## How it is put together

- `src/chess/` the game: rules, engine, levels, line-up. No drawing; runs in Node.
- `src/stage/` the picture: board, pieces (`actor.js`), camera, the fights (`fight.js`, `moves.js`), effects.
- `src/anim/`, `src/render/` the Meebit rig, motions and model loading, shared with Meebits Blocktop.
- `src/main.js` the page: whose turn, which Meebit is on which square, touches, menus.

## Rights

- Rig conventions and the motion clips come from MeebCo's [meebits-kit](https://github.com/MeebCo/meebits-kit)
  (MIT, motions by Bailey): `licenses/meebits-kit-LICENSE.txt`.
- The Meebit models are MeebCo's, under the Meebits NFT licence terms. They are not in this repository and
  a normal build does not re-host them; it asks MeebCo's CDN. Which Meebits a public game shows is MeebCo's call.
- three.js (MIT) and chess.js (BSD-2-Clause) are bundled into `dist/game.js`.
- Bungee and Barlow Condensed ship with the build under the Open Font License (`licenses/`).
