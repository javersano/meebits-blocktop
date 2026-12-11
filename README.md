# Meebits Games

Two games with Meebits, in the browser, behind one front page:

- **Blocktop** (this folder): 3 on 3, full court street ball. "Blocktop" is a working title.
- **Chess** ([`chess/`](chess/README.md)): Suits vs Skulls, 32 real Meebits, a fight for every species.

`node tools/build-site.mjs` puts the whole site in `_site/`: the front page (`site/index.html`), `blocktop/`
and `chess/`. `node tools/site-check.mjs` opens all three in headless Chrome. `npm test` runs both games' tests.

Both are built on [MeebCo's meebits-kit](https://github.com/MeebCo/meebits-kit): the same CDN models, the same
skeleton, and Bailey's motions for every run, idle and celebration. The moves of each game are made in
code on that rig.

The rest of this page is about Blocktop.

## Run it

```bash
npm install
node build.mjs          # dist/, loading any Meebit from the MeebCo CDN by token number
node tools/serve.mjs    # http://127.0.0.1:8080
```

The motions are already packed in `public/assets/motions.json`. `npm run pack` repacks them from a
checkout of meebits-kit beside this repo.

`node build.mjs --no-cdn` builds a page that never leaves its own origin and plays only the models in
`public/models`. Fill that folder with `node tools/fetch-models.mjs 9382 8506 2785` or `--random 30`.

A Meebit's model is light on triangles but ships about 25 texture maps at up to 1024 px, roughly
100 MB on the graphics card. The loader cuts them to what the screen can show before upload
(`detailFor` in `src/render/avatar.js`): six players take about 25 MB on a phone, 170 MB on a big screen.

Other build switches: `--no-rooms` leaves out online rooms (for hosts that block connections between
players), `--squad 9382,8506,2785` sets the three a new visitor starts with (otherwise three at random).

`npm test` runs the simulation, bot, pose, rig, netcode and room tests. Three browser checks drive the
build in headless Chrome and fail on console errors; `npm run check` runs them all against a `--no-cdn`
build, which needs models in `public/models`:

```bash
node tools/shoot.mjs --query "demo=1&speed=3" --min-models 6 --min-crowd 6 --max-tex-mb 60   # one page, with screenshots
node tools/ui-check.mjs                # models that fail to load, the squad picker, a tab that was away
node tools/room-check.mjs --secs 30    # one page hosts, another joins through a broker on this machine
```

Useful page parameters: `?demo=1` bots only, `?play=1` straight into a game, `?speed=4` fast-forward,
`?seed=7` a repeatable game, `?squad=9382,8506,2785` your three, `?room=ABCD` join a room,
`?crowd=0` no Meebits at the fence, `?lab=0` to `?lab=3` every move frozen mid-action.

## Playing with friends

One player starts a room and shares its four-character code or link; up to six play and the CPU fills
the rest. The host's device runs the game. Every other device runs the same simulation a few ticks
ahead of the host on its own inputs, stamped with the tick they were played on, and rewinds to the
host's state twenty times a second. So your own Meebit answers at once, and the host plays each input
on the tick you played it. If a player drops, a bot takes his Meebits until he is back.

Devices connect to each other directly over WebRTC. A broker only introduces them: PeerJS's public
one by default, or your own (`window.BLOCKTOP.broker = { host, port, path, secure }`). The game stops
while the host's tab is in the background, and ends if the host leaves: there is no host migration.
A snapshot is the whole game state, about 45 KB a second to each guest.

## How it is put together

| Folder | What it is |
|---|---|
| `src/sim` | The game: a deterministic 60 Hz simulation in plain JS. Humans and bots feed it the same input frames. |
| `src/anim` | Poses in the kit's terms (each bone's turn from the T-pose). Bailey's clips, two-bone IK, the move library. |
| `src/render` | Three.js: Meebit avatars with a block stand-in while a model loads, Meebits in the crowd, the court, camera, HUD. |
| `src/net` | Rooms: the wire format, host and guest sessions, the lobby, and transports (in memory for tests, PeerJS for the site). |
| `src/input`, `src/audio` | Touch, keyboard and gamepad; synthesized sound and beat. |
| `docs` | Every decision made along the way (`DECISIONS.md`), the design and the build plan. |

## Rights

The code here is new. The motions in `public/assets/motions.json` are Bailey's, made for MeebCo and
MIT-licensed in meebits-kit; that licence is in `licenses/`. Meebit
models are not part of this repo: they are fetched from the MeebCo CDN and stay under the
[Meebits NFT License Terms](https://meebits.com/legal/license). This is not an NBA product.
