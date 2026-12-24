# Architecture

How the pieces fit, and the contracts between them. `CLAUDE.md` has the rules (no build step, constants in
`constants.js`, no DOM work per frame, performance budget); this file has the APIs.

## The idea

A place you can walk into from a link and still have a reason to visit tomorrow:

- **Joy of movement** — run, double-jump, glide, hoverboard, bounce, ride.
- **One shared world** — same sun, same whale, same star shower for everyone (`serverNow()`).
- **Persistence without login** — a secret token in `localStorage` is your identity; the server keeps your
  stardust, level, home, fish and records.
- **Presence even when it's quiet** — homes, lanterns and record ghosts left behind by other people.

## Client modules

Every feature is a file exporting `initX()` and `updateX(delta)`, listed in `FEATURES` in `game.js`. A feature that
throws is logged and disabled; the world keeps running. Features don't import each other — they talk through the bus,
the network and the shared services below. (Exception: `playSfx` from `audio.js` and `launchPlayer` from `player.js`
may be imported anywhere.)

| Service | API |
|---|---|
| `bus.js` | `on(event, cb)`, `emit(event, payload)` |
| `net.js` | `onNet(type, cb)` (subscribe in init), `sendNet({type,…})`, `serverNow()` epoch ms shared by all clients, `isConnected()`, `levelForXp`, `xpForLevel`, `MOVE_FLAGS` |
| `env.js` | `env.phase/night/golden/sunDir/moonDir/shaderTime` — read-only time of day |
| `physics.js` | `addSurface({heightAt, resolve, carry})`, `addDisc`, `addBox`, `addCylinder`, `groundHeightAt(x,z,y?)`, `surfaceBelow`, `resolveWalls` |
| `fx.js` | `burst({position, count, color, speed, size, life, gravity, spread, velocity, shell})` — pooled GPU particles, one draw call |
| `interact.js` | `addInteractable({position, radius, label, onInteract, enabled})` → the "press E" prompt; returns unregister |
| `ui.js` | `slot(name)`, `addDockButton`, `togglePanel`, `closePanel`, `toast(text,{kind})`, `onKey(code, cb)`, `isTyping()`, `el(tag, cls, text)` |
| `quality.js` | `state.quality` `'low' \| 'medium' \| 'high'`, fixed at boot — size buffers from it |
| `player.js` | `launchPlayer(vx, vy, vz)`, `teleportPlayer(x, y, z)` |
| `audio.js` | `playSfx(name, { position?, volume?, pitch? })` |

### Bus events

| Event | Payload | From |
|---|---|---|
| `net:open` / `net:close` | welcome message / – | net |
| `wallet` | `state.wallet` | net |
| `reward` | `{dust, xp, reason, levelUp, wallet}` | net |
| `remote:add` / `remote:remove` / `remote:model` / `remote:name` | `RemotePlayerRecord` | multiplayer |
| `local:model` | `state.playerModel` (after an avatar loads) | character |
| `local:jump` / `local:doublejump` / `local:land` / `local:glide` / `local:board` | `{ position, impact? , on? }` | player |
| `local:launch` | `{ position }` | player |
| `emote` | `{ id, target }` target = `'local'` or a RemotePlayerRecord | emotes |
| `panel` | open panel id or `null` | ui |
| `event:start` / `event:end` | `{ id }` (`'whale'`, `'stars'`) | whale, world-events |
| `quest` | `{ id, n? }` — "the player just did a thing"; client-side hints only | anyone |
| `progress` | quests, streak and wardrobe state changed | progress |
| `stardust` | a mote was picked up | stardust |
| `relations` | friends or mutes changed | relations |
| `local:cosmetics` / `local:avatar` | what the local player wears / looks like changed | cosmetics / character |
| `local:splash` | `{ position }` entered water | player |
| `resize` / `resized` | – | quality / renderer |

### Module map

| Area | Files (`public/modules/`) |
|---|---|
| Boot, loop, shared state | `game` `state` `constants` `renderer` `quality` `postfx` `env` `bus` `net` `loader` |
| Moving about | `player` `locomotion` `physics` `movement-fx` `gear` `camera` `controls` `input` `mobile-controls` `webxr` |
| Avatars | `character` `avatar-*` `emotes` `nametag` `cosmetics*` `wardrobe` |
| Other people | `multiplayer` `social` `chat` `bubbles` `people` `relations` `invite` |
| Land | `world` `terrain` `ground` `grass` `trees` `water` `lakeside` `plaza*` `glow` `critters` `places` |
| Sky | `sky` `clouds` `lighting` `sky-island*` `whale*` `lanterns` `lantern-ui` |
| Shared events | `world-events` `event-clock` `event-hud` `star-shower` `fireworks` |
| Things to do | `plots*` `race*` `fishing*` `fish-model` `pulse*` `photo-*` |
| Coming back | `progress*` `stardust` `onboarding` `journal` |
| Sound | `audio*` `beat` |
| Portal network | `portals` `portal-*` |

Rules both sides must agree on (catalog, quests, fish, race course, whale path, plot codec) live in `public/shared/`.

## Server

`server/multiplayer-ws.js` owns sockets, presence and movement (batched 20 Hz `snap`). Everything else is a plugin in
`server/features/*.js` exporting `register(hub)`:

```js
hub.on(type, (client, msg) => …, { perSecond, burst })   // validated? no — YOU validate every field of msg
hub.onJoin((client, welcome) => { welcome.myFeature = … })
hub.onLeave((client) => …)
hub.onDescribe((client, info) => { info.cosmetics = … })  // public per-player fields, in welcome.players/player_joined
hub.send(client, obj); hub.broadcast(obj, except?)
hub.ext(client, 'feature', defaults)                      // persistent per-player object; hub.saveProfiles() after changes
hub.openStore('name', defaults) → { data, save() }        // persistent world data
hub.grant(client, { dust, xp, reason })                   // pay; the only way balances go up
hub.spend(client, dust) → boolean
hub.every(ms, cb); hub.clients (Map id → Client)
```

`client`: `{ id, name, x, y, z, ry, flags, profile: { pid, dust, xp, ext } }`. Shared validators: `server/sanitize.js`
(`cleanPublicText`, `clampNumber`, `intInRange`).

**Trust model.** Clients report their own position, so nothing here is cheat-proof; the server still (a) validates
types and ranges, (b) rate-limits, (c) checks plausibility (are you near the thing? was that lap physically possible?),
(d) computes rewards itself. Never let a client name its own reward. Use `Object.hasOwn` for client-supplied keys.

**Persistence.** JSON files in `DATA_DIR` (default `./data`), debounced atomic writes, flushed on SIGTERM. Mount a
volume there in production or the world resets on each deploy.

## World map

+Z is toward the camera at spawn; the player spawns at (0, 0, 100) facing −Z. The avatar is 10 units tall. Named
places are `ZONES` in `constants.js`. Island radius 310, ocean beyond, movement limit ±400, ceiling ~390.

| Where | What |
|---|---|
| (0, 48) r26 | Plaza |
| (66, 102) r20 | The Pulse — dance floor |
| (−52, 92) r12 | Sky Race gate |
| (−165, 95) r48 | Lake |
| (170, 60) 160×124 | Neighborhood |
| portals | x −120…75, z −35…55 |
| (2, −100) | Eiffel Tower |
| sky, y 35…170 | Floating islands |

## Controls

WASD move · Shift sprint · Space jump, again in the air to double-jump, hold to glide · F hoverboard · E interact ·
Enter chat · 1–8 emotes · G emote wheel · B build (on your plot) · C wardrobe · L journal · Tab people · P photo mode ·
M mute · Esc close

## Testing

`npm test` starts a throwaway server, plays bots against it (bad input, spam, claims, a restart) and exits non-zero on
failure.

```
PORT=4001 DATA_DIR=$(mktemp -d) node server.js
node tools/shot.mjs --port 4001 --quality low --size 960x540 --time 0.1 --pos 0,0,100 --yaw 0 --out shot.png
```

`?time=0..1` pins the time of day (0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight), `?quality=low|medium|high` pins
quality. `tools/shot.mjs` exits non-zero on any console error.
