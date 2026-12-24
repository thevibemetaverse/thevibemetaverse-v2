// @ts-check
/**
 * The Sky Race course and its rules, shared by the browser (draws it) and the
 * server (times it). Data only: no imports.
 */

/** Start and finish. The gate stands across the first stretch. */
export const GATE = Object.freeze({ x: -52, y: 10, z: 92 });

/**
 * Rings in order, centre points; the last one is the gate itself.
 * Sprint past the plaza, spring to Blossom Grove, ride three updrafts to the Observatory,
 * leap off its ledge, dive past the tower, run between its legs, spring to Lantern Rest, glide home.
 * @type {readonly { x: number, y: number, z: number }[]}
 */
export const RINGS = Object.freeze([
  { x: -16, y: 10, z: 80 },
  { x: 20, y: 10, z: 76 },
  { x: 72, y: 42, z: 14 }, // thrown by the spring
  { x: 86.7, y: 76, z: -38.9 }, // updraft
  { x: 128, y: 87, z: -32 }, // The Ruins
  { x: 118.6, y: 112, z: -39 }, // updraft
  { x: 92, y: 129, z: -64 }, // Crystal Spire
  { x: 70.7, y: 152, z: -71.5 }, // updraft
  { x: 48, y: 177, z: -20 }, // Fernfall
  { x: 0, y: 174, z: -44 }, // the Observatory
  { x: 0, y: 173, z: -91 }, // off the ledge
  { x: 24, y: 112, z: -122 },
  { x: 25, y: 13, z: -141 }, // the bottom of the dive, still reachable on foot
  { x: 0, y: 10, z: -101 }, // between the tower's legs
  { x: -50, y: 44, z: -55 }, // thrown by the other spring
  { x: -78, y: 60, z: -57 }, // Lantern Rest, on the side away from its updraft
  { x: -58, y: 48, z: 18 },
  { x: GATE.x, y: GATE.y, z: GATE.z },
]);
export const RING_RADIUS = 11;

/** You have to be this close to the gate to start. */
export const START_REACH = 14;
export const COUNTDOWN_MS = 3000;
/** A run is dropped after this long. */
export const RACE_MAX_MS = 4 * 60_000;

/** Nobody covers the course faster than this, however good they are. */
export const RACE_MIN_MS = 17_000;

/** Ghost samples are taken this often. */
export const GHOST_STEP_MS = 100;
/** Ghost positions are stored as whole numbers of 1/GHOST_SCALE units. */
export const GHOST_SCALE = 10;
/** Numbers per sample: x, y, z, movement flags. */
export const GHOST_FIELDS = 4;

/** Slowest time that still earns each medal, best first. */
export const MEDALS = Object.freeze([
  { id: 'gold', ms: 42_000 },
  { id: 'silver', ms: 58_000 },
  { id: 'bronze', ms: 90_000 },
]);

/** @param {number} ms @returns {number} index into MEDALS, or -1 */
export function medalFor(ms) {
  return MEDALS.findIndex((m) => ms <= m.ms);
}
