// @ts-check
/**
 * Where the sky whale is, as a pure function of the shared clock. Imported by
 * the browser (to draw and ride it) and by the server (to check who rode it), so
 * it must stay free of DOM and three.js.
 *
 * A visit: breach out of the north-west sea, two laps over the island, then
 * either a dive back into the sea or a climb into the stars, on alternate visits.
 */

/** A visit starts at every multiple of this. */
export const WHALE_PERIOD_S = 15 * 60;
export const WHALE_VISIT_S = 6 * 60;
/** By now it has left the water and is over the top of its leap. */
export const WHALE_BREACH_S = 40;
/** Riders get a heads-up when this much of the visit is left. */
export const WHALE_FAREWELL_S = 50;
const LAP_S = 150;
const START_ANGLE = -1.22; // breaches to the north-west, in view of spawn
const LOOP_RADIUS = 185;
/** The loop tightens to the north so it passes close to the Observatory. */
const NORTH_PINCH = 28;
const CRUISE_Y = 140;
/** Lowest pass, over the low islands in the north-west. */
const DIP_ANGLE = -Math.PI / 4;
const DIP_DEPTH = 44;
/** It swings wide on the low pass so its flippers clear the Windgate island. */
const DIP_SWING = 20;
const EXIT_START_S = WHALE_VISIT_S - 60;

/**
 * @typedef {Object} WhaleVisit
 * @property {number} index - which appearance this is (or the last one, between visits)
 * @property {number} s - seconds since that appearance began
 * @property {boolean} active
 * @property {number} nextInS - seconds until the next appearance begins
 */

/**
 * @param {number} ms - shared epoch milliseconds
 * @returns {WhaleVisit}
 */
export function whaleVisit(ms) {
  const t = ms / 1000;
  const index = Math.floor(t / WHALE_PERIOD_S);
  const s = t - index * WHALE_PERIOD_S;
  return { index, s, active: s < WHALE_VISIT_S, nextInS: WHALE_PERIOD_S - s };
}

/** Even visits end with a dive, odd ones fade into the stars. @param {number} index */
export function whaleAscends(index) {
  return index % 2 === 1;
}

/** @param {number} x */
function ease(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Smooth hump of height 1 around `center`. @param {number} x @param {number} center @param {number} width */
function hump(x, center, width) {
  return Math.exp(-(((x - center) / width) ** 2));
}

/** Smooth periodic hump of height 1 at `center`. @param {number} a @param {number} center @param {number} sharpness */
function angularHump(a, center, sharpness) {
  return Math.exp(sharpness * (Math.cos(a - center) - 1));
}

/**
 * @param {number} s @param {number} index
 * @param {{ x: number, y: number, z: number }} out
 */
function pointAt(s, index, out) {
  const a = START_ANGLE + (s / LAP_S) * Math.PI * 2;
  const dip = angularHump(a, DIP_ANGLE, 6);
  let r = LOOP_RADIUS - NORTH_PINCH * angularHump(a, 0.1, 8) + DIP_SWING * dip;
  let y = CRUISE_Y + 6 * Math.sin(a * 2 + 0.6) - DIP_DEPTH * dip;

  // Out of the water steeply, then in toward the island: still over open sea while breaching.
  r += 215 * (1 - ease((s - 12) / 52));
  y += -235 * (1 - ease(s / 42)) + 34 * hump(s, 36, 13);

  if (whaleAscends(index)) {
    y += 250 * ease((s - EXIT_START_S) / 60);
  } else {
    r += 215 * ease((s - EXIT_START_S) / 44);
    y += 30 * hump(s, WHALE_VISIT_S - 36, 11) - 245 * ease((s - EXIT_START_S - 20) / 40);
  }
  out.x = Math.sin(a) * r;
  out.y = y;
  out.z = -Math.cos(a) * r;
}

/**
 * Position plus an orthonormal frame. In the whale's own space +Z is the nose,
 * +Y the back and +X its left side.
 *
 * @typedef {Object} WhalePose
 * @property {number} x @property {number} y @property {number} z
 * @property {number} sx @property {number} sy @property {number} sz - left side
 * @property {number} ux @property {number} uy @property {number} uz - up
 * @property {number} fx @property {number} fy @property {number} fz - forward
 */

/** @returns {WhalePose} */
export function createWhalePose() {
  return { x: 0, y: 0, z: 0, sx: 1, sy: 0, sz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: 1 };
}

const ahead = { x: 0, y: 0, z: 0 };
const behind = { x: 0, y: 0, z: 0 };
const TANGENT_STEP_S = 0.25;

/**
 * @param {number} s - seconds into the visit
 * @param {number} index - visit index
 * @param {WhalePose} out
 */
export function whalePose(s, index, out) {
  pointAt(s + TANGENT_STEP_S, index, ahead);
  pointAt(s - TANGENT_STEP_S, index, behind);
  let fx = ahead.x - behind.x;
  let fy = ahead.y - behind.y;
  let fz = ahead.z - behind.z;
  const len = Math.hypot(fx, fy, fz);
  fx /= len;
  fy /= len;
  fz /= len;

  // Left = up × forward, then roll into the (rightward) turn.
  const flat = Math.hypot(fx, fz);
  const lx = fz / flat;
  const lz = -fx / flat;
  const vx = fy * lz; // forward × left
  const vy = fz * lx - fx * lz;
  const vz = -fy * lx;
  const roll = 0.12 + 0.07 * Math.sin(s * 0.11);
  const c = Math.cos(roll);
  const n = Math.sin(roll);

  pointAt(s, index, out);
  out.fx = fx;
  out.fy = fy;
  out.fz = fz;
  out.sx = lx * c + vx * n;
  out.sy = vy * n;
  out.sz = lz * c + vz * n;
  out.ux = vx * c - lx * n;
  out.uy = vy * c;
  out.uz = vz * c - lz * n;
  return out;
}

/** Is a world point on, or hugging, the whale? Generous: it backs a reward check, not physics. */
export function nearWhale(/** @type {WhalePose} */ p, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  const dx = x - p.x;
  const dy = y - p.y;
  const dz = z - p.z;
  const side = dx * p.sx + dy * p.sy + dz * p.sz;
  const up = dx * p.ux + dy * p.uy + dz * p.uz;
  const fwd = dx * p.fx + dy * p.fy + dz * p.fz;
  return Math.abs(side) < 24 && Math.abs(fwd) < 78 && up > -14 && up < 45;
}
