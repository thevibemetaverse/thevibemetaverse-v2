// @ts-check
import { FISH, RARITIES, fishById, formatSize, hintFor } from '../shared/fish.js';
import { drawPortrait } from './fish-model.js';
import { el } from './ui.js';

/** Everything flat about fishing: the bite alert, the reel gauge, the catch card and the fish log. */

const RING_SIZE = 190;
const TAU = Math.PI * 2;

// -- Bite alert and input catcher --

/** @type {HTMLElement | null} */
let catcher = null;
/** @type {HTMLElement | null} */
let bang = null;

/**
 * Full-screen touch / mouse target, up only while a fish is on.
 * @param {(down: boolean) => void} onHold
 */
export function buildCatcher(onHold) {
  catcher = el('div', 'fish-catcher');
  catcher.hidden = true;
  catcher.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onHold(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) catcher.addEventListener(type, () => onHold(false));
  bang = el('div', 'fish-bang', '!');
  bang.hidden = true;
  bang.setAttribute('aria-hidden', 'true');
  document.body.append(catcher, bang);
}

export function showCatcher(/** @type {boolean} */ on) {
  if (catcher) catcher.hidden = !on;
}

export function showBang(/** @type {boolean} */ on) {
  if (bang) bang.hidden = !on;
}

// -- Reel gauge --

/** @type {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D } | null} */
let gauge = null;

export function buildGauge() {
  const canvas = /** @type {HTMLCanvasElement} */ (el('canvas', 'fish-gauge'));
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.height = RING_SIZE * scale;
  canvas.hidden = true;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Reel: hold to pull the fish in, let go when it runs');
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.scale(scale, scale);
  document.body.appendChild(canvas);
  gauge = { canvas, ctx };
}

export function showGauge(/** @type {boolean} */ on) {
  if (gauge) gauge.canvas.hidden = !on;
}

function arc(ctx, r, from, to, width, style) {
  ctx.beginPath();
  ctx.arc(0, 0, r, from, to);
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.stroke();
}

/** Tiny fish glyph, swimming clockwise. */
function glyph(ctx, x, y, angle, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(1, 0, 10, 6.5, 0, 0, TAU);
  ctx.moveTo(-6, 0);
  ctx.lineTo(-15, -7);
  ctx.lineTo(-15, 7);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(5.5, -1.5, 1.6, 0, TAU);
  ctx.fillStyle = '#1b1430';
  ctx.fill();
  ctx.restore();
}

/**
 * @param {{ progress: number, tension: number, running: boolean, warning: boolean, holding: boolean, touch: boolean, time: number }} s
 */
export function drawGauge({ progress, tension, running, warning, holding, touch, time }) {
  if (!gauge) return;
  const { ctx } = gauge;
  const danger = running || warning;
  const shake = running ? 2.2 * (0.4 + tension) : 0;
  ctx.clearRect(0, 0, RING_SIZE, RING_SIZE);
  ctx.save();
  ctx.translate(RING_SIZE / 2 + Math.sin(time * 61) * shake, RING_SIZE / 2 + Math.cos(time * 53) * shake);
  ctx.lineCap = 'round';

  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, TAU);
  ctx.fillStyle = 'rgba(27, 20, 48, 0.82)';
  ctx.fill();

  // Outer ring: how close the fish is.
  const start = -Math.PI / 2;
  const end = start + TAU * Math.max(0.001, progress);
  arc(ctx, 78, 0, TAU, 13, 'rgba(27, 20, 48, 0.62)');
  arc(ctx, 78, start, end, 9, '#8ef0b0');
  glyph(ctx, Math.cos(end) * 78, Math.sin(end) * 78, end + Math.PI / 2, danger ? '#ff7d8d' : '#fff6ee');

  // Inner gauge: line tension, open at the bottom.
  const from = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  arc(ctx, 53, from, from + sweep, 6, 'rgba(255, 236, 220, 0.16)');
  arc(ctx, 53, from + sweep * 0.8, from + sweep, 6, 'rgba(255, 125, 141, 0.4)');
  const color = tension > 0.8 ? '#ff7d8d' : tension > 0.5 ? '#ff9d6c' : '#8fe3ff';
  if (tension > 0.01) arc(ctx, 53, from, from + sweep * Math.min(1, tension), 6, color);

  const font = getFont();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = danger ? '#ff9aa6' : '#fff6ee';
  ctx.font = `800 ${danger ? 23 : 21}px ${font}`;
  ctx.fillText(danger ? 'Let go' : holding ? 'Reeling' : 'Hold', 0, -3);
  ctx.fillStyle = 'rgba(255, 246, 238, 0.68)';
  ctx.font = `600 11px ${font}`;
  ctx.fillText(danger ? 'It’s running' : touch ? 'anywhere' : 'E or mouse', 0, 17);
  ctx.restore();
}

let fontFamily = '';
/** Canvas can't resolve CSS variables, so read the token once. */
function getFont() {
  fontFamily ||= getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || 'system-ui';
  return fontFamily;
}

// -- Catch card --

/** @type {HTMLElement | null} */
let card = null;

export function hideCard() {
  card?.remove();
  card = null;
}

const ordinal = (/** @type {number} */ n) => (n === 1 ? 'Biggest' : `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} biggest`);

/**
 * @param {{ fish: string, size: number, isNew: boolean, isBest: boolean, place: number, dust: number, xp: number, best: number, found: number, of: number }} c
 * @param {{ onAgain: () => void, onLog: () => void, onClose: () => void, touch: boolean }} actions
 */
export function showCard(c, { onAgain, onLog, onClose, touch }) {
  const fish = fishById(c.fish);
  if (!fish) return;
  hideCard();
  card = el('section', `fish-card fish-card--${fish.rarity}`);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `You caught: ${fish.name}`);

  const badges = el('div', 'fish-card__badges');
  badges.append(el('span', 'fish-rarity', RARITIES[fish.rarity].label));
  if (c.isNew) badges.append(el('span', 'fish-badge fish-badge--new', 'New species'));
  if (c.isBest) badges.append(el('span', 'fish-badge', 'Personal best'));
  if (c.place > 0 && c.place <= 3) badges.append(el('span', 'fish-badge', `${ordinal(c.place)} today`));

  const facts = el('div', 'fish-card__facts');
  facts.append(el('span', 'fish-card__size', formatSize(c.size)), el('span', 'dust', `+${c.dust}`), el('span', 'dim', `+${c.xp} xp`));
  if (!c.isNew && !c.isBest) facts.append(el('span', 'dim', `Best ${formatSize(c.best)}`));

  const again = /** @type {HTMLButtonElement} */ (el('button', 'btn', 'Cast again'));
  if (!touch) again.append(el('kbd', '', 'E'));
  const log = /** @type {HTMLButtonElement} */ (el('button', 'btn btn--quiet', `Fish log ${c.found}/${c.of}`));
  const close = /** @type {HTMLButtonElement} */ (el('button', 'panel__close fish-card__close', '×'));
  close.setAttribute('aria-label', 'Put the rod away');
  close.addEventListener('click', onClose);
  again.type = log.type = close.type = 'button';
  again.addEventListener('click', onAgain);
  log.addEventListener('click', onLog);
  const row = el('div', 'fish-card__actions');
  row.append(again, log);

  card.append(close, badges, el('h2', 'fish-card__name', fish.name), el('p', 'fish-card__blurb', fish.blurb), facts, row);
  document.body.appendChild(card);
}

// -- Fish log --

/** @type {Map<string, HTMLCanvasElement>} */
const portraits = new Map();
/** @type {string[]} */
let toDraw = [];

function portrait(/** @type {import('../shared/fish.js').Fish} */ fish) {
  let canvas = portraits.get(fish.id);
  if (!canvas) {
    canvas = /** @type {HTMLCanvasElement} */ (el('canvas', 'fish-tile__art'));
    canvas.width = 256;
    canvas.height = 160;
    portraits.set(fish.id, canvas);
    toDraw.push(fish.id);
  }
  return canvas;
}

/** Draw at most one waiting portrait. Call once per frame while the log is open. */
export function drawNextPortrait() {
  const id = toDraw.shift();
  const fish = id && fishById(id);
  if (fish) drawPortrait(fish, /** @type {HTMLCanvasElement} */ (portraits.get(id)));
}

/** @typedef {Record<string, { n: number, best: number }>} FishLog */

function tile(/** @type {import('../shared/fish.js').Fish} */ fish, /** @type {{ n: number, best: number } | undefined} */ entry) {
  const t = el('li', `fish-tile fish-card--${fish.rarity}${entry ? '' : ' is-unknown'}`);
  t.append(portrait(fish));
  t.append(el('strong', 'fish-tile__name', entry ? fish.name : '???'));
  if (entry) {
    t.append(el('span', 'fish-tile__note', fish.blurb));
    t.append(el('span', 'fish-tile__stat', `${formatSize(entry.best)} · ×${entry.n}`));
  } else {
    t.append(el('span', 'fish-tile__note', hintFor(fish)));
    t.append(el('span', 'fish-rarity', RARITIES[fish.rarity].label));
  }
  return t;
}

function boardList(/** @type {{ pid: string, name: string, fish: string, size: number }[]} */ board, /** @type {string} */ myPid) {
  const list = el('ol', 'fish-board');
  for (const entry of board.slice(0, 5)) {
    const row = el('li', entry.pid === myPid ? 'is-me' : '');
    row.append(
      el('span', 'fish-board__name', entry.name),
      el('span', 'dim', fishById(entry.fish)?.name ?? ''),
      el('span', 'fish-board__size', formatSize(entry.size))
    );
    list.append(row);
  }
  return list;
}

/** @param {FishLog} log @param {{ pid: string, name: string, fish: string, size: number }[]} board @param {string} myPid */
export function buildLog(log, board, myPid) {
  const root = el('div', 'fish-log');
  const found = FISH.filter((f) => log[f.id]).length;
  const meter = el('div', 'fish-log__meter');
  const fill = el('i');
  fill.style.width = `${(found / FISH.length) * 100}%`;
  meter.append(fill);
  root.append(el('p', 'fish-log__count', `${found} of ${FISH.length} species found`), meter);

  root.append(el('h3', 'fish-log__heading', 'Biggest today'));
  root.append(board.length ? boardList(board, myPid) : el('p', 'dim', 'Nobody has landed one yet today. The top spot is yours to take.'));

  for (const [title, water] of [['Lake', 'lake'], ['Sea', 'sea'], ['Anywhere', '']]) {
    const group = FISH.filter((f) => (f.where.length > 1 ? '' : f.where[0]) === water);
    const list = el('ul', 'fish-log__grid');
    list.append(...group.map((f) => tile(f, log[f.id])));
    root.append(el('h3', 'fish-log__heading', title), list);
  }
  return root;
}
