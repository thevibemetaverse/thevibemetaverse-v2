// @ts-check
import { COMPONENTS } from './power.js';

/**
 * The evening that comes when somebody's own home gets its first lamp. Numbers and decisions only, so it can be checked
 * without a browser; modules/evening.js does the rest.
 */

/** Where the sun has just gone: blue outside, and a lamp turns a room gold. In env.phase, where 0.5 is sunset. */
export const DUSK = 0.54;
/** Seconds: the evening coming in, staying, and giving way to everyone's own time of day. */
export const COMES = 10;
export const STAYS = 70;
export const GOES = 200;

const ease = (/** @type {number} */ k) => { const x = Math.min(1, Math.max(0, k)); return x * x * x * (x * (x * 6 - 15) + 10); };

/** Whether it's still day enough for an evening to come. @param {number} phase */
export const isDay = (phase) => phase < DUSK - 0.04;

/**
 * How far ahead of the shared clock one player's sky is. Never behind it, and nothing once the real dusk arrives.
 * @param {number} phase - the shared one, now
 * @param {number} from - the shared one when it began
 * @param {number} seconds - since it began
 */
export function eveningAhead(phase, from, seconds) {
  if (!(seconds > 0) || seconds >= COMES + STAYS + GOES) return 0;
  const on = seconds < COMES ? ease(seconds / COMES) : 1 - ease((seconds - COMES - STAYS) / GOES);
  const now = phase < from - 0.001 ? phase + 1 : phase; // past midnight
  return Math.max(0, DUSK - now) * on;
}

/** A lamp with power in it, somewhere in there. @param {import('./power.js').Power} power @param {(slot: number) => number | undefined} typeOf */
export const hasLamp = (power, typeOf) => [...power.parts].some(([slot, part]) => part.level > 0.1 && (COMPONENTS[typeOf(slot) ?? -1]?.light ?? 0) >= 0.5);

/** Longest between a hand on the house and its lamp coming on for the one to be the other's doing. */
const BY_HAND = 3;

/**
 * Watches one house, the player's own. The first look tells us how we found it: a home that already has light, from
 * before this existed or before a reload, never gets an evening.
 */
export class FirstLamp {
  looked = false;
  /** It has had light since we've been watching. */
  seen = false;
  touched = -Infinity;

  /** Something was built or wired. @param {number} now seconds */
  touch(now) { this.touched = now; }

  /**
   * Its power has been worked out again.
   * @param {{ lit: boolean, had: boolean, here: boolean, now: number }} o had: this player has had theirs · here: they're at home, with their eyes open
   * @returns {'' | 'show' | 'quiet'} quiet: it counts as had, and nothing happens
   */
  look({ lit, had, here, now }) {
    const old = !this.looked || this.seen;
    this.looked = true;
    this.seen ||= lit;
    if (!lit || had) return '';
    return !old && here && now - this.touched < BY_HAND ? 'show' : 'quiet';
  }
}
