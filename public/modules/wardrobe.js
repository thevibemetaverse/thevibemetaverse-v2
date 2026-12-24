// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { burst } from './fx.js';
import { playSfx } from './audio.js';
import { onNet, sendNet } from './net.js';
import { addDockButton, el, onKey, toast, togglePanel } from './ui.js';
import { COSMETICS } from './constants.js';
import { ITEMS, SLOTS, itemById } from '../shared/catalog.js';
import { closeStudio, drawQueuedPreviews, previewCanvas } from './cosmetics-preview.js';
import { stopTryingOn, tryOn } from './cosmetics-outfits.js';
import { progress } from './progress-state.js';

/** The wardrobe: tap anything to see it on yourself; the server only hears about buying and wearing. */

const ICON = '<svg viewBox="0 0 24 24"><path d="M12 8.6V7.7a2.2 2.2 0 1 0-2.2-2.2"/><path d="M12 8.6 3.8 14.7c-1.2.9-.6 2.8.9 2.8h14.6c1.5 0 2.1-1.9.9-2.8z"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="11" width="13" height="9" rx="2.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>';
const BUY_ERRORS = {
  owned: 'You already own that',
  streak: 'That one comes from showing up',
  level: 'That unlocks at a higher level',
  dust: 'Not enough stardust yet',
};
/** Where a slot's items can be seen, for the ones you can't see standing still. */
const SEEN_WHEN = { trail: 'Walk around to see it.', glider: 'Shows when you glide.', board: 'Shows on your hoverboard.' };

/** @typedef {import('../shared/catalog.js').Item} Item */

/** @type {HTMLButtonElement | null} */
let dockButton = null;
/** @type {import('../shared/catalog.js').Slot} */
let tab = 'hat';
/** @type {Item | null} */
let selected = null;
let open = false;

const root = el('div', 'wardrobe');
const tabs = el('div', 'wardrobe__tabs');
const grid = el('div', 'wardrobe__grid');
const detail = el('div', 'wardrobe__detail');

const owns = (/** @type {Item} */ item) => progress.owned.includes(item.id);
const wears = (/** @type {Item} */ item) => progress.equipped[item.slot] === item.id;
const lockedByLevel = (/** @type {Item} */ item) => !!item.level && state.wallet.level < item.level;

// ── Mirror: turn the camera to face you, and slide you out from behind the panel ──

/** @type {{ angle: number, pitch: number, distance: number, x: number, z: number } | null} */
let before = null;
/** Pixels the picture is shifted by, easing toward its goal. */
const shift = { x: 0, y: 0, goalX: 0, goalY: 0 };

function measureShift() {
  const panel = root.closest('.panel');
  if (!open || !panel) {
    shift.goalX = shift.goalY = 0;
    return;
  }
  const box = panel.getBoundingClientRect();
  const sheet = box.width > window.innerWidth * 0.8; // phones: the panel is a bottom sheet
  shift.goalX = sheet ? 0 : (window.innerWidth - box.left) / 2;
  shift.goalY = sheet ? (window.innerHeight - box.top) / 2 : 0;
}

function faceMirror() {
  const s = /** @type {any} */ (state); // orbitPitch belongs to camera.js
  if (!state.player) return;
  const { x, z } = state.player.position;
  before = { angle: state.orbitAngle, pitch: s.orbitPitch, distance: state.orbitDistance, x, z };
  const turn = state.player.rotation.y + 0.32 - state.orbitAngle;
  state.orbitAngle += THREE.MathUtils.euclideanModulo(turn + Math.PI, Math.PI * 2) - Math.PI;
  s.orbitPitch = 0.12;
  state.orbitDistance = innerHeight > innerWidth ? COSMETICS.MIRROR_DISTANCE_PORTRAIT : COSMETICS.MIRROR_DISTANCE;
  s.lastLookAt = performance.now();
}

function leaveMirror() {
  if (!before || !state.player) return;
  const s = /** @type {any} */ (state);
  const { x, z } = state.player.position;
  state.orbitDistance = before.distance;
  s.orbitPitch = before.pitch;
  // If they wandered off meanwhile, the camera is already where they want it.
  if (Math.hypot(x - before.x, z - before.z) < 4) state.orbitAngle = before.angle;
  before = null;
}

function easeShift(/** @type {number} */ delta) {
  const { camera, renderer } = state;
  if (!camera || renderer?.xr?.isPresenting) return;
  if (!shift.goalX && !shift.goalY && !shift.x && !shift.y) return;
  const k = 1 - Math.exp((-4 * delta) / COSMETICS.MIRROR_SECONDS);
  shift.x += (shift.goalX - shift.x) * k;
  shift.y += (shift.goalY - shift.y) * k;
  if (!shift.goalX && !shift.goalY && Math.abs(shift.x) + Math.abs(shift.y) < 1) {
    shift.x = shift.y = 0;
    camera.clearViewOffset();
    return;
  }
  const { innerWidth: w, innerHeight: h } = window;
  camera.setViewOffset(w, h, shift.x, shift.y, w, h);
}

// ── Grid ────────────────────────────────────────────────────

/** @param {Item} item */
function cardFoot(item) {
  const foot = el('span', 'item__foot');
  if (wears(item)) foot.append(el('span', 'item__on', 'Wearing'));
  else if (owns(item)) foot.append(el('span', 'dim', 'Yours'));
  else if (item.streak || lockedByLevel(item)) {
    foot.classList.add('item__foot--locked');
    foot.innerHTML = ICON_LOCK;
    foot.append(el('span', '', item.streak ? `Day ${item.streak}` : `Level ${item.level}`));
  } else {
    foot.append(el('span', `dust${state.wallet.dust < item.price ? ' is-short' : ''}`, item.price.toLocaleString('en')));
  }
  return foot;
}

/** @param {Item} item */
function card(item) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'item'));
  b.type = 'button';
  b.classList.toggle('is-worn', wears(item));
  b.classList.toggle('is-selected', selected === item);
  b.classList.toggle('is-locked', !owns(item) && (!!item.streak || lockedByLevel(item)));
  b.setAttribute('aria-pressed', String(selected === item));
  b.append(previewCanvas(item), el('span', 'item__name', item.name), cardFoot(item));
  b.dataset.item = item.id;
  b.addEventListener('click', (e) => {
    if (e.detail) b.blur(); // clicked, not keyed: hand Space back to jumping
    pick(item);
  });
  return b;
}

/** Yours: on it goes, or off again. Not yours: try it on. */
function pick(/** @type {Item} */ item) {
  selected = item;
  if (owns(item)) {
    stopTryingOn();
    sendNet({ type: 'equip', slot: item.slot, id: wears(item) ? null : item.id });
  } else {
    tryOn(item.slot, item.id);
  }
  playSfx('click');
  render();
}

// ── The bar under the grid ──────────────────────────────────

/** @param {Item} item @returns {HTMLButtonElement} */
function action(item) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'btn'));
  b.type = 'button';
  const short = item.price - state.wallet.dust;
  if (wears(item) || owns(item)) {
    b.textContent = wears(item) ? 'Take it off' : 'Wear it';
    if (wears(item)) b.classList.add('btn--quiet');
    b.addEventListener('click', () => sendNet({ type: 'equip', slot: item.slot, id: wears(item) ? null : item.id }));
  } else if (item.streak || lockedByLevel(item) || short > 0) {
    b.disabled = true;
    b.classList.add('btn--quiet');
    b.textContent = item.streak ? `Visit ${item.streak} days in a row` : lockedByLevel(item) ? `Reach level ${item.level}` : `${short.toLocaleString('en')} more to go`;
  } else {
    b.textContent = `Buy for ${item.price.toLocaleString('en')}`;
    b.addEventListener('click', () => {
      b.disabled = true;
      sendNet({ type: 'buy', id: item.id });
    });
  }
  return b;
}

function renderDetail() {
  if (!selected) {
    detail.replaceChildren(el('p', 'wardrobe__blurb dim', 'Tap anything to try it on.'));
    return;
  }
  const words = el('div', 'wardrobe__words');
  const note = SEEN_WHEN[selected.slot];
  words.append(el('div', 'wardrobe__name', selected.name), el('p', 'wardrobe__blurb dim', note ? `${selected.blurb} ${note}` : selected.blurb));
  detail.replaceChildren(words, action(selected));
}

function render() {
  if (!open) return;
  const focused = /** @type {HTMLElement | null} */ (document.activeElement)?.dataset.item;
  tabs.replaceChildren(...SLOTS.map((s) => {
    const b = /** @type {HTMLButtonElement} */ (el('button', 'tab', s.name));
    b.type = 'button';
    b.classList.toggle('is-active', s.id === tab);
    b.setAttribute('aria-pressed', String(s.id === tab));
    b.addEventListener('click', () => {
      tab = s.id;
      selected = itemById(progress.equipped[tab]) ?? null;
      stopTryingOn();
      render();
      grid.scrollTop = 0;
    });
    return b;
  }));
  grid.replaceChildren(...ITEMS.filter((item) => item.slot === tab).map(card));
  renderDetail();
  if (focused) /** @type {HTMLElement | null} */ (grid.querySelector(`[data-item="${focused}"]`))?.focus({ preventScroll: true });
}

export function toggleWardrobe() {
  selected = itemById(progress.equipped[tab]) ?? null;
  const opened = togglePanel({
    id: 'wardrobe',
    title: 'Wardrobe',
    content: root,
    onClose: () => {
      open = false;
      dockButton?.classList.remove('is-active');
      measureShift();
      leaveMirror();
      stopTryingOn();
      closeStudio();
    },
  });
  if (!opened) return;
  open = true;
  dockButton?.classList.add('is-active');
  root.closest('.panel')?.classList.add('panel--wardrobe');
  render();
  measureShift();
  faceMirror();
}

function celebratePurchase() {
  playSfx('reward');
  if (!state.player) return;
  const { x, y, z } = state.player.position;
  burst({ position: { x, y: y + 7, z }, count: 60, color: [0xffd977, 0xff9d6c, 0xb79bff], speed: 20, size: 0.7, life: 1, gravity: 6 });
}

export function initWardrobe() {
  root.append(tabs, grid, detail);
  dockButton = addDockButton({ id: 'wardrobe', icon: ICON, label: 'Wardrobe', key: 'C', onClick: toggleWardrobe });
  onKey('KeyC', toggleWardrobe);
  on('wallet', render);
  on('resize', measureShift);
  window.addEventListener('resize', measureShift);
  onNet('progress', (msg) => {
    if (msg.bought) {
      stopTryingOn();
      celebratePurchase();
    }
    render();
  });
  onNet('buy_failed', (msg) => {
    toast(BUY_ERRORS[msg.error] ?? 'That didn’t go through', { kind: 'bad' });
    render();
  });
}

/** @param {number} delta */
export function updateWardrobe(delta) {
  easeShift(delta);
  if (open) drawQueuedPreviews();
}
