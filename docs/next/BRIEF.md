# The Vibe Metaverse: the overnight build

You are the director of a studio of agents. By morning there should be a finished, playable game on this branch and a
video that makes people want to open it. This file is the brief. `docs/next/storyboards/index.html` is the vision:
look at every picture and play the block puzzle before planning. `CLAUDE.md` and `docs/ARCHITECTURE.md` are the rules
of the codebase.

## 1. The game in one breath

The metaverse has just been switched on and most of it hasn't loaded. You drop into the one green corner that works,
light one streetlight, and the ground around it loads in. Then you keep building outward, piece by piece and street by
street, alone and with other people, until there's a neon skyline where there was only wireframe.

A player should feel, in this order:

1. **First minute:** "I made that." One streetlight, a real change in the world, their name on the post.
2. **First ten minutes:** "One more." A wall, a roof, a wired-up generator, a powered neighbor, a strange part.
3. **First hour:** "What is that thing on the horizon?" Story, secrets, a second region.
4. **Then:** "You have to see this." They invite someone because it's great, never because they're stuck.

## 2. Already decided. Build on these; don't reopen them

- **Metaverse Explorer is the default character, and the T-pose is the signature move.** Arms out, you're a signal
  mast: what you built loads in. Touch fingertips with another player and signals join. Rings of people do huge things.
- **The first task is one streetlight,** alone, in under a minute, no tutorial wall.
- **Building is free-form, and it's the heart of the game.** See section 4. Power comes from components you place inside
  your own creation and wire up. A room is never one big prefab block.
- **You're never stuck on a lot.** Home is your base, and you also build and grow the world beyond it.
- **Your crew can edit what you build, strangers can only add, nobody can erase.** The owner can hide an addition.
- **Solo is a whole game.** Building, the power puzzle, runs into the unloaded zone, the look, the home and the whole story work
  alone. Big shared tasks add up over time: when you leave, a hologram of you holds your place.
- **Everyone gets a boost when more people are in** (10: +10%, 100: +25%, 1,000: +50%), plus 10% for you and someone
  you invited. Always a bonus, never a penalty. Bots and idle tabs don't count.
- **You, your home and the city are all the payoff,** and each makes the others stronger.
- **Look:** digital, cyberpunk, futuristic. The Green stays warm and calm. Not fantasy: no cottages, cloaks or magic.
- **No lanterns** in the story, tutorial, main loop or video. The owner rejected that idea. Restyle the existing sky
  lanterns as small signal drones or beacons, and keep any wishes players have already saved.
- **No login and no loading screen to play. A real account once you have a home worth keeping.** Until then the browser
  token is enough. After the first real build, offer once, and leave it in the menu: "Keep this home." The account lets
  a player come back from any device to the same home, look, friends and progress, and keep customizing. Build it
  without an outside service: username and password (salted scrypt from Node's `crypto`), a one-time recovery code
  they're told to save, rate limits, sessions they can end. No email needed. Claiming an account upgrades the guest in
  place and loses nothing. Never log or commit secrets. Test signing in from a second, clean browser.
- The invite is offered once, when a player is one step from something big. It never nags.

## 3. Quiet, mature and full of discovery

The owner's verdict on today's version: overwhelming, too many buttons and flying things, and it felt like Roblox. This
section wins whenever it conflicts with another. The world is rich; the screen and the moment are calm.

**References for the feel:** the open quiet of *Breath of the Wild*, the wordless trust of *Journey*, the curiosity of
*Outer Wilds*, the craft of *Valheim*, the night mood of *Blade Runner*. Made for adults who love games. Playful, dry
and a little melancholy; never cute for its own sake, never shouting.

**The screen is nearly empty.**
- While exploring: no permanent buttons, bars, banners, counters or tutorial boxes. At most one small prompt at a time,
  and only when you're close enough to act. Today's bottom bar, level pill, event banner and corner icons all go.
- One key or tap opens one calm menu with everything else: home, look, journal, people, photo, settings, account. It
  shows only what you've met so far. Phones show move and look, plus one action button that changes with context.
- Building has its own mode. Its tools appear when you enter it and vanish when you leave. Start with about ten pieces;
  more arrive as you find materials, so the full kit is never dumped on anyone.
- Information lives in the world: power is light moving through a cable, signal is the glow at your fingertips, a goal is
  something dark you can see, a friend online is a light on in their window.
- No popups for rewards, streaks, daily quests, levels or events. Keep saved progress, and move it to the journal
  (the notebook in the menu; see `DECISIONS.md`).

**One focal point at a time.** Every view has one hero, a quiet middle and room to breathe. Nothing floats, spins,
bobs or sparkles without a reason in the world. Clear most of what flies today: sky lanterns, loose sparkles, light
beams and clutter. The whale becomes rare and enormous, not a banner. At most one event at once, with real silence
between. Movement toys such as gliding and the hoverboard are found or earned, not all handed over at the start.

**Discovery replaces instructions.**
- No quest arrows, minimap dots or exclamation marks. Curiosity points the way: a light far off, a sound behind a wall, a
  cable that leads somewhere, a gap in a skyline. The map starts blank and draws itself where you've been.
- Teach by doing. Each idea is met alone and safely, then with a twist, then mixed with another. One new idea at a time.
- If a player is stuck for a while, the world helps softly: a flicker, a resident's glance, a hum getting closer.
- Mysteries pay off. Things seen in the first ten minutes mean something new in the third act. Knowledge is a key: some
  doors were always open to anyone who understood them.
- Rest is part of the design. Leave long walks, empty rooftops and places whose only purpose is the view.

**Few verbs, deep combinations.** The whole game is built from five: **move, carry, place, connect, broadcast** (the
T-pose). Every activity, puzzle, minigame and story beat uses these before adding anything. Depth comes from how they
combine with the world's rules and other people, not from more buttons or currencies. One currency at most.

**Pacing.** A steady rhythm: notice something, wander, find, make, see the world change, rest. The opening introduces
only looking, walking, carrying, placing and the T-pose. Power arrives with the first home, land with the first
neighbor helped, minigames as places open. A new player never faces more than two open goals.

**Mature look.** Natural human proportions and weight, realistic scale, restrained color with one or two accents per
scene, real materials, darkness that is allowed to be dark. No candy colors on everything, thick outlines, chunky toy
shapes, bouncing icons, confetti, giant signposts or novelty props in the main spaces. Clothes and gear look designed,
and the silly ones are rare finds. One elegant typeface, small sizes, sentence case, no exclamation marks.

**The test.** Fresh agents look at ten random screenshots from normal play and answer: what's the one thing I'm meant to
look at? What could be removed? Would a 30-year-old who loves great games think this is for them? Then remove things
until the answers are good. When adding a feature, first ask what it replaces.

## 4. Building: the heart of the game

The feeling to match is Valheim or Minecraft: you had an idea, you made it by hand, it's yours, and you can't wait to
show someone. Today's homes are too small and the lot feels like a cage. Fix that first.

**Craft it piece by piece.**
- Walls, floors, beams, pillars, roofs at several angles, stairs, windows, doors, railings, curves, glass, neon tubes,
  signs, plants, furniture and lights. Around 80 pieces in total, revealed gradually as
  you find materials in each region.
- Pieces snap to each other from sensible points, with free placement and fine rotation one key away. Small pieces for
  detail, large ones so a big shape goes up fast. Paint, material and glow on anything.
- Placing must feel wonderful: ghost preview, a click you can hear, a small load-in, instant undo and redo, copy, move,
  mirror, and save a piece of a build as a blueprint to reuse or share. It works with mouse, touch and gamepad.
- Light structural rules, as in Valheim: pieces need support, color shows how strong they are, and stronger materials
  reach higher. It should invite towers and cantilevers, never punish. No decay, no raids, no grief.
- Starter blueprints for people who don't want a blank page. Every one can be pulled apart and changed.

**Big enough to show off.** The avatar is 10 units tall, yet today's lots are 24 units wide with a limit of 1,500 blocks, and
there are only 20 of them in the world (`PLOTS` in `constants.js`). A new home base should start at 96 units or more
across, be much taller, and grow as the player does. Everyone who wants land gets it. Aim for homes with several
real rooms, high ceilings, a balcony, a garage and a roof garden, visible from across the district. Visits, photos,
hearts and a "home of the day" give people a reason to look.

**Components bring it alive.** Generator, solar panel, battery, workshop bench, synth, arcade machine, garden bed,
antenna, server rack, neon heart: small machines you place *inside* the thing you built, then connect.
- You run cables or lay conduit through walls, floors and ceilings, or hide them. A signal mast sends power to the
  neighbors. You see it flow, and hear it.
- Where a component sits matters: sun on the roof, cool air for servers, sound carried through open doors, one
  component feeding the next. Good placement helps the neighbors too.
- It's one more thing to add and connect, not a gate on creativity. An unpowered house is still a beautiful house;
  a powered one lights the street, opens shops and unlocks parts.
- `storyboards/power.js` and the playable block on the storyboard page are an early sketch of the *scoring feel*: easy
  to start, hard to perfect, best with a second person. Keep that feel and those tests of it (random against best
  solo against two players). Replace the one-block-per-room format completely. Aim for 20 to 30 components.

**Grow the world, not just the lot.**
- **Frontier:** anywhere at the unloaded edge, plant a mast and that ground loads in. What you carried there decides
  what it becomes: green, water, stone, neon, sand. The land stays, with the founder's name.
- **Shape it:** raise and lower ground, plant trees, dig a stream, lay paths, bridges, stairs, lamps, benches.
- **Shared places:** streets, plazas, bridges, a tram stop, a rooftop garden, a whole skyline, built with the same
  pieces as homes and open for strangers to add to.
- **More than one place:** an outpost in Neon Ward, a cabin in Cold Storage, a crew hall. One main home, several claims.
- Free land must never run out, and nobody can wall others in or block a path. Old, empty claims fade back gently and
  the owner's build is packed as a blueprint, never deleted. Players with an account keep their main home for good.

**Make it scale.** This is the hardest technical part, so prove it in the slice. Homes are saved as compact piece lists
in chunks and sent only to players nearby. Similar pieces are drawn as instances or merged once a build settles, with
simpler versions far away. Set a generous limit per home and test a district of 40 large homes against the limits in
section 9. The server checks permission, position, support and cost for every edit. JSON files rewritten in full won't
hold a world this size: use per-chunk files or an append-only log with snapshots (the live image runs Node 20, so
`node:sqlite` isn't available), and write down the choice. Today's homes must be converted, not lost, and placed on a new, larger lot.

## 5. Story and characters

Tone: Eiji Aonuma's quiet wonder, *Snow Crash* wit, calm on top with something wrong underneath. Short lines, real
jokes, no lore dumps. Every main character needs a want, a secret, a place, a routine and something that changes
because of the player.

**The Head.** `assets/models/sol-head.light.glb` (24K triangles, 300 KB, one mesh, no rig, blank eyes, unpainted gray,
faces roughly +Z; check its orientation in engine). It's the owner's model and a playful parody. In the game he is
**Sol Alder**, who is always "nearly done" tuning the model that will finish the world. The bust is gray because he
hasn't loaded either. Use the one model at four sizes, which is both the joke and the dread:

1. **A paperweight** on your first home's desk. A free gift. Friendly, useful, funny.
2. **A bust on the counter** at the Late Chip, arguing with Vic.
3. **Billboard size** in Neon Ward, finishing people's sentences.
4. **A mountain** in Cold Storage, visible on the horizon from the first minute as a wireframe, loading a little more
   each time the community unlocks something. You can climb it, go inside and find the room where he's being tuned.

He is always kind and usually right, and each time he helps, you have made slightly fewer choices yourself. The turn:
Everkind trained its default on him, he doesn't know how much of him is his, and he asks the player what to keep.
He's a person in a strange spot, not a villain.

Rules for him: never use a real name, company or product in the game, code, files, captions or video. Don't edit the
face or make it look like real footage. Light, scale, scan lines and wireframe are fine. No cloned or human-sounding
voice: subtitles with soft synthesized tones. Give him no real quotes or claims about real events. Keep the comedy warm.

**The others**
- **Vic Tensor** runs the Late Chip, the all-night diner on Chip Mesa. Leather jacket, silver hair, sells impossibly
  large chips, thinks every problem is a shortage of chips. Same rule: a parody with no real names or brands.
- **Mika and Oz,** your neighbors. Their homes, moods and power change with what you build. They're there on a quiet
  server too, so the block never feels dead.
- **Everkind,** the cheerful company giving everything away. It offers to load anything for you, instantly, for
  nothing, and always slightly the same. Its town, **Default,** is spotless, and everyone there wears gray and holds
  the T-pose. Taking its help must be a real temptation with a cost players notice later.
- **At least twelve more residents** with names, jobs, routines and small quests: a night-market cook, a tram driver
  with nowhere to drive yet, a kid who maps bugs, a DJ, a fisher who catches lost files. Give them things to do even
  when no player is watching, and let them react to the player's home, clothes and choices.

Story: a prologue, four acts and an ending with a real choice, all playable solo, about 90 minutes in total, plus at
least ten side quests with their own small twist. Write it all down in `docs/next/STORY.md` before building it. The
world's shared state must not break one player's story, and the reverse.

## 6. The world

Finish them in this order. A finished region beats three rough ones.

1. **The Green.** Today's island, made gorgeous. Plaza, lake, neighborhood, floating islands, whale. The unloaded edge
   begins where it ends: wireframe, missing floors, gravity that hasn't arrived.
2. **Neon Ward.** Rain, wet streets, signs, night market, rooftops, a tram, the club.
3. **Cold Storage.** Frozen server canyons that remember everything, and the mountain.
4. **Chip Mesa.** Red desert carved into circuits, factories, the diner.
5. **Default.** Small, perfect, unsettling.
6. **Unclaimed.** The community picks what loads next.

Players discover things by looking up and walking toward them. There's usually one inviting thing in view, never
five, and each region needs a landmark, a secret, a sound, a movement toy and a reason to return. Regions
stream in as you approach, and the loading *is* the spectacle.

Make rules that meet each other: rain conducts, sound moves loose geometry, light reveals, power flows through what
touches, wind carries. Let players surprise you.

## 7. Things to do, woven in

Spread these thin: each is a discovery, and most of the map is quiet. Every activity is a place in the world, not a menu. Walk in, press one button, leave whenever you like. A round lasts
under two minutes, never interrupts anyone who's doing something else, and feeds the city.

| Activity | Where it lives | What it gives the world |
|---|---|---|
| The club (today's Pulse) | Neon Ward, with a small stage in the Green | A full floor powers the block; synced for everyone |
| Fishing | The lake, canals, a frozen data stream | Odd fish, lost files, story clues, parts for the garden |
| Courier race (today's Sky Race) | Rooftops and islands | Opens faster routes and tram stops |
| Night-market rush | A ramen stall, 1 to 4 players | Feeds residents, who then turn up to help |
| Cable run | Any dark block | A quick wiring puzzle that lights a street |
| Synth jam | Any synth you place at home | Writes the loop your street actually plays |
| Default sneak | Default | Hold a perfect T-pose when watched to pass as a resident |
| Star shower, whale, photos | Everywhere | Shared moments and rare parts |

**Then dream up more.** Build at least eight tiny toys beyond this table, each under a minute and found by playing with
the world, never announced. Sparks, not a list to copy: skip a stone across the data stream, bowl with a loose planet,
play a staircase like a piano, ride a delivery drone, keep a ball up with strangers, race your own hologram, tune a
broken radio until someone answers, stack ramen bowls until the cook gasps. Keep only the ones a tester plays twice.

Keep what players already have: homes, friends, stardust, cosmetics, records, high fives, invites, photo mode, portals.

## 8. Surprise and delight

The things people tell a friend about are the ones nobody promised them. Give one agent this as its whole job, and give
every other agent the same question: what would make someone laugh, gasp or grab a screenshot here?

They land because the world around them is calm, so space them out. Build at least fifteen, in three sizes, and invent better ones than these:
- **Small, everywhere:** a vending machine that gives advice, cats that only sit on powered machines, puddles that
  reflect a sky that hasn't loaded yet, residents who copy your T-pose when they think you aren't looking, a streetlight
  that flickers hello because it remembers who built it.
- **Medium, rare:** gravity takes a break on one street for a minute. A door in an alley opens somewhere impossible. It
  rains upward. The game's original low-detail version loads for ten seconds. The Head on your desk is facing the
  other way today.
- **Huge, unforgettable:** the whale swims between the towers and every window lights as it passes. The entire city
  goes dark, then restarts in time with the music. Everyone online holds a T-pose together and the sky finishes loading.

Rules: never explain them, never put them in a checklist, never take control away for more than a few seconds, never
block or cost the player anything. Vary them so a second visit differs from the first. The first ten minutes contain
at least two. Keep the full list in `docs/next/SECRETS.md`, and tell the owner only that it exists, so they can find
some themselves. The video may show one, never the best one.

## 9. How it should look

The goal is that people don't believe it's a browser tab. That comes from art direction, light and motion more than
from polygons. Pick one style, stylized realism with rich light, and hold everything to it. Write
`docs/next/ART.md` first: palette, light, shape and material rules per region, with reference frames you rendered.

Where the quality comes from:
- **Light:** a strong key, colored bounce, contact shadows, stable sun shadows, ambient occlusion on high, light shafts,
  height fog and a color grade per region.
- **Surfaces:** layered materials with detail up close, edge wear, wetness, real reflections on Neon Ward's streets.
- **Characters:** blended idles, turns, starts and stops, foot placement, look-at, cloth hints. The T-pose needs
  weight: anticipation, snap, a ring of light, the ground answering.
- **Loading in:** the signature effect. Wireframe to solid with debris, light and sound, readable from far away. Spend
  extra time here; it's in every clip people will share.
- **Composition:** every spawn, doorway and hilltop frames a picture. Clear silhouettes, clean HUD, great type.
- **Sound:** a score that grows with the city, footsteps per surface, a voice for each region. All made in code.

**Dream bigger than "good for a browser".** Before settling the art direction, have three agents each render the same
Neon Ward street and the same Green hillside with a different bold idea. Pick the most breathtaking and push it further.
Go after moments people don't expect from a link: a storm rolling in over the skyline, neon breaking up in rain puddles,
sunlight through mist and petals, a tram's reflection sliding across glass, a city of thousands of lit windows, a mountain
with a face catching the last light. Each region needs one view that makes a player stop walking. Spend the budget where
people look, fake the rest beautifully, and let low quality keep the same mood with fewer effects.

Limits, measured with `tools/shot.mjs` (today's numbers: about 120 to 160 draw calls and 0.7M to 1.1M triangles):

| | Low / phones | Medium | High |
|---|---|---|---|
| Draw calls | 150 | 250 | 400 |
| Triangles | 400K | 1.2M | 2.5M |
| Target frame rate | 30+ | 60 | 60+ |

- First visit downloads 5.7 MB today, and more than half is one tree library (`vendor/ez-tree`, 3.0 MB). Get the first
  playable moment under 2.5 MB, then stream the rest. No single file over 1 MB.
- Compile shaders and stream regions without visible hitches. No allocation in the frame loop.
- This machine has no graphics card, so **frame rate can't be measured here.** Never claim one. Hold the limits above
  and add `?bench=1`: a 60-second flythrough that reports real frame times on the owner's computer.
- Dependencies stay vendored, no build step. New vendored code needs a compatible license and a line in the docs.

## 10. How to run the studio

**You, the director,** own the plan, the taste, `game.js`, `state.js`, `constants.js`, the network message list and
every merge. Delegate the building. Look at the pictures yourself.

**Plan first.** Write `docs/next/PLAN.md` with the systems, the contracts between them, who owns which files and the
milestone gates. Then build a thin slice yourself or with one agent: drop, streetlight, load-in, a small house built by
hand from pieces, one component wired up, the neighbor lights up, a patch of frontier claimed, a fingertip link with a
second browser. Nothing else starts until that slice is fun and pretty.

**Then fan out** to subagents with narrow briefs. Suggested crew: game design and restraint (may cut anyone's
feature); story and quests; residents and dialogue; building
and pieces; components and power; land, saves and accounts; world and regions; light and rendering;
characters and animation; activities; sound; surprise and delight; server; interface and mobile; performance; video. Each brief names the goal, the files owned, the contracts, the limits and the proof to
bring back. Agents working at the same time use separate worktrees and never edit the same file.

This machine has 4 cores and 15 GB of memory. Run at most five agents at once and at most two browsers rendering at
once. Give each its own port and data folder.

**Milestones.** Each ends with everything merged, tests passing, a push and a line in `STATUS.md`.

- **M1 The slice.** First ten minutes, two players, saved across a restart.
- **M2 The Green is finished.** The full building kit, 20+ components, big homes, frontier
  land, accounts, neighbors, fishing, race, prologue and act one, new light.
- **M3 Neon Ward.** The club, market, rooftops, tram, act two, the billboard Head.
- **M4 Cold Storage and Chip Mesa.** The mountain, the diner, act three.
- **M5 Default and the ending.** Act four, the choice, the world after.
- **M6 Polish.** The critic loop below until it passes.
- **M7 The video, the bench page and the handoff.**

If time or usage runs short, cut from the end of the region list and shorten the story. Never cut building, calm, surprises, M6 or M7: a smaller
finished game with a great video wins. Every milestone must leave the game playable.

**The critic loop.** Use fresh agents that didn't build the thing. One plays as a newcomer, one as an art director, one
as a returning player with a full save, one on a phone-sized screen, one trying to break the server. They play through
the real controls, not test hooks, and bring screenshots. Rank what's wrong, fix the worst, repeat. Stop when two rounds
in a row find nothing that would make a player leave or a viewer scroll past. Don't fill the night with busywork.

**Stay alive through the night.** Commit and push after every merged piece. Keep `docs/next/STATUS.md` current: what's
done, what's in progress, what's next, what's broken. After any interruption or lost context, read this brief, then
`PLAN.md` and `STATUS.md`, and carry on. The owner is asleep: make the call, log it in `docs/next/DECISIONS.md` and
keep going. If something is blocked, write it down and move to the next thing.

## 11. What "finished" means

- `npm test` passes, extended to cover building, support rules, components and power, land claims, accounts, permissions, holograms, the boost, story progress and saves.
- Never weaken or skip a test to make it pass.
- A person can build a large, good-looking, multi-room house from pieces in 20 minutes using the real controls. Have an
  agent do it, photograph it from outside and inside, and judge it honestly. Do it on a phone-sized screen too.
- A guest claims an account, signs in from a clean browser and finds the same home, still editable.
- A scripted player finishes the story alone from a fresh save, and two real browsers complete a shared task.
- A save made by today's version loads with its home, friends, stardust and records intact. Make that sample save from
  the current code **before** changing anything.
- The server validates every message and still runs as one process in a quarter of a CPU and 512 MB, which is what the
  live site has. Run `tools/crowd.mjs` against it. World limits agree on client and server (400 and 420 today).
- Section 3 holds in ten random screenshots: at most one prompt, one focal point, no permanent buttons.
- No console errors at low, medium and high, on desktop and phone sizes, by day and by night.
- Keyboard, mouse, touch and gamepad all work. Reduced motion is respected. No flashing over three times a second.
- Player names and signs go through the existing text filter. Blocking and muting still work.
- README, ARCHITECTURE and CLAUDE.md describe the new game.

## 12. The video

Made from the real game on this branch, not concept art. Because there's no graphics card, capture it offline: fixed
time step, a scripted camera, one frame at a time at high quality, then `ffmpeg`. Record the game's own music and
effects through an offline audio render and cut to the beat.

- **Main cut:** 45 to 60 seconds, 1920×1080, 60 fps if capture time allows, otherwise 30.
- **Vertical cut:** 20 to 30 seconds, 1080×1920, reframed rather than cropped, text clear of app buttons.
- **Loop:** 8 to 12 seconds, silent, seamless, the load-in moment.
- **A version of the main and vertical cuts without the Head,** in case the owner prefers not to use a real person's
  likeness in promotion. Plus a poster image and three short captions to post.

The first two seconds must stop a thumb: a lone figure in a T-pose in a wireframe void, then the ground slams in. Then
the streetlight, a big home going up piece by piece, a cable run and the whole street
lighting, two sets of fingertips, the club, the whale over neon, the
gray Head on the horizon opening its scale, and the skyline. End on the address, thevibemetaverse.com, and "Open the
link. You're in." Text must read with the sound off.

Don't fake anything: no invented player counts, quotes, reviews or press. Bots may fill a scene but never be described
as real players. Show nothing that isn't in the game. Watch the finished files frame by frame at several points, check
the sound is there, and fix what looks cheap.

Put the finals in `docs/media/`, under 25 MB each and 80 MB in total, and send them to the owner in the chat.

## 13. Limits

- Work and push only on this branch. **Don't merge to `main`:** it deploys the live site automatically. Keep one pull
  request open and up to date for the owner to merge.
- Don't touch `ci/`, `buildspec.yml`, the `Dockerfile` or `.github/` unless the game can't run without it; say so if you do.
- Don't post anywhere, message anyone, spend money or use the owner's email, calendar or sales tools.
- Use no brands, real names or assets with unclear licenses. If a network host is blocked, work without it.
- If a credit or usage limit stops you, resume from `STATUS.md` when you can.

## 14. The morning message

Short, honest and first thing the owner sees: the video, how to play the branch, the five best things to try, what was
cut, what's known to be broken, what couldn't be checked here (real frame rate, real phones, real crowds) and what
needs the owner's decision before going live. Say "tested" only for things that were.
