// @ts-check
import { state } from './state.js';
import { onKey } from './ui.js';
import { whenLifted } from './mobile-controls.js';

/**
 * "Press E" interactions. The nearest enabled interactable in range gets the
 * prompt; E, the on-screen button, or a tap on the prompt triggers it.
 *
 * @typedef {Object} Interactable
 * @property {{ x: number, y: number, z: number }} position - live reference is fine
 * @property {number} radius
 * @property {string | (() => string)} label - verb first: "Cast a line"
 * @property {() => void} onInteract
 * @property {() => boolean} [enabled]
 * @property {boolean} [last] - only when nothing else is in reach
 */

/** @type {Set<Interactable>} */
const items = new Set();
/** @type {Interactable | null} */
let current = null;
let shownLabel = '';
/** @type {HTMLButtonElement | null} */
let promptEl = null;
/** @type {HTMLElement | null} */
let labelEl = null;

/** @param {Interactable} item @returns {() => void} unregister */
export function addInteractable(item) {
  items.add(item);
  return () => items.delete(item);
}

function trigger() {
  if (current && state.gameState === 'EXPLORING') current.onInteract();
}

export function initInteract() {
  promptEl = document.createElement('button');
  promptEl.id = 'interact-prompt';
  promptEl.type = 'button';
  promptEl.hidden = true;
  const key = document.createElement('kbd');
  key.textContent = 'E';
  labelEl = document.createElement('span');
  promptEl.append(key, labelEl);
  promptEl.addEventListener('click', trigger);
  document.body.appendChild(promptEl);
  onKey('KeyE', trigger);
}

/** @type {HTMLButtonElement | null} */
let holdEl = null;
let holdLabel = '';

/** The second prompt, for the T-pose. Hidden while the first one is up: one thing at a time. */
export function patchPrompt(/** @type {string} */ label) {
  const want = current ? '' : label;
  if (want === holdLabel || !holdEl) return;
  holdLabel = want;
  holdEl.hidden = !want;
  if (want) /** @type {HTMLElement} */ (holdEl.lastElementChild).textContent = want;
}

/** @param {(down: boolean) => void} onHold */
export function initHoldPrompt(onHold) {
  holdEl = document.createElement('button');
  holdEl.id = 'hold-prompt';
  holdEl.type = 'button';
  holdEl.hidden = true;
  const key = document.createElement('kbd');
  key.textContent = 'T';
  holdEl.append(key, document.createElement('span'));
  holdEl.addEventListener('pointerdown', (e) => {
    holdEl?.setPointerCapture(e.pointerId);
    onHold(true);
    whenLifted(e.pointerId, () => onHold(false));
  });
  document.body.appendChild(holdEl);
}

export function updateInteract() {
  if (!promptEl || !labelEl || !state.player) return;
  current = null;
  if (state.gameState === 'EXPLORING') {
    const p = state.player.position;
    let best = Infinity;
    for (const it of items) {
      const dx = it.position.x - p.x;
      const dy = it.position.y - p.y;
      const dz = it.position.z - p.z;
      const d2 = dx * dx + dy * dy * 0.5 + dz * dz;
      if (d2 > it.radius * it.radius || (it.last ? current : d2 >= best)) continue;
      if (it.enabled && !it.enabled()) continue;
      best = it.last ? Infinity : d2;
      current = it;
    }
  }
  const label = current ? (typeof current.label === 'function' ? current.label() : current.label) : '';
  if (label === shownLabel) return; // touch the DOM only on change
  shownLabel = label;
  promptEl.hidden = !label;
  if (label) labelEl.textContent = label;
}
