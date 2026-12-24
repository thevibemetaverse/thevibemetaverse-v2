// @ts-check
/**
 * Every fish in the world: names, odds, sizes and looks. The server rolls
 * catches from this, the browser builds the 3D models from it.
 */
import { DAY_LENGTH_MS } from '../modules/constants.js';
import { starShower } from './events.js';

/**
 * @typedef {'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'} Rarity
 * @typedef {'lake' | 'sea'} Water
 *
 * @typedef {Object} FishLook
 * @property {number} tall - body height relative to length
 * @property {number} wide - body width relative to length
 * @property {number} [peak] - where the body is thickest, 0 nose … 1 tail
 * @property {number} [blunt] - 0 pointed nose … 1 snub
 * @property {[number, number, number]} colors - back, belly, accent
 * @property {'plain' | 'bands' | 'stripes' | 'spots' | 'mottled' | 'pleats' | 'panes'} pattern
 * @property {'fork' | 'fan' | 'moon' | 'veil' | 'ribbon'} tail
 * @property {number} dorsal - dorsal fin height relative to body
 * @property {number} [spines] - 0 smooth fin … 1 ragged
 * @property {number} [glow] - 0–1, how much it lights itself
 * @property {number} [eye] - eye size multiplier
 * @property {'lure' | 'tophat' | 'star' | 'horn' | 'whiskers'} [extra]
 *
 * @typedef {Object} Fish
 * @property {string} id
 * @property {string} name
 * @property {string} blurb
 * @property {Rarity} rarity
 * @property {Water[]} where
 * @property {'day' | 'night' | 'golden' | 'stars'} [when] - only bites then
 * @property {[number, number]} cm - smallest and largest
 * @property {FishLook} look
 */

/**
 * Per rarity: odds, pay, and the fight. `reel` is seconds of clean reeling,
 * `pull` is how hard and how often it runs, 0–1.
 * @type {Readonly<Record<Rarity, { odds: number, dust: number, xp: number, reel: number, pull: number, label: string }>>}
 */
export const RARITIES = Object.freeze({
  common: { odds: 60, dust: 2, xp: 3, reel: 2.4, pull: 0.15, label: 'Common' },
  uncommon: { odds: 26, dust: 5, xp: 6, reel: 3.0, pull: 0.35, label: 'Uncommon' },
  rare: { odds: 10, dust: 12, xp: 14, reel: 3.8, pull: 0.55, label: 'Rare' },
  epic: { odds: 3.3, dust: 40, xp: 35, reel: 4.8, pull: 0.78, label: 'Epic' },
  legendary: { odds: 0.7, dust: 150, xp: 110, reel: 6.2, pull: 1, label: 'Legendary' },
});
/** On top, the first time you land a species. */
export const NEW_SPECIES_BONUS = Object.freeze({ dust: 5, xp: 10 });

/** @type {readonly Fish[]} */
export const FISH = Object.freeze([
  // -- Lake --
  { id: 'pebblefin', name: 'Pebblefin', blurb: 'Pretends to be a rock. Very committed.', rarity: 'common', where: ['lake'], cm: [8, 19],
    look: { tall: 0.46, wide: 0.34, peak: 0.4, blunt: 0.9, colors: [0x8a8f98, 0xd9d4c8, 0x5d626d], pattern: 'mottled', tail: 'fan', dorsal: 0.35 } },
  { id: 'butter-perch', name: 'Butter perch', blurb: 'Soft, golden, spreads well.', rarity: 'common', where: ['lake'], cm: [14, 34],
    look: { tall: 0.4, wide: 0.2, peak: 0.38, blunt: 0.5, colors: [0xe8b23a, 0xfff0c2, 0xb87a1c], pattern: 'bands', tail: 'fork', dorsal: 0.5, spines: 0.6 } },
  { id: 'puddle-minnow', name: 'Puddle minnow', blurb: 'Thinks the lake is the ocean. Let it.', rarity: 'common', where: ['lake'], cm: [3, 8],
    look: { tall: 0.24, wide: 0.16, peak: 0.35, blunt: 0.3, colors: [0x6fa8c7, 0xeaf6fa, 0x3e6e8f], pattern: 'stripes', tail: 'fork', dorsal: 0.4, eye: 1.7 } },
  { id: 'lost-sock', name: 'Sock eel', blurb: 'Was a sock once. Possibly yours.', rarity: 'common', where: ['lake'], cm: [22, 48],
    look: { tall: 0.13, wide: 0.13, peak: 0.3, blunt: 1, colors: [0xd8573f, 0xf6eee0, 0xf6eee0], pattern: 'bands', tail: 'ribbon', dorsal: 0.4 } },
  { id: 'moss-carp', name: 'Moss carp', blurb: 'Older than the dock. Has opinions about the dock.', rarity: 'uncommon', where: ['lake'], cm: [35, 82],
    look: { tall: 0.38, wide: 0.3, peak: 0.36, blunt: 0.7, colors: [0x5d7f34, 0xd2cf8c, 0x34501f], pattern: 'mottled', tail: 'fan', dorsal: 0.45, extra: 'whiskers' } },
  { id: 'paperback-pike', name: 'Paperback pike', blurb: 'Long, thin, hard to put down.', rarity: 'uncommon', where: ['lake'], cm: [45, 104],
    look: { tall: 0.17, wide: 0.12, peak: 0.45, blunt: 0, colors: [0x3f7a72, 0xf2e9cf, 0x23504d], pattern: 'spots', tail: 'fork', dorsal: 0.55 } },
  { id: 'lantern-loach', name: 'Lantern loach', blurb: 'Brings its own nightlight.', rarity: 'uncommon', where: ['lake'], when: 'night', cm: [12, 26],
    look: { tall: 0.24, wide: 0.22, peak: 0.3, blunt: 0.8, colors: [0x2c2a5a, 0x7f73c9, 0xffd977], pattern: 'spots', tail: 'fan', dorsal: 0.3, glow: 0.6, eye: 1.3, extra: 'lure' } },
  { id: 'marmalade-koi', name: 'Marmalade koi', blurb: 'Only surfaces when the light goes orange.', rarity: 'rare', where: ['lake'], when: 'golden', cm: [30, 66],
    look: { tall: 0.33, wide: 0.27, peak: 0.36, blunt: 0.7, colors: [0xff8427, 0xfff3e2, 0xd3340f], pattern: 'mottled', tail: 'veil', dorsal: 0.5, glow: 0.15, extra: 'whiskers' } },
  { id: 'moonpie', name: 'Moonpie', blurb: 'Round, pale, and only out after dark.', rarity: 'rare', where: ['lake'], when: 'night', cm: [24, 52],
    look: { tall: 0.78, wide: 0.2, peak: 0.48, blunt: 0.7, colors: [0xdfe6ff, 0xffffff, 0x9fb0e8], pattern: 'spots', tail: 'moon', dorsal: 0.22, glow: 0.7 } },
  { id: 'window-gar', name: 'Window gar', blurb: 'Stained glass with a spine. Please don’t lean on it.', rarity: 'epic', where: ['lake'], cm: [70, 138],
    look: { tall: 0.2, wide: 0.14, peak: 0.45, blunt: 0, colors: [0x2f6bff, 0xff5c8a, 0xffd23f], pattern: 'panes', tail: 'fan', dorsal: 0.7, glow: 0.5 } },
  { id: 'the-landlord', name: 'The Landlord', blurb: 'He owns the lake. You are three months behind.', rarity: 'legendary', where: ['lake'], cm: [150, 240],
    look: { tall: 0.52, wide: 0.44, peak: 0.4, blunt: 1, colors: [0x39335e, 0xe9dcc4, 0xb98a2e], pattern: 'plain', tail: 'fan', dorsal: 0.25, eye: 1.2, extra: 'tophat' } },

  // -- Sea --
  { id: 'salt-sprat', name: 'Salt sprat', blurb: 'Goes with everything.', rarity: 'common', where: ['sea'], cm: [5, 13],
    look: { tall: 0.26, wide: 0.14, peak: 0.4, blunt: 0.2, colors: [0xaec3d1, 0xffffff, 0x7f97a8], pattern: 'stripes', tail: 'fork', dorsal: 0.4 } },
  { id: 'nervous-herring', name: 'Nervous herring', blurb: 'Startled by this description.', rarity: 'common', where: ['sea'], cm: [16, 33],
    look: { tall: 0.27, wide: 0.15, peak: 0.4, blunt: 0.4, colors: [0x3d6fa8, 0xe9f3f7, 0x86c4d9], pattern: 'stripes', tail: 'fork', dorsal: 0.45, eye: 2 } },
  { id: 'sea-biscuit', name: 'Sea biscuit', blurb: 'Flat, crunchy-looking, surprisingly quick.', rarity: 'common', where: ['sea'], cm: [12, 28],
    look: { tall: 0.66, wide: 0.12, peak: 0.45, blunt: 0.6, colors: [0xc98f52, 0xf3d9a8, 0x8d5a2b], pattern: 'spots', tail: 'fan', dorsal: 0.25 } },
  { id: 'bubblegum-puffer', name: 'Bubblegum puffer', blurb: 'Do not chew.', rarity: 'uncommon', where: ['sea'], cm: [10, 27],
    look: { tall: 0.68, wide: 0.62, peak: 0.45, blunt: 0.9, colors: [0xff7fb2, 0xffe6f0, 0xd6457f], pattern: 'spots', tail: 'fan', dorsal: 0.15, eye: 1.4, spines: 1 } },
  { id: 'accordion-bass', name: 'Accordion bass', blurb: 'Knows one song. It’s a long one.', rarity: 'uncommon', where: ['sea'], cm: [38, 88],
    look: { tall: 0.32, wide: 0.24, peak: 0.4, blunt: 0.6, colors: [0xa8262f, 0xf2dfc0, 0x4b1016], pattern: 'pleats', tail: 'fan', dorsal: 0.6, spines: 0.8 } },
  { id: 'tin-tuna', name: 'Tin tuna', blurb: 'Comes pre-packaged. Check the date.', rarity: 'uncommon', where: ['sea'], cm: [60, 155],
    look: { tall: 0.3, wide: 0.24, peak: 0.42, blunt: 0.15, colors: [0x5f7486, 0xe8eef2, 0xffc94d], pattern: 'plain', tail: 'moon', dorsal: 0.6 } },
  { id: 'violet-sail', name: 'Violet sail', blurb: 'Catches the wind when it thinks nobody is looking.', rarity: 'rare', where: ['sea'], cm: [80, 190],
    look: { tall: 0.2, wide: 0.13, peak: 0.36, blunt: 0, colors: [0x5a3fd0, 0xe5dbff, 0xff8fc4], pattern: 'stripes', tail: 'moon', dorsal: 2.1, spines: 0.3, extra: 'horn' } },
  { id: 'ink-wisp', name: 'Ink wisp', blurb: 'Half fish, half rumour.', rarity: 'rare', where: ['sea'], when: 'night', cm: [25, 60],
    look: { tall: 0.24, wide: 0.16, peak: 0.3, blunt: 0.5, colors: [0x120f2e, 0x3b2f7d, 0x5ef0e0], pattern: 'stripes', tail: 'veil', dorsal: 0.9, glow: 0.8, eye: 1.4 } },
  { id: 'sundowner', name: 'Sundowner', blurb: 'Clocks off at dusk, like everyone should.', rarity: 'rare', where: ['sea'], when: 'golden', cm: [30, 72],
    look: { tall: 0.5, wide: 0.18, peak: 0.42, blunt: 0.4, colors: [0xff5d4a, 0xffd977, 0x7a2bd0], pattern: 'bands', tail: 'moon', dorsal: 0.8, glow: 0.35 } },
  { id: 'thunder-mackerel', name: 'Thunder mackerel', blurb: 'You hear it a second after you see it.', rarity: 'epic', where: ['sea'], cm: [55, 120],
    look: { tall: 0.23, wide: 0.17, peak: 0.4, blunt: 0.1, colors: [0x1c2f66, 0xcfe6ff, 0xfff25c], pattern: 'panes', tail: 'fork', dorsal: 0.7, spines: 0.9, glow: 0.6 } },
  { id: 'pocket-whale', name: 'Pocket whale', blurb: 'The big one’s cousin. It says hi.', rarity: 'legendary', where: ['sea'], cm: [210, 320],
    look: { tall: 0.42, wide: 0.42, peak: 0.34, blunt: 1, colors: [0x3b5fa8, 0xeaf3ff, 0x9fd8ff], pattern: 'pleats', tail: 'moon', dorsal: 0.12, glow: 0.25, eye: 0.7 } },

  // -- Anywhere, at the right moment --
  { id: 'comet-tail', name: 'Comet tail', blurb: 'Took a wrong turn during a star shower.', rarity: 'epic', where: ['lake', 'sea'], when: 'stars', cm: [40, 95],
    look: { tall: 0.3, wide: 0.22, peak: 0.28, blunt: 0.6, colors: [0xbfe6ff, 0xffffff, 0x7d6bff], pattern: 'stripes', tail: 'veil', dorsal: 0.8, glow: 0.9 } },
  { id: 'wishfish', name: 'Wishfish', blurb: 'It was a wish. Now it’s a fish. Be careful what you type.', rarity: 'legendary', where: ['lake', 'sea'], when: 'stars', cm: [60, 110],
    look: { tall: 0.44, wide: 0.24, peak: 0.4, blunt: 0.5, colors: [0xffc93c, 0xfff6cf, 0xff8a5c], pattern: 'spots', tail: 'veil', dorsal: 1, glow: 1, extra: 'star' } },
]);

const BY_ID = new Map(FISH.map((f) => [f.id, f]));
/** @returns {Fish | undefined} */
export function fishById(/** @type {unknown} */ id) {
  return BY_ID.get(/** @type {string} */ (id));
}

/** Where and when to look, for the log. */
export function hintFor(/** @type {Fish} */ fish) {
  const place = fish.where.length > 1 ? 'Any water' : fish.where[0] === 'lake' ? 'Lake' : 'Sea';
  const time = { day: 'by day', night: 'at night', golden: 'at sunrise and sunset', stars: 'during a star shower' };
  return fish.when ? `${place}, ${time[fish.when]}` : `${place}, any time`;
}

/** Same day curve as env.js: day fills 64% of the cycle, the rest is night. */
const DAY_SHARE = 0.64;

/** Which special conditions hold at an epoch time. */
export function conditionsAt(/** @type {number} */ ms) {
  const raw = (ms % DAY_LENGTH_MS) / DAY_LENGTH_MS;
  const phase = raw < DAY_SHARE ? (raw / DAY_SHARE) * 0.5 : 0.5 + ((raw - DAY_SHARE) / (1 - DAY_SHARE)) * 0.5;
  const sun = Math.sin(phase * Math.PI * 2);
  return { day: sun > 0.2, golden: Math.abs(sun) < 0.32, night: sun < -0.12, stars: starShower(ms).active };
}

/**
 * Roll a catch.
 * @param {Water} water
 * @param {number} ms - epoch
 * @param {() => number} [random]
 * @returns {{ fish: Fish, size: number }}
 */
export function rollFish(water, ms, random = Math.random) {
  const now = conditionsAt(ms);
  const biting = FISH.filter((f) => f.where.includes(water) && (!f.when || now[f.when]));
  const luck = now.stars ? 2 : 1;
  const tiers = /** @type {Rarity[]} */ (Object.keys(RARITIES)).filter((r) => biting.some((f) => f.rarity === r));
  const rarity = weighted(tiers, (r) => RARITIES[r].odds * (RARITIES[r].odds < 12 ? luck : 1), random);
  // Fish that only bite now should feel like the reason you came now.
  const fish = weighted(biting.filter((f) => f.rarity === rarity), (f) => (f.when ? 2.5 : 1), random);
  const [min, max] = fish.cm;
  const t = random() * 0.55 + random() * 0.3 + random() ** 4 * 0.15;
  return { fish, size: Math.round((min + (max - min) * t) * 10) / 10 };
}

/** @template T @param {T[]} list @param {(item: T) => number} weight @param {() => number} random @returns {T} */
function weighted(list, weight, random) {
  let pick = random() * list.reduce((sum, item) => sum + weight(item), 0);
  for (const item of list) {
    pick -= weight(item);
    if (pick <= 0) return item;
  }
  return list[list.length - 1];
}

/** '12.4 cm' or '1.84 m' */
export function formatSize(/** @type {number} */ cm) {
  return cm >= 100 ? `${(cm / 100).toFixed(2)} m` : `${cm.toFixed(1)} cm`;
}
