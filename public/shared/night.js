// @ts-check
import { DAY_LENGTH_MS, ZONES } from '../modules/constants.js';

/**
 * Hold back the dark: once a night the ground around the lamp on the Green starts to let go, and people with their arms
 * out push it back. Numbers and sums that browser and server have to agree on. Pure.
 */

/** The lamp everybody shares. */
export const LAMP = Object.freeze({ x: ZONES.LAMP.x, z: ZONES.LAMP.z });
/** When the dark comes and when it gives up, as shares of a whole day. All of it is after nightfall. */
const FROM = 0.7;
const TO = 0.95;
export const HOLD_MS = (TO - FROM) * DAY_LENGTH_MS;
/** People are called this long before it starts. */
export const CALL_MS = 75_000;
/** Holes open this far from the lamp. */
export const FAR = 95;
/** The lamp goes out when an edge is this close to it. */
export const TOUCH = 6;
export const START_R = 12;
export const SEALED_R = 5;
/** How far from the edge arms still push. */
export const REACH = 60;
/** Close enough to the lamp to be one of the people looking after it. */
export const NEAR = 50;
/** Nobody opens a hole toward the ring of stones or the view behind it. North is -PI / 2. */
const NORTH_CLEAR = 0.9;
/** A lost streak falls to the last multiple of this. */
export const REST_EVERY = 5;
/** Two sides at once from this many people on. */
export const TWO_SIDES = 4;

/** Which day it is. Each has one night. @param {number} ms */
export const dayOf = (ms) => Math.floor(ms / DAY_LENGTH_MS);
/** When the dark comes and goes on `day`, ms. @param {number} day */
export const nightOf = (day) => ({ from: (day + FROM) * DAY_LENGTH_MS, to: (day + TO) * DAY_LENGTH_MS });
/** The night that's on now, or the next one. @param {number} ms */
export function nextNight(ms) {
  const night = nightOf(dayOf(ms));
  return ms < night.to ? night : nightOf(dayOf(ms) + 1);
}

/** What `n` people with linked arms push with: together is always more than the sum. @param {number} n */
export const linkedPush = (n) => n * Math.min(n, 7);
/** What it takes from `n` people to push as hard as one person does alone. @param {number} n */
const needed = (n) => Math.max(1, n) ** 1.2;
/** The neighbors come out when there are few of you, and step back as people arrive. @param {number} people */
export const neighborsOut = (people) => Math.max(0, 4 - Math.max(1, people));

/** How much faster than the first night it grows. Alone it stops getting worse. @param {number} n @param {number} people */
export const hardness = (n, people) => Math.min(people < 2 ? 2.2 : 5, 1 + 0.08 * (n - 1));

/**
 * How fast a hole's edge moves, units a second; below 0 it's closing.
 * @param {{ n: number, people: number, push: number, helpers: number, since: number }} o
 *   n: which night · people: per hole · push: sum of linkedPush · helpers: neighbors at it · since: seconds into the night
 */
export function edgeSpeed({ n, people, push, helpers, since }) {
  const grow = 2.4 * hardness(n, people) * (since < 40 ? 0.6 : 1);
  return Math.max(-14, grow - 7.5 * (push / needed(people)) - 0.35 * helpers);
}

/** Where a hole at `angle` opens. @param {number} angle */
export const holeAt = (angle) => ({ x: LAMP.x + Math.cos(angle) * FAR, z: LAMP.z + Math.sin(angle) * FAR });

/** Somewhere new for a hole, away from `others` and from the north. @param {number[]} others - angles @param {() => number} random */
export function pickAngle(others, random = Math.random) {
  let best = 0;
  let room = -1;
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + NORTH_CLEAR + random() * (Math.PI * 2 - NORTH_CLEAR * 2);
    const gap = Math.min(Math.PI, ...others.map((o) => Math.abs(Math.atan2(Math.sin(a - o), Math.cos(a - o)))));
    if (gap > room) { room = gap; best = a; }
    if (gap > 1.2) break;
  }
  return best;
}

/** How wide the bare ground round the lamp is after a lost night. `scar` 1 at first, 0 once it's been brought back. @param {number} scar */
export const scarRadius = (scar) => (scar > 0 ? 18 + 52 * scar : 0);

/** 134 → "2:14". @param {number} seconds */
export const clock = (seconds) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;
