// @ts-check
import { state } from './state.js';
import { actions } from './input.js';
import { on } from './bus.js';
import { el } from './ui.js';

/**
 * Touch: joystick on the left (push it all the way to sprint), Jump on
 * the right. Looking around and pinching happen on the world itself, see controls.js.
 */

const JOYSTICK_RADIUS = 42; // max knob travel from centre (px)
const DEAD_ZONE = 0.12;
const HAPTIC_MS = 8;

const JUMP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 6-6 6 6M6 18l6-6 6 6"/></svg>';
const DIVE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l13 13M18.5 10v8.5H10"/></svg>';

export function initMobileControls() {
  if (matchMedia('(pointer: coarse)').matches) {
    enableTouch();
    return;
  }
  // Touchscreen laptops: stay out of the way until someone actually touches.
  const onFirstTouch = (/** @type {PointerEvent} */ e) => {
    if (e.pointerType !== 'touch') return;
    window.removeEventListener('pointerdown', onFirstTouch, true);
    enableTouch();
  };
  window.addEventListener('pointerdown', onFirstTouch, true);
}

function enableTouch() {
  state.isTouchDevice = true;
  const container = document.getElementById('mobile-controls');
  const zone = document.getElementById('joystick-zone');
  const knob = document.getElementById('joystick-knob');
  if (!container || !zone || !knob) return;
  container.classList.add('visible');
  document.body.classList.add('has-touch-controls');
  bindJoystick(zone, knob);
  container.append(createJumpButton(), createDiveButton());
}

function bindJoystick(/** @type {HTMLElement} */ zone, /** @type {HTMLElement} */ knob) {
  /** @type {number | null} */
  let pointer = null;
  let centreX = 0;
  let centreY = 0;

  const move = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== pointer) return;
    let x = (e.clientX - centreX) / JOYSTICK_RADIUS;
    let y = (e.clientY - centreY) / JOYSTICK_RADIUS;
    const tilt = Math.hypot(x, y);
    if (tilt > 1) {
      x /= tilt;
      y /= tilt;
    }
    knob.style.transform = `translate(${x * JOYSTICK_RADIUS}px, ${y * JOYSTICK_RADIUS}px)`;
    zone.classList.toggle('is-sprinting', tilt > 0.95);
    const live = Math.min(tilt, 1) > DEAD_ZONE;
    state.moveInput.x = live ? x : 0;
    state.moveInput.z = live ? y : 0;
  };
  const end = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    knob.style.transform = '';
    zone.classList.remove('is-active', 'is-sprinting');
    state.moveInput.x = 0;
    state.moveInput.z = 0;
  };
  zone.addEventListener('pointerdown', (e) => {
    if (pointer !== null) return;
    pointer = e.pointerId;
    zone.setPointerCapture(pointer);
    const rect = zone.getBoundingClientRect();
    centreX = rect.left + rect.width / 2;
    centreY = rect.top + rect.height / 2;
    zone.classList.add('is-active');
    move(e);
  });
  zone.addEventListener('pointermove', move);
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
}

/** Button that reports press and release, even when the thumb slides off it. */
function holdButton(/** @type {string} */ className, /** @type {string} */ icon, /** @type {string} */ label, /** @type {(down: boolean) => void} */ onHold) {
  const b = /** @type {HTMLButtonElement} */ (el('button', `touch-btn ${className}`));
  b.type = 'button';
  b.innerHTML = icon;
  b.setAttribute('aria-label', label);
  b.addEventListener('pointerdown', (e) => {
    b.setPointerCapture(e.pointerId);
    b.classList.add('is-down');
    navigator.vibrate?.(HAPTIC_MS);
    onHold(true);
  });
  const up = () => {
    b.classList.remove('is-down');
    onHold(false);
  };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

function createJumpButton() {
  return holdButton('touch-btn--jump', JUMP_ICON, 'Jump. Hold in the air to glide', (down) => {
    actions.touchJump = down;
    if (down) actions.jumpQueued = true;
  });
}

/** Only there while you're gliding: tips the nose down. */
function createDiveButton() {
  const button = holdButton('touch-btn--dive', DIVE_ICON, 'Dive', (down) => { actions.touchDive = down; });
  button.hidden = true;
  on('local:glide', (/** @type {{ on: boolean }} */ e) => {
    actions.touchDive = false;
    button.hidden = !e.on;
  });
  return button;
}
