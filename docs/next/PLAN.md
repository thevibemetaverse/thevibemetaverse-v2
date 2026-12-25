# Build plan

Read `BRIEF.md` first; section 3 (quiet, mature, discovery) outranks everything. This file holds the design calls and
the contracts between systems. Progress is in `STATUS.md`, judgment calls in `DECISIONS.md`.

## The world, concretely

- 1 unit is about 18 cm: the avatar is 10 tall. World limit goes from 400 to **3,000** on client and server.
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

## Order

Slice first (M1), alone. No fan-out until the slice is good. Then the milestones in the brief, section 10.
