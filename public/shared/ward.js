// @ts-check
/** Neon Ward facts that browser and server must agree on. World coordinates. */
import { REGIONS } from './land.js';

export const WARD = Object.freeze({ x: REGIONS.NEON_WARD.x, z: REGIONS.NEON_WARD.z, r: REGIONS.NEON_WARD.r });

const at = (/** @type {number} */ x, /** @type {number} */ z) => ({ x: WARD.x + x, z: WARD.z + z });

/** The room under Upper Row. Bars and steps count from the epoch at the world's 120 bpm (beat.js). */
export const CLUB = Object.freeze({
  minX: WARD.x - 150, maxX: WARD.x - 50, minZ: WARD.z - 270, maxZ: WARD.z - 172, maxY: 30,
  floor: { ...at(-100, -224), halfX: 32, halfZ: 26 },
  BAR_MS: 2000,
  /** The build lasts this long, then everything lands at once. */
  BUILD_BARS: 8,
  DROP_BARS: 16,
  /** Bars of ordinary groove before the room can build again. */
  REST_BARS: 8,
});

/** The counter in the market's bend. */
export const RAMEN = Object.freeze({
  ...at(3, 203), reach: 34,
  SEATS: 4, SHELF: 3, GUESTS: 12, MAX_COOKS: 4, ROUND_MS: 118_000,
});

/** A bowl is a small bit field: bowl | broth | noodles | topping. */
export const BOWL = Object.freeze({ EMPTY: 1, AMBER: 2, RED: 4, NOODLES: 8, EGG: 16, GREENS: 32, SWIRL: 64 });
export const BROTHS = [BOWL.AMBER, BOWL.RED];
export const TOPPINGS = [BOWL.EGG, BOWL.GREENS, BOWL.SWIRL];
export const BOWL_MAX = 127;

/** Whether adding `part` to `bowl` makes sense: one broth, one topping, and a bowl first. */
export function canAdd(/** @type {number} */ bowl, /** @type {number} */ part) {
  if (!(bowl & BOWL.EMPTY) || bowl & part) return false;
  if (BROTHS.includes(part)) return !BROTHS.some((b) => bowl & b);
  if (TOPPINGS.includes(part)) return !TOPPINGS.some((b) => bowl & b);
  return part === BOWL.NOODLES;
}
