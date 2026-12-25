// @ts-check
import { STEP_UP, addSurface, enterBox, isWall } from '../physics.js';
import { WARD } from './neon-ward-plan.js';

/**
 * Everything solid in the Ward behind one provider with a grid, so a thousand boxes cost what ten do.
 * Local coordinates in, world coordinates at the edge.
 *
 * @typedef {{ x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, rise?: 'x' | 'z', from?: number, to?: number, ghost?: boolean, seen?: number }} Solid
 *   rise: a slope along that axis, `from` at the low coordinate, `to` at the high one · ghost: walkable, never pushes
 */

const CELL = 32;
/** @type {Map<number, Solid[]>} */
const grid = new Map();
const key = (/** @type {number} */ x, /** @type {number} */ z) => (Math.floor(x / CELL) + 64) * 256 + Math.floor(z / CELL) + 64;
const NONE = /** @type {Solid[]} */ ([]);
/** Bodies reach this far into neighbouring cells. */
const PAD = 3;
const SLOPE_LOOKS = 14;
let looks = 0;

/** @param {Solid} s */
export function addSolid(s) {
  for (let i = Math.floor((s.x0 - PAD) / CELL); i <= Math.floor((s.x1 + PAD) / CELL); i++) {
    for (let j = Math.floor((s.z0 - PAD) / CELL); j <= Math.floor((s.z1 + PAD) / CELL); j++) {
      const k = (i + 64) * 256 + j + 64;
      const list = grid.get(k);
      if (list) list.push(s);
      else grid.set(k, [s]);
    }
  }
}

/** A slope whose surface is drawn as steps. */
export function addSlope(x0, x1, z0, z1, /** @type {'x' | 'z'} */ rise, from, to) {
  addSolid({ x0, x1, z0, z1, y0: Math.min(from, to), y1: Math.max(from, to), rise, from, to, ghost: true });
}

const topOf = (/** @type {Solid} */ s, /** @type {number} */ x, /** @type {number} */ z) => {
  if (!s.rise) return s.y1;
  const t = s.rise === 'x' ? (x - s.x0) / (s.x1 - s.x0) : (z - s.z0) / (s.z1 - s.z0);
  return /** @type {number} */ (s.from) + (/** @type {number} */ (s.to) - /** @type {number} */ (s.from)) * t;
};

const near = (/** @type {number} */ x, /** @type {number} */ z) => x * x + z * z < 480 * 480;

export function initSolids() {
  addSurface({
    heightAt(wx, wz, y, open) {
      const x = wx - WARD.x;
      const z = wz - WARD.z;
      if (!near(x, z)) return -Infinity;
      let best = -Infinity;
      for (const s of grid.get(key(x, z)) ?? NONE) {
        if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
        if (open && !s.rise && !isWall(s.x1 - s.x0, s.z1 - s.z0, s.y1 - s.y0)) continue;
        const top = topOf(s, x, z);
        if (top <= y && top > best) best = top;
      }
      return best;
    },
    resolve(pos, radius, height) {
      if (!near(pos.x - WARD.x, pos.z - WARD.z)) return;
      for (const s of grid.get(key(pos.x - WARD.x, pos.z - WARD.z)) ?? NONE) {
        if (s.ghost || pos.y + STEP_UP >= s.y1 || pos.y + height <= s.y0) continue;
        const x = pos.x - WARD.x;
        const z = pos.z - WARD.z;
        const l = x - (s.x0 - radius);
        const r = s.x1 + radius - x;
        const b = z - (s.z0 - radius);
        const f = s.z1 + radius - z;
        if (l <= 0 || r <= 0 || b <= 0 || f <= 0) continue;
        const m = Math.min(l, r, b, f);
        if (m === l) pos.x -= l;
        else if (m === r) pos.x += r;
        else if (m === b) pos.z -= b;
        else pos.z += f;
      }
    },
    sight(from, to) {
      const ax = from.x - WARD.x;
      const az = from.z - WARD.z;
      if (!near(ax, az)) return 1;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      const steps = Math.ceil(Math.hypot(dx, dz) / (CELL / 4));
      let best = 1;
      looks++;
      for (let i = 0; i <= steps; i++) {
        const t = steps ? i / steps : 0;
        if (t > best) break;
        for (const s of grid.get(key(ax + dx * t, az + dz * t)) ?? NONE) {
          if (s.seen === looks) continue;
          s.seen = looks;
          if (!s.rise && !isWall(s.x1 - s.x0, s.z1 - s.z0, s.y1 - s.y0)) continue;
          const hit = s.rise ? throughSlope(s, ax, from.y, az, dx, dy, dz)
            : enterBox(ax, from.y, az, dx, dy, dz, s.x0, s.x1, s.y0, s.y1, s.z0, s.z1);
          if (hit < best) best = hit;
        }
      }
      return best;
    },
  });
}

/** Where a line that starts above a slope goes under it. @param {Solid} s @param {number} ax @param {number} ay @param {number} az @param {number} dx @param {number} dy @param {number} dz */
function throughSlope(s, ax, ay, az, dx, dy, dz) {
  if (Math.abs(/** @type {number} */ (s.to) - /** @type {number} */ (s.from)) < 4) return 1;
  let over = false;
  for (let i = 0; i <= SLOPE_LOOKS; i++) {
    const t = i / SLOPE_LOOKS;
    const x = ax + dx * t;
    const z = az + dz * t;
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    const under = ay + dy * t < topOf(s, x, z);
    if (under && over) return (i - 1) / SLOPE_LOOKS;
    if (!under) over = true;
  }
  return 1;
}
