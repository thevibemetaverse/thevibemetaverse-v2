// @ts-check
/**
 * Where everything is, agreed on by browser and server. The Green is a disc on the
 * origin; around it, streets of lots; between and beyond, tiles nobody has loaded yet.
 */

/** Side of a land tile, world units. */
export const TILE = 32;
/** Side of a lot. */
export const LOT = 128;
export const WORLD_LIMIT = 6000;
export const GREEN_RADIUS = 310;

export const BIOME = Object.freeze({ GREEN: 1, STREET: 2, STONE: 3, NEON: 4, ICE: 5, SAND: 6, WATER: 7, PLAIN: 8 });
export const BIOME_MAX = 8;
/** What a broadcast can spread, beyond plain grass: you have to be carrying a piece of it. */
export const SEED_BIOMES = Object.freeze([BIOME.STONE, BIOME.NEON, BIOME.ICE, BIOME.SAND, BIOME.WATER]);

/** How long arms must be out before a signal can load ground, seconds. */
export const SIGNAL_SECONDS = 1.5;
/** Fingertip to fingertip, with a little slack for the network. */
export const LINK_REACH = 14;
/** Tiles one signal loads when `people` are linked: together is always more than the sum. */
export const signalTiles = (/** @type {number} */ people) => Math.min(120, 3 * people * people);

/** Finished places far out. Lots keep clear of them. */
export const REGIONS = Object.freeze({
  NEON_WARD: { x: 1500, z: 0, r: 460, biome: BIOME.NEON },
  COLD_STORAGE: { x: 0, z: -1900, r: 560, biome: BIOME.ICE },
  CHIP_MESA: { x: -1600, z: 0, r: 460, biome: BIOME.SAND },
  DEFAULT: { x: 0, z: 1600, r: 380, biome: BIOME.PLAIN },
});

/** One street segment: a neighbor's house, the lot, another house, and road on two sides. */
export const CELL_X = 288;
export const CELL_Z = 160;
const TILES_X = CELL_X / TILE;
const TILES_Z = CELL_Z / TILE;

/** The great hills north of the Green: [x, z, radius, height]. */
export const DOMES = Object.freeze([
  [-318, -262, 96, 84], [-214, -326, 128, 128], [-64, -352, 128, 156], [86, -372, 146, 192], [236, -330, 120, 150], [330, -262, 92, 92],
]);

export const tileOf = (/** @type {number} */ v) => Math.floor(v / TILE);
export const tileKey = (/** @type {number} */ tx, /** @type {number} */ tz) => `${tx},${tz}`;
export const inGreen = (/** @type {number} */ x, /** @type {number} */ z) => x * x + z * z < GREEN_RADIUS * GREEN_RADIUS
  || DOMES.some(([cx, cz, r]) => (x - cx) ** 2 + (z - cz) ** 2 < (r + TILE) ** 2);

/** The region holding (x, z), if any. @param {number} x @param {number} z */
export function regionAt(x, z, margin = 0) {
  for (const [id, r] of Object.entries(REGIONS)) if (Math.hypot(x - r.x, z - r.z) < r.r + margin) return id;
  return '';
}

/** @typedef {{ i: number, x: number, z: number, minX: number, minZ: number }} LotFrame x, z: centre of the lot; min*: corner of its street segment */

/** @type {LotFrame[]} Nearest the Green first; a lot's number is its place in this list, for good. */
export const LOTS = (() => {
  /** @type {(LotFrame & { d: number })[]} */
  const out = [];
  const nx = Math.floor(WORLD_LIMIT / CELL_X) - 1;
  const nz = Math.floor(WORLD_LIMIT / CELL_Z) - 1;
  for (let cx = -nx; cx < nx; cx++) {
    for (let cz = -nz; cz < nz; cz++) {
      const minX = cx * CELL_X;
      const minZ = cz * CELL_Z;
      const dx = Math.max(minX, 0, -(minX + CELL_X));
      const dz = Math.max(minZ, 0, -(minZ + CELL_Z));
      if (Math.hypot(dx, dz) < GREEN_RADIUS + 20) continue;
      const x = minX + 160; // clear of the side street, 64 for each neighbor
      const z = minZ + LOT / 2;
      if (regionAt(x, z, 200)) continue;
      out.push({ i: 0, x, z, minX, minZ, d: Math.hypot(x, z) + cx * 1e-4 + cz * 1e-6 });
    }
  }
  out.sort((a, b) => a.d - b.d);
  return out.map(({ x, z, minX, minZ }, i) => ({ i, x, z, minX, minZ }));
})();

/** Lots with a house, or part of the lot, inside one of the great hills. They keep their numbers; nobody new is sent there. */
export const BURIED = new Set(LOTS.filter(({ x, z, minX }) => {
  const under = (/** @type {number} */ px, /** @type {number} */ pz, /** @type {number} */ half) =>
    DOMES.some(([cx, cz, r]) => Math.hypot(Math.max(0, Math.abs(px - cx) - half), Math.max(0, Math.abs(pz - cz) - half)) < r + 4);
  return under(x, z, LOT / 2) || under(minX + 64, z + 27, 18) || under(minX + 256, z + 32, 18);
}).map(({ i }) => i));

/** @type {Map<string, number>} */
const lotByCell = new Map(LOTS.map((l) => [`${l.minX / CELL_X},${l.minZ / CELL_Z}`, l.i]));

/** Number of the lot whose street segment holds (x, z), or -1. @param {number} x @param {number} z */
export const segmentAt = (x, z) => lotByCell.get(`${Math.floor(x / CELL_X)},${Math.floor(z / CELL_Z)}`) ?? -1;

/** Number of the lot (x, z) is on, or -1. @param {number} x @param {number} z */
export function lotAt(x, z) {
  const i = segmentAt(x, z);
  if (i < 0) return -1;
  const l = LOTS[i];
  return Math.abs(x - l.x) <= LOT / 2 && Math.abs(z - l.z) <= LOT / 2 ? i : -1;
}

/** The lamp at the front corner of a lot, on the street. @param {number} i */
export const lampOf = (i) => ({ x: LOTS[i].x - 34, z: LOTS[i].z + 74 });
/** Where someone stands when they arrive at their street. @param {number} i */
export const arrivalOf = (i) => ({ x: LOTS[i].x - 26, z: LOTS[i].z + 92 });

/**
 * Tiles that load when lot `i`'s lamp is lit: its street segment, and a road home to the Green.
 * @param {number} i @returns {Array<[number, number, number]>} [tx, tz, biome]
 */
export function lampTiles(i) {
  const l = LOTS[i];
  const tx0 = tileOf(l.minX);
  const tz0 = tileOf(l.minZ);
  /** @type {Map<string, [number, number, number]>} */
  const tiles = new Map();
  for (let a = 0; a < TILES_X; a++) {
    for (let b = 0; b < TILES_Z; b++) {
      const road = a === 0 || b === TILES_Z - 1;
      tiles.set(tileKey(tx0 + a, tz0 + b), [tx0 + a, tz0 + b, road ? BIOME.STREET : BIOME.GREEN]);
    }
  }
  // Streets run along the grid, so the way back turns one corner at most.
  let tx = tx0;
  let tz = tz0 + TILES_Z - 1;
  const goalZ = Math.abs(tz * TILE) > GREEN_RADIUS * 0.7 ? 0 : tz;
  const mark = () => {
    const key = tileKey(tx, tz);
    if (!tiles.has(key)) tiles.set(key, [tx, tz, BIOME.STREET]);
  };
  const home = () => Math.hypot((tx + 0.5) * TILE, (tz + 0.5) * TILE) < GREEN_RADIUS - 24;
  while (tz !== goalZ && !home()) { tz += Math.sign(goalZ - tz); mark(); }
  while (tx !== 0 && !home()) { tx += Math.sign(-tx); mark(); }
  return [...tiles.values()];
}
