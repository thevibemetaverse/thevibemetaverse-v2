// @ts-check
import { REGIONS } from '../../shared/land.js';
import { fbm, nearestOn, smoothRoute, valueNoise } from './cold-storage-solid.js';

/**
 * Where everything in Cold Storage is. Local axes: x as in the world, v = z + 1900, so the Head
 * looks along +v, toward the Green, and the way in runs from v = 560 to the door under his chin.
 */

export const CX = REGIONS.COLD_STORAGE.x;
export const CZ = REGIONS.COLD_STORAGE.z;
export const RADIUS = REGIONS.COLD_STORAGE.r;
export const wz = (/** @type {number} */ v) => v + CZ;

const clamp01 = (/** @type {number} */ t) => Math.max(0, Math.min(1, t));
export const ramp = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Floor of the door, the corridor and the room. */
export const FLOOR = 4;
export const GATE = { v: 214, half: 9, height: 26 };
/** The corridor, from the door to the room. */
export const HALL = { from: 206, to: 96, half: 9, height: 24 };
export const ROOM = { x: 0, v: -14, r: 112 };

/** [x, v, height] */
export const AISLE = smoothRoute([[8, 600, 0], [4, 540, 0.4], [-10, 480, 2.4], [-2, 420, 3.6], [9, 360, 4.4], [2, 300, FLOOR], [0, 250, FLOOR], [0, 200, FLOOR]], 5);
export const CLIMB = smoothRoute([[8, 352, 4.4], [44, 330, 8], [100, 304, 18], [158, 278, 30], [214, 238, 45], [262, 190, 60], [312, 142, 76], [356, 84, 94], [386, 18, 109], [388, -44, 119], [362, -84, 121], [330, -84, 123]], 5);
/** A side way between two halls that goes nowhere, unless you brought something warm. */
export const DEAD_END = smoothRoute([[-8, 456, 3], [-46, 455, 4], [-82, 440, 6], [-88, 400, 7], [-92, 360, 9], [-116, 326, 11], [-124, 292, 12]], 4);

/** Over his shoulder and round his jaw: [x, y, z]. Angles are from his nose, toward his left hand side as you face him. */
const polar = (/** @type {number} */ deg, /** @type {number} */ r, /** @type {number} */ y) => {
  const a = (deg * Math.PI) / 180;
  return [CX + Math.sin(a) * r, y, wz(Math.cos(a) * r)];
};
export const GANTRY = smoothRoute([polar(101, 172, 212), polar(88, 160, 215), polar(74, 156, 218), polar(59, 166, 223), polar(44, 194, 227), polar(30, 230, 231), polar(17, 272, 235), polar(9, 303, 238), polar(3, 314, 238)], 4);
export const CHIN = { x: -6, y: 238, v: 322, w: 58, d: 30 };
export const STAIRS = smoothRoute([polar(2, 329, 238), polar(7, 330, 239), polar(16, 316, 249), polar(27, 286, 268), polar(38, 254, 288), polar(50, 226, 310), polar(62, 214, 330), polar(73, 215, 344), polar(80, 223, 351), polar(86, 228, 352)], 4);
export const EAR = { x: 229, y: 352, v: 12, w: 34, d: 34 };

/** Warm exhaust: [x, v, size]. The first pair stands either side of the door. */
export const STACKS = [[-27, 222, 1], [27, 222, 1], [24, 470, 0.8], [-94, 330, 0.8], [176, 246, 0.8], [330, 64, 0.8], [-138, 280, 0.7]];

// --- Halls ----------------------------------------------------------------------

/** @typedef {{ x: number, v: number, w: number, d: number, h: number, yaw: number, y: number, seed: number }} Hall */

const rough = (/** @type {number} */ i, /** @type {number} */ s) => valueNoise(i * 7.31, s * 3.17 + 0.5, 91);

/** Rows of halls facing the way in, taller toward him, leaning a little where the ice has moved them. */
export const HALLS = (() => {
  /** @type {Hall[]} */
  const out = [];
  const clear = (/** @type {number} */ x, /** @type {number} */ v, /** @type {number} */ reach) =>
    nearestOn(AISLE, x, v).d > reach && nearestOn(CLIMB, x, v).d > reach + 3 && nearestOn(DEAD_END, x, v).d > reach && Math.hypot(x, v) < RADIUS - 34;
  let i = 0;
  // The street: long low walls either side of the way in, with one gap that means something.
  for (const [x, v, w, d, h] of [[47, 512, 28, 74, 34], [46, 424, 27, 82, 44], [-47, 520, 28, 62, 38], [-44, 380, 27, 84, 46], [-64, 296, 28, 56, 60]]) {
    out.push({ x, v, w, d, h, yaw: (rough(++i, 6) - 0.5) * 0.05, y: 0, seed: 3 + i * 1.7 });
  }
  for (const side of [1, -1]) {
    for (let row = 1; row < 6; row++) {
      for (let k = 0; k < 7; k++) {
        i++;
        const x = side * (48 + row * 58 + (rough(i, 1) - 0.5) * 10);
        const v = 500 - k * 98 - row * 30 + (rough(i, 2) - 0.5) * 18;
        const w = 26 + rough(i, 3) * 10;
        const d = 72 + rough(i, 4) * 16;
        if (Math.hypot(x, v) < (v > 190 ? 300 : 452) || (Math.abs(x) < 120 && v < 270)) continue;
        // Probe the corners and flanks; anything touching a path is left out.
        let ok = true;
        for (const a of [-1, 0, 1]) for (const b of [-1, -0.5, 0, 0.5, 1]) ok &&= clear(x + (a * w) / 2, v + (b * d) / 2, 17);
        if (!ok) continue;
        const near = 1 - Math.hypot(x, v) / RADIUS;
        out.push({ x, v, w, d, h: 26 + near * 50 + rough(i, 5) * 40 + row * 5, yaw: (rough(i, 6) - 0.5) * 0.09, y: 0, seed: 3 + i * 1.7 });
      }
    }
  }
  for (const h of out) h.y = coldHeight(h.x, h.v, false);
  return out;
})();

// --- Ground -----------------------------------------------------------------------

/** Height of the ice at (x, v). */
export function coldHeight(/** @type {number} */ x, /** @type {number} */ v, drifts = true) {
  const r = Math.hypot(x, v);
  if (r >= RADIUS) return 0.06;
  const edge = ramp(r, RADIUS, RADIUS - 150);
  const facing = v / (r || 1);
  const front = ramp(facing, 0.3, 0.86);
  // He sits in the mountain like someone in a bath: open in front, buried behind.
  const crest = fbm(x / 130 + 3.1, v / 130, 5, 5);
  const ridge = 1 - Math.abs(crest * 2 - 1);
  const back = ramp(facing, 0.25, -0.5);
  let high = 38 + 30 * ramp(r, 540, 380) + ridge * ridge * (46 + 84 * back) * ramp(r, 250, 400);
  high = high * (1 - 0.35 * back * ramp(r, 400, 300));
  const swell = (fbm(x / 74, v / 74, 4, 2) - 0.5) * 2;
  const low = 5.5 + swell * 5 + Math.max(0, Math.abs(x) - 60) * 0.07;
  let h = edge * (low * front + (high + swell * 12) * (1 - front));
  if (drifts) {
    // Snow piles against the windward side of whatever stands in it.
    for (const b of HALLS) {
      const dx = Math.max(0, Math.abs(x - b.x) - b.w / 2);
      const dv = Math.max(0, Math.abs(v - b.v) - b.d / 2);
      const d = Math.hypot(dx, dv);
      if (d > 34) continue;
      const lee = 0.45 + 0.55 * ramp((x - b.x) * 0.8 + (v - b.v) * 0.35, 30, -30);
      h += 10 * lee * Math.exp(-d / 9) * (0.6 + valueNoise(x / 13, v / 13, 8) * 0.8) * edge;
    }
  }
  const wide = 0.8 + valueNoise(x / 21, v / 21, 4) * 0.5;
  for (const [route, half, fall] of /** @type {[number[][], number, number][]} */ ([[AISLE, 11, 20], [CLIMB, 9, 30], [DEAD_END, 7, 12]])) {
    const p = nearestOn(route, x, v);
    const k = ramp(p.d, (half + fall) * wide, half * wide);
    if (k > 0) h += (p.y - h) * k;
  }
  // The yard under his chin.
  const yard = ramp(Math.hypot(x * 0.8, v - 215), 104, 66) * (v > 150 ? 1 : 0);
  return h + (FLOOR - h) * yard;
}

/** 1 on the middle of a trodden way, 0 off it. */
export function trodden(/** @type {number} */ x, /** @type {number} */ v) {
  const a = ramp(nearestOn(AISLE, x, v).d, 12, 3);
  const b = ramp(nearestOn(CLIMB, x, v).d, 8, 2) * 0.86;
  const c = ramp(nearestOn(DEAD_END, x, v).d, 7, 1) * 0.62;
  const yard = ramp(Math.hypot(x, v - 232), 40, 14);
  return Math.max(a, b, c, yard);
}

/** Whether a point is under him: the corridor or the hollow. y is a height above the plain. */
export function isIndoors(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ v) {
  if (y > 60) return false;
  if (Math.abs(x) < HALL.half + 3 && v < GATE.v && v > HALL.to - 10) return true;
  return Math.hypot(x - ROOM.x, v - ROOM.v) < ROOM.r + 12;
}
