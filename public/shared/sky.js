// @ts-check
/**
 * The floating islands: where they are and how you travel between them. The browser
 * builds the world from this and the server checks echo pickups against it.
 * Data only: no imports.
 *
 * Two routes climb from the ground and meet at the top:
 *   east: pad → Blossom Grove → The Ruins → Crystal Spire → Fernfall → bridge → Observatory
 *   west: pad → Lantern Rest → Mirror Pond → Windgate → Observatory
 * A long rope bridge joins them halfway, right beside the tip of the tower.
 */

/**
 * @typedef {'blossom' | 'lanterns' | 'ruins' | 'pond' | 'spire' | 'windgate' | 'ferns' | 'castaway' | 'observatory'} IslandKind
 *
 * @typedef {Object} Island
 * @property {string} name
 * @property {IslandKind} kind
 * @property {number} x
 * @property {number} y - top surface
 * @property {number} z
 * @property {number} r - average radius
 * @property {number} depth - how far the rock hangs down
 * @property {number} glow - colour of the crystals in its underside
 */

/** @type {readonly Island[]} */
export const ISLANDS = Object.freeze([
  { name: 'Blossom Grove', kind: 'blossom', x: 72, y: 42, z: -42, r: 24, depth: 24, glow: 0xff8fc4 },
  { name: 'Lantern Rest', kind: 'lanterns', x: -92, y: 48, z: -58, r: 19, depth: 25, glow: 0xffb45e },
  { name: 'The Ruins', kind: 'ruins', x: 128, y: 78, z: -30, r: 22, depth: 32, glow: 0x7dffc9 },
  { name: 'Mirror Pond', kind: 'pond', x: -132, y: 76, z: -14, r: 23, depth: 30, glow: 0x66d9ff },
  { name: 'Windgate', kind: 'windgate', x: -92, y: 114, z: -84, r: 17, depth: 30, glow: 0x9fe8ff },
  { name: 'Crystal Spire', kind: 'spire', x: 74, y: 118, z: -82, r: 18, depth: 36, glow: 0xb68cff },
  { name: 'Fernfall', kind: 'ferns', x: 52, y: 158, z: -12, r: 14, depth: 24, glow: 0x8dffa0 },
  { name: 'The Observatory', kind: 'observatory', x: 0, y: 165, z: -40, r: 26, depth: 42, glow: 0xffd27a },
  { name: 'Castaway', kind: 'castaway', x: -60, y: 60, z: 268, r: 15, depth: 22, glow: 0x5ef0e0 },
]);

/** Columns of rising wind, each off the shoulder of one island and up to the next. */
export const UPDRAFTS = Object.freeze([
  { x: 86.7, z: -38.9, y0: 42, y1: 88, r: 8 },
  { x: 118.6, z: -39, y0: 78, y1: 129, r: 8 },
  { x: 70.7, z: -71.5, y0: 118, y1: 170, r: 8 },
  { x: -99.4, z: -49.9, y0: 48, y1: 87, r: 7.5 },
  { x: -125, z: -26.2, y0: 76, y1: 126, r: 8 },
  { x: -83, z: -79.7, y0: 114, y1: 179, r: 8 },
  /** The last breath: from the Observatory to as high as the sky goes. */
  { x: -14, z: -24, y0: 165, y1: 262, r: 6 },
]);

/** Springs on the ground that throw you onto an island. `to` indexes ISLANDS. */
export const LAUNCH_PADS = Object.freeze([
  { x: 72, y: 0, z: 34, to: 0 },
  { x: -36, y: 0, z: -54, to: 1 },
]);

/** Rope bridges, rim to rim. */
export const BRIDGES = Object.freeze([
  { ax: 59, ay: 118, az: -82.2, bx: -77.5, by: 114, bz: -83.8, sag: 7, halfWidth: 3.2 },
  { ax: 41.6, ay: 158, az: -17.6, bx: 20.5, by: 165, bz: -29, sag: 1, halfWidth: 3.2 },
]);

/** The Observatory's jump-off ledge, pointing at the whale's closest pass. */
export const LEDGE = Object.freeze({ x: 0, y: 165, z0: -62, z1: -90, halfWidth: 3.6 });

/**
 * Ten hidden wisps, one find each per player, ever.
 * `ground` ones hover over terrain whose height only the browser knows; their y is height above it.
 */
export const ECHOES = Object.freeze([
  { x: 2, y: 152, z: -100.5, ground: false }, // tip of the tower
  { x: -151, y: 57, z: -14, ground: false }, // behind the waterfall
  { x: 74, y: 156, z: -82, ground: false }, // crown of the tallest crystal
  { x: -51, y: 66, z: 277, ground: false }, // far side of Castaway
  { x: -8, y: 100, z: -83, ground: false }, // slung under the long bridge
  { x: -165, y: 6, z: 95, ground: true }, // out in the middle of the lake
  { x: -40, y: 6, z: -290, ground: true }, // the beach behind the hills
  { x: 0, y: 116, z: -40, ground: false }, // lowest point of the Observatory's rock
  { x: -14, y: 272, z: -24, ground: false }, // where the last breath runs out
  { x: 18, y: 6, z: 262, ground: true }, // over the hill behind spawn
]);
/** Touch distance in the browser. */
export const ECHO_REACH = 8;
