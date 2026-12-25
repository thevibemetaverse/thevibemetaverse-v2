// @ts-check
/**
 * Tokens: what building costs, and where they come from. One resource, no shop. Browser and server share this file.
 * Taking something down gives back all of what it cost, so changing your mind is free.
 */
import { MAT, PIECES } from './pieces.js';
import { LOTS } from './land.js';

/** Enough for a first house and a good deal more. */
export const START = 400;

/** What a full-size piece of each kind costs, before what it's made of. @type {Record<string, number>} */
const KIND = { floor: 6, wall: 6, frame: 3, roof: 6, stairs: 6, inside: 5, power: 12, gift: 2 };
/** Where a piece isn't worth what its kind is. @type {Record<string, number>} */
const EACH = {
  foundation: 8, 'foundation-half': 4, 'foundation-corner': 6, 'foundation-round': 7, steps: 3, 'floor-half': 3, 'floor-quarter': 2, 'floor-corner': 4,
  'floor-glass': 9, balcony: 8, 'wall-half': 3, 'wall-low': 3, 'wall-quarter': 2, 'window-half': 3, gable: 3, 'gable-half': 2, parapet: 2,
  'glass-wall': 9, 'wall-curved': 9, 'glass-curved': 14, door: 3, 'door-glass': 5, 'post-half': 2, 'beam-half': 2, pillar: 5, girder: 8,
  'roof-half': 4, 'hip-half': 3, ridge: 2, verge: 2, 'roof-steep': 9, skylight: 10, 'stairs-tall': 10, spiral: 14, 'rail-half': 2, rail: 3, 'rail-stair': 3,
  chair: 2, stool: 2, rug: 3, plant: 2, picture: 3, bath: 9, sofa: 7,
  lamp: 4, sconce: 3, pendant: 4, socket: 2, bollard: 3, neon: 5, 'panel-light': 4, duct: 5, kettle: 5, speaker: 8,
  generator: 15, solar: 18, battery: 14, turbine: 25, 'heat-engine': 30, server: 30, arcade: 25, synth: 18, telescope: 25, aquarium: 25, core: 80,
};
/** Some materials take more making. @type {Record<number, number>} */
const MADE_OF = { [MAT.CONCRETE]: 1.25, [MAT.BRICK]: 1.25, [MAT.STEEL]: 1.25, [MAT.GLASS]: 1.5, [MAT.IRON]: 1.5, [MAT.BRASS]: 2 };

/** @param {number} t @param {number} m */
export function priceOf(t, m) {
  const d = PIECES[t];
  const base = EACH[d.key] ?? KIND[d.group] ?? 5;
  // What a piece comes in first is what its price is for.
  return Math.max(1, Math.round((base * (MADE_OF[m] ?? 1)) / (MADE_OF[d.mats[0]] ?? 1)));
}

/** What the things people do for each other are worth. */
export const PAY = Object.freeze({ BOWL: 4, BOWL_TOGETHER: 2, CATCH: 8, FIGHTER: 14, ELDER: 60, RUN: 15, RUN_BEST: 15, SOL: 80, NIGHT: 15, NIGHT_LOST: 5, NIGHT_CALLED: 10 });

// ── Loose ground ──────────────────────────────────────────────
/** Broken bits of the unfinished world, half out of the ground. Everyone has their own go at each. */
export const SEAM = Object.freeze({ PIECES: 5, WORTH: 2, REACH: 10, WORK_MS: 1_300, BACK_MS: 12 * 60_000, COMPANY: 40, COMPANY_MS: 15_000, COMPANY_MAX: 2 });

/** In the Green: level and open, clear of the lawn, the paths, the trees, the lake, the portals and the tram. @type {ReadonlyArray<readonly [number, number]>} */
const GREEN = [
  [41, 60], [116, 45], [-93, 50], [-90, 127], [46, 137], [-188, 36], [-241, 101], [-228, 171], [168, 94], [228, 78], [212, 176], [160, 227], [109, 266], [27, 276], [-45, 284],
];
/** Behind each street's second house, where nobody has got round to it yet. */
const BEHIND = { x: 112, z: -54 };

/** @param {unknown} id @returns {{ id: string, x: number, z: number } | null} */
export function seamAt(id) {
  if (typeof id !== 'string' || !/^[gl]\d{1,5}$/.test(id)) return null;
  const n = Number(id.slice(1));
  if (id[0] === 'g') return GREEN[n] ? { id: `g${n}`, x: GREEN[n][0], z: GREEN[n][1] } : null;
  return LOTS[n] ? { id: `l${n}`, x: LOTS[n].x + BEHIND.x, z: LOTS[n].z + BEHIND.z } : null;
}
/** Every one there is. */
export const SEAMS = [...GREEN.map((_, i) => `g${i}`), ...LOTS.map((_, i) => `l${i}`)].map((id) => /** @type {{ id: string, x: number, z: number }} */ (seamAt(id)));

// ── Server racks ──────────────────────────────────────────────
/** A rack with power and air makes tokens. One earns its keep in an hour; every further one adds a little less. */
const PER_MINUTE = 0.5;
/** @param {import('./power.js').Power} power @returns {number} tokens a minute */
export function rateOf(power) {
  let work = 0;
  for (const p of power.parts.values()) if (p.key === 'server') work += p.level * (1 + 0.2 * Math.min(3, p.company));
  return work ? PER_MINUTE * work ** 0.7 : 0;
}
/** How many tokens a house's racks hold before somebody has to come and empty them. @param {number} racks */
export const roomIn = (racks) => (racks ? Math.min(400, 60 + 20 * racks) : 0);
