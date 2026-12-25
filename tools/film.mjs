/**
 * Films the real game one frame at a time, so the result is smooth however slow the machine is.
 *
 *   node tools/film.mjs <shot> <out dir> [--every 15] [--size 1920x1080] [--quality high] [--port 4300] [--nohead]
 *
 * Shots live in tools/film-shots.mjs. --every keeps one frame in N, for checking a composition quickly.
 */
import { spawn } from 'child_process';
import { cpSync, mkdirSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { open } from './play.mjs';
import { shots } from './film-shots.mjs';

const [name, out, ...rest] = process.argv.slice(2);
const opt = (/** @type {string} */ k, /** @type {string} */ d) => (rest.includes(`--${k}`) ? rest[rest.indexOf(`--${k}`) + 1] : d);
const shot = shots[name];
if (!shot || !out) throw new Error(`usage: film.mjs <${Object.keys(shots).join('|')}> <out dir>`);
const FPS = 30;
const every = Number(opt('every', '1'));
const size = /** @type {[number, number]} */ (opt('size', '1920x1080').split('x').map(Number));
const port = Number(opt('port', '4300'));
const tall = size[1] > size[0];
mkdirSync(out, { recursive: true });

const data = mkdtempSync(join(tmpdir(), 'film-'));
if (shot.data) cpSync(shot.data, data, { recursive: true });
const server = spawn('node', [new URL('../server.js', import.meta.url).pathname], {
  env: { ...process.env, PORT: String(port), DATA_DIR: data, ...shot.env }, stdio: 'ignore',
});
await new Promise((ok) => setTimeout(ok, 1500));
let g;
try {
  g = await open({ port, size, quality: opt('quality', 'high'), query: shot.query ?? 'ref=x', token: shot.token ?? 'q'.repeat(32), name: shot.name, settle: shot.settle ?? 1 });
  g.wait = (/** @type {number} */ ms) => new Promise((ok) => setTimeout(ok, ms));
  g.tp = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, yaw = 0) => g.eval(async ([x, y, z, yaw]) => {
    const m = await import('/modules/player.js');
    m.teleportPlayer(x, y, z);
    window.__vibe.state.player.rotation.y = yaw;
  }, [x, y, z, yaw]);
  g.tall = tall;
  g.port = port;
  const origin = (await shot.setup?.(g)) ?? [0, 0, 0];
  // Nothing but the world: no interface, no names.
  if (!shot.ui) await g.page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)):not(#veil) { visibility: hidden !important; }' });
  const cam = (tall && shot.camTall) || shot.cam;
  if (cam) await g.eval(([keys, o]) => {
    const f = (window.__film = { t: 0 });
    const ease = (/** @type {number} */ k) => k * k * (3 - 2 * k);
    window.__vibe.state.cameraOverride = (/** @type {any} */ c) => {
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1][0] <= f.t) i++;
      const a = keys[i];
      const b = keys[i + 1] ?? a;
      const k = b === a ? 0 : Math.min(1, Math.max(0, (f.t - a[0]) / (b[0] - a[0])));
      // One long move eases at both ends; a chain of keys runs through its middle ones.
      const e = keys.length <= 2 ? ease(k) * 0.35 + k * 0.65 : k;
      const v = a.map((x, n) => x + (b[n] - x) * e);
      c.position.set(o[0] + v[1], o[1] + v[2], o[2] + v[3]);
      c.lookAt(o[0] + v[4], o[1] + v[5], o[2] + v[6]);
      c.fov = v[7] ?? 45;
      c.updateProjectionMatrix();
    };
  }, [cam, origin]);
  // Some things are for players to find. And for a cut without the likeness, every Head in the world stays off.
  // Taken off the camera's layers rather than hidden: the game shows and hides things itself.
  const unseen = () => g.eval((/** @type {boolean} */ heads) => {
    window.__vibe.state.scene.traverse((/** @type {any} */ o) => {
      if (o.name === 'birds' || (heads && /\bhead\b|-head/.test(o.name) && !o.isBone)) o.traverse((/** @type {any} */ c) => c.layers.disableAll());
    });
  }, rest.includes('--nohead'));
  await unseen();
  if (!shot.ui) await g.eval(async () => (await import('/modules/nametag.js')).setNametagsHidden(true));
  await g.run(0.5, 1 / FPS, 'none');
  const frames = Math.round(shot.seconds * FPS);
  const began = Date.now();
  for (let i = 0; i < frames; i++) {
    await g.eval((t) => { if (window.__film) window.__film.t = t; }, i / FPS);
    await shot.each?.(g, i, i / FPS);
    await unseen();
    const keep = i % every === 0;
    await g.run(1 / FPS, 1 / FPS, keep ? 'last' : 'none');
    if (keep) await g.page.screenshot({ path: join(out, `${String(i / every).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 95, animations: 'allow' });
  }
  console.log(`${name}: ${Math.ceil(frames / every)} frames, ${((Date.now() - began) / Math.ceil(frames / every) / 1000).toFixed(2)} s each`);
} finally {
  await shot.done?.();
  await g?.close().catch((/** @type {Error} */ e) => console.log(e.message.slice(0, 1500)));
  server.kill();
}
