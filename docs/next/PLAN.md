# Build plan

Read `BRIEF.md` first; section 3 (quiet, mature, discovery) outranks everything. This file holds the design calls and
the contracts between systems. Progress is in `STATUS.md`, judgment calls in `DECISIONS.md`.

## The world, concretely

- 1 unit is about 18 cm: the avatar is 10 tall. The world runs 6,000 units each way (`WORLD_LIMIT` in `shared/land.js`).
- **The Green** stays centered on the origin, radius 310. The sea is gone. Where the island ended, the ground now runs
  flat at y = 0 into the **unloaded plain**: black, a faint grid, wireframe shapes far away.
- **Land tiles** are 32 units square. A tile is unloaded or has a biome. The server owns the list. The client bakes it
  into one texture, so any shader can ask "is this place loaded?".
- **Lots** are 128 units square, on streets that ring the Green, handed out nearest first and never running out.
  Beyond your lot, any free tile next to loaded ground can be claimed by planting a mast (the frontier).
- Each player's lot has a small house on either side: **Mika** on the left, **Oz** on the right. Everyone sees the
  houses; the characters live beside *your own* lot, so your story is yours.
- **Regions** sit beyond the lots in fixed directions: Neon Ward +X, Cold Storage −Z (the mountain, seen from spawn),
  Chip Mesa −X, Default +Z behind you, Unclaimed between. Centers about 1,500 to 2,000 out, linked by the tram.

## First ten minutes

1. **Black.** Then you, arms out, on a small patch of grass in a wireframe plain. No text. Far ahead, a huge
   unfinished shape. Behind you, the warm glow of the Green.
2. One dead streetlight, a few steps on. A dim core lies in the grass. **Carry** it, **place** it.
3. Nothing happens. The lamp hums. Hold **T** (or the one button): **broadcast**. The light catches, and the ground
   slams in around you: grass, a road, a tree, your lot. Your name is on the post.
4. The lamp shows an open lot and a stack of material. **Place** a floor, walls, a roof. Ten pieces to start.
5. A generator hums in the grass. Set it inside, run a cable to the socket. **Connect**: your windows light.
6. Next door is dark. Broadcast from your mast, and Mika's windows come on, one by one. They come out to look.
7. A road leads to the Green, another into the dark. Nobody tells you which.

## Shared contracts

| Module | Owns | API |
|---|---|---|
| `shared/land.js` | tile and lot math, both sides | `TILE`, `LOT`, `tileOf(x,z)`, `lotFrame(i)`, `lotAt(x,z)`, `BIOME` |
| `load-field.js` | what is loaded, and the load-in effect | `isLoaded(x,z)`, `biomeAt(x,z)`, `loadIn({x,z,r,biome})`, `LOAD_GLSL`, `loadUniforms()`, `patchLoad(material)` |
| `land.js` | client copy of tiles and lots | bus `land:loaded {tiles, by}`, `land:lot {lot}` |
| `shared/pieces.js` | building kit data and codec, both sides | `PIECES[id]`, `MATERIALS[id]`, `encodeBuild`, `decodeBuild`, `supportOf(build)` |
| `build*.js` | build mode, ghost, meshing, collision | bus `build:changed {lot}` |
| `shared/power.js` | component rules, both sides | `scorePower(build, neighbors)` |
| `broadcast.js` | the T-pose verb | bus `broadcast:start/tick/done {x,z,strength,linked}` |
| `carry.js` | the carry verb | `addCarryable(o)`, `carrying()`, bus `carry:pick/drop` |
| `story.js` | beats and flags, saved per player | `beat(id)`, `flag(id)`, `setFlag(id)`, bus `story:beat` |
| `say.js` | one line of dialogue at a time | `say(who, lines)` |

**Every new material goes through `patchLoad`,** so it appears as wireframe and turns solid with the wave.

**Messages.** `land {tiles}`, `lot {…}`, `lot_claim`, `piece_add/del/set {lot, …}`, `wire_add/del`, `broadcast {x,z}`,
`story {id}`, `task_hold {id}`, `account_make/open/end`. Validate every field; echo accepted edits to people nearby.

**Saves.** `lots/<n>.json` per lot and `land.json` for tiles, written atomically, so one edit never rewrites the
world. A build is a base64 list of 10-byte pieces. Limit 4,000 pieces a lot. Old homes become pieces, centered on a new
lot for the same owner, with hearts, friends and names. Test data from the previous version: `tools/fixtures/v1`.

**Verbs and keys.** Move, `E` carry / place / connect, hold `T` broadcast, `B` build, `Tab` or `Esc` the one menu.
Touch: stick, look, one context button. Everything else moves into the menu or into places.

## What happens to today's features

Kept and calmed: movement, homes, friends, chat (opens with Enter, hidden otherwise), cosmetics, photo mode, portals (one
quiet spot), fishing, race, Pulse, whale (rare), star showers (rare), records, saved progress.
Gone from the screen: the dock, level pill, banners, tutorial strip, toasts for rewards, corner links (now in the menu).
Gone from the world: lanterns, motes, sparkles, updraft beams, signposts, the meat freezer, the sauce bottle.

## Working in the studio

What exists and works now (read these files before starting; they are short): `shared/land.js`, `server/features/land.js`,
`load-field.js`, `land.js`, `regions.js`, `broadcast.js`, `carry.js`, `lamps.js`, `horizon.js`, `opening.js`, `menu.js`,
`styles/calm.css`, `tools/play.mjs`.

**Rules for every agent**
1. Work only in your own worktree and branch. Never push, never touch `main`, never edit files you don't own. Shared files
   (`game.js`, `constants.js`, `server/features/index.js`, `index.html`) take one-line additions only; put your own
   numbers at the top of your own module or in `constants-<area>.js`.
2. The screen stays empty. No new permanent UI, no toasts for success, no arrows, no tutorials, no counters. The only
   text allowed in play is one prompt (`interact.js`, `broadcast.js`) and one line of dialogue (`say.js`).
3. The world stays calm. Nothing floats without a reason, nothing sparkles, nothing begs. Restraint in color: mostly
   stone, wood, grass, night; one accent at a time. Natural proportions against a 10-unit avatar (doors 14, storeys 18–20).
4. Real materials: `MeshStandardMaterial` with roughness that varies, procedural textures, bevelled edges, dirt in
   corners, light that comes from somewhere. Pass each one through `patchLoad` so it loads in with the wave.
5. Budgets: 250 draw calls, 1.2M triangles, 6 point lights and 60 MB of textures in any view; instance and merge.
   Regions load lazily; `sleep()` hides them. New downloads under 300 KB each, procedural first.
6. No real names, brands or logos anywhere, code included. Never the real name behind the Head: he is Sol Alder.
7. Look at your work constantly. `tools/dev.sh <port> &` starts a throwaway server; `tools/play.mjs` drives the game on
   its own clock, so a minute of play takes seconds. Look by day, dusk, night (`time=0.25`, `0.48`, `0.7`), from eye height, moving.
   Use your own port. One browser at a time per agent, closed when done. Stop only processes you started, by id.
   There is no GPU here: never quote a frame rate, quote draw calls and triangles.
8. Server: validate every field of every message, rate limit it, keep saves small. Add checks to `tools/smoke-server.mjs`
   for new messages (in your own `tools/smoke/<area>.mjs`, exporting `run(check, helpers)`). Never weaken a check.
9. Commit small on your branch with the trailer given in your instructions. Finish with a short report: what works, what you saw in the
   screenshots, what is weak, what you cut, any line needed in a shared file.

**Growing the world (done, `features/land.js`).** Arms out at the edge of loaded ground loads a little more; people
linked fingertip to fingertip load `3 × people²` tiles and share them. `mayBuild(x, z)` in `land.js` (client) and
`hub.land.mayBuild(pid, x, z)` (server) answer "may I build here": your lot, or ground you loaded, so homes grow past
the lot. Carry something with a `biome` (see `carry.js`) while broadcasting and that is what spreads: ice, sand, stone,
neon, water. Regions leave such pieces lying around; nobody explains it.

**Building contract.** A piece is 10 bytes: `type u8, material u8, x i16, y i16, z i16` (sixteenths of a unit from the
lot's center), `turn u8` (24 yaw steps + tilt), `tint u8`. Up to 4,000 a lot. Client bus: `build:changed {lot}`.
Components are pieces too (types 160 and up). Cables are `[from, to, slack]` rows by piece id, stored with the lot.

## Order

The slice's riskiest part, the opening, is proven. Building, neighbors and the regions touch different files, so they go
in parallel from there.

**Who owns what, first wave.** *build*: `shared/pieces.js`, `shared/power.js`, `server/features/builds.js`, `build*.js`,
`components*.js`, `styles/build.css`. *look*: `sky, clouds, lighting, postfx, ground, grass, trees, water, plaza, terrain,
quality, weather, materials.js, textures/`. *people*: `npc*.js`, `say.js`, `story.js`, `neighbors.js`, `server/features/story.js`,
`docs/next/STORY.md`, all dialogue. *ward*: `regions/neon-ward*.js`, `club*.js`, `ramen*.js`, `server/features/ward.js`.
*cold*: `regions/cold-storage*.js`, `regions/chip-mesa*.js`, `horizon.js`.

`materials.js` (owner: look) exports `material(name)` for concrete, asphalt, plaster, brick, wood, steel, paint, glass,
snow, sand, rock: shared, already patched. Until it lands, make your own the same way and swap later.
`npc.js` (owner: people) exports `createNpc({ name, look, position, heading, talk })` → `{ group, walkTo, face, pose, update, dispose }`.
`say.js`: `say(who, lines, { onDone })`. `story.js`: `flag(id)`, `setFlag(id)`.
