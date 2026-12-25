// @ts-check
import { state } from './state.js';
import { actions } from './input.js';
import { isTyping, onKey } from './ui.js';
import { orbitBy, zoomBy } from './camera.js';
import { loadMoveKeys } from './key-scheme.js';
import { CAMERA_ORBIT_SENSITIVITY, CAMERA_ORBIT_SENSITIVITY_TOUCH } from './constants.js';

/**
 * Keyboard, plus looking around by dragging anywhere on the world: one pointer
 * (mouse or finger) orbits, two pinch to zoom, the wheel zooms.
 */

/** Active drags on the canvas. @type {Map<number, { x: number, y: number }>} */
const drags = new Map();
let pinch = 0;

function clearStuckInput() {
  state.keys = {};
  state.isPointerDown = false;
  drags.clear();
  state.moveInput.x = 0;
  state.moveInput.z = 0;
}

function pinchDistance() {
  const [a, b] = drags.values();
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function onKeyDown(/** @type {KeyboardEvent} */ e) {
  if (isTyping(e.target) || state.gameState !== 'EXPLORING') return;
  // ⌘ and Ctrl shortcuts swallow their keyup, which would leave the player running.
  if (e.metaKey || e.ctrlKey) return;
  // Someone tabbing through the HUD means "press this button", not "jump".
  if (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return;
  state.keys[e.code] = true;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) actions.jumpQueued = true;
  } else if (e.code.startsWith('Arrow')) {
    e.preventDefault();
  }
}

function bindDrag(/** @type {HTMLElement} */ canvas) {
  canvas.style.touchAction = 'none';
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (state.gameState !== 'EXPLORING') return;
    if (isTyping()) /** @type {HTMLElement} */ (document.activeElement).blur();
    drags.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drags.size === 2) pinch = pinchDistance();
    state.isPointerDown = true;
  });
  window.addEventListener('pointermove', (e) => {
    const from = drags.get(e.pointerId);
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    from.x = e.clientX;
    from.y = e.clientY;
    if (drags.size >= 2) {
      const d = pinchDistance();
      if (pinch > 0 && d > 0) zoomBy(pinch / d);
      pinch = d;
      return;
    }
    const k = e.pointerType === 'touch' ? CAMERA_ORBIT_SENSITIVITY_TOUCH * 0.6 : CAMERA_ORBIT_SENSITIVITY;
    orbitBy(-dx * k, dy * k * 0.75);
  });
  const release = (/** @type {PointerEvent} */ e) => {
    drags.delete(e.pointerId);
    state.isPointerDown = drags.size > 0;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    // ctrlKey marks a trackpad pinch, which reports much smaller deltas.
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomBy(Math.exp(px * (e.ctrlKey ? 0.01 : 0.0011)));
  }, { passive: false });
}

export function setupPlayerControls() {
  loadMoveKeys();
  // BFCache restore (e.g. back from a portal): keyup never fired for held keys
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) clearStuckInput();
  });
  // Tab lost focus (e.g. portal opened in new tab): clear held keys so player stops moving
  window.addEventListener('blur', clearStuckInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearStuckInput(); });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', (e) => {
    state.keys[e.code] = false;
    // While ⌘ is down a Mac never reports other keys coming up.
    if (e.key === 'Meta') state.keys = {};
  });
  if (state.renderer) bindDrag(state.renderer.domElement);
}
