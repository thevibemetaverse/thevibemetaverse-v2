// @ts-check
import { state } from './state.js';
import { PLOTS } from './constants.js';
import { sendNet } from './net.js';
import { closePanel, el, openPanelId, togglePanel } from './ui.js';
import { MAT, SHAPE, countBlocks, distanceToPlot, isThing, packBlock } from '../shared/plots-codec.js';
import { myPlot, plotGrids, plotInfo } from './plots-data.js';
import { MATERIALS, PATTERN, iconFaces } from './plots-geometry.js';
import { PALETTE, build, choose, exitBuild, holdLift, rotate, undo } from './plots-build.js';

/** The build hotbar and the home settings panel. */

const svg = (/** @type {string} */ body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const HOUSE_ICON = svg('<path d="M4 11.5 12 5l8 6.5"/><path d="M6 10.5V19h12v-8.5"/><path d="M10 19v-5h4v5"/>');
const ICONS = {
  erase: svg('<path d="m4 15 8.5-9 6 5.5L11 19H7z"/><path d="m8.5 10.5 6 5.5"/><path d="M11 19h9"/>'),
  rotate: svg('<path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M19 4v4h-4"/>'),
  undo: svg('<path d="M9 8 5 12l4 4"/><path d="M5 12h9a5 5 0 0 1 0 10h-1" transform="translate(0 -3)"/>'),
  up: svg('<path d="M12 19V6"/><path d="m6.5 11.5 5.5-5.5 5.5 5.5"/>'),
  down: svg('<path d="M12 5v13"/><path d="m6.5 12.5 5.5 5.5 5.5-5.5"/>'),
};

const SHAPES = [
  { shape: SHAPE.BLOCK, name: 'Block' }, { shape: SHAPE.SLOPE, name: 'Slope' }, { shape: SHAPE.HALF, name: 'Half' },
  { shape: SHAPE.STAIRS, name: 'Stairs' }, { shape: SHAPE.ARCH, name: 'Arch' }, { shape: SHAPE.PANEL, name: 'Panel' },
  { shape: SHAPE.FENCE, name: 'Fence' }, { shape: SHAPE.POLE, name: 'Pole' },
];

// ── Block icons ───────────────────────────────────────────────

const ICON_PX = 80;

/** Light from the upper left, like a sticker. @param {number[]} n */
const shadeFor = (n) => 0.62 + 0.38 * Math.max(0, n[1]) + 0.2 * Math.max(0, n[2]);

/** Isometric view from the front right. @param {number[]} p */
function project([x, y, z]) {
  const k = ICON_PX * 0.5;
  return [ICON_PX / 2 + (x - z) * k * 0.82, ICON_PX * 0.52 + (x + z - 1) * k * 0.42 - (y - 0.5) * k * 0.94];
}

const mixPoint = (/** @type {number[]} */ a, /** @type {number[]} */ b, /** @type {number} */ t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A few strokes that say "planks" or "bricks" at thumbnail size. */
function drawTexture(/** @type {CanvasRenderingContext2D} */ g, /** @type {number[][]} */ [a, b, c, d], /** @type {number} */ pattern) {
  const rows = { [PATTERN.WOOD]: 3, [PATTERN.STONE]: 2, [PATTERN.BRICK]: 3, [PATTERN.TILE]: 3 }[pattern];
  if (!rows) return;
  g.beginPath();
  const at = (/** @type {number} */ u, /** @type {number} */ v) => mixPoint(mixPoint(a, b, u), mixPoint(d, c, u), v);
  const line = (/** @type {number[]} */ p, /** @type {number[]} */ q) => {
    g.moveTo(p[0], p[1]);
    g.lineTo(q[0], q[1]);
  };
  for (let r = 0; r < rows; r++) {
    if (r) line(at(0, r / rows), at(1, r / rows));
    if (pattern === PATTERN.WOOD) continue;
    const u = r % 2 ? 0.3 : 0.62;
    line(at(u, r / rows), at(u, (r + 1) / rows));
  }
  g.strokeStyle = 'rgba(30, 12, 40, 0.28)';
  g.lineWidth = 2;
  g.stroke();
}

/** @param {HTMLCanvasElement} canvas @param {number} v */
function drawIcon(canvas, v) {
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  g.clearRect(0, 0, ICON_PX, ICON_PX);
  const faces = iconFaces(v)
    .filter(({ n }) => n[0] + n[1] * 0.9 + n[2] > 0.05)
    .map((f) => ({ ...f, depth: f.pts.reduce((s, p) => s + p[0] + p[1] + p[2], 0) / f.pts.length }))
    .sort((a, b) => a.depth - b.depth);
  for (const { pts, n, m } of faces) {
    const flat = pts.map(project);
    g.beginPath();
    flat.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    const clear = m.pattern === PATTERN.GLASS || m.pattern === PATTERN.WATER;
    const glows = m.pattern === PATTERN.GLOW;
    g.globalAlpha = m.pattern === PATTERN.GLASS ? 0.55 : clear ? 0.85 : 1;
    g.fillStyle = m.color;
    g.fill();
    g.globalAlpha = glows ? 0.12 : 1;
    g.fillStyle = `rgba(30, 10, 45, ${Math.max(0, 1 - shadeFor(n)) * 0.95})`;
    g.fill();
    g.globalAlpha = 1;
    if (pts.length === 4 && !clear) drawTexture(g, flat, m.pattern);
    g.strokeStyle = 'rgba(255, 250, 240, 0.3)';
    g.lineWidth = 1.5;
    g.stroke();
  }
}

function iconCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = ICON_PX;
  return c;
}

// ── Hotbar ────────────────────────────────────────────────────

/** @type {{ root: HTMLElement, name: HTMLElement, count: HTMLElement, erase: HTMLButtonElement, home: HTMLElement, rotate: HTMLButtonElement } | null} */
let bar = null;
/** @type {Map<number, HTMLButtonElement>} */
const swatches = new Map();
/** @type {Array<{ button: HTMLButtonElement, canvas: HTMLCanvasElement, shape: number }>} */
const shapeButtons = [];
let shapesDrawnFor = -1;

/** @param {string} className @param {string} label @param {() => void} [onClick] */
function button(className, label, onClick) {
  const b = /** @type {HTMLButtonElement} */ (el('button', className));
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  if (onClick) {
    b.addEventListener('click', () => {
      b.blur(); // Space must keep meaning "jump"
      onClick();
    });
  }
  return b;
}

/** @param {keyof typeof ICONS} icon @param {string} label @param {() => void} [onClick] */
function tool(icon, label, onClick) {
  const b = button('build-tool', label, onClick);
  b.innerHTML = ICONS[icon];
  return b;
}

/** @param {'up' | 'down'} icon @param {string} label @param {number} direction */
function liftButton(icon, label, direction) {
  const b = tool(icon, label);
  b.addEventListener('pointerdown', (e) => {
    b.setPointerCapture(e.pointerId);
    holdLift(direction);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, () => holdLift(0));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

function createBar() {
  const root = el('div', 'build-bar');
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-label', 'Building');

  const status = el('div', 'build-bar__status');
  const name = el('span', 'build-bar__name');
  const count = el('span', 'build-bar__count');
  const home = button('btn btn--small btn--quiet', 'Home settings', toggleHomePanel);
  home.textContent = 'Home settings';
  const done = button('btn btn--small', 'Stop building', exitBuild);
  done.textContent = 'Done';
  status.append(name, count, home, done);

  const tools = el('div', 'build-bar__tools');
  const shapes = el('div', 'build-bar__shapes');
  for (const { shape, name: label } of SHAPES) {
    const b = button('build-shape', label, () => {
      choose({ shape, rot: 0, erase: false, ...(isThing(build.mat) && { mat: MAT.OAK }) });
    });
    const canvas = iconCanvas();
    b.append(canvas);
    shapes.append(b);
    shapeButtons.push({ button: b, canvas, shape });
  }
  const erase = tool('erase', 'Erase (X)', () => choose({ erase: !build.erase }));
  const turn = tool('rotate', 'Turn (R)', rotate);
  tools.append(
    shapes, el('i', 'build-bar__rule'), erase, turn, tool('undo', 'Undo (Ctrl Z)', undo),
    liftButton('up', 'Rise (hold E)', 1), liftButton('down', 'Sink (hold Q)', -1)
  );

  const palette = el('div', 'build-bar__palette');
  PALETTE.forEach((mat, i) => {
    const hint = i < 10 ? ` (${(i + 1) % 10})` : i < 20 ? ` (Shift ${(i - 9) % 10})` : '';
    const b = button('build-swatch', MATERIALS[mat].name + hint, () => choose({ mat, erase: false }));
    const canvas = iconCanvas();
    drawIcon(canvas, packBlock(mat));
    b.append(canvas);
    if (i < 10) b.append(el('kbd', '', String((i + 1) % 10)));
    palette.append(b);
    swatches.set(mat, b);
  });

  const hint = el('p', 'build-bar__hint', 'Click to place. Right click removes. V picks up the block you point at. E and Q move you up and down.');
  root.append(status, tools, palette, hint);
  document.body.append(root);
  bar = { root, name, count, erase, home, rotate: turn };
  return bar;
}

/** Bring the hotbar in line with `build`. Cheap enough to call on every edit. */
export function syncBar() {
  if (!build.active) {
    bar?.root.classList.remove('is-open');
    if (openPanelId() === 'home') closePanel();
    return;
  }
  const { root, name, count, erase, home, rotate: turn } = bar ?? createBar();
  root.classList.add('is-open');
  const thing = isThing(build.mat);
  const shapeName = thing || build.shape === SHAPE.BLOCK ? '' : ` ${SHAPES[build.shape].name.toLowerCase()}`;
  name.textContent = build.erase ? 'Erasing' : MATERIALS[build.mat].name + shapeName;
  count.textContent = `${countBlocks(plotGrids[build.plot]).toLocaleString()} of ${PLOTS.MAX_BLOCKS.toLocaleString()} blocks`;
  erase.classList.toggle('is-active', build.erase);
  erase.setAttribute('aria-pressed', String(build.erase));
  turn.disabled = thing || build.shape === SHAPE.BLOCK;
  home.hidden = myPlot() !== build.plot;
  root.classList.toggle('is-erasing', build.erase);
  for (const [mat, b] of swatches) b.classList.toggle('is-active', !build.erase && mat === build.mat);
  const shapeMat = thing ? MAT.OAK : build.mat;
  const look = shapeMat * 4 + build.rot;
  for (const { button: b, canvas, shape } of shapeButtons) {
    const on = !build.erase && !thing && shape === build.shape;
    b.classList.toggle('is-active', on);
    if (look !== shapesDrawnFor) drawIcon(canvas, packBlock(shapeMat, shape, shape === build.shape ? build.rot : 0));
  }
  shapesDrawnFor = look;
}

// ── Home settings ─────────────────────────────────────────────

const READY_MADE = [
  ['starter', 'Little cottage'], ['cottage', 'Timber house'], ['lighthouse', 'Lighthouse'], ['teahouse', 'Tea house'],
  ['mushroom', 'Mushroom'], ['castle', 'Tiny castle'], ['empty', 'Clear the plot'],
];
const CONFIRM_MS = 3500;
const NEARBY = 160;

/** Second press within a few seconds does it. @param {string} label @param {string} className @param {() => void} act */
function confirmButton(label, className, act) {
  const b = button(className, label);
  b.textContent = label;
  let timer = 0;
  const calm = () => {
    timer = 0;
    b.textContent = label;
    b.classList.remove('is-asking');
  };
  b.addEventListener('click', () => {
    b.blur();
    if (timer) {
      clearTimeout(timer);
      calm();
      act();
      return;
    }
    b.textContent = 'Replace everything?';
    b.classList.add('is-asking');
    timer = window.setTimeout(calm, CONFIRM_MS);
  });
  return b;
}

/** @param {string} name @param {string} action @param {boolean} on @param {string} pid */
function friendRow(name, action, on, pid) {
  const row = el('li', 'home-friend');
  const b = button(`btn btn--small ${on ? '' : 'btn--quiet'}`, `${action} ${name}`, () => sendNet({ type: 'plot_invite', pid, on }));
  b.textContent = action;
  row.append(el('span', 'home-friend__name', name || 'Someone'), b);
  return row;
}

/** People standing close enough to be the friend you brought along. @param {number} p */
function nearbyPlayers(p) {
  const invited = new Set(plotInfo[p].by.map((f) => f.pid));
  return [...state.remotePlayers.values()]
    .filter((r) => r.pid && !invited.has(r.pid) && r.pid !== state.wallet.pid)
    .filter((r) => distanceToPlot(p, r.targetPosition.x, r.targetPosition.z) < NEARBY)
    .slice(0, 8);
}

/** @param {HTMLElement} content @param {number} p */
function fillHomePanel(content, p) {
  const { hearts, by } = plotInfo[p];
  const love = el('p', 'home-love');
  love.append(el('strong', '', hearts.toLocaleString()), ` ${hearts === 1 ? 'heart' : 'hearts'} from visitors`);

  const friends = el('ul', 'home-friends');
  for (const f of by) friends.append(friendRow(f.name, 'Remove', false, f.pid));
  const near = by.length < PLOTS.MAX_BUILDERS ? nearbyPlayers(p) : [];
  for (const r of near) friends.append(friendRow(r.name, 'Let them build', true, r.pid));
  const nobody = el('p', 'dim', 'Bring someone to your place and they’ll show up here, so you can build together.');

  const ready = el('div', 'home-ready');
  for (const [id, label] of READY_MADE) {
    ready.append(confirmButton(label, `btn btn--small btn--quiet${id === 'empty' ? ' home-ready__clear' : ''}`, () => sendNet({ type: 'plot_reset', p, to: id })));
  }
  content.replaceChildren(
    love, el('h3', 'home-title', 'Friends who can build'), friends.childElementCount ? friends : nobody,
    el('h3', 'home-title', 'Start again from'), ready
  );
}

/** @type {HTMLElement | null} */
let homeContent = null;

export function toggleHomePanel() {
  const p = myPlot();
  if (p < 0) return;
  homeContent = el('div', 'home-panel');
  fillHomePanel(homeContent, p);
  togglePanel({ id: 'home', title: 'Your home', content: homeContent });
}

/** Redraw the panel if it is open; friends come and go. */
export function refreshHomePanel() {
  const p = myPlot();
  if (homeContent && p >= 0 && openPanelId() === 'home') fillHomePanel(homeContent, p);
}
