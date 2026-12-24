// @ts-check
import { ISLAND_RADIUS, ZONES } from './constants.js';
import { MOVE_FLAGS } from './net.js';

/** Turns coordinates into words: "By the lake", "Gliding". */

const ZONE_MARGIN = 8;
const SKY_Y = 32;

/** @type {Array<[{ x: number, z: number, r: number }, string]>} */
const SPOTS = [
  [ZONES.PLAZA, 'The plaza'],
  [ZONES.LAKE, 'By the lake'],
  [ZONES.PULSE, 'The Pulse'],
  [ZONES.RACE, 'Sky Race gate'],
  [{ x: 2, z: -100, r: 42 }, 'Under the tower'],
  [{ x: 0, z: 100, r: 18 }, 'The front lawn'],
];

/** @param {{ x: number, y: number, z: number }} p */
export function placeNameAt({ x, y, z }) {
  const offshore = Math.hypot(x, z) > ISLAND_RADIUS;
  if (y > SKY_Y) return offshore ? 'High over the ocean' : 'Up in the sky';
  if (offshore) return 'Out at sea';
  for (const [spot, name] of SPOTS) {
    if (Math.hypot(x - spot.x, z - spot.z) < spot.r + ZONE_MARGIN) return name;
  }
  const n = ZONES.NEIGHBORHOOD;
  if (Math.abs(x - n.x) < n.halfX && Math.abs(z - n.z) < n.halfZ) return 'The neighborhood';
  return 'The meadow';
}

/** What someone is up to, or '' when they're just walking around. @param {number} flags */
export function activityFrom(flags) {
  if (flags & MOVE_FLAGS.RIDING) return 'Riding the whale';
  if (flags & MOVE_FLAGS.GLIDING) return 'Gliding';
  if (flags & MOVE_FLAGS.BOARDING) return 'Hoverboarding';
  if (flags & MOVE_FLAGS.SWIMMING) return 'Swimming';
  return '';
}
