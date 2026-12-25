// @ts-check
import { state } from './state.js';
import { MAX_PIXEL_RATIO } from './constants.js';
import { emit } from './bus.js';

/**
 * Picks a tier at boot, then trades resolution for frame rate while playing.
 * `?quality=low|medium|high` overrides detection.
 *
 * Tier is fixed for the session — read `state.quality` at init to size buffers.
 */
const SAMPLE_FRAMES = 60;
const MIN_PIXEL_RATIO = 0.6;
const SLOW_MS = 21;
const FAST_MS = 14;

/** Whether the scene is drawn into the HDR buffer (postfx.js) rather than straight to the screen. */
export const isPostFxActive = () => state.quality !== 'low' && !state.renderer?.xr?.isPresenting;

let frames = 0;
let elapsed = 0;
let ratio = 1;
let ceiling = 1;
let calmWindows = 0;

export function initQuality() {
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced === 'low' || forced === 'medium' || forced === 'high') {
    state.quality = forced;
  } else {
    const cores = navigator.hardwareConcurrency || 4;
    const touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
    state.quality = touch ? (cores >= 6 ? 'medium' : 'low') : cores >= 8 ? 'high' : 'medium';
  }
  const cap = { low: 1, medium: 1.5, high: MAX_PIXEL_RATIO }[state.quality];
  ceiling = Math.min(window.devicePixelRatio || 1, cap);
  ratio = ceiling;
  state.renderer?.setPixelRatio(ratio);
}

/** @param {number} rawDelta - unclamped seconds since last frame */
export function updateQuality(rawDelta) {
  if (state.renderer?.xr?.isPresenting || rawDelta > 0.25) return; // tab was hidden, or XR owns resolution
  frames++;
  elapsed += rawDelta;
  if (frames < SAMPLE_FRAMES) return;
  const ms = (elapsed / frames) * 1000;
  frames = 0;
  elapsed = 0;

  let next = ratio;
  if (ms > SLOW_MS) {
    next = Math.max(MIN_PIXEL_RATIO, ratio * 0.85);
    calmWindows = 0;
  } else if (ms < FAST_MS && ratio < ceiling) {
    // Climb back slowly so we don't oscillate around the threshold.
    if (++calmWindows >= 5) {
      next = Math.min(ceiling, ratio * 1.1);
      calmWindows = 0;
    }
  }
  if (Math.abs(next - ratio) < 0.01) return;
  ratio = next;
  state.renderer?.setPixelRatio(ratio);
  emit('resize');
}
