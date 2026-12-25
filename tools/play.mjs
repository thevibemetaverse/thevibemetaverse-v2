/**
 * Drive the real game on a clock we own: fast playtests, repeatable screenshots, and video frames.
 *
 *   import { open } from './play.mjs';
 *   const g = await open({ port: 4001, quality: 'medium', size: [1280, 720], query: 'time=0.3' });
 *   await g.run(2);                 // two seconds of game time, drawing only the last frame
 *   await g.walkTo(10, 20, 4);      // with the real W key
 *   await g.press('KeyE');  await g.hold('KeyT', 2.5);  await g.shot('out.png');
 *   await g.close();                // throws if the page logged an error
 *
 * Several games can share one browser: open({ …, browser: g.browser }).
 */
import { createRequire } from 'module';
import { execSync } from 'child_process';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`);
}

/** Runs in the page before anything else: time and frames only move when told to. */
function ownTheClock() {
  const real = performance.now.bind(performance);
  const epoch = Date.now();
  let now = 0;
  let queue = [];
  let id = 0;
  performance.now = () => now;
  Date.now = () => Math.round(epoch + now);
  window.requestAnimationFrame = (cb) => { queue.push([++id, cb]); return id; };
  window.cancelAnimationFrame = (n) => { queue = queue.filter(([i]) => i !== n); };
  let timers = [];
  let timerId = 1e6;
  const realTimeout = window.setTimeout.bind(window);
  window.setTimeout = (cb, ms = 0, ...a) => {
    if (ms < 60) return realTimeout(cb, ms, ...a);
    timers.push({ id: ++timerId, at: now + ms, cb: () => cb(...a) });
    return timerId;
  };
  const realClear = window.clearTimeout.bind(window);
  window.clearTimeout = (n) => { if (n > 1e6) timers = timers.filter((t) => t.id !== n); else realClear(n); };
  window.requestIdleCallback = (cb) => realTimeout(() => cb({ didTimeout: false, timeRemaining: () => 40 }), 0);
  window.__clock = {
    real,
    /** Advance `seconds` in steps of `dt`; draw only when `draw` says so. Yields so sockets and loads keep up. */
    async run(seconds, dt = 1 / 30, draw = 'last') {
      const r = window.__vibe?.state?.renderer;
      if (r && !r.__render) {
        r.__render = r.render;
        r.render = function (...a) { if (!window.__skip) r.__render.apply(r, a); };
      }
      const steps = Math.max(1, Math.round(seconds / dt));
      for (let i = 0; i < steps; i++) {
        window.__skip = draw === 'last' ? i < steps - 1 : draw === 'none';
        now += dt * 1000;
        const due = timers.filter((t) => t.at <= now);
        timers = timers.filter((t) => t.at > now);
        for (const t of due) t.cb();
        const batch = queue;
        queue = [];
        for (const [, cb] of batch) cb(now);
        if (i % 3 === 0) await new Promise((ok) => realTimeout(ok, 0));
      }
      window.__skip = false;
    },
  };
}

/** @param {{ port: number, quality?: string, size?: [number, number], scale?: number, query?: string, touch?: boolean, token?: string, name?: string, browser?: any, settle?: number }} o */
export async function open({ port, quality = 'medium', size = [1280, 720], scale = 1, query = '', touch = false, token, name, browser, settle = 3 }) {
  const own = !browser;
  browser ??= await playwright.chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}\n${e.stack ?? ''}`));
  page.on('console', (m) => {
    const from = m.location().url ?? '';
    if (m.type() === 'error' && (!from || from.includes('localhost'))) errors.push(`console: ${m.text().slice(0, 1500)}`);
  });
  await page.addInitScript(ownTheClock);
  if (token || name) {
    await page.addInitScript(({ token, name }) => {
      if (token) localStorage.setItem('vibe:token', token);
      if (name) localStorage.setItem('vibe:name', name);
    }, { token, name });
  }
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  const q = new URLSearchParams(query);
  q.set('quality', quality);
  await page.goto(`http://localhost:${port}/?${q}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vibe?.state?.renderer, null, { polling: 40 });

  const run = (seconds, dt, draw) => page.evaluate(([s, d, w]) => window.__clock.run(s, d, w), [seconds, dt, draw]);
  const at = () => page.evaluate(() => { const p = window.__vibe.state.player.position; return { x: p.x, y: p.y, z: p.z }; });
  const g = {
    page, browser, errors, run, at,
    eval: (fn, arg) => page.evaluate(fn, arg),
    async press(code, after = 0.3) {
      await page.keyboard.down(code);
      await run(0.07, 1 / 30, 'none');
      await page.keyboard.up(code);
      await run(after, 1 / 30, 'none');
    },
    async hold(code, seconds) {
      await page.keyboard.down(code);
      await run(seconds, 1 / 30, 'none');
      await page.keyboard.up(code);
    },
    look: (yaw, pitch) => page.evaluate(([y, p]) => {
      const { state } = window.__vibe;
      state.orbitAngle = y;
      if (p !== undefined) state.orbitPitch = p;
      state.lastLookAt = performance.now() + 4000;
    }, [yaw, pitch]),
    /** Walk with the up arrow, steering the camera. Returns the distance left. */
    async walkTo(x, z, within = 4, limit = 30) {
      let d = Infinity;
      await page.keyboard.down('ArrowUp');
      for (let t = 0; t < limit; t += 0.1) {
        const p = await at();
        d = Math.hypot(x - p.x, z - p.z);
        if (d < within) break;
        await g.look(Math.atan2(x - p.x, z - p.z) + Math.PI);
        await run(Math.min(0.1, d / 40), 1 / 30, 'none');
      }
      await page.keyboard.up('ArrowUp');
      await run(0.4, 1 / 30, 'none');
      return d;
    },
    async shot(path, options = {}) {
      await run(1 / 30, 1 / 30, 'last');
      await page.screenshot({ path, animations: 'allow', ...options });
    },
    stats: () => page.evaluate(() => {
      const i = window.__vibe.state.renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, programs: i.programs.length };
    }),
    async close() {
      await context.close();
      if (own) await browser.close();
      if (errors.length) throw new Error(errors.join('\n'));
    },
  };
  if (settle) {
    await page.waitForFunction(() => window.__vibe.state.localPlayerId, null, { polling: 40 }); // frames, and timers from 60 ms up, only move when we say so
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await run(settle, 1 / 30, 'none');
  }
  return g;
}
