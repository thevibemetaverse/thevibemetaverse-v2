// @ts-check
/** Walking on, into and under a house, and keeping the camera on the right side of its walls. */
import { PIECES, TILTS, YAWS, rotate, slopeTop, tiltOf, yawOf } from '../shared/pieces.js';
import { STEP_UP, addSurface } from './physics.js';
import { state } from './state.js';

const CELL = 8;
/** Closer than this to a ceiling and a jump stops. */
const HEAD = 9.2;

/**
 * A solid in its piece's yaw frame. @typedef {{ slot: number, soft: boolean, step: number, x: number, y: number, z: number, cos: number, sin: number, s: any[], see: boolean, slope: boolean, stamp: number }} Block
 * step: treads wind so tightly that the one after next is already underfoot
 */

const COS = Array.from({ length: YAWS }, (_, i) => Math.cos((i / YAWS) * Math.PI * 2));
const SIN = Array.from({ length: YAWS }, (_, i) => Math.sin((i / YAWS) * Math.PI * 2));

/** Stand a tilted solid up again: as a box for quarter turns, as a ramp between them. @param {any[]} s @param {number} tilt */
function tilted(s, tilt) {
  if (!tilt) return { s, flip: false };
  let [y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const y of [s[1], s[4]]) {
    for (const z of [s[2], s[5]]) {
      const [, py, pz] = rotate(tilt * YAWS, 0, y, z);
      y0 = Math.min(y0, py); y1 = Math.max(y1, py); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
    }
  }
  if (tilt % 2 === 0) return { s: [s[0], y0, z0, s[3], y1, z1, s[6] === 'glass' ? 'glass' : undefined], flip: false };
  // Long side up or down?
  const long = s[5] - s[2] > s[4] - s[1];
  const [, up, run] = long ? rotate(tilt * YAWS, 0, 0, 1) : rotate(tilt * YAWS, 0, 1, 0);
  const thick = Math.min(s[5] - s[2], s[4] - s[1]) * 1.41;
  const flip = up * run < 0;
  return { s: flip ? [-s[3], y0 + thick, -z1, -s[0], y1, -z0, 'ramp', thick] : [s[0], y0 + thick, z0, s[3], y1, z1, 'ramp', thick], flip };
}

export class BuildCollider {
  /** @param {{ x: number, y?: number, z: number, yaw?: number }} at */
  constructor({ x, y = 0, z, yaw = 0 }) {
    this.at = { x, y, z, cos: Math.cos(yaw), sin: Math.sin(yaw) };
    /** @type {Map<number, Block[]>} */
    this.cells = new Map();
    /** @type {Map<number, Block[]>} */
    this.bySlot = new Map();
    this.stamp = 0;
    this.lo = [Infinity, Infinity];
    this.hi = [-Infinity, -Infinity];
    this.top = 0;
    this.off = addSurface({
      heightAt: (px, pz, py) => this.heightAt(px, pz, py),
      resolve: (pos, radius, height) => this.resolve(pos, radius, height),
      sight: (from, to) => this.sight(from, to),
      house: true,
    });
  }

  /** @param {number} slot @param {import('../shared/pieces.js').Piece} p */
  add(slot, p, open = false) {
    this.remove(slot);
    const d = PIECES[p.t];
    // You can pick these out, never walk into them.
    const soft = open || SOFT.has(d.key);
    const see = d.bears && d.group !== 'stairs' && d.group !== 'frame' && d.key !== 'parapet' && d.key !== 'wall-low' && d.key !== 'wall-quarter';
    const tilt = tiltOf(p.turn) % TILTS;
    /** @type {Block[]} */
    const blocks = [];
    for (const raw of d.solids) {
      const { s, flip } = tilted(raw, tilt);
      const yaw = (yawOf(p.turn) + (flip ? YAWS / 2 : 0)) % YAWS;
      const slope = s[6] === 'ramp' || s[6] === 'hip' || s[6] === 'valley';
      const b = { slot, soft, step: d.key === 'spiral' ? 1.6 : 0, x: p.x, y: p.y, z: p.z, cos: COS[yaw], sin: SIN[yaw], s, see: see && !open && (s[6] !== 'glass' || d.group === 'wall'), slope, stamp: 0 };
      blocks.push(b);
      const cx = (s[0] + s[3]) / 2;
      const cz = (s[2] + s[5]) / 2;
      const hx = (s[3] - s[0]) / 2;
      const hz = (s[5] - s[2]) / 2;
      const wx = p.x + b.cos * cx + b.sin * cz;
      const wz = p.z - b.sin * cx + b.cos * cz;
      const ex = Math.abs(b.cos) * hx + Math.abs(b.sin) * hz + 0.01;
      const ez = Math.abs(b.sin) * hx + Math.abs(b.cos) * hz + 0.01;
      this.lo = [Math.min(this.lo[0], wx - ex), Math.min(this.lo[1], wz - ez)];
      this.hi = [Math.max(this.hi[0], wx + ex), Math.max(this.hi[1], wz + ez)];
      this.top = Math.max(this.top, p.y + s[4]);
      for (let i = Math.floor((wx - ex) / CELL); i <= Math.floor((wx + ex) / CELL); i++) {
        for (let k = Math.floor((wz - ez) / CELL); k <= Math.floor((wz + ez) / CELL); k++) {
          const key = (i + 512) * 1024 + k + 512;
          const list = this.cells.get(key);
          if (list) list.push(b);
          else this.cells.set(key, [b]);
        }
      }
    }
    this.bySlot.set(slot, blocks);
  }

  /** @param {number} slot */
  remove(slot) {
    const blocks = this.bySlot.get(slot);
    if (!blocks) return;
    this.bySlot.delete(slot);
    // Marked, and swept from a cell the next time someone looks there.
    for (const b of blocks) b.slot = -1;
  }

  /** Open doors let you through, and can still be picked. @param {number} slot @param {boolean} open @param {import('../shared/pieces.js').Piece} p */
  setDoor(slot, open, p) {
    this.add(slot, p, open);
  }

  #cell(/** @type {number} */ x, /** @type {number} */ z) {
    const key = (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
    const list = this.cells.get(key);
    if (!list) return null;
    let gone = false;
    for (let i = 0; i < list.length; i++) gone ||= list[i].slot < 0;
    if (gone) {
      const kept = list.filter((b) => b.slot >= 0);
      this.cells.set(key, kept);
      return kept;
    }
    return list;
  }

  /** World → house. */
  #in(/** @type {number} */ x, /** @type {number} */ z) {
    const { at } = this;
    const dx = x - at.x;
    const dz = z - at.z;
    here.x = at.cos * dx - at.sin * dz;
    here.z = at.sin * dx + at.cos * dz;
    return here.x > this.lo[0] - 3 && here.x < this.hi[0] + 3 && here.z > this.lo[1] - 3 && here.z < this.hi[1] + 3;
  }

  /** @param {number} wx @param {number} wz @param {number} wy */
  heightAt(wx, wz, wy) {
    if (!this.#in(wx, wz)) return -Infinity;
    const { x, z } = here;
    const y = wy - this.at.y;
    let best = -Infinity;
    const list = this.#cell(x, z);
    if (!list) return best;
    for (const b of list) {
      if (b.soft) continue;
      const lx = b.cos * (x - b.x) - b.sin * (z - b.z);
      const lz = b.sin * (x - b.x) + b.cos * (z - b.z);
      const { s } = b;
      if (lx < s[0] || lx > s[3] || lz < s[2] || lz > s[5] || outside(s, lx, lz, 0)) continue;
      const top = b.y + (b.slope ? slopeTop(s, lx, lz) : s[4]);
      if (top <= y && top > best) best = top;
    }
    return best + this.at.y;
  }

  /** @param {import('three').Vector3} pos @param {number} radius @param {number} height */
  resolve(pos, radius, height) {
    if (!this.#in(pos.x, pos.z) || pos.y > this.at.y + this.top + 1) return;
    let { x, z } = here;
    const y = pos.y - this.at.y;
    let lift = 0;
    this.stamp++;
    for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) {
      for (let k = Math.floor((z - radius) / CELL); k <= Math.floor((z + radius) / CELL); k++) {
        const list = this.#cell((i + 0.5) * CELL, (k + 0.5) * CELL);
        if (!list) continue;
        for (const b of list) {
          if (b.soft || b.stamp === this.stamp) continue;
          b.stamp = this.stamp;
          const { s } = b;
          let lx = b.cos * (x - b.x) - b.sin * (z - b.z);
          let lz = b.sin * (x - b.x) + b.cos * (z - b.z);
          const nx = Math.min(s[3], Math.max(s[0], lx));
          const nz = Math.min(s[5], Math.max(s[2], lz));
          const dx = lx - nx;
          const dz = lz - nz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= radius * radius || outside(s, lx, lz, radius)) continue;
          const top = b.y + (b.slope ? slopeTop(s, nx, nz) : s[4]);
          const low = b.slope ? top - s[7] : b.y + s[1];
          if (y + STEP_UP + b.step >= top || y + height <= low) continue;
          const over = y + height - low;
          if (d2 < 1e-8) {
            // Overhead: jumping into a ceiling, or walking in under a slope.
            if (state.playerVel.y > 0 && over < 4) {
              lift = Math.min(lift, low - HEAD - y);
              state.playerVel.y = 0;
              continue;
            }
            if (b.slope && s[6] === 'ramp') {
              lz += Math.min(1.5, (over * (s[5] - s[2])) / Math.max(1, s[4] - s[1]));
            } else {
              const out = [lx - s[0], s[3] - lx, lz - s[2], s[5] - lz];
              const m = Math.min(...out);
              if (m > 6 && over < 4) continue;
              if (m === out[0]) lx = s[0] - radius;
              else if (m === out[1]) lx = s[3] + radius;
              else if (m === out[2]) lz = s[2] - radius;
              else lz = s[5] + radius;
            }
          } else {
            const g = radius / Math.sqrt(d2);
            lx = nx + dx * g;
            lz = nz + dz * g;
          }
          x = b.x + b.cos * lx + b.sin * lz;
          z = b.z - b.sin * lx + b.cos * lz;
        }
      }
    }
    const { at } = this;
    pos.x = at.x + at.cos * x + at.sin * z;
    pos.z = at.z - at.sin * x + at.cos * z;
    pos.y += lift;
  }

  /** How far along from → to you can see before a wall, 0..1. @param {{x:number,y:number,z:number}} from @param {{x:number,y:number,z:number}} to @param {boolean} [any] stop at everything you could touch */
  sight(from, to, any = false) {
    this.#in(from.x, from.z);
    hit.slot = -1;
    const a = start;
    const e = end;
    a[0] = here.x; a[1] = from.y - this.at.y; a[2] = here.z;
    this.#in(to.x, to.z);
    e[0] = here.x; e[1] = to.y - this.at.y; e[2] = here.z;
    if (Math.max(a[0], e[0]) < this.lo[0] || Math.min(a[0], e[0]) > this.hi[0] || Math.max(a[2], e[2]) < this.lo[1] || Math.min(a[2], e[2]) > this.hi[1]) return 1;
    let best = 1;
    this.stamp++;
    const len = Math.hypot(e[0] - a[0], e[2] - a[2]);
    const steps = Math.max(1, Math.ceil(len / (CELL * 0.45)));
    for (let n = 0; n <= steps; n++) {
      const t = n / steps;
      if (t > best + 0.1) break;
      const list = this.#cell(a[0] + (e[0] - a[0]) * t, a[2] + (e[2] - a[2]) * t);
      if (!list) continue;
      for (const b of list) {
        if (b.stamp === this.stamp || !(b.see || any)) continue;
        b.stamp = this.stamp;
        const f = through(b, a, e);
        if (f < best) {
          best = f;
          hit.slot = b.slot;
          hit.normal[0] = face.x * b.cos + face.z * b.sin;
          hit.normal[1] = face.y;
          hit.normal[2] = -face.x * b.sin + face.z * b.cos;
        }
      }
    }
    return best;
  }

  /** What a line hits first, in the house's own axes. @param {{x:number,y:number,z:number}} from @param {{x:number,y:number,z:number}} to */
  pick(from, to) {
    const t = this.sight(from, to, true);
    return hit.slot < 0 ? null : { slot: hit.slot, t, normal: [...hit.normal] };
  }

  dispose() { this.off(); }
}

const SOFT = new Set(['rug', 'neon', 'socket', 'sconce', 'picture', 'panel-light', 'pendant']);
const here = { x: 0, z: 0 };
const hit = { slot: -1, normal: [0, 1, 0] };
const face = { x: 0, y: 0, z: 0 };
/** Written over by every look: the ends of the line in the house's axes, then in one block's, and that block's box. */
const start = [0, 0, 0];
const end = [0, 0, 0];
const p0 = [0, 0, 0];
const p1 = [0, 0, 0];
const min = [0, 0, 0];
const max = [0, 0, 0];

/** Off the cut or round side of a corner piece. @param {any[]} s @param {number} x @param {number} z @param {number} r */
function outside(s, x, z, r) {
  if (s[6] === 'tri') return (x - s[0]) / (s[3] - s[0]) + (z - s[2]) / (s[5] - s[2]) > 1 + r / 11;
  if (s[6] === 'arc') return Math.hypot(x - s[0], z - s[2]) > s[3] - s[0] + r;
  return false;
}

/** Where a line enters a block, 0..1, or 2. Slopes are felt out step by step. @param {Block} b @param {number[]} a @param {number[]} e */
function through(b, a, e) {
  const { s } = b;
  p0[0] = b.cos * (a[0] - b.x) - b.sin * (a[2] - b.z); p0[1] = a[1] - b.y; p0[2] = b.sin * (a[0] - b.x) + b.cos * (a[2] - b.z);
  p1[0] = b.cos * (e[0] - b.x) - b.sin * (e[2] - b.z); p1[1] = e[1] - b.y; p1[2] = b.sin * (e[0] - b.x) + b.cos * (e[2] - b.z);
  min[0] = s[0]; min[1] = b.slope ? s[1] - s[7] : s[1]; min[2] = s[2];
  max[0] = s[3]; max[1] = s[4]; max[2] = s[5];
  let t0 = 0;
  let t1 = 1;
  let axis = -1;
  for (let i = 0; i < 3; i++) {
    const d = p1[i] - p0[i];
    if (Math.abs(d) < 1e-6) {
      if (p0[i] < min[i] || p0[i] > max[i]) return 2;
      continue;
    }
    const u = (min[i] - p0[i]) / d;
    const w = (max[i] - p0[i]) / d;
    if (Math.min(u, w) > t0) { t0 = Math.min(u, w); axis = i; }
    t1 = Math.min(t1, Math.max(u, w));
    if (t0 > t1) return 2;
  }
  face.x = face.y = face.z = 0;
  if (!b.slope && s[6] !== 'tri' && s[6] !== 'arc') {
    if (axis < 0) return 2; // started inside it
    face[/** @type {'x' | 'y' | 'z'} */ ('xyz'[axis])] = Math.sign(p0[axis] - p1[axis]);
    return t0;
  }
  let was = 0;
  for (let i = 0; i <= 16; i++) {
    const t = t0 + ((t1 - t0) * i) / 16;
    const x = p0[0] + (p1[0] - p0[0]) * t;
    const y = p0[1] + (p1[1] - p0[1]) * t;
    const z = p0[2] + (p1[2] - p0[2]) * t;
    if (outside(s, x, z, 0)) continue;
    const top = b.slope ? slopeTop(s, x, z) : s[4];
    const above = y > top;
    const below = b.slope && y < top - s[7];
    const side = above ? 1 : below ? -1 : 0;
    if (!side || (was && side !== was)) {
      face.y = was >= 0 ? 1 : -1;
      return t;
    }
    was = side;
  }
  return 2;
}
