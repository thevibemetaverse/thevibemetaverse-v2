// @ts-check
import { BRIDGES, ISLANDS, LAUNCH_PADS, UPDRAFTS } from './sky.js';

/**
 * Where stardust floats. The browser draws these and the server checks pickups against
 * the same list, so both sides index into one array.
 *
 * @typedef {Object} Mote
 * @property {number} x
 * @property {number} y - absolute, or height above the terrain when `ground` is set
 * @property {number} z
 * @property {boolean} ground - sits on the terrain, whose height only the browser knows
 */

/** Each player can pick the same mote up again after this long. */
export const MOTE_RESPAWN_MS = 10 * 60_000;
/** How far from a mote the server still believes a pickup: arm's length plus 50 ms of flying. */
export const MOTE_REACH = 17;
/** Ground motes ignore height up to here, because hills are drawn client-side. */
export const MOTE_GROUND_MAX_Y = 70;

/** Chest height for a 10-unit avatar. */
const FLOAT_HEIGHT = 4.5;

/** @type {Mote[]} */
const motes = [];

/** @typedef {[number, number]} XZ */

/** n motes along a walking route: a quadratic curve, like the paths in terrain.js. */
function route(/** @type {XZ} */ a, /** @type {XZ} */ bend, /** @type {XZ} */ b, /** @type {number} */ n) {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const at = (/** @type {0 | 1} */ k) => (1 - t) * (1 - t) * a[k] + 2 * t * (1 - t) * bend[k] + t * t * b[k];
    motes.push({ x: at(0), y: FLOAT_HEIGHT, z: at(1), ground: true });
  }
}

function ring(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ r, /** @type {number} */ n) {
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    motes.push({ x: x + Math.cos(a) * r, y: FLOAT_HEIGHT, z: z + Math.sin(a) * r, ground: true });
  }
}

function air(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  motes.push({ x, y, z, ground: false });
}

// The first thing you see: walk forward and pick some up.
route([0, 90], [0, 80], [0, 70], 3);
ring(0, 48, 21, 8);
route([14, 64], [30, 92], [52, 101], 4);
route([-14, 66], [-26, 84], [-52, 92], 3);
route([-52, 92], [-82, 106], [-114, 95], 5);
route([22, 44], [54, 30], [94, 29], 5);
route([0, 24], [2, 4], [0, -18], 3);
route([-1, 2], [-30, 14], [-72, 2], 3);
route([1, 2], [30, 10], [62, -8], 3);
route([8, -24], [52, -78], [26, -150], 5);

/** Hilltops, for people who wander off. */
for (const [x, z] of [[-12, -212], [62, -226], [132, -186], [-164, -162], [196, -118], [-226, -74], [8, 214], [92, 222], [-76, 226]]) {
  motes.push({ x, y: FLOAT_HEIGHT, z, ground: true });
}

/** Strung along the flight each spring sends you on. */
const FLIGHT_MOTES = 5;
const FLIGHT_ARC = 24;
for (const pad of LAUNCH_PADS) {
  const to = ISLANDS[pad.to];
  for (let i = 1; i <= FLIGHT_MOTES; i++) {
    const t = i / (FLIGHT_MOTES + 1);
    air(pad.x + (to.x - pad.x) * t, pad.y + (to.y - pad.y) * t + FLIGHT_ARC * 4 * t * (1 - t) + 4, pad.z + (to.z - pad.z) * t);
  }
}

ISLANDS.forEach((isle, i) => {
  for (const turn of [0, 1]) {
    const a = i * 1.7 + turn * Math.PI;
    air(isle.x + Math.cos(a) * isle.r * 0.55, isle.y + FLOAT_HEIGHT + 0.5, isle.z + Math.sin(a) * isle.r * 0.55);
  }
});

for (const wind of UPDRAFTS.slice(0, 6)) air(wind.x, wind.y0 + (wind.y1 - wind.y0) * 0.7, wind.z);

const [longBridge] = BRIDGES;
for (const t of [0.2, 0.5, 0.8]) {
  air(
    longBridge.ax + (longBridge.bx - longBridge.ax) * t,
    longBridge.ay + (longBridge.by - longBridge.ay) * t - longBridge.sag * 4 * t * (1 - t) + FLOAT_HEIGHT,
    longBridge.az + (longBridge.bz - longBridge.az) * t
  );
}

/** @type {readonly Mote[]} */
export const MOTES = Object.freeze(motes);
