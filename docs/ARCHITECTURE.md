# Architecture

How the pieces fit and how to change them. `CLAUDE.md` has the house rules (no build step, constants in `constants.js`,
no DOM work per frame); `docs/next/BRIEF.md` says what the game is trying to be.

## The short version

- **Client:** plain ES modules in `public/modules/`, started by `game.js`. Three.js is vendored in `public/vendor/`.
- **Server:** one Node process. `server.js` serves files, `server/multiplayer-ws.js` holds the sockets, and everything
  else is a plugin in `server/features/`.
- **Rules both sides need** (land, pieces, power, story, places) are in `public/shared/`, imported by both.
- **Same world for everyone:** the sun and the weather follow the server's clock (`serverNow()`).
- **No login:** a secret token in `localStorage`, with a copy in a cookie, is who you are. A name and password can be added later to use it elsewhere.
- **Coming back:** a browser with a home starts at its lamp, facing you, with a welcome (`greeting.js`). Any other starts at the opening picture, with a line to sign in.

## Add a feature

1. Make `public/modules/thing.js` exporting `initThing()` and `updateThing(delta)`.
2. Import it in `game.js` and add a line to `FEATURES`: `['thing', initThing, updateThing]`. A feature that throws is
   logged and switched off, and the world keeps running.
3. If it only matters somewhere or later, load it with `import()` when that comes. See `SHELF` in `play.js` and
   `regions.js`. Anything imported the plain way is downloaded by every visitor before they see anything.
4. If the server has a part, make `server/features/thing.js` exporting `register(hub)` and list it in
   `server/features/index.js`.
5. Put its checks in `tools/smoke/thing.mjs`, exporting `run(check, { join, sleep, restart, port, dataDir })`. `npm test` finds it.

Prefer the bus, the network and the services below to importing another feature.

| Service | API |
|---|---|
| `bus.js` | `on(event, cb)`, `emit(event, payload)` |
| `net.js` | `onNet(type, cb)` (subscribe in init), `sendNet({ type, … })`, `serverNow()`, `isConnected()`, `MOVE_FLAGS` |
| `env.js` | `env.phase/night/golden/sunDir/moonDir/shaderTime/unloaded`: read only |
| `physics.js` | `addSurface`, `addBox`, `addCylinder`, `addRoom`, `groundHeightAt(x, z, y?)` |
| `fx.js` | `burst({ position, count, color, speed, size, life, … })`: pooled particles, one draw call |
| `interact.js` | `addInteractable({ position, radius, label, onInteract, enabled })`: the "press E" prompt; returns unregister |
| `broadcast.js` | `addBroadcastTarget({ position, radius, label, enabled, onDone })`: something to hold T at; returns unregister |
| `carry.js` | `addCarryable({ id, object, label, socket })`, `carrying()`, `hold(c)` |
| `ui.js` | `addDockButton` (an entry in the menu), `togglePanel`, `closePanel`, `onKey(code, cb)`, `isTyping()`, `el(tag, cls, text)` |
| `say.js` | `whisper(text)`: one quiet line, for the rare thing that must be said |
| `quality.js` | `state.quality`: `'low'`, `'medium'` or `'high'`, fixed at boot. Size buffers from it |
| `player.js` | `arrive(x, z, heading)`, `teleportPlayer(x, y, z)`, `launchPlayer(vx, vy, vz)` |
| `audio.js` | `playSfx(name, { position?, volume?, pitch? })` |

### Bus events

| Event | Payload |
|---|---|
| `net:open` / `net:close` | connected / lost the server |
| `wallet` | `state.wallet`: the server said who you are |
| `remote:add` / `remote:remove` / `remote:model` | a `RemotePlayerRecord` |
| `local:model` | the local avatar's object, once loaded |
| `local:jump` / `local:doublejump` / `local:land` / `local:glide` / `local:splash` / `local:launch` | `{ position, … }` |
| `emote` | `{ id, target }`, target is `'local'` or a `RemotePlayerRecord` |
| `broadcast:start` / `broadcast:done` / `broadcast:stop` | done has `{ x, z, linked }` |
| `carry:pick` / `carry:drop` | `{ id, placed? }` |
| `land:ready` / `land:loaded` / `land:lot` | your home / `{ x, z, by }` / `{ lot }` |
| `lamp:seated` / `lamp:lit` | your light is in its post / it's on |
| `build:mode` / `build:site` / `build:changed` / `build:wired` / `build:refused` / `crew` / `power:changed` | building, see `build-store.js` |
| `story:ready` / `story:beat` | saved flags arrived / one changed |
| `quests` / `quests:given` | what you've said or done for people changed / you were given `{items}` |
| `street` | what shows on somebody's street changed, `{lot}` |
| `panel` | open panel's id or `null` |
| `relations` | friends or mutes changed |
| `invite:settled` | `{ found }` |
| `weather:thunder` | a flash |
| `resize` / `resized` | asked for / done |

### Where things live (`public/modules/`)

| Area | Files |
|---|---|
| Boot, loop, state | `game` `state` `constants` `renderer` `quality` `postfx` `env` `bus` `net` `loader` `bench` |
| The first minute | `opening` `greeting` `vista` `lamps` `broadcast` `carry` |
| Land | `land` `load-field` `world` `terrain` `ground` `grass` `trees` `tree-shapes` `water` `reflect` `green` `green-places` |
| Sky | `sky` `clouds` `lighting` `weather` `horizon` |
| Moving about | `player` `locomotion` `physics` `movement-fx` `gear` `camera` `controls` `input` `mobile-controls` |
| Avatars and clothes | `character` `avatar-*` `emotes` `nametag` `clothes` `mirror` |
| Other people | `multiplayer` `social` `chat` `bubbles` `people` `relations` `invite` `account` |
| Neighbors and story | `npc*` `neighbors*` `story` `say` |
| Choices and quests | `quests` `quest-steps` `pocket` `lost-things` `street` `notebook` `whoami` `trinkets` `worn` `build-keepsakes`, rules in `shared/quests.js` and `shared/unlocks.js` |
| Building | `build*` (what's placed is in `build-store`), `components*` (machines, cables, power) |
| Far places | `regions` and `regions/*` |
| Things to do | `play`, which fetches `lake/*`, `run/*` and `toys/*` when they could matter; `photo-*` |
| Hold back the dark | `night` `night-log`; rules in `shared/night.js`, decided in `server/features/night.js` |
| Server away | `updating`, `/sw.js`, `/updating.html` |
| Sound | `audio*` `beat` |
| Messages on the ground | `notes/*`, fetched by `play`; rules in `shared/notes.js`, kept by `server/features/notes.js`, words refused by `server/word-filter.js`, which `server/names.js` holds names to as well |
| Portals | `portals` |

## Server

`server/multiplayer-ws.js` owns sockets, presence and movement (sent 20 times a second, all together). A plugin gets a hub:

```js
hub.on(type, (client, msg) => …, { perSecond, burst })  // rate limited; YOU check every field of msg
hub.onJoin((client, welcome) => { welcome.thing = … })
hub.onLeave((client) => …)
hub.onDescribe((client, info) => { info.thing = … })     // what others are told about this player
hub.send(client, obj); hub.broadcast(obj, except?)
hub.ext(client, 'thing', defaults)                       // saved per player; hub.saveProfiles() after changing it
hub.openStore('thing', defaults) → { data, save() }      // saved for the world
hub.every(ms, cb); hub.clients                           // Map id → client { id, name, x, y, z, ry, flags, profile }
```

Shared checks are in `server/sanitize.js`: `cleanPublicText`, `clampNumber`, `intInRange`.

**Trust.** Clients report their own position, so nothing is cheat-proof. The server checks types and ranges, limits
rates, and asks whether a thing was plausible (were you near it?). Use `Object.hasOwn` for keys a client sends. Send
with `hub.send` or `hub.broadcast`, which let go of anyone who has stopped reading.

**Who may build.** You and your crew change anything on your lot. Anyone else may only add, and take back their own.
You and your crew can clear what others added. `server/features/builds.js` enforces it.

## How data is saved

Everything is JSON in `DATA_DIR`:

| File | What |
|---|---|
| `profiles.json` | Everyone, under a hash of their token (the token itself is never written). Name, clothes, friends, story, choices and what they unlocked |
| `accounts.json` | Names and scrambled passwords for those who made one |
| `land.json` | Loaded ground, and whose lot is whose |
| `lots/<n>.json` | What stands on lot `n`, its cables and its crew |
| `lot-shapes.json` | Those houses as seen from far away |
| `night.json` | The streak, the latest 1,000 nights with who held them, and who has held the most |
| `notes.json` | Messages left on the ground with their writers' last steps, and under `removed` the latest 200 that reports took down |
| `things.json`, `runs.json`, `wonder.json` | Smaller things left in the world |
| `reports.json` | Players reported by other players. Nobody is told; read it yourself |
| `v1/` | The first version's saves, copied once and never touched again |
| `plots`, `race`, `fishing`, `lanterns`, `items` | The first version's features. Kept so old homes can still come back |

- Changes are written about two seconds later: to a temporary file first, which then takes the old one's place. SIGTERM,
  SIGINT and unexpected errors write everything at once.
- If the disk fails, the log says `CANNOT SAVE` and it keeps trying every 15 seconds.
- A file that can't be read is set aside as `<name>.corrupt-<time>`, not overwritten.
- After an unexpected error the server saves and exits, so the host must start it again. Only ever run one.
- To back up, copy the folder.

## First visit

`server/preload.js` reads the imports once and adds a hint for every file needed at the start, so the browser asks for all
of them together. The engine is kept for 30 days and models for 7: give a changed model a new name. Game files are checked
for changes on every visit, so a deploy reaches everyone on their next load. Pages already open are told `updating` when
the old server stops, show `updating.js`'s screen, and load again once the new one answers. `sw.js` shows `updating.html` to anyone
who has been here before and opens the link meanwhile; it touches no other request.

`?bench=1` measures a real computer: frame time, draw calls and triangles in six places, as text to copy.

## World map

One unit is about 17 cm: the avatar is 10 tall. North is −Z. Loaded ground is in tiles of 32, and the world ends at ±6,000.

| Where | What |
|---|---|
| (0, 0), radius 310 | The Green, with the lake at (−165, 95) and the great hills to the north |
| (4, 138) | The lamp the nights are held at |
| All round it | Streets: 2,593 lots, each 128 wide, nearest first |
| (1500, 0) | Neon Ward |
| (−1600, 0) | Chip Mesa |
| (0, −1900) | Cold Storage |
| (0, 1600) | Default |

## Controls

Arrow keys move · WASD turn the camera (swap them in Menu → Settings) · Shift sprint · Space jump, hold while falling to glide · E use · T (hold) broadcast · B build · Enter chat · N leave a message ·
1 to 8 and G emotes · C clothes · O people · P photo · M mute · Tab or Esc menu

## Testing

`npm test` starts throwaway servers, plays bots against them and exits non-zero on failure.
`node tools/smoke-server.mjs builds` runs one file of checks. In a browser:

```
tools/dev.sh 4001 &
node tools/shot.mjs --port 4001 --quality low --size 960x540 --time 0.1 --pos 0,0,100 --yaw 0 --out shot.png
```

`shot.mjs` takes one picture and exits non-zero on any console error. `tools/play.mjs` drives the real game with real keys on
a clock you control, so a slow machine can still play it; its first lines show how.
`CLOCK=0.69 node --import ./tools/clock.mjs server.js` starts the server at another time of day: 0.70 is when the dark comes, 0.95 is dawn.

## Film

```
node tools/film.mjs lake frames/lake --every 15 --size 960x540    # one frame in 15, to check the framing
node tools/film.mjs lake frames/lake                                # every frame, 1920x1080
node tools/film-cut.mjs main frames cut.mp4                         # or: vertical (film the shots at --size 1080x1920)
```

Shots (where the camera goes and what happens) are in `tools/film-shots.mjs`; the order, lengths and words are in
`tools/film-edits.mjs`. `film.mjs` starts its own server and moves the game one frame at a time, so the result is smooth however
slow the machine is. `film-cut.mjs` wants one folder per shot, named after it (`house`, or `house-tall` for the vertical cut),
plays the game's own sound under them and needs `ffmpeg`. `house` and `wired` start from a saved world: point `FILM_DATA` at a
folder holding `data-empty` and `data-house-2`, copies of a `DATA_DIR`. `--nohead` leaves out the Head in both tools; the shots
that need filming again for it go in folders ending `-nohead`.
