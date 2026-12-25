// @ts-check
import { state } from './state.js';

/**
 * Which keys walk and which turn the camera: arrows and WASD, one each. Chosen in the menu under Settings and kept in
 * this browser.
 */

/** @typedef {'arrows' | 'wasd'} KeySet */

const SCHEME_KEY = 'vibe:move-keys';
/** Left, right, up, down. @type {Record<KeySet, string[]>} */
const CODES = {
  arrows: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
  wasd: ['KeyA', 'KeyD', 'KeyW', 'KeyS'],
};

export const otherKeys = (/** @type {KeySet} */ set) => (set === 'arrows' ? 'wasd' : 'arrows');

/** What's held right now, -1 to 1 each way. */
const axes = (/** @type {KeySet} */ set) => {
  const [left, right, up, down] = CODES[set].map((code) => (state.keys[code] ? 1 : 0));
  return { right: right - left, up: up - down };
};
export const moveKeys = () => axes(state.moveKeys);
export const lookKeys = () => axes(otherKeys(state.moveKeys));
export const moveKeyHeld = () => CODES[state.moveKeys].some((code) => state.keys[code]);

export function setMoveKeys(/** @type {KeySet} */ set) {
  state.moveKeys = set;
  try { localStorage.setItem(SCHEME_KEY, set); } catch { /* storage blocked: it lasts for this visit */ }
}

export function loadMoveKeys() {
  try {
    if (localStorage.getItem(SCHEME_KEY) === 'wasd') state.moveKeys = 'wasd';
  } catch { /* storage blocked: the default will do */ }
}
