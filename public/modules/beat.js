// @ts-check
import { serverNow } from './net.js';

/**
 * The world's musical clock. 120 bpm derived from the server clock, so every
 * speaker, light and dancer in the world is on the same beat.
 */
export const BEAT_MS = 500;
export const STEP_MS = BEAT_MS / 4;
export const BEATS_PER_BAR = 4;
/** The Pulse track runs in 32-bar cycles: drop on bar 0, breakdown at 24, build-up at 28. */
export const BARS_PER_CYCLE = 32;
export const BREAK_BAR = 24;
export const BUILD_BAR = 28;

const CYCLE_BEATS = BEATS_PER_BAR * BARS_PER_CYCLE;

const now = { beat: 0, phase: 0, bar: 0, time: 0, cycle: 0 };

/**
 * Shared object, refreshed on every call — read it immediately.
 * @returns {{ beat: number, phase: number, bar: number, time: number, cycle: number }}
 *   beat 0–3 within the bar · phase 0–1 within the beat · bar 0–31 within the cycle ·
 *   time = beats since the drop (0–128, fractional) · cycle = integer count of cycles
 */
export function getBeat() {
  const beats = serverNow() / BEAT_MS;
  now.cycle = Math.floor(beats / CYCLE_BEATS);
  now.time = beats - now.cycle * CYCLE_BEATS;
  const whole = Math.floor(now.time);
  now.phase = now.time - whole;
  now.beat = whole % BEATS_PER_BAR;
  now.bar = Math.floor(whole / BEATS_PER_BAR);
  return now;
}
