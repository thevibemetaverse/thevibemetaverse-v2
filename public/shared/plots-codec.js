// @ts-check
import { PLOTS, ZONES } from '../modules/constants.js';

/**
 * Block format and plot layout, shared by the browser and the server.
 *
 * A plot is a Uint16 grid. Each cell is 0 (air) or a packed block:
 *   bits 0–4 material · bits 5–7 shape · bits 8–9 quarter turns
 * On the wire a grid is run-length encoded into the 6 spare bits, then base64'd.
 */

const { SIZE, HEIGHT, CELL } = PLOTS;

export const PLOT_COUNT = PLOTS.COLS * PLOTS.ROWS;
export const CELL_COUNT = SIZE * SIZE * HEIGHT;
/** Half a plot's side, world units. */
export const PLOT_HALF = (SIZE * CELL) / 2;

export const MAT = Object.freeze({
  WHITE: 1, SAND: 2, BUTTER: 3, CORAL: 4, ROSE: 5, SAGE: 6, SKY: 7, PLUM: 8, INK: 9,
  OAK: 10, WALNUT: 11, STONE: 12, BRICK: 13, RED_TILE: 14, SLATE: 15,
  LEAF: 16, BLOSSOM: 17, GLASS: 18, WATER: 19, GLOW: 20,
  // Things: whole objects rather than materials, so they ignore shape.
  LANTERN: 21, FLOWERS: 22,
});
const MAT_MAX = MAT.FLOWERS;

export const SHAPE = Object.freeze({
  BLOCK: 0, SLOPE: 1, HALF: 2, STAIRS: 3, ARCH: 4, PANEL: 5, FENCE: 6, POLE: 7,
});
/** Distinct quarter turns per shape. HALF: bottom, top. FENCE: along x, z. POLE: up, x, z. */
export const SHAPE_TURNS = Object.freeze([1, 4, 2, 4, 4, 4, 2, 3]);

/** @param {number} mat */
export const isThing = (mat) => mat >= MAT.LANTERN;

/** @param {number} mat @param {number} [shape] @param {number} [rot] */
export function packBlock(mat, shape = 0, rot = 0) {
  if (isThing(mat)) return mat;
  return mat | (shape << 5) | ((rot % SHAPE_TURNS[shape]) << 8);
}
/** @param {number} v */
export const matOf = (v) => v & 31;
/** @param {number} v */
export const shapeOf = (v) => (v >> 5) & 7;
/** @param {number} v */
export const rotOf = (v) => (v >> 8) & 3;

/** True for air or a canonical block value — the only things a grid may contain. @param {unknown} v */
export function isBlockValue(v) {
  if (v === 0) return true;
  if (!Number.isInteger(v)) return false;
  const n = /** @type {number} */ (v);
  if (n < 0 || n > 1023) return false;
  const mat = matOf(n);
  return mat >= 1 && mat <= MAT_MAX && packBlock(mat, shapeOf(n), rotOf(n)) === n;
}

/** @param {number} x @param {number} y @param {number} z */
export const cellIndex = (x, y, z) => x + SIZE * (z + SIZE * y);
/** @param {number} x @param {number} y @param {number} z */
export const inGrid = (x, y, z) => x >= 0 && x < SIZE && z >= 0 && z < SIZE && y >= 0 && y < HEIGHT;

/** @param {Uint16Array} grid */
export function countBlocks(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i]) n++;
  return n;
}

/** @param {Uint16Array} grid @returns {string} */
export function encodeGrid(grid) {
  let bytes = '';
  let last = grid.length;
  while (last > 0 && grid[last - 1] === 0) last--; // everything above the roof is air
  for (let i = 0; i < last; ) {
    const v = grid[i];
    let run = 1;
    while (run < 64 && i + run < last && grid[i + run] === v) run++;
    const word = v | ((run - 1) << 10);
    bytes += String.fromCharCode(word & 255, word >> 8);
    i += run;
  }
  return btoa(bytes);
}

/** Tolerant: malformed input yields air, never a throw. @param {unknown} text @returns {Uint16Array} */
export function decodeGrid(text) {
  const grid = new Uint16Array(CELL_COUNT);
  if (typeof text !== 'string') return grid;
  let bytes = '';
  try {
    bytes = atob(text);
  } catch {
    return grid;
  }
  let at = 0;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const word = bytes.charCodeAt(i) | (bytes.charCodeAt(i + 1) << 8);
    const v = word & 1023;
    const end = Math.min(CELL_COUNT, at + (word >> 10) + 1);
    if (isBlockValue(v)) grid.fill(v, at, end);
    at = end;
  }
  return grid;
}

/**
 * Where plot `p` sits. `sign` is +1 when its front faces +z and −1 when it is
 * turned half way round to face the street on its −z side, so block grids are
 * always authored front-to-+z.
 * @param {number} p
 */
export function plotFrame(p) {
  const col = p % PLOTS.COLS;
  const row = Math.floor(p / PLOTS.COLS);
  return {
    x: ZONES.NEIGHBORHOOD.x + (col - (PLOTS.COLS - 1) / 2) * PLOTS.PITCH_X,
    z: PLOTS.ROW_Z[row],
    sign: row % 2 === 0 ? 1 : -1,
  };
}

/** Distance from a plot's edge; 0 when standing on it. @param {number} p @param {number} x @param {number} z */
export function distanceToPlot(p, x, z) {
  const f = plotFrame(p);
  const dx = Math.max(0, Math.abs(x - f.x) - PLOT_HALF);
  const dz = Math.max(0, Math.abs(z - f.z) - PLOT_HALF);
  return Math.hypot(dx, dz);
}
