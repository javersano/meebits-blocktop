# Decisions made while building Meebits Blocktop

Justin asked for an NBA Street style game with Meebits that he can play with friends. The plan left
many choices open, and some turned out wrong once real Meebits were on the court. This is every call
Claude made on his behalf, each with what it costs if it was the wrong one. Any of them can be changed.

The final review of the whole build was done by Claude itself, not by a separate reviewer.

## Calls you may want to overrule

**How it plays**

1. Tricks read the stick against the line to the rim, not the way your Meebit is facing: toward the rim
   spins, away steps back, across crosses over. Facing drifts after every move, so facing-based tricks
   kept coming out as the wrong move. If wrong: players who expect body-relative tricks get a different move.
2. A player who is standing still is solid: whoever runs into him gives way. A defending bot was
   bulldozing ball handlers down the court. Cost: none seen.
3. Heat Check fills more slowly from tricks than first tuned. Bot games showed it firing nearly four
   times a game. If wrong: it feels too rare; one number in `src/sim/constants.js`.
4. The moves follow what a Meebit's body can do. A Meebit's wrist reaches 37 cm from the shoulder, under
   a head 42 cm wide, so nothing goes overhead: jumpers leave from beside the ear, dunks and blocks are
   at full stretch. If wrong: it reads less like NBA Street's long-limbed players.
5. Every Meebit plays at the same height, about 2 m, by setting the head joint to 1.44 m. Real Meebits
   are about 1.65 m. If wrong: they look tall beside the hoop.
6. Bailey's `idle3` is the standing idle. `idle5` turned out to be a bent-over, hands-to-knees idle and is
   used for the losing team at the final whistle.

**Meebits, the crowd and the look**

7. Meebit textures are cut down before they reach the graphics card. As delivered, each model carries
   about 100 MB of textures, and six players took 587 MB. Phones now use 256 px colour maps and no
   normal maps (about 25 MB for six players); big screens keep 512 px maps and the bevels (about 170 MB).
   If wrong: a future close-up camera would show softer faces on phones. The numbers are in `detailFor`.
8. Crowd Meebits are real models only, standing outside the cage behind the far sideline and both
   baskets: 14 on big screens, 6 on phones, none when the device asks to save data. They are picked at
   random and are never the Meebits on the court. If wrong: a visit downloads 6 to 14 more models
   (about 0.5 MB each) from MeebCo's CDN.
9. The fences are drawn as a light veil instead of a hard chain-link cut-out. At distance the cut-out
   turned to a speckle that hid the crowd. If wrong: the cage reads lighter than before.
10. A new device starts with three Meebits picked at random, not 9382, 8506 and 2785. With one default,
    every friend arrived in a room as #9382. A link ending `?squad=9382,8506,2785` sets yours, and the
    preview keeps your three. If wrong: on the real link you see three strangers until you open your
    link once or type your tokens under SQUAD.
11. Which Meebits a public game may show is MeebCo's call, not Claude's. The game loads any token from
    MeebCo's CDN. The repository holds no model files.

**Playing with friends**

12. Each friend's device runs the whole game a few ticks ahead of the host and rewinds to the host's
    state twenty times a second, instead of showing other players slightly in the past. The design said
    "interpolate and predict your own movement"; mixing a predicted self with a delayed world breaks
    every pass, steal and screen where the two meet. Measured at 80 ms each way with 5% loss: your own
    Meebit within 1 cm of the host's, others 6 cm on average, no input delay. If wrong: on a bad
    connection another human's sudden cut shows as a short slide, and a snapshot is the whole game state.
13. A room is the host plus up to five friends, three a side. Seats are fixed at tip-off. A late joiner
    watches and plays the next game. Anyone holding the four-character code can join. If wrong: a seventh
    friend is turned away, and a code read out in public lets a stranger in until the host closes the room.
14. Alone on a side you run all three of your Meebits and control whoever has the ball. With a friend
    beside you, you each keep to your own Meebit.
15. Everyone gets the first of their Meebits that nobody ahead of them in the room has. If wrong: when
    two squads overlap, the earlier player can lose a wing to the later player's starter.
16. An online game never pauses for one player. The pause button opens a menu over live play. If the
    host's tab goes to the background the game stalls for everyone until he is back, and if he leaves
    the room closes. If wrong: a host taking a phone call freezes the room.
17. Guests hear sounds and see banners when the host reports them, about one round trip after their own
    screen showed the play. If wrong: on a slow link a dunk's sound lands a beat late.
18. Devices find each other through PeerJS's free public broker and then talk directly. Friends in a room
    can therefore see each other's network address, as in any peer-to-peer game. If wrong: point
    `window.BLOCKTOP.broker` at a broker of your own.

## Calls about how it was built

19. Building started without waiting for a plan review, because each round trip was taking about 45
    minutes. The design lists these calls so they can be overruled. If wrong: you would have changed the
    plan before code existed.
20. One branch in a new repository, no separate worktree: there was nothing to protect. No cost.
21. Tests were written and watched failing one module at a time, not one behaviour at a time. Cost: the
    proof that a test can fail is per module.
22. `src/anim/qmath.js` and the split of `src/sim` into core, rules, players, ball and sim were added to
    keep files focused. No cost.
23. A clip of n frames lasts (n - 1) / fps, so `run1` is 17/30 s, not the plan's 0.6 s: the kit closes
    loops on a copy of the first frame. No cost.
24. The idle test checks that the head is well above the hips, not above 1.3 m: Bailey's idles lean the
    spine forward. No cost.
25. Once you allowed cdn.meebco.com, the rig code was tested against 33 real Meebit skeletons. The CDN
    lets any website load models, which settled the design's biggest open risk.
26. The stand-in block figure uses a real male Meebit's joint positions, measured from 9382.
27. `?lab=0` to `?lab=3` freeze every move mid-action, to look at animation without playing. No cost.
28. The solo preview was published before rooms existed, because rooms cannot run inside a Claude preview
    page and you had waited a long time for something to play. No cost.
29. The host rounds its own game state to the precision it sends. Without that, a friend's replay drifted
    off the host's line in about 1 snapshot in 80. No cost seen; the solo game never does this.
30. The code's sessions keep the shape solo games already had (`advance`, `drain`, `game`, `me`) instead
    of the plan's names, so one frame loop serves solo, host and guest. No cost.
31. Netcode tests compare a friend's guess for a tick with what the host played on that tick, not
    positions at the same instant on two clocks. If wrong: the plan's literal "within 1.0 m" is unchecked;
    the bounds that are checked are tighter.
32. The two-page room check has both pages shooting and fails if nobody scores, because two pages
    agreeing on 0-0 proves nothing. Cost: the check takes about a minute.
33. Texture shrinking was regrouped by picture without a failing test first: the fault it prevents
    cannot occur with MeebCo's files, and the code needs a browser canvas. Cost: none known.
34. The squad picker and a tab that was away had no automated check in the plan. `tools/ui-check.mjs`
    now covers both; both already behaved.

## Found and fixed in the final review

- A friend whose clock was corrected by a large amount could sit at WAITING FOR THE HOST for good.
- Model downloads queued behind slow ones: a stalled CDN made six players take 45 s to fall back to stand-ins.
- When a player's model could not be loaded, the page said nothing. It now says so, once.

## Left for later

- Snapshots are sent whole, about 45 KB a second to each guest; a host with five guests uploads about
  230 KB a second. Sending only what changed would roughly halve it.
- A friend whose tab dies without saying goodbye stays listed in the lobby for up to about 30 seconds.
  In a game a bot has his Meebits within 2 seconds either way.
- The keyboard hint bar overlaps the turbo label in a desktop window under about 700 px wide.

## Not checked

- Rooms were tested between two Chrome pages on one machine, and over a simulated network with delay,
  jitter and loss. They have not been tried between real phones on real networks, or through PeerJS's
  public broker.
- The 3D view was checked in desktop Chrome at phone and laptop sizes. It has not been run on an iPhone
  or inside Claude's own preview viewer, which could not show 3D here.
