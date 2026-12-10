# Meebits Blocktop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 3D, 3v3 full-court street-ball game in the browser with Meebits as the players, playable solo against bots and online with friends from a link.

**Architecture:** A deterministic 60 Hz simulation in plain JS is the single source of truth; bots and humans both feed it the same input frames. A pose layer works in the kit's own terms (per-bone world turn from the T-pose), so Bailey's clips and hand-made basketball moves blend freely and apply to any rig with the mannequin bone names. Three.js renders; a host-authoritative session layer sends inputs up and snapshots down over a swappable transport.

**Tech Stack:** JavaScript ES modules, Three.js r187, esbuild, PeerJS (WebRTC), node:test, Playwright with system Chrome for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-10-meebits-blocktop-design.md`

## Global Constraints

- Models load from `https://cdn.meebco.com/meebco-site/glb/<token, five digits>.glb`; tokens run 1 to 20000.
- Character space is glTF's: +Y up, +Z forward, +X the Meebit's left. Kit data converts as quaternion `[w,x,y,z]` to `(x, z, -y, w)` and vector `(x,y,z)` to `(x, z, -y)`.
- Body type by shoulder-to-wrist length: male 0.37, female 0.336, visitor 0.652 m; nearest wins.
- `src/sim` imports nothing from the DOM or Three.js and takes all randomness from the game's seeded RNG.
- Court 26 x 14 m, fence 1.6 m outside the lines, rim 3.05 m, 2 and 3 points, first to 21, 20 s shot clock.
- No NBA marks or team names. The meter is "Heat Check".
- Every page works with no network beyond its own files: a model that cannot load leaves the stand-in in place.
- Phones play in landscape; a portrait viewport renders rotated a quarter turn.

## Review Focus

- A model fetch that fails, stalls or returns a non-GLB: the game keeps running on stand-ins and says so once.
- A token outside 1 to 20000, or not a number, typed into the picker: refused with a plain message, no fetch.
- A tab that goes to the background mid-game: on return the sim does not fast-forward; it resumes at most 0.25 s ahead.
- A client that stops sending inputs or disconnects: the host hands its Meebit to a bot within 2 s and the game goes on.
- A snapshot that arrives late, twice or out of order: clients ignore stale ticks and never replay an event twice.

---

## File Map

| File | Responsibility |
|---|---|
| `tools/pack-motions.mjs` | Kit motion JSON to `public/assets/motions.bin` + `motions.json` (axes converted, int16) |
| `tools/fetch-models.mjs` | Download GLBs by token into `public/models/` when the CDN is reachable |
| `tools/serve.mjs`, `tools/shoot.mjs` | Static server; Playwright smoke run and screenshots |
| `build.mjs` | esbuild bundle to `dist/`, copy `public/` |
| `src/sim/constants.js`, `rng.js` | Tuning numbers; seeded RNG on game state |
| `src/sim/sim.js` | `createGame`, `step`, players' movement and action states, rules, events |
| `src/sim/ball.js` | Ball flight, shot arcs, rim, backboard, floor and fence collisions |
| `src/sim/bots.js` | `botInput(game, playerId)` returns an input frame |
| `src/anim/skeleton.js` | Bone list, rig measurements, FK in turn-from-T-pose space |
| `src/anim/motions.js` | Load packed clips, sample a clip at a time |
| `src/anim/poses.js` | Aim and two-bone IK helpers, the basketball move library |
| `src/anim/animator.js` | Player view to final pose and held-ball position |
| `src/render/avatar.js` | GLB Meebit and block stand-in; applies a pose to Three.js bones |
| `src/render/court.js`, `scene.js`, `hud.js` | Court and city; renderer, lights, camera, ball, effects; DOM HUD |
| `src/input/controls.js` | Touch, keyboard, gamepad to input frames |
| `src/net/protocol.js`, `session.js`, `transports.js` | Wire format; host and client sessions; loopback and PeerJS |
| `src/audio/audio.js` | Synthesized effects and beat |
| `src/main.js`, `public/index.html` | Menus, lobby, game loop |

## Tasks

### Task 1: Motions and skeleton

**Files:** `tools/pack-motions.mjs`, `src/anim/skeleton.js`, `src/anim/motions.js`, `tests/anim.test.js`

**Interfaces (produces):**
- `BONES: string[25]`, `PARENT: Int8Array(25)`, `makeRig(restPos: Record<string,[x,y,z]>) -> {rest: Float32Array(75), armLen, bodyType}`
- `bodyTypeFromArm(len) -> 'male'|'female'|'visitor'`
- `newPose() -> {q: Float32Array(100), off: Float32Array(3)}`; `fk(rig, pose, out: Float32Array(75))`
- `loadMotions(buf: ArrayBuffer, index) -> lib`; `sampleClip(lib, name, bodyType, t, pose)`; `clipInfo(lib, name, bodyType) -> {duration, speed, loop}`

- [ ] Tests: `bodyTypeFromArm(0.37)==='male'`, `(0.34)==='female'`, `(0.6)==='visitor'`; identity pose FK returns rest positions; turning `upperarm_l` 90° about Z moves `hand_l` to straight below the shoulder at arm's length; packed `run1` male has duration 0.6 s and speed 3.52; every sampled quaternion has unit length within 1e-3; `sampleClip` at `t` and `t + duration` agree for looping clips.
- [ ] Implement, run `npm run pack && npm test`, commit.

### Task 2: Simulation

**Files:** `src/sim/constants.js`, `rng.js`, `ball.js`, `sim.js`, `tests/sim.test.js`

**Interfaces (produces):**
- `createGame({seed, tokens: number[6], controllers: {team, mode: 'team'|'lock', player?}[]}) -> game`
- `step(game, inputs: Input[])` with `Input = {mx, mz, shoot, pass, trick, hold?: seconds}`; `Input` index is the controller id
- `game = {tick, rng, phase, scores, shotClock, heat, heated, poss, players[6], ball, controllers, events[]}`; events carry `seq`
- `controlled(game, controllerId) -> playerId`; `rimOf(team) -> {x, z}`; `shotChance(game, shooter, quality) -> number`

- [ ] Tests: same seed and inputs give identical state after 3000 ticks; a player holding the stick reaches top speed and stops at the fence; a forced make from the three-point side scores 3, from inside scores 2, and the ball then goes to the conceding team; a forced miss leaves the ball loose and it comes to rest inside the cage; a perfectly timed open shot from 4 m has chance above 0.7 and a smothered one below 0.4; a pass to an open teammate arrives and changes the holder; the shot clock at zero turns the ball over; a full Heat meter makes the next shot good for double and empties the meter; first to 21 ends the game; a team-mode controller follows the ball handler.
- [ ] Implement, `npm test`, commit.

### Task 3: Bots

**Files:** `src/sim/bots.js`, `tests/bots.test.js`

**Interfaces:** consumes Task 2. Produces `botInput(game, playerId, skill = 0.6) -> Input`.

- [ ] Tests: six bots playing each other for 5 simulated minutes score at least 8 baskets between them, never leave the cage, and never produce NaN; with the ball and an open lane a bot reaches the rim area within 6 s; a bot guarding a handler stays between him and the hoop (within 3 m after 3 s).
- [ ] Implement, `npm test`, commit.

### Task 4: Avatar, court, scene, HUD, controls

**Files:** `src/render/*.js`, `src/input/controls.js`, `src/main.js`, `public/index.html`, `build.mjs`, `tools/serve.mjs`, `tools/shoot.mjs`

**Interfaces:** `createAvatar({token, team}) -> {root, rig, applyPose(pose), loadModel(url) -> Promise<boolean>}`; `createScene(canvas) -> {add(avatar), render(view, dt), resize()}`; `createControls(el) -> {read() -> Input}`.

- [ ] Browser check with `tools/shoot.mjs` at 844x390 and 1280x720: no console errors, a frame renders, six avatars stand on the court, a bot game runs for 20 s and the score HUD changes.
- [ ] A stand-in whose bones have non-identity rest rotations plays `run1` identically to one with identity rests (same FK positions within 1 mm): this is the proof the rig code will hold on real models.
- [ ] Implement, look at the screenshots, commit.

### Task 5: Basketball moves and sound

**Files:** `src/anim/poses.js`, `src/anim/animator.js`, `src/audio/audio.js`, `tests/anim.test.js`

**Interfaces:** `new Animator(rig, lib).update(view, dt) -> {pose, ball: [x,y,z] | null}` where `view` is one player's snapshot.

- [ ] Tests: `ik2` puts the hand on any reachable target within 1 mm and fully extends toward an unreachable one; for every action state and time the pose has unit quaternions and no NaN; while dribbling, the hand is within 2 cm of the ball at the top of the bounce.
- [ ] Implement, check each move in screenshots, commit.

### Task 6: Online rooms

**Files:** `src/net/*.js`, `tests/net.test.js`, lobby in `src/main.js`

**Interfaces:** `createHost(transport, cfg)`, `createClient(transport)` both give `{setInput(Input), update(dt), view(), events()}`; `Transport = {send(peerId, bytes), broadcast(bytes), onMessage(fn), onPeer(fn), id}`.

- [ ] Tests over a loopback transport with 80 ms delay and 5% loss: client view stays within 1.0 m of host state for players and ball; events are delivered once each; a silent client is replaced by a bot within 2 s; encode then decode of a snapshot round-trips.
- [ ] Browser check: two Chrome pages, one hosts and one joins through a local PeerJS server, both show the same score after 30 s.
- [ ] Implement, commit.

### Task 7: Verify and ship

- [ ] `npm test` green; smoke run at phone and laptop sizes; fetch real models if the CDN is reachable and check body types, scale and facing by eye; write `README.md`; publish the preview build.

### Task 8: Meebits in the crowd

Asked for by Justin while Task 6 was under way: "It would be cool to see meebits in the crowd too."
A Meebit's model is light on triangles (about 5,000) but carries about 25 texture maps, most 1024 px:
roughly 100 MB on the graphics card each. Six players are already about 600 MB, so the crowd starts
with a texture diet.

**Files:** `src/render/avatar.js`, `src/render/crowd.js` (new), `src/render/scene.js`, `src/main.js`, `tests/render.test.js`, `tools/shoot.mjs`

**Interfaces:**
- `detailFor({ low, role })` gives `{ base, mr, normal }`: the largest side in pixels for each kind of map, 0 to leave it out. role is `'player'` or `'crowd'`.
- `trimMaterials(json, detail)` removes from a glTF's JSON the maps a detail level leaves out, before anything is decoded.
- `createAvatar({ token, team, detail })`; `av.loadModel(urls)` shrinks the maps it keeps to the detail's sizes.
- `crowdSpots(n)` gives n places `{ x, z, face }` outside the cage; `crowdTokens(n, { pool, cdn, avoid, rnd })` gives up to n distinct tokens.
- `createCrowd(scene, lib, { models, low })` gives `{ fill(tokens), hide(tokens), update(dt, time, hype, ball, camera), size, loaded }`.

- [ ] Tests: detail levels by device and role; trimmed materials keep base colour and lose only what the level leaves out, with metal kept sane; crowd spots are outside the lines, off the open near side, at least 0.95 m apart and face the court; crowd tokens are distinct, avoid the players, and come from the packed models when the CDN is out of reach.
- [ ] Browser check: six players under 60 MB of textures on a phone-sized page (about 600 MB before); crowd Meebits load after the players and stand behind the far fence and both baskets; look at screenshots before and after.
- [ ] Crowd Meebits idle, watch the ball, and cheer and hop when the crowd's hype rises. No stand-ins: a spot stays empty until its model is in. None when the device asks to save data.
- [ ] Implement, commit, publish the preview again.
