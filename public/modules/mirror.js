// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { addInteractable } from './interact.js';
import { houses } from './build-house.js';
import { mayWear, myLook, wear } from './clothes.js';
import { setNametagsHidden } from './nametag.js';
import { surfaceBelow } from './physics.js';
import { teleportPlayer, turnTo } from './player.js';
import { el } from './ui.js';
import { BY_KEY } from '../shared/pieces.js';
import { WARDROBE } from '../shared/clothes.js';

/**
 * Changing clothes at a mirror. You see what the mirror sees, and one line under it says what you're trying on:
 * left and right for the next one, up and down for the next garment.
 */

const REACH = 9;
/** How far in front of the glass you stand, and how high its eye is. */
const STAND = 9;
const EYE = 7.2;
const SCAN_SECONDS = 0.4;

const spot = new THREE.Vector3(0, -1e6, 0);
const glass = new THREE.Vector3();
const front = new THREE.Vector3();
const look = new THREE.Vector3();
let since = 0;
let near = false;
let part = 0;
/** @type {HTMLElement} */
let line;
/** @type {HTMLElement} */
let garment;
/** @type {HTMLElement} */
let choice;
/** The first time only. @type {HTMLElement} */
let hint;
const isOpen = () => state.cameraOverride === frame;

/** The closest mirror in any house here. */
function find() {
  near = false;
  const p = state.player?.position;
  if (!p) return;
  let best = (REACH + STAND) ** 2;
  for (const h of houses) {
    if (Math.hypot(h.at.x - p.x, h.at.z - p.z) > 200) continue;
    for (const piece of h.pieces) {
      if (piece?.t !== BY_KEY.mirror.id) continue;
      const at = h.toWorld(piece.x, piece.y, piece.z);
      const d = at.distanceToSquared(p);
      if (d >= best) continue;
      best = d;
      near = true;
      const a = h.at.yaw + (piece.turn % 24) * (Math.PI / 12);
      glass.copy(at);
      front.set(Math.sin(a), 0, Math.cos(a));
      spot.copy(at).addScaledVector(front, STAND * 0.6);
    }
  }
}

/** What to do once they're done looking. @type {(() => void) | undefined} */
let after;

/** From inside the glass. */
function frame(/** @type {THREE.PerspectiveCamera} */ camera) {
  const p = state.player?.position ?? spot;
  camera.position.copy(glass).addScaledVector(front, 0.4);
  camera.position.y = p.y + EYE;
  look.set(p.x, p.y + 5.1, p.z);
  camera.lookAt(look);
  camera.fov = camera.aspect > 1 ? 68 : 74;
  camera.updateProjectionMatrix();
}

function open() {
  if (!state.player) return;
  // Step up to it, unless there's something in the way of standing there.
  const p = state.player.position;
  const [x, z] = [glass.x + front.x * STAND, glass.z + front.z * STAND];
  if (Math.abs(surfaceBelow(x, z, glass.y + 2).y - glass.y) < 0.6) teleportPlayer(x, glass.y, z);
  begin();
}

/**
 * The same without a mirror: turn away from `behind`, and see yourself with it at your back. It starts on whatever you
 * were given that you aren't wearing yet.
 * @param {{ x: number, z: number }} behind @param {() => void} [then]
 */
export function lookAtYourself(behind, then) {
  const p = state.player?.position;
  if (!p || isOpen()) return;
  const a = Math.atan2(p.x - behind.x, p.z - behind.z);
  glass.set(p.x + Math.sin(a) * STAND, p.y, p.z + Math.cos(a) * STAND);
  front.set(-Math.sin(a), 0, -Math.cos(a));
  const given = WARDROBE.findIndex(({ options }, i) => offered(i) && options.some((o, n) => o.item && mayWear(i, n) && myLook()[i] !== n));
  part = given < 0 ? 0 : given;
  after = then;
  hint.textContent = state.isTouchDevice ? 'Tap the word for something else to change.' : 'Left and right to try things. Up and down for something else to change.';
  hint.hidden = false;
  begin();
}

function begin() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  turnTo(Math.atan2(glass.x - p.x, glass.z - p.z));
  state.keys = {};
  state.gameState = 'PROMPTING';
  state.cameraOverride = frame;
  setNametagsHidden(true);
  document.body.classList.add('is-close');
  line.hidden = false;
  show();
}

function close() {
  if (!isOpen()) return;
  line.hidden = true;
  document.body.classList.remove('is-close');
  state.cameraOverride = null;
  setNametagsHidden(false);
  // A moment later, so the key that closes it doesn't open it again.
  hint.hidden = true;
  setTimeout(() => { state.gameState = 'EXPLORING'; });
  const then = after;
  after = undefined;
  then?.();
}

/** Nothing to choose about the color of a jacket you aren't wearing, or hats before anyone's given you one. */
const offered = (/** @type {number} */ i) => (WARDROBE[i].id !== 'layer' || myLook()[0] > 0) && WARDROBE[i].options.some((o, n) => o.item && mayWear(i, n) || (n > 0 && !o.item));

function nextPart(/** @type {number} */ by) {
  do part = (part + by + WARDROBE.length) % WARDROBE.length; while (!offered(part));
  show();
}
function nextOption(/** @type {number} */ by) {
  const n = WARDROBE[part].options.length;
  let to = myLook()[part];
  do to = (to + by + n) % n; while (!mayWear(part, to));
  wear(part, to);
  show();
}
function show() {
  garment.textContent = WARDROBE[part].name;
  choice.textContent = WARDROBE[part].options[myLook()[part]].name;
}

/** @type {Record<string, () => void>} */
const KEYS = {
  ArrowLeft: () => nextOption(-1), KeyA: () => nextOption(-1), ArrowRight: () => nextOption(1), KeyD: () => nextOption(1),
  ArrowUp: () => nextPart(-1), KeyW: () => nextPart(-1), ArrowDown: () => nextPart(1), KeyS: () => nextPart(1),
  KeyE: close, Enter: close, Escape: close, Space: close,
};

/** @param {string} className @param {string} label @param {string} text @param {() => void} act */
function button(className, label, text, act) {
  const b = /** @type {HTMLButtonElement} */ (el('button', className, text));
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.addEventListener('click', act);
  return b;
}

export function initMirror() {
  line = el('div', 'mirror');
  line.hidden = true;
  line.setAttribute('role', 'group');
  line.setAttribute('aria-label', 'Clothes');
  garment = button('mirror__garment', 'Next garment', '', () => nextPart(1));
  choice = el('span', 'mirror__choice');
  choice.setAttribute('aria-live', 'polite');
  hint = el('p', 'mirror__hint');
  hint.hidden = true;
  line.append(
    hint, garment,
    button('mirror__step', 'Previous', '‹', () => nextOption(-1)), choice, button('mirror__step', 'Next', '›', () => nextOption(1)),
    button('mirror__done', 'Done', 'Done', close),
  );
  document.body.append(line);
  window.addEventListener('keydown', (e) => {
    if (!isOpen() || e.metaKey || e.ctrlKey || e.altKey || !KEYS[e.code]) return;
    if (document.activeElement instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')) return; // that's pressing the button
    e.preventDefault();
    e.stopImmediatePropagation();
    KEYS[e.code]();
  }, true);
  addInteractable({ position: spot, radius: REACH, label: 'Change clothes', enabled: () => near && !state.buildMode, onInteract: open });
}

export function updateMirror(/** @type {number} */ delta) {
  if (isOpen() || (since += delta) < SCAN_SECONDS) return;
  since = 0;
  find();
}
