// @ts-check
import { DAY_LENGTH_MS, STAR_TURN_SECONDS } from '../modules/constants.js';

/** Numbers and sums that browser and server have to agree on. Pure. */

export const RING = Object.freeze({ x: 0, z: 48, r: 17.5, slots: 10, near: 3.6 });
/** How long each part of it takes, ms. */
export const RING_MS = Object.freeze({ close: 7_000, hold: 15_000, rest: 90_000 });
export const PAIR = Object.freeze({ min: 2, max: 14, stillMs: 6_000 });
export const LAMP_REACH = 11;

/** Same as env.phase. @param {number} ms - server clock */
export function phaseAt(ms) {
  const raw = (ms % DAY_LENGTH_MS) / DAY_LENGTH_MS;
  return raw < 0.64 ? (raw / 0.64) * 0.5 : 0.5 + ((raw - 0.64) / 0.36) * 0.5;
}
export const isNight = (/** @type {number} */ ms) => { const p = phaseAt(ms); return p > 0.55 && p < 0.95; };

/** Angle of slot `i`, radians, x = cos, z = sin. */
export const slotAngle = (/** @type {number} */ i) => (i / RING.slots) * Math.PI * 2;

const P = [0.25, 0.8, -0.55];
const PL = Math.hypot(P[0], P[1], P[2]);
/** The axis the stars turn about; sky.js uses the same one. */
export const POLE = Object.freeze(P.map((v) => v / PL));
export const starAngle = (/** @type {number} */ ms) => (((ms / 1000) % STAR_TURN_SECONDS) / STAR_TURN_SECONDS) * Math.PI * 2;

/** `v` turned by `a` about the pole. @param {number[]} v @param {number} a */
export function aboutPole([x, y, z], a) {
  const [px, py, pz] = POLE;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const d = (px * x + py * y + pz * z) * (1 - c);
  return [x * c + (py * z - pz * y) * s + px * d, y * c + (pz * x - px * z) * s + py * d, z * c + (px * y - py * x) * s + pz * d];
}

const DAY_MS = 86_400_000;
/** Seconds past the nearest 9:40, morning or evening. @param {number} ms */
export function lateBy(ms) {
  const half = DAY_MS / 2;
  const t = (((ms - (9 * 60 + 40) * 60_000) % half) + half) % half;
  return (t > half / 2 ? t - half : t) / 1000;
}

/** From the water to the middle of the stones, in strides. */
export const WALK = Object.freeze({ every: 3, start: 0.68 * DAY_LENGTH_MS + 90_000, stepMs: 1_900, stride: 4.3, dryMs: 75_000 });
/** Seconds into tonight's walk, or -1 on most nights. @param {number} ms */
export function walkAt(ms) {
  const day = Math.floor(ms / DAY_LENGTH_MS);
  let h = Math.imul(day, 374761393) ^ 0x2f6e2b1;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  if (((h ^ (h >>> 16)) >>> 0) % WALK.every) return -1;
  const t = (ms % DAY_LENGTH_MS) - WALK.start;
  return t < 0 ? -1 : t / 1000;
}
