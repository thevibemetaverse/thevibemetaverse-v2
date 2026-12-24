// @ts-check
import { ZONES } from '../modules/constants.js';

/**
 * Star showers as pure functions of the shared clock and the shower's index, so
 * every browser and the server agree on when they happen and where each star falls.
 */

export const STAR_PERIOD_S = 10 * 60;
/** Offset chosen so a shower never lands on top of the whale's arrival (every 15 min, on the quarter). */
const STAR_OFFSET_S = 7 * 60;
export const STAR_SHOWER_S = 75;
export const STAR_COUNT = 40;
export const STAR_DUST = 3;
export const STAR_XP = 3;
export const STAR_GOAL_REWARD = 40;
/** Catch at least this many yourself to share in the goal reward. */
export const STAR_GOAL_MIN_CATCH = 3;
/** Landings are spread over this much of the shower, leaving time to reach the last ones. */
const LANDING_WINDOW_S = 48;
const FIRST_LANDING_S = 3;
const FIELD_RADIUS = 235;
const MIN_SEPARATION = 24;

/** Where a player can buy a firework. */
export const FIREWORK_BOX = Object.freeze({ x: 20, y: 0, z: 60 });
export const FIREWORK_COST = 5;

/**
 * @typedef {Object} StarShower
 * @property {number} index
 * @property {number} s - seconds since it began
 * @property {boolean} active
 * @property {number} nextInS - seconds until the next one begins
 */

/** @param {number} ms - shared epoch milliseconds @returns {StarShower} */
export function starShower(ms) {
  const t = ms / 1000 - STAR_OFFSET_S;
  const index = Math.floor(t / STAR_PERIOD_S);
  const s = t - index * STAR_PERIOD_S;
  return { index, s, active: s < STAR_SHOWER_S, nextInS: STAR_PERIOD_S - s };
}

/** Community goal for a shower that starts with this many people online. @param {number} players */
export function starGoal(players) {
  return Math.round(5 + 10 * Math.max(1, players) ** 0.85);
}

/** mulberry32 @param {number} seed */
function randomFrom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {number} x @param {number} z */
function inLake(x, z) {
  const { LAKE } = ZONES;
  return Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 6;
}

/**
 * @typedef {{ x: number, z: number, landS: number }} FallenStar
 * landS: seconds into the shower when it hits the ground
 */

/** @param {number} index @returns {FallenStar[]} */
export function starField(index) {
  const rand = randomFrom(index * 7919 + 17);
  /** @type {FallenStar[]} */
  const stars = [];
  for (let tries = 0; stars.length < STAR_COUNT && tries < 2000; tries++) {
    const a = rand() * Math.PI * 2;
    // Slightly denser toward the middle, where people are.
    const r = 18 + (FIELD_RADIUS - 18) * rand() ** 0.62;
    const x = Math.cos(a) * r;
    const z = 20 + Math.sin(a) * r;
    if (inLake(x, z)) continue;
    // Relax spacing as tries run out so the count is always met.
    const gap = MIN_SEPARATION * (1 - tries / 2000);
    if (stars.some((s) => Math.hypot(s.x - x, s.z - z) < gap)) continue;
    const landS = FIRST_LANDING_S + (stars.length / STAR_COUNT) * LANDING_WINDOW_S + rand();
    stars.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, landS });
  }
  return stars;
}
