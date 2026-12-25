/**
 * Screenshot / smoke-test the running game with the pre-installed Chromium.
 *
 *   PORT=4001 DATA_DIR=/tmp/x node server.js &
 *   node tools/shot.mjs --port 4001 --out shot.png --pos 0,0,100 --yaw 0 --time 0.4 --wait 4000 \
 *        --eval "window.__vibe.state.player.position.set(0,60,0)" --keys "ArrowUp:800,Space:100"
 *
 * Prints console errors and page exceptions; exits 1 if there were any.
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

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].slice(2)] = process.argv[i + 1];
const {
  port = '3000', out = 'shot.png', time, quality = 'medium', wait = '4000', pos, yaw, eval: code,
  keys, size = '1280x720', scale = '1', mobile, query = '', after = '600',
} = args;
const [width, height] = size.split('x').map(Number);

const browser = await playwright.chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({
  viewport: { width, height }, deviceScaleFactor: Number(scale), hasTouch: Boolean(mobile), isMobile: Boolean(mobile),
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}\n${e.stack ?? ''}`));
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const from = m.location().url ?? '';
  if (from && !from.includes('localhost')) return; // third-party widget, blocked offline
  errors.push(`console: ${m.text()} (${from})`);
});
const q = new URLSearchParams(query);
q.set('quality', quality);
if (time) q.set('time', time);
await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
await page.goto(`http://localhost:${port}/?${q}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__vibe?.state?.renderer, null, { timeout: 60_000 });
await page.waitForTimeout(Number(wait));
await page.evaluate(({ pos, yaw }) => {
  const { state } = window.__vibe;
  if (pos) state.player.position.set(...pos.split(',').map(Number));
  if (yaw) state.orbitAngle = Number(yaw);
}, { pos, yaw });
if (keys) {
  for (const k of keys.split(',')) {
    const [c, ms = '100'] = k.split(':');
    await page.keyboard.down(c);
    await page.waitForTimeout(Number(ms));
    await page.keyboard.up(c);
  }
}
if (code) {
  const r = await page.evaluate(code);
  if (r !== undefined) console.log('eval →', JSON.stringify(r));
}
await page.waitForTimeout(Number(after));
await page.screenshot({ path: out });
const stats = await page.evaluate(() => {
  const i = window.__vibe.state.renderer.info;
  return { calls: i.render.calls, triangles: i.render.triangles, programs: i.programs?.length, geometries: i.memory.geometries, textures: i.memory.textures };
});
console.log('render', JSON.stringify(stats), '→', out);
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
