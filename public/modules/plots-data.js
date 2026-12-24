// @ts-check
import { state } from './state.js';
import { PLOTS } from './constants.js';
import { CELL_COUNT, PLOT_COUNT, PLOT_HALF, cellIndex, distanceToPlot, inGrid, plotFrame } from '../shared/plots-codec.js';

/**
 * Client-side copy of the neighborhood. The network layer in plots.js writes
 * it; meshing, collision, building and UI read it.
 *
 * @typedef {Object} PlotInfo
 * @property {number} p
 * @property {string | null} owner - pid
 * @property {string} name
 * @property {number} hearts
 * @property {Array<{ pid: string, name: string }>} by - friends who may build
 * @property {string} show - build id of an unclaimed show home
 */

/** @type {PlotInfo[]} */
export const plotInfo = Array.from({ length: PLOT_COUNT }, (_, p) => ({ p, owner: null, name: '', hearts: 0, by: [], show: '' }));
/** @type {Uint16Array[]} */
export const plotGrids = Array.from({ length: PLOT_COUNT }, () => new Uint16Array(CELL_COUNT));
export const plotFrames = Array.from({ length: PLOT_COUNT }, (_, p) => plotFrame(p));
/** Plots whose mesh no longer matches their grid. @type {Set<number>} */
export const dirtyPlots = new Set();
/** Plots I already gave a heart today. @type {Set<number>} */
export const heartedToday = new Set();

const { SIZE, CELL, COLS, PITCH_X, ROW_Z } = PLOTS;

/** Plot whose lot contains (x, z), or -1. Called per physics probe, so no allocations. @param {number} x @param {number} z */
export function plotAt(x, z) {
  const first = plotFrames[0].x - PLOT_HALF;
  const col = Math.floor((x - first) / PITCH_X);
  if (col < 0 || col >= COLS || x - first - col * PITCH_X >= PLOT_HALF * 2) return -1;
  for (let row = 0; row < ROW_Z.length; row++) if (Math.abs(z - ROW_Z[row]) < PLOT_HALF) return row * COLS + col;
  return -1;
}

export const myPlot = () => (state.wallet.pid ? plotInfo.findIndex((i) => i.owner === state.wallet.pid) : -1);

/** @param {number} p */
export const canBuildOn = (p) => {
  const pid = state.wallet.pid;
  const info = plotInfo[p];
  return Boolean(pid && info && (info.owner === pid || info.by.some((f) => f.pid === pid)));
};

/** The closest plot I may build on within `reach` of the player, or -1. @param {number} reach */
export function buildablePlotNear(reach) {
  if (!state.player) return -1;
  const { x, z } = state.player.position;
  let best = -1;
  let bestDistance = reach;
  for (let p = 0; p < PLOT_COUNT; p++) {
    if (!canBuildOn(p)) continue;
    const d = distanceToPlot(p, x, z);
    if (d <= bestDistance) {
      best = p;
      bestDistance = d;
    }
  }
  return best;
}

/** Plot-local units (origin at the lot's front-facing centre) → world. @template {{x:number,y:number,z:number}} T @param {number} p @param {T} v @returns {T} */
export function plotToWorld(p, v) {
  const f = plotFrames[p];
  v.x = f.x + v.x * f.sign;
  v.z = f.z + v.z * f.sign;
  return v;
}

/** World position of a cell's centre. @template {{x:number,y:number,z:number}} T @param {number} p @param {number} i @param {T} out @returns {T} */
export function cellCentre(p, i, out) {
  out.x = ((i % SIZE) + 0.5 - SIZE / 2) * CELL;
  out.y = (Math.floor(i / (SIZE * SIZE)) + 0.5) * CELL;
  out.z = ((Math.floor(i / SIZE) % SIZE) + 0.5 - SIZE / 2) * CELL;
  return plotToWorld(p, out);
}

/** @param {number} p @param {number} x @param {number} y @param {number} z */
export const blockAt = (p, x, y, z) => (inGrid(x, y, z) ? plotGrids[p][cellIndex(x, y, z)] : 0);

/** @param {number} p @param {number} i @param {number} value @returns {boolean} whether anything changed */
export function setBlock(p, i, value) {
  if (plotGrids[p][i] === value) return false;
  plotGrids[p][i] = value;
  dirtyPlots.add(p);
  return true;
}
