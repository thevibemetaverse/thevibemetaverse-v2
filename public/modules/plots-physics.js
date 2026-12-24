// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { PLOTS } from './constants.js';
import { STEP_UP, addSurface } from './physics.js';
import { MAT, SHAPE, matOf, rotOf, shapeOf } from '../shared/plots-codec.js';
import { blockAt, plotAt, plotFrames } from './plots-data.js';

/**
 * Block collision: standing on, bumping into and picking blocks. Everything
 * works in plot-local coordinates, measured in cells.
 */

const { SIZE, HEIGHT, CELL } = PLOTS;
/**
 * Homes are cosy next to a 10-unit avatar. Colliding a little slimmer and
 * shorter than you look lets everyone through a 2×4 doorway.
 */
const BODY_RADIUS = 1.5;
const BODY_HEIGHT = 7.8;
const EPS = 0.01;

/** Set while the builder hovers: height of an invisible floor, or -Infinity. */
export const lift = { y: -Infinity };

/** @param {number} v */
const isPassable = (v) => {
  const mat = matOf(v);
  return v === 0 || mat === MAT.WATER || mat === MAT.FLOWERS || mat === MAT.LANTERN;
};

/** Undo a block's quarter turns for a point in its cell; result in `turned`. */
const turned = { x: 0, z: 0 };
function unturn(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ rot) {
  for (let i = 0; i < rot; i++) [x, z] = [1 - z, x];
  turned.x = x;
  turned.z = z;
}

/** Top of the block at (fx, fz) inside its cell, 0…1, or -1 where it has no surface. */
function topOf(/** @type {number} */ v, /** @type {number} */ fx, /** @type {number} */ fz) {
  if (isPassable(v)) return -1;
  const rot = rotOf(v);
  switch (shapeOf(v)) {
    case SHAPE.HALF:
      return rot ? 1 : 0.5;
    case SHAPE.SLOPE:
      unturn(fx, fz, rot);
      return 1 - turned.z;
    case SHAPE.STAIRS:
      unturn(fx, fz, rot);
      return turned.z < 0.5 ? 1 : 0.5;
    case SHAPE.PANEL:
      unturn(fx, fz, rot);
      return turned.z <= 0.2 ? 1 : -1;
    case SHAPE.FENCE:
      return Math.abs((rot ? fx : fz) - 0.5) <= 0.12 ? 1 : -1;
    case SHAPE.POLE:
      if (rot === 0) return Math.max(Math.abs(fx - 0.5), Math.abs(fz - 0.5)) <= 0.2 ? 1 : -1;
      return Math.abs((rot === 1 ? fz : fx) - 0.5) <= 0.2 ? 0.7 : -1;
    default:
      return 1;
  }
}

/** Underside of the block, 0…1. @param {number} v */
const bottomOf = (v) => (shapeOf(v) === SHAPE.HALF && rotOf(v) ? 0.5 : shapeOf(v) === SHAPE.POLE && rotOf(v) ? 0.3 : 0);

// Footprints of thin shapes, as [minX, minZ, maxX, maxZ] in the cell.
const FULL = [0, 0, 1, 1];
const PANELS = [[0, 0, 1, 0.2], [0, 0, 0.2, 1], [0, 0.8, 1, 1], [0.8, 0, 1, 1]];
const ALONG_X = [0, 0.38, 1, 0.62];
const ALONG_Z = [0.38, 0, 0.62, 1];
const POST = [0.3, 0.3, 0.7, 0.7];
/** @param {number} v */
function footprint(v) {
  const rot = rotOf(v);
  switch (shapeOf(v)) {
    case SHAPE.PANEL: return PANELS[rot];
    case SHAPE.FENCE: return rot ? ALONG_Z : ALONG_X;
    case SHAPE.POLE: return rot === 0 ? POST : rot === 1 ? ALONG_X : ALONG_Z;
    default: return FULL;
  }
}

const clamp = THREE.MathUtils.clamp;
const local = { x: 0, z: 0 };
/** World x/z → cell coordinates on plot `p`. */
function toCells(/** @type {number} */ p, /** @type {number} */ x, /** @type {number} */ z) {
  const f = plotFrames[p];
  local.x = ((x - f.x) * f.sign) / CELL + SIZE / 2;
  local.z = ((z - f.z) * f.sign) / CELL + SIZE / 2;
}

/**
 * Homes are only solid around the player. The camera probes the ground beneath
 * itself too, and must pass through houses (the cutaway hides them) instead of
 * hopping over every roof along the street.
 */
const SOLID_RANGE = 8;
const nearPlayer = (/** @type {number} */ x, /** @type {number} */ z) => {
  const pos = state.player?.position;
  return !!pos && Math.abs(x - pos.x) < SOLID_RANGE && Math.abs(z - pos.z) < SOLID_RANGE;
};

/** @param {number} x @param {number} z @param {number} y */
function heightAt(x, z, y) {
  const p = plotAt(x, z);
  if (p < 0 || !nearPlayer(x, z)) return -Infinity;
  return blockHeight(p, x, z, y);
}

function blockHeight(/** @type {number} */ p, /** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ y) {
  toCells(p, x, z);
  const ix = Math.floor(local.x);
  const iz = Math.floor(local.z);
  for (let iy = Math.min(HEIGHT - 1, Math.floor(y / CELL)); iy >= 0; iy--) {
    const v = blockAt(p, ix, iy, iz);
    const top = v ? topOf(v, local.x - ix, local.z - iz) : -1;
    if (top >= 0 && (iy + top) * CELL <= y) return (iy + top) * CELL;
  }
  return -Infinity;
}

/** Closest blocking contact found so far this pass. */
const contact = { d2: 0, x: 0, z: 0, ix: 0, iz: 0, inside: false };

/** Does column (ix, iz) hold anything a body with feet at `y` can't step over or duck under? Fills `contact`. */
function testColumn(/** @type {number} */ p, /** @type {number} */ ix, /** @type {number} */ iz, /** @type {number} */ y, /** @type {number} */ best) {
  const from = Math.max(0, Math.floor((y + STEP_UP) / CELL));
  const to = Math.min(HEIGHT - 1, Math.floor((y + BODY_HEIGHT - EPS) / CELL));
  for (let iy = from; iy <= to; iy++) {
    const v = blockAt(p, ix, iy, iz);
    if (isPassable(v) || shapeOf(v) === SHAPE.ARCH) continue;
    const box = footprint(v);
    const nx = clamp(local.x, ix + box[0], ix + box[2]);
    const nz = clamp(local.z, iz + box[1], iz + box[3]);
    const d2 = (local.x - nx) ** 2 + (local.z - nz) ** 2;
    if (d2 >= best) continue;
    const top = topOf(v, clamp(nx - ix, 0, 1), clamp(nz - iz, 0, 1));
    if ((iy + top) * CELL <= y + STEP_UP + EPS || (iy + bottomOf(v)) * CELL >= y + BODY_HEIGHT - EPS) continue;
    Object.assign(contact, { d2, x: nx, z: nz, ix, iz, inside: d2 < 1e-9 });
    best = d2;
  }
  return best;
}

/** Blocked at any distance? Used to find a way out from inside a wall. */
const columnBlocked = (/** @type {number} */ p, /** @type {number} */ ix, /** @type {number} */ iz, /** @type {number} */ y) =>
  testColumn(p, ix, iz, y, Infinity) < Infinity;

/** Bumped your head: come back down, unless there is no room to stand here at all. */
function resolveCeiling(/** @type {number} */ p, /** @type {THREE.Vector3} */ pos) {
  const ix = Math.floor(local.x);
  const iz = Math.floor(local.z);
  const from = Math.max(0, Math.floor((pos.y + BODY_HEIGHT * 0.5) / CELL));
  const to = Math.min(HEIGHT - 1, Math.floor((pos.y + BODY_HEIGHT - EPS) / CELL));
  for (let iy = from; iy <= to; iy++) {
    const v = blockAt(p, ix, iy, iz);
    if (isPassable(v)) continue;
    const y = (iy + bottomOf(v)) * CELL - BODY_HEIGHT;
    if (y >= pos.y || y < Math.max(0, blockHeight(p, pos.x, pos.z, pos.y + STEP_UP)) - EPS) return;
    pos.y = y;
    if (pos === state.player?.position) state.playerVel.y = Math.min(0, state.playerVel.y);
    return;
  }
}

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Standing inside a block (someone just built there): leave by the nearest open side, else climb on top. */
function escape(/** @type {number} */ p, /** @type {THREE.Vector3} */ pos, /** @type {number} */ r) {
  const { ix, iz } = contact;
  let best = Infinity;
  let exitX = local.x;
  let exitZ = local.z;
  const [lx, lz] = [local.x, local.z];
  for (const [sx, sz] of SIDES) {
    const d = sx ? (sx > 0 ? ix + 1 - lx : lx - ix) : sz > 0 ? iz + 1 - lz : lz - iz;
    if (d >= best || columnBlocked(p, ix + sx, iz + sz, pos.y)) continue;
    best = d;
    exitX = sx ? (sx > 0 ? ix + 1 + r : ix - r) : lx;
    exitZ = sz ? (sz > 0 ? iz + 1 + r : iz - r) : lz;
  }
  if (best === Infinity) {
    pos.y = Math.max(0, blockHeight(p, pos.x, pos.z, HEIGHT * CELL + STEP_UP));
    return false;
  }
  local.x = exitX;
  local.z = exitZ;
  return true;
}

/** @param {THREE.Vector3} pos @param {number} radius */
function resolve(pos, radius) {
  if (lift.y > -Infinity || pos.y > HEIGHT * CELL) return;
  resolvePosts(pos, radius);
  const p = nearestLot(pos.x, pos.z);
  if (p < 0) return;
  toCells(p, pos.x, pos.z);
  resolveCeiling(p, pos);
  const r = Math.min(radius, BODY_RADIUS) / CELL;
  let moved = false;
  for (let pass = 0; pass < 4; pass++) {
    let best = r * r - 1e-6;
    let found = false;
    for (let iz = Math.floor(local.z - r); iz <= Math.floor(local.z + r); iz++) {
      for (let ix = Math.floor(local.x - r); ix <= Math.floor(local.x + r); ix++) {
        const d2 = testColumn(p, ix, iz, pos.y, best);
        if (d2 < best) {
          best = d2;
          found = true;
        }
      }
    }
    if (!found) break;
    if (contact.inside) {
      if (!escape(p, pos, r)) return;
    } else {
      const d = Math.sqrt(contact.d2);
      local.x = contact.x + ((local.x - contact.x) / d) * r;
      local.z = contact.z + ((local.z - contact.z) / d) * r;
    }
    moved = true;
  }
  if (!moved) return;
  const f = plotFrames[p];
  pos.x = f.x + (local.x - SIZE / 2) * CELL * f.sign;
  pos.z = f.z + (local.z - SIZE / 2) * CELL * f.sign;
}

/** Like plotAt, but also catches a body leaning over the edge from the street. */
function nearestLot(/** @type {number} */ x, /** @type {number} */ z) {
  const p = plotAt(x, z);
  if (p >= 0) return p;
  for (const [sx, sz] of SIDES) {
    const q = plotAt(x + sx * BODY_RADIUS, z + sz * BODY_RADIUS);
    if (q >= 0) return q;
  }
  return -1;
}

/** Lamp posts, signs and gates: thin street furniture you bump into. @type {Array<{ x: number, z: number, r: number }>} */
const posts = [];
const POST_HEIGHT = 7;

/** @param {number} x @param {number} z @param {number} r */
export function addPost(x, z, r) {
  posts.push({ x, z, r });
}

function resolvePosts(/** @type {THREE.Vector3} */ pos, /** @type {number} */ radius) {
  if (pos.y > POST_HEIGHT || pos.x < 80 || pos.x > 260) return;
  for (const c of posts) {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const min = c.r + Math.min(radius, BODY_RADIUS);
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min || d2 < 1e-6) continue;
    const k = min / Math.sqrt(d2);
    pos.x = c.x + dx * k;
    pos.z = c.z + dz * k;
  }
}

export function initPlotPhysics() {
  addSurface({ heightAt, resolve });
  addSurface({ heightAt: (x, z, y) => (lift.y <= y && nearPlayer(x, z) ? lift.y : -Infinity) });
}

// ── Picking ───────────────────────────────────────────────────

/** What the cursor ray found. `dir` indexes FACE_NORMALS; the cell in front of the hit face is where a block would go. */
export const pick = { hit: false, x: 0, y: 0, z: 0, dir: 2, ground: false };

const o = new THREE.Vector3();
const d = new THREE.Vector3();

/**
 * March a world-space ray through plot `p`.
 * @param {number} p @param {THREE.Ray} ray
 * @param {(x: number, y: number, z: number) => boolean} skip - cells to look straight through
 * @returns {boolean} true when it reached a block or the plot's ground
 */
export function pickBlock(p, ray, skip) {
  const f = plotFrames[p];
  o.set(((ray.origin.x - f.x) * f.sign) / CELL + SIZE / 2, ray.origin.y / CELL, ((ray.origin.z - f.z) * f.sign) / CELL + SIZE / 2);
  d.set(ray.direction.x * f.sign, ray.direction.y, ray.direction.z * f.sign);
  pick.hit = false;

  // Clip to the lot's bounds; remember which face we came in through.
  let enter = 0;
  let exit = Infinity;
  let dir = 2;
  for (let a = 0; a < 3; a++) {
    const size = a === 1 ? HEIGHT : SIZE;
    const oa = o.getComponent(a);
    const da = d.getComponent(a) || 1e-9;
    const t0 = ((da > 0 ? 0 : size) - oa) / da;
    const t1 = ((da > 0 ? size : 0) - oa) / da;
    if (t0 > enter) {
      enter = t0;
      dir = a * 2 + (da > 0 ? 1 : 0);
    }
    exit = Math.min(exit, t1);
  }
  if (enter >= exit) return false;

  const cell = [0, 1, 2].map((a) => {
    const size = a === 1 ? HEIGHT : SIZE;
    return clamp(Math.floor(o.getComponent(a) + d.getComponent(a) * (enter + 1e-5)), 0, size - 1);
  });
  const step = [0, 1, 2].map((a) => (d.getComponent(a) >= 0 ? 1 : -1));
  const next = [0, 1, 2].map((a) => {
    const da = d.getComponent(a) || 1e-9;
    return (cell[a] + (da > 0 ? 1 : 0) - o.getComponent(a)) / da;
  });
  for (let guard = 0; guard < 64; guard++) {
    const [x, y, z] = cell;
    if (blockAt(p, x, y, z) && !skip(x, y, z)) {
      Object.assign(pick, { hit: true, x, y, z, dir, ground: false });
      return true;
    }
    const a = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    cell[a] += step[a];
    dir = a * 2 + (step[a] > 0 ? 1 : 0);
    next[a] += Math.abs(1 / (d.getComponent(a) || 1e-9));
    if (a === 1 && cell[1] < 0) {
      Object.assign(pick, { hit: true, x: cell[0], y: -1, z: cell[2], dir: 2, ground: true });
      return true;
    }
    if (cell[a] < 0 || cell[a] >= (a === 1 ? HEIGHT : SIZE)) return false;
  }
  return false;
}
