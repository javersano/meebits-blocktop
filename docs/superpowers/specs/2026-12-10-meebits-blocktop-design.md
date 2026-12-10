# Meebits Blocktop: design

2026-12-10. "Blocktop" is a working title (block + blacktop). Rename freely.

## Intent

Justin, creative director for Meebits, wants a real 3D street-basketball game with NBA Street
vibes, starring Meebits, that he can play with his friends. It is for fun first. It may grow into
something MeebCo shows publicly.

## Goals

- Real Meebit models are the players, chosen by token number, on the kit's own rig.
- 3v3, full court, first to 21. Tricks and big plays feed a Heat Check meter.
- Friends join from a link on a phone or a laptop. Bots fill empty spots.
- It feels good alone against the CPU.

## Non-goals for v1

- Sim basketball: fouls, free throws, out of bounds, substitutions, stats, replays.
- A native or Unreal build, accounts, wallets, matchmaking with strangers, host migration.

## Anti-goals

- Players that do not read as Meebits.
- NBA marks, team names, or NBA Street's own names ("Gamebreaker").
- A toy: flat, 2D, or a minigame. Justin said so directly: "not arcade, a real 3D build".

## What the kit gives, and what it does not

- Models: `https://cdn.meebco.com/meebco-site/glb/<token, five digits>.glb`. About 375 KB, meshopt
  geometry, WebP textures, T-pose, metres, 87 bones (95 female) with UE mannequin names, eight
  skinned parts. In glTF axes a Meebit faces +Z with its left side at +X.
- Motions: 23 clips (idle, walk, run, chat, greet, present) as JSON at 30 fps. 25 bones a frame.
  Each rotation is a world-space turn from the T-pose, in Blender axes. Three body types (male,
  female, visitor), chosen by shoulder-to-wrist length (0.37, 0.336, 0.652 m). MIT.
- No basketball motions. Dribbles, shots, dunks, passes, steals and tricks have to be made.
- Rights: the MIT licence covers code and motions. Models stay under the Meebits NFT License: a
  holder may use the Meebit they own; the collection's IP is MeebCo's. Which tokens are playable
  in a public release is MeebCo's call. A game among friends, each on their own Meebit, fits the
  holder terms as written.

## Constraints

- The build sandbox could not reach cdn.meebco.com when this was written, so the rig code is
  developed against a stand-in with the same bone names and is independent of bone rest
  orientations. It must be checked on real models before anything is called finished.
- A browser can read CDN models from another origin only if the CDN sends CORS headers for it.
  Unverified. Fallback: ship copies of the roster's models next to the game.
- Claude artifact pages cannot fetch, open WebSockets or use WebRTC to other hosts. Their `room`
  channel admits only signed-in, invited viewers. So online play with friends needs a normal site;
  the artifact is the solo preview build.

## Approaches

1. **Standalone web game: Three.js, static files, WebRTC rooms. Chosen.** Opens from a link on any
   phone or laptop, has no server to run, and the same build previews as a Claude page.
2. Claude artifact with `room`. No hosting, but every friend needs a Claude account and an invite,
   and the relay is not made for a 60 Hz game.
3. Unreal, from the kit's importer. Best fidelity, but no link to play, large downloads, and it
   cannot be built or tested from this workspace.

Justin chose 3v3 full court and the real-3D, NBA Street direction. The stack is Claude's call.

## The game

- Court: 26 x 14 m caged blacktop. The fence keeps the ball live; there is no out of bounds.
  Rim 3.05 m. Team 0 attacks +X, team 1 attacks -X.
- Scoring: 2 and 3 points, first to 21. 20 s shot clock. After a basket the other team gets the
  ball under its own hoop.
- Controls: stick plus three buttons. With the ball: SHOOT (hold, release at the top), PASS,
  TRICK (tap for a move in the stick's direction, hold for turbo). On defense: JUMP, STEAL, TURBO.
  Near the rim SHOOT is a layup, or a dunk with turbo. PASS with turbo held lobs an alley-oop.
- Control: a team with one human gets team control (you are always the ball handler, or the
  defender on the ball). A team with two or three humans locks each to their own Meebit.
- Shooting: make chance from distance, release timing and how well the shot is contested.
- Tricks: crossover, spin, step-back, showboat. A defender who reaches at the wrong time gets
  his ankles broken. Variety builds a combo.
- Heat Check: a team meter filled by tricks, ankle breakers, steals, blocks, dunks, oops and
  threes. Full meter: the team's next shot cannot miss and counts double.
- Bots: man defense, help at the rim, spacing, drives, open shots, passes, rebounds, transition.

## The build

- `src/sim`: deterministic 60 Hz simulation in plain JS with a seeded RNG and no DOM. The host
  runs it; it is unit tested in Node.
- `src/anim`: pose maths in the kit's own terms (per-bone world turn from the T-pose). Bailey's
  clips drive locomotion and celebrations. Basketball moves are authored ball-first: a ball path
  for each action, hands placed on it by two-bone IK, body curves on top.
- `src/render`: Three.js. Meebit GLB avatar with a block stand-in while a model loads or if it
  cannot. Real Meebits also stand in the crowd outside the cage (added at Justin's request), and
  every model's textures are cut to the screen's needs before upload. Court built from boxes to sit with the voxel characters. AgX tone mapping and a warm
  low sun, after the kit's house look. Sideline camera that tracks the ball.
- `src/net`: host-authoritative. Clients send inputs, the host sends snapshots at 20 Hz. As built,
  each client predicts the whole game, not only its own player: it runs the same simulation a few
  ticks ahead of the host on tick-stamped inputs and rewinds to every snapshot (decided during
  Task 6; the first draft of this line said "interpolate and predict their own movement").
  Transport is swappable: loopback for tests, PeerJS (WebRTC) for the site.
- Phones play in landscape. A portrait viewport renders rotated a quarter turn.
- Sound is synthesized in WebAudio. No audio files.

## Left to the builder

Tuning numbers, camera feel, bot difficulty, the look of the HUD, which of Bailey's clips play
for which celebration.

## Claude's calls, for Justin to overrule

Working title. Web stack. 2s and 3s to 21. Caged court with no out of bounds. Team control when
you are the only human on a team. "Heat Check" as the meter's name. PeerJS's public broker for
room signalling in v1.
