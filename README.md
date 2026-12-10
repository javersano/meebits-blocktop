# Meebits Blocktop

3 on 3, full court street ball in the browser, with Meebits as the players. "Blocktop" is a working title.

Built on [MeebCo's meebits-kit](https://github.com/MeebCo/meebits-kit): the same CDN models, the same
skeleton, and Bailey's motions for every run, idle and celebration. The basketball moves are made in
code on that rig, the hands placed on the ball by IK.

## Run it

```bash
npm install
npm run pack            # packs the kit's motions; needs the kit checked out beside this repo (or pass its motions folder)
node build.mjs          # dist/, loading any Meebit from the MeebCo CDN by token number
node tools/serve.mjs    # http://127.0.0.1:8080
```

`node build.mjs --no-cdn` builds a page that never leaves its own origin and plays only the models in
`public/models`. Fill that folder with `node tools/fetch-models.mjs 9382 8506 2785` or `--random 30`.

`npm test` runs the simulation, bot, pose and rig tests. `node tools/shoot.mjs --query "demo=1&speed=3"`
opens the build in headless Chrome, fails on console errors, and saves screenshots.

Useful page parameters: `?demo=1` bots only, `?play=1` straight into a game, `?speed=4` fast-forward,
`?seed=7` a repeatable game, `?lab=0` to `?lab=3` every move frozen mid-action.

## How it is put together

| Folder | What it is |
|---|---|
| `src/sim` | The game: a deterministic 60 Hz simulation in plain JS. Humans and bots feed it the same input frames. |
| `src/anim` | Poses in the kit's terms (each bone's turn from the T-pose). Bailey's clips, two-bone IK, the move library. |
| `src/render` | Three.js: Meebit avatars with a block stand-in while a model loads, the court, camera, HUD. |
| `src/input`, `src/audio` | Touch, keyboard and gamepad; synthesized sound and beat. |
| `docs/superpowers` | The design and the build plan. |

## Rights

The code here is new. The motions are Bailey's, made for MeebCo, MIT-licensed in meebits-kit. Meebit
models are not part of this repo: they are fetched from the MeebCo CDN and stay under the
[Meebits NFT License Terms](https://meebits.com/legal/license). This is not an NBA product.
