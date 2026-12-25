# The Vibe Metaverse v2

A shared world that opens in a browser tab. No download, no loading screen, and no login to look round: open the link and you're standing in it with everyone else. A name and password (no email) are asked for once, when you start your first house.

- **A world that has let go.** The first time, it opens on a famous picture. Touch something and it unloads around you. After that, you arrive at your own lamp. What comes back is up to the people in it.
- **Live there.** Everyone gets a lot on a real street. Build a house from pieces that snap and hold each other up, wire up lights, doors and machines, and let friends build with you.
- **Meet people.** Neighbors with something to say, and everyone else who has the link open. An invite link brings a friend to your lamp.
- **Go far.** A lake, a city in the rain, and other places you can see from a long way off.
- **Leave.** Portals lead to other people's games, and back.

Buildings, music and sky are generated in code, so there's little to download: about 1.9 MB before the opening picture, 2.2 MB in all on a first visit.

## Run it

```bash
npm install
npm start       # http://localhost:3000
npm test        # plays bots against throwaway servers and checks what survives a restart
```

Needs [Node.js](https://nodejs.org/) 20 or newer. There is no build step.

| Setting | What it does |
|---------|--------------|
| `PORT` | Port to listen on (default 3000) |
| `DATA_DIR` | Where profiles, homes and land are saved (default `./data`) |
| `CLIENT_IP_HEADER` | Header that carries visitors' real addresses, e.g. `x-forwarded-for`. Turns on per-address connection limits. Set it only behind a proxy that writes that header itself |
| `AVATAR_HOSTS` | Sites whose avatar models other players may be shown, separated by commas (default none: only the game's own) |
| `DISCORD_WEBHOOK_URL` | Posts to a channel when someone joins |
| `PORTALS_SERVER` | Alternative portal registry |

> **Saves:** point `DATA_DIR` at storage that outlives the container, and run exactly one instance: the world lives in one process, and two would write over each other. The AWS template in `ci/` does both, with an EFS disk mounted at `/data` that is backed up daily and kept even if the stack is deleted. Each deploy stops the old server before starting the new one, so the site is away for a minute or two.

How it fits together, how to add a feature, how data is saved and how to film: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Add these to the address:

| | |
|---|---|
| `?bench=1` | Speed test. Visits six places in about two minutes, then shows the results as text to copy |
| `?time=0..1` | Pins the time of day (0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight) |
| `?weather=clear` | Keeps it dry |
| `?quality=low`, `medium` or `high` | Pins the quality |

---

# Connect your own game to the portal network

Players walk through portals into other games and back. Here's how to add yours.

## Copy this into your coding agent

Paste the whole block:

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
