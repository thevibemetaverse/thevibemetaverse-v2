# The Vibe Metaverse v2

A shared world that opens in a browser tab. No login, no download, no loading screen: open the link and you're standing in it with everyone else.

- **Go anywhere.** Sprint, double jump, glide, hoverboard, climb to the sky islands, ride the whale when it passes.
- **Live there.** Claim a plot in the neighborhood, build a home block by block, invite friends to build with you, collect hearts.
- **Meet people.** Chat bubbles, emotes, high fives, friends, invite links that land a friend right beside you, lanterns that carry a wish.
- **Do things.** A dance floor that plays in sync for everyone, a ring race with ghosts to beat, fishing, star showers, photo mode.
- **Come back.** Daily quests, streaks, hidden echoes, and a wardrobe of hats, trails and pets to earn.
- **Leave.** Portals lead to other people's games, and back.

Models, music and sky are mostly generated in code, so there's very little to download.

## Run it

```bash
npm install
npm start       # http://localhost:3000
npm test        # plays bots against a throwaway server and checks what survives a restart
```

Needs [Node.js](https://nodejs.org/) 18 or newer. There is no build step.

| Setting | What it does |
|---------|--------------|
| `PORT` | Port to listen on (default 3000) |
| `DATA_DIR` | Where profiles, homes and records are saved (default `./data`) |
| `CLIENT_IP_HEADER` | Header that carries visitors' real addresses, e.g. `x-forwarded-for`. Turns on per-address connection limits. Leave unset behind a plain TCP/TLS load balancer |
| `DISCORD_WEBHOOK_URL` | Posts to a channel when someone joins |
| `PORTALS_SERVER` | Alternative portal registry |

> **Before deploying:** point `DATA_DIR` at a persistent volume. Container disks are wiped on every deploy, and everyone's homes, friends and stardust go with them. Run a single instance; the world lives in one process.

How it fits together, and how to add a feature: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Handy while developing: `?time=0..1` pins the time of day, `?quality=low|medium|high` pins quality, `?event=whale|stars` starts an event.

---

# Connect your own game to the portal network

Players walk through portals into other games and back. Here's how to add yours.

## Copy this into your coding agent

Paste the whole block into Cursor, Claude Code, Copilot Chat, etc.:

````
Add a portal to The Vibe Metaverse portal network in my Three.js game.

1. Import createVibePortal from:
   https://portals-production-ee2d.up.railway.app/embed.js
   That import auto-registers this page with the network (the browser document title is used as the game name everywhere).

2. After I have scene, camera, and something representing the player position (e.g. player.position), call:
   const portal = createVibePortal({ scene, camera });
   Position the portal mesh (it is a THREE.Group), add it to the scene.

3. In my animation/render loop, every frame call:
   portal.update(player.position)
   (or whatever Vector3 tracks the player.)

4. Proximity: around 6 units shows the enter prompt; around 2 units it navigates. If the URL has ?ref= (player came from another game), the embed shows a Return portal — no extra code.

5. Optional: set a clear <title> in HTML so other games see a good label above my portal.

Do not remove my existing game logic; only add the import, portal creation/placement, and portal.update in the loop.
````

**Embed URL (if you edit by hand):** `https://portals-production-ee2d.up.railway.app/embed.js`

---

## Add a portal yourself

### 1. Import

```js
import { createVibePortal } from 'https://portals-production-ee2d.up.railway.app/embed.js';
```

Loading this URL **registers** your game (`window.location.origin` + `document.title`) with the portal registry.

### 2. Create and place

```js
const portal = createVibePortal({
  scene,
  camera,
});

portal.position.set(0, 0, -10);
scene.add(portal);
```

### 3. Drive it every frame

```js
function animate() {
  requestAnimationFrame(animate);
  portal.update(player.position);
  renderer.render(scene, camera);
}
```

Within **~6 units** the UI prompts; within **~2 units** navigation runs.

### Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `scene` | `THREE.Scene` | — | Your scene |
| `camera` | `THREE.Camera` | — | Your camera |
| `label` | `string` | `'The Vibe Metaverse'` | Text above the portal (ignored when showing Return) |
| `username` | `string` | `null` | Passed to the destination as a query param |
| `avatar` | `string` | `null` | Avatar URL for the destination |
| `scale` | `number` | `1` | Portal size; proximity distances scale with this |
| `proximityDist` | `number` | `6` | Show prompt within this distance (world units) |
| `enterDist` | `number` | `2` | Auto-navigate within this distance |
| `game` | `string` | `'the-vibe-metaverse'` | Registry slug to navigate to |

### Name on the network

Other games read your label from the page title:

```html
<title>Cool Space Game</title>
```

### Return trips

If the URL contains `?ref=...`, the embed builds a **Return** portal that sends the player back. No extra code.
