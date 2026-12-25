// @ts-check
import { ISLAND_RADIUS, ZONES } from './constants.js';
import { FIRST_MAST, HILLTOP } from './green-places.js';
import { BIOME, regionAt } from '../shared/land.js';
import { biomeAt, isLoaded } from './load-field.js';
import { MOVE_FLAGS } from './net.js';

/** Turns coordinates into words: "By the lake", "Gliding". */

const ZONE_MARGIN = 8;
const SKY_Y = 80;

/** @type {Array<[{ x: number, z: number, r: number }, string]>} */
const SPOTS = [
  [ZONES.PLAZA, 'The old court'],
  [ZONES.LAMP, 'By the lamp'],
  [ZONES.LAKE, 'By the lake'],
  [FIRST_MAST, 'The first mast'],
  [{ ...HILLTOP, r: 26 }, 'Under the old tree'],
  [{ x: 2, z: -100, r: 34 }, 'Under the tower'],
  [{ x: 86, z: -138, r: 48 }, 'By the cathedral'],
];
/** @type {Record<string, string>} */
const REGION_NAMES = { NEON_WARD: 'Neon Ward', COLD_STORAGE: 'Cold Storage', CHIP_MESA: 'Chip Mesa', DEFAULT: 'The Default' };

/** @param {{ x: number, y: number, z: number }} p */
export function placeNameAt({ x, y, z }) {
  if (y > SKY_Y) return 'Up high';
  const region = regionAt(x, z);
  if (region) return REGION_NAMES[region] ?? 'Somewhere far';
  if (Math.hypot(x, z) > ISLAND_RADIUS) {
    if (!isLoaded(x, z)) return 'Where nothing has loaded';
    return biomeAt(x, z) === BIOME.STREET ? 'On a street' : 'At the edge';
  }
  for (const [spot, name] of SPOTS) {
    if (Math.hypot(x - spot.x, z - spot.z) < spot.r + ZONE_MARGIN) return name;
  }
  return 'The Green';
}

/** What someone is up to, or '' when they're just walking around. @param {number} flags */
export function activityFrom(flags) {
  if (flags & MOVE_FLAGS.RIDING) return 'Riding the whale';
  if (flags & MOVE_FLAGS.GLIDING) return 'Gliding';
  if (flags & MOVE_FLAGS.BOARDING) return 'Hoverboarding';
  if (flags & MOVE_FLAGS.SWIMMING) return 'Swimming';
  return '';
}
