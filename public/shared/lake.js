// @ts-check
/**
 * What lives in the lake, agreed on by browser and server. Things run downhill, and this is the bottom: some of it is
 * fish, some of it hasn't finished loading, and some of it is what people lost.
 *
 * Rises (rings on the water) come from the clock alone, so two people on the dock see the same one.
 */
import { DAY_LENGTH_MS, DOCK_POSITION, LAKE_LEVEL, ZONES } from '../modules/constants.js';

export const LAKE = ZONES.LAKE;
export const WATER_Y = LAKE_LEVEL;
/** Longest cast, and how far line runs out before a fish has won. */
export const CAST = Object.freeze({ MIN: 9, MAX: 44, LINE: 60 });
/** A float this close to a rise is in it. */
export const RISE_REACH = 7.5;
/** How long you have once the float goes under. */
export const TAKE_MS = 1_900;

/**
 * @typedef {'fish' | 'unfinished' | 'lost'} Sort
 * @typedef {'small' | 'deep' | 'glow'} RiseSort small rings, one slow heave, a light under the water
 * @typedef {Object} Kind
 * @property {string} name - as it reads in the prompt
 * @property {Sort} sort
 * @property {RiseSort} rise - which kind of rise it makes
 * @property {number} pull - 0 comes up like a wet coat, 1 fights
 * @property {number} size - length in world units; people are ten
 * @property {Partial<Record<'day' | 'dusk' | 'night' | 'rain', number>>} odds - weight per hour; rain adds on top
 */

/** @type {Readonly<Record<string, Kind>>} */
export const KINDS = Object.freeze({
  perch: { name: 'the perch', sort: 'fish', rise: 'small', pull: 0.3, size: 2.5, odds: { day: 10, dusk: 5, night: 1 } },
  bream: { name: 'the bream', sort: 'fish', rise: 'deep', pull: 0.45, size: 3.4, odds: { day: 6, dusk: 4, night: 1 } },
  pike: { name: 'the pike', sort: 'fish', rise: 'deep', pull: 0.95, size: 6.2, odds: { day: 0.7, dusk: 6, night: 1 } },
  eel: { name: 'the eel', sort: 'fish', rise: 'small', pull: 0.7, size: 5.4, odds: { dusk: 1, night: 4, rain: 6 } },
  // Somebody started these.
  halfling: { name: 'the unfinished one', sort: 'unfinished', rise: 'glow', pull: 0.5, size: 3.2, odds: { day: 0.8, dusk: 4, night: 6 } },
  outline: { name: 'the outline', sort: 'unfinished', rise: 'glow', pull: 0.75, size: 4.6, odds: { dusk: 1, night: 5, rain: 2 } },
  rainfish: { name: 'the rain', sort: 'unfinished', rise: 'small', pull: 0.6, size: 3, odds: { rain: 12 } },
  // And these were finished, once.
  letter: { name: 'the apology', sort: 'lost', rise: 'glow', pull: 0.06, size: 2, odds: { dusk: 1, night: 5 } },
  birthday: { name: 'the birthday', sort: 'lost', rise: 'glow', pull: 0.1, size: 2.2, odds: { night: 3 } },
  collar: { name: 'most of a dog', sort: 'lost', rise: 'glow', pull: 0.55, size: 1.7, odds: { night: 2 } },
  window: { name: 'the kitchen window', sort: 'lost', rise: 'glow', pull: 0.16, size: 3.6, odds: { dusk: 2, night: 2.5 } },
  photo: { name: 'half a photograph', sort: 'lost', rise: 'small', pull: 0.05, size: 1.7, odds: { day: 1.2, dusk: 1.5, night: 1.5, rain: 1 } },
});
/** The oldest thing in the lake. Nobody has ever landed it alone. */
export const ELDER = 'elder';

/** Things that breathe don't keep on dry land. */
export const breathes = (/** @type {string} */ kind) => KINDS[kind]?.sort !== 'lost';

/** @typedef {{ day: number, dusk: number, night: number, rain: number }} Sky */

/** 0..1, the same for everyone. */
export function chance(/** @type {number} */ n) {
  let h = Math.imul(n | 0, 374761393) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const ramp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The rain in modules/weather.js, for the side that has no sky. Keep the two in step. @param {number} s - seconds since the epoch */
export function rainAt(s) {
  const slot = Math.floor(s / 600);
  let rain = 0;
  for (const i of [slot - 1, slot]) {
    if (chance(i) > 0.15) continue;
    const start = i * 600 + 90 + chance(i * 3 + 1) * 120;
    const end = start + 170 + chance(i * 3 + 2) * 170;
    rain = Math.max(rain, ramp(s, start, start + 45) * (1 - ramp(s, end - 50, end)));
  }
  return rain;
}

/** Same day curve as modules/env.js. `pin` ('night', 'dusk rain') holds one still, for tests and film. @param {number} ms @returns {Sky} */
export function skyAt(ms, pin = '') {
  if (pin) return { day: +/day/.test(pin), dusk: +/dusk/.test(pin), night: +/night/.test(pin), rain: +/rain/.test(pin) };
  const raw = (ms % DAY_LENGTH_MS) / DAY_LENGTH_MS;
  const phase = raw < 0.64 ? (raw / 0.64) * 0.5 : 0.5 + ((raw - 0.64) / 0.36) * 0.5;
  const sun = Math.sin(phase * Math.PI * 2);
  const night = 1 - ramp(sun, -0.3, 0);
  const dusk = Math.exp(-((sun / 0.3) ** 2));
  return { day: Math.max(0, 1 - night - dusk * 0.7), dusk, night, rain: rainAt(ms / 1000) };
}

/** Open water a float can lie on. @param {number} x @param {number} z */
export function isWater(x, z, margin = 4) {
  if (Math.hypot(x - LAKE.x, z - LAKE.z) > LAKE.r - 4 - margin) return false;
  // Not under the pier.
  return !(x > DOCK_POSITION.x - 7.5 && Math.abs(z - DOCK_POSITION.z) < 7.5);
}

/** @typedef {{ id: number, x: number, z: number, age: number, left: number, sort: RiseSort }} Rise age and left in seconds */

const LANES = 4;
const SLOT_MS = 36_000;
/** Where something is feeding right now. @param {number} ms @param {Sky} sky @returns {Rise[]} */
export function risesAt(ms, sky) {
  /** @type {Rise[]} */
  const out = [];
  for (let lane = 0; lane < LANES; lane++) {
    const t = ms + (lane * SLOT_MS) / LANES;
    const slot = Math.floor(t / SLOT_MS);
    const id = slot * LANES + lane;
    if (chance(id * 7) > 0.42 + sky.dusk * 0.45 + sky.rain * 0.3 + sky.night * 0.18) continue;
    const a = chance(id * 7 + 1) * Math.PI * 2;
    const r = 8 + 28 * Math.sqrt(chance(id * 7 + 2));
    const x = LAKE.x + Math.cos(a) * r;
    const z = LAKE.z + Math.sin(a) * r;
    if (!isWater(x, z, 0)) continue;
    const roll = chance(id * 7 + 3);
    const dark = Math.min(0.75, sky.night * 0.7 + sky.dusk * 0.3);
    const age = (t - slot * SLOT_MS) / 1000;
    out.push({ id, x, z, age, left: SLOT_MS / 1000 - age, sort: roll < dark ? 'glow' : roll > 0.72 ? 'deep' : 'small' });
  }
  return out;
}

/** The rise a float is lying in, if any. @param {number} x @param {number} z @param {Rise[]} rises */
export const riseAt = (x, z, rises) => rises.find((r) => Math.hypot(r.x - x, r.z - z) < RISE_REACH);

/**
 * What takes the bait.
 * @param {Sky} sky @param {RiseSort | ''} rise @param {number} depth - 0 at the bank, 1 in the middle @param {() => number} [random]
 */
export function rollKind(sky, rise, depth, random = Math.random) {
  const rows = Object.entries(KINDS).map(([id, k]) => {
    let w = 0;
    for (const hour of /** @type {const} */ (['day', 'dusk', 'night', 'rain'])) w += (k.odds[hour] ?? 0) * sky[hour];
    if (rise) w *= k.rise === rise ? 6 : 0.25;
    if (k.rise === 'deep') w *= 0.3 + depth * 1.6;
    return /** @type {[string, number]} */ ([id, w]);
  });
  let pick = random() * rows.reduce((sum, [, w]) => sum + w, 0);
  for (const [id, w] of rows) {
    pick -= w;
    if (pick <= 0 && w > 0) return id;
  }
  return 'perch';
}
