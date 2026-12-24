// @ts-check
import * as THREE from 'three';
import { PLOTS } from './constants.js';
import { MAT, SHAPE, cellIndex, inGrid, isThing, matOf, rotOf, shapeOf } from '../shared/plots-codec.js';

/**
 * Turns block grids into merged, face-culled geometry with baked ambient
 * occlusion. Everything the neighborhood is made of (homes, streets, hedges,
 * lamps) goes through GeometryWriter and shares one material, so the vertex
 * format here and the shader in plots-material.js are a pair.
 */

/** Surface looks understood by the block shader. */
export const PATTERN = Object.freeze({
  PLASTER: 0, WOOD: 1, STONE: 2, BRICK: 3, LEAF: 4, TILE: 5, WATER: 6, GLASS: 7, GLOW: 8, PAVING: 9, LAWN: 10,
});

/** @type {Record<number, { name: string, color: string, pattern: number, jitter: number }>} */
export const MATERIALS = {
  [MAT.WHITE]: { name: 'White', color: '#f6f1e6', pattern: PATTERN.PLASTER, jitter: 0.015 },
  [MAT.SAND]: { name: 'Sand', color: '#ead2a8', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.BUTTER]: { name: 'Butter', color: '#f5c65b', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.CORAL]: { name: 'Coral', color: '#e8654f', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.ROSE]: { name: 'Rose', color: '#f0a9a5', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.SAGE]: { name: 'Sage', color: '#a3bf98', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.SKY]: { name: 'Sky', color: '#8cc3de', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.PLUM]: { name: 'Plum', color: '#9b77b8', pattern: PATTERN.PLASTER, jitter: 0.02 },
  [MAT.INK]: { name: 'Ink', color: '#453c5c', pattern: PATTERN.PLASTER, jitter: 0.03 },
  [MAT.OAK]: { name: 'Oak', color: '#c68f55', pattern: PATTERN.WOOD, jitter: 0.06 },
  [MAT.WALNUT]: { name: 'Walnut', color: '#75492f', pattern: PATTERN.WOOD, jitter: 0.06 },
  [MAT.STONE]: { name: 'Stone', color: '#b3afa8', pattern: PATTERN.STONE, jitter: 0.05 },
  [MAT.BRICK]: { name: 'Brick', color: '#bd5f48', pattern: PATTERN.BRICK, jitter: 0.03 },
  [MAT.RED_TILE]: { name: 'Clay tile', color: '#cc5a3a', pattern: PATTERN.TILE, jitter: 0.05 },
  [MAT.SLATE]: { name: 'Slate', color: '#5f6f92', pattern: PATTERN.TILE, jitter: 0.05 },
  [MAT.LEAF]: { name: 'Leaves', color: '#6fa544', pattern: PATTERN.LEAF, jitter: 0.08 },
  [MAT.BLOSSOM]: { name: 'Blossom', color: '#f7a8c4', pattern: PATTERN.LEAF, jitter: 0.07 },
  [MAT.GLASS]: { name: 'Glass', color: '#cfeefa', pattern: PATTERN.GLASS, jitter: 0 },
  [MAT.WATER]: { name: 'Water', color: '#3fa9c9', pattern: PATTERN.WATER, jitter: 0 },
  [MAT.GLOW]: { name: 'Glow', color: '#ffd08a', pattern: PATTERN.GLOW, jitter: 0 },
  [MAT.LANTERN]: { name: 'Lantern', color: '#ffc874', pattern: PATTERN.GLOW, jitter: 0 },
  [MAT.FLOWERS]: { name: 'Flower box', color: '#e8654f', pattern: PATTERN.PLASTER, jitter: 0 },
};

/** Street-only surfaces that never appear in the palette. */
export const PAVING = { name: 'Paving', color: '#d9c3a0', pattern: PATTERN.PAVING, jitter: 0 };
export const LAWN = { name: 'Lawn', color: '#86b858', pattern: PATTERN.LAWN, jitter: 0 };
export const HEDGE = { name: 'Hedge', color: '#558a42', pattern: PATTERN.LEAF, jitter: 0 };

/** Cell id for geometry that isn't part of any plot; the pop animation skips it. */
export const STATIC_CELL = 65535;
/** Face sizes are stored as a fraction of this many blocks. */
const FACE_SIZE_RANGE = 8;
const BLOCK_BYTES = { tint: 4, info: 4, face: 4 };

const { SIZE, CELL } = PLOTS;
const color = new THREE.Color();

/** @typedef {{ name: string, color: string, pattern: number, jitter: number }} BlockMaterial */

/** Square-root encoded linear colour, so 8 bits per channel don't band in the darks. @param {BlockMaterial} m */
function tintOf(m) {
  color.set(m.color);
  return [Math.sqrt(color.r), Math.sqrt(color.g), Math.sqrt(color.b)];
}
/** @type {Map<BlockMaterial, number[]>} */
const tints = new Map();
/** @param {BlockMaterial} m */
function cachedTint(m) {
  let t = tints.get(m);
  if (!t) tints.set(m, (t = tintOf(m)));
  return t;
}

/** Growable vertex buffers, reused between rebuilds. */
export class GeometryWriter {
  constructor(capacity = 4096) {
    this.verts = 0;
    this.indices = 0;
    this.reserve(capacity);
  }

  /** @param {number} capacity */
  reserve(capacity) {
    const old = this.position ? { ...this } : null;
    this.capacity = capacity;
    this.position = new Float32Array(capacity * 3);
    this.normal = new Int8Array(capacity * 4);
    this.uv = new Float32Array(capacity * 2);
    this.tint = new Uint8Array(capacity * BLOCK_BYTES.tint);
    this.info = new Uint8Array(capacity * BLOCK_BYTES.info);
    this.face = new Uint8Array(capacity * BLOCK_BYTES.face);
    this.index = new Uint32Array(capacity * 2);
    if (!old) return;
    for (const key of ['position', 'normal', 'uv', 'tint', 'info', 'face', 'index']) this[key].set(old[key]);
  }

  clear() {
    this.verts = 0;
    this.indices = 0;
  }

  /**
   * @param {number} x @param {number} y @param {number} z
   * @param {number[]} n @param {number} u @param {number} v
   * @param {number[]} tint @param {number} shade @param {number} ao
   * @param {number} cell @param {number} pattern @param {number} edges
   * @param {number} fu @param {number} fv @param {number} fw @param {number} fh
   */
  vertex(x, y, z, n, u, v, tint, shade, ao, cell, pattern, edges, fu, fv, fw, fh) {
    if (this.verts + 1 > this.capacity) this.reserve(this.capacity * 2);
    const i = this.verts++;
    this.position[i * 3] = x;
    this.position[i * 3 + 1] = y;
    this.position[i * 3 + 2] = z;
    this.normal[i * 4] = n[0] * 127;
    this.normal[i * 4 + 1] = n[1] * 127;
    this.normal[i * 4 + 2] = n[2] * 127;
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    const o = i * 4;
    this.tint[o] = Math.min(255, tint[0] * shade * 255);
    this.tint[o + 1] = Math.min(255, tint[1] * shade * 255);
    this.tint[o + 2] = Math.min(255, tint[2] * shade * 255);
    this.tint[o + 3] = ao * 255;
    this.info[o] = cell & 255;
    this.info[o + 1] = cell >> 8;
    this.info[o + 2] = pattern;
    this.info[o + 3] = edges;
    this.face[o] = fu * 255;
    this.face[o + 1] = fv * 255;
    this.face[o + 2] = Math.min(255, (fw / FACE_SIZE_RANGE) * 255);
    this.face[o + 3] = Math.min(255, (fh / FACE_SIZE_RANGE) * 255);
  }

  /** @param {number} a @param {number} b @param {number} c */
  triangle(a, b, c) {
    if (this.indices + 3 > this.index.length) this.reserve(this.capacity * 2);
    this.index[this.indices++] = a;
    this.index[this.indices++] = b;
    this.index[this.indices++] = c;
  }

  /** @returns {THREE.BufferGeometry | null} null when nothing was written */
  build() {
    if (!this.indices) return null;
    const n = this.verts;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.position.slice(0, n * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.normal.slice(0, n * 4), 4, true));
    geo.setAttribute('aUv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    geo.setAttribute('aTint', new THREE.BufferAttribute(this.tint.slice(0, n * 4), 4, true));
    geo.setAttribute('aInfo', new THREE.BufferAttribute(this.info.slice(0, n * 4), 4));
    geo.setAttribute('aFace', new THREE.BufferAttribute(this.face.slice(0, n * 4), 4, true));
    const index = this.index.subarray(0, this.indices);
    geo.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(index) : new Uint32Array(index), 1));
    geo.computeBoundingSphere();
    return geo;
  }

  /**
   * Axis-aligned box in world units, uv'd in block units so patterns line up across neighbours.
   * @param {number} x0 @param {number} y0 @param {number} z0
   * @param {number} x1 @param {number} y1 @param {number} z1
   * @param {BlockMaterial} m
   * @param {number} [skip] - bitmask of face directions to leave out (see DIRS)
   */
  box(x0, y0, z0, x1, y1, z1, m, skip = 8) {
    const lo = [x0, y0, z0];
    const size = [x1 - x0, y1 - y0, z1 - z0];
    const tint = cachedTint(m);
    for (let d = 0; d < 6; d++) {
      if (skip & (1 << d)) continue;
      const { n, u, v } = DIRS[d];
      const first = this.verts;
      for (const [cu, cv] of CORNERS) {
        const q = [0, 1, 2].map((a) => lo[a] + size[a] * (Math.max(0, n[a]) + axisAt(u[a], cu) + axisAt(v[a], cv)));
        const [tu, tv] = planarUv(n, q[0] / CELL, q[1] / CELL, q[2] / CELL);
        const w = Math.abs(u[0] * size[0] + u[1] * size[1] + u[2] * size[2]) / CELL;
        const h = Math.abs(v[0] * size[0] + v[1] * size[1] + v[2] * size[2]) / CELL;
        const grounded = n[1] === 0 && q[1] < 0.3 ? 0.62 : 1;
        this.vertex(q[0], q[1], q[2], n, tu, tv, tint, 1, grounded, STATIC_CELL, m.pattern, 15, cu, cv, w, h);
      }
      this.triangle(first, first + 1, first + 2);
      this.triangle(first, first + 2, first + 3);
    }
    return this;
  }

  /**
   * Copy a smooth three.js geometry in, tinted as `m`. Used for the odd round thing.
   * @param {THREE.BufferGeometry} geo @param {THREE.Matrix4} matrix @param {BlockMaterial} m
   */
  mesh(geo, matrix, m) {
    const g = geo.clone().applyMatrix4(matrix);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const tint = cachedTint(m);
    const first = this.verts;
    const low = matrix.elements[13] - 3;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const n = [nor.getX(i), nor.getY(i), nor.getZ(i)];
      const ao = THREE.MathUtils.clamp(0.62 + (y - low) * 0.07, 0.5, 1);
      this.vertex(pos.getX(i), y, pos.getZ(i), n, (pos.getX(i) + y * 0.5) / CELL, (pos.getZ(i) + y * 0.5) / CELL,
        tint, 1, ao, STATIC_CELL, m.pattern, 0, 0.5, 0.5, 1, 1);
    }
    const count = g.index ? g.index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const at = (/** @type {number} */ k) => first + (g.index ? g.index.getX(k) : k);
      this.triangle(at(i), at(i + 1), at(i + 2));
    }
    g.dispose();
  }
}

/** Faces: normal and the two in-plane axes, with u × v = n. Order: +x −x +y −y +z −z. */
const DIRS = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Unit direction vectors for the six faces, indexed like the ray picker's `dir`. */
export const FACE_NORMALS = DIRS.map((d) => d.n);

/** @param {number} axis -1, 0 or 1 @param {number} t 0 or 1 */
const axisAt = (axis, t) => (axis > 0 ? t : axis < 0 ? 1 - t : 0);

/** @param {number[]} n @param {number} x @param {number} y @param {number} z */
function planarUv(n, x, y, z) {
  if (Math.abs(n[1]) > 0.9) return [x, z];
  return Math.abs(n[0]) > Math.abs(n[2]) ? [z, y] : [x, y];
}

// ── Shapes ────────────────────────────────────────────────────
//
// Each non-cube shape is a list of flat polygons in a unit cell, facing +z.
// `side` is the cell face a polygon lies flush against (-1 when inside the
// cell); `twin` means an identical neighbour on that side hides it.

/** @typedef {{ pts: number[][], n: number[], side: number, twin: boolean, w: number, h: number }} Poly */

/** Which cell face a polygon is flush with, or -1. @param {number[][]} pts */
function flushSide(pts) {
  for (let d = 0; d < 6; d++) {
    const axis = d >> 1;
    const at = d % 2 === 0 ? 1 : 0;
    if (pts.every((p) => Math.abs(p[axis] - at) < 1e-6)) return d;
  }
  return -1;
}

/** @param {number[][]} pts counter-clockwise from outside @param {boolean} twin @returns {Poly} */
function poly(pts, twin) {
  const [a, b, c] = pts;
  const e1 = b.map((v, i) => v - a[i]);
  const e2 = c.map((v, i) => v - a[i]);
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const len = Math.hypot(...n);
  const unit = n.map((v) => v / len);
  const last = pts[pts.length - 1];
  return {
    pts, n: unit, side: flushSide(pts), twin,
    w: Math.hypot(...e1), h: Math.hypot(...last.map((v, i) => v - a[i])),
  };
}

/** @param {number[]} lo @param {number[]} hi @returns {number[][][]} */
function boxPolys(lo, hi) {
  return DIRS.map(({ n, u, v }) =>
    CORNERS.map(([cu, cv]) =>
      [0, 1, 2].map((a) => lo[a] + (hi[a] - lo[a]) * (Math.max(0, n[a]) + axisAt(u[a], cu) + axisAt(v[a], cv)))));
}

/**
 * Extrude a [z, y] profile across the cell. Points run counter-clockwise seen
 * from +x, and every point must be visible from the first (caps are fans).
 * @param {number[][]} profile
 */
function extrude(profile) {
  const [origin, ...rest] = profile;
  const right = profile.map(([z, y]) => [1, y, z]);
  const left = [origin, ...rest.reverse()].map(([z, y]) => [0, y, z]);
  const sides = profile.map(([z, y], i) => {
    const [z2, y2] = profile[(i + 1) % profile.length];
    return [[1, y, z], [0, y, z], [0, y2, z2], [1, y2, z2]];
  });
  return [right, left, ...sides];
}

const ARCH_STEPS = 6;
function archProfile() {
  // Solid above and behind a quarter circle centred on the open bottom edge.
  const pts = [[0, 1]];
  for (let i = ARCH_STEPS; i >= 0; i--) {
    const a = Math.PI - (i / ARCH_STEPS) * (Math.PI / 2);
    pts.push([1 + Math.cos(a), Math.sin(a)]);
  }
  return pts;
}

/** Unrotated polygons per shape; index matches SHAPE. @type {Record<number, () => number[][][]>} */
const SHAPE_POLYS = {
  [SHAPE.SLOPE]: () => extrude([[0, 0], [0, 1], [1, 0]]),
  [SHAPE.HALF]: () => boxPolys([0, 0, 0], [1, 0.5, 1]),
  [SHAPE.STAIRS]: () => [...boxPolys([0, 0, 0], [1, 0.5, 1]), ...boxPolys([0, 0.5, 0], [1, 1, 0.5]).filter((_, d) => d !== 3)],
  [SHAPE.ARCH]: () => extrude(archProfile()),
  [SHAPE.PANEL]: () => boxPolys([0, 0, 0], [1, 1, 0.2]),
  [SHAPE.FENCE]: () => [
    ...boxPolys([0.38, 0, 0.38], [0.62, 1, 0.62]),
    ...boxPolys([0, 0.68, 0.44], [1, 0.84, 0.56]),
    ...boxPolys([0, 0.28, 0.44], [1, 0.44, 0.56]),
  ],
  [SHAPE.POLE]: () => boxPolys([0.3, 0, 0.3], [0.7, 1, 0.7]),
};

/** @param {number[]} p @param {number} turns quarter turns about y: front → right → back → left */
function turnPoint(p, turns) {
  let [x, , z] = p;
  for (let i = 0; i < turns; i++) [x, z] = [z, 1 - x];
  return [x, p[1], z];
}

/** @param {number} shape @param {number} rot */
function orient(shape, rot) {
  const pts = SHAPE_POLYS[shape]();
  if (shape === SHAPE.HALF) return rot ? pts.map((q) => q.map(([x, y, z]) => [x, y + 0.5, z])) : pts;
  if (shape === SHAPE.POLE) {
    if (rot === 0) return pts;
    const lying = pts.map((q) => q.map(([x, y, z]) => [y, z, x])); // along x; cyclic, so winding holds
    return rot === 1 ? lying : lying.map((q) => q.map((p) => turnPoint(p, 1)));
  }
  return pts.map((q) => q.map((p) => turnPoint(p, rot)));
}

/** Slopes, stairs and arches only match their neighbour sideways; the rest match on every flush side. */
const SIDEWAYS_TWINS = new Set([SHAPE.SLOPE, SHAPE.STAIRS, SHAPE.ARCH]);

/** @type {Map<number, Poly[]>} */
const shapeCache = new Map();
/** @param {number} shape @param {number} rot */
function shapePolys(shape, rot) {
  const key = shape * 4 + rot;
  let polys = shapeCache.get(key);
  if (!polys) {
    const lateralAxis = rot % 2 === 0 ? 0 : 2;
    polys = orient(shape, rot).map((pts) => {
      const side = flushSide(pts);
      return poly(pts, side >= 0 && (!SIDEWAYS_TWINS.has(shape) || side >> 1 === lateralAxis));
    });
    shapeCache.set(key, polys);
  }
  return polys;
}

// ── Grids ─────────────────────────────────────────────────────

const OUTSIDE = 0;
/** @param {Uint16Array} grid @param {number} x @param {number} y @param {number} z */
const at = (grid, x, y, z) => (inGrid(x, y, z) ? grid[cellIndex(x, y, z)] : OUTSIDE);

const isClear = (/** @type {number} */ mat) => mat === MAT.GLASS || mat === MAT.WATER;
/** Fills its cell and hides whatever is behind it. @param {number} v */
const isOccluder = (v) => v !== 0 && shapeOf(v) === SHAPE.BLOCK && !isThing(matOf(v)) && !isClear(matOf(v));

/** Stable 0…1 noise per cell. @param {number} n */
function hash(n) {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

const AO_LEVELS = [0.5, 0.7, 0.85, 1];

/** Classic voxel AO: how boxed-in is this face corner? Ground counts as solid. */
function cornerAo(/** @type {Uint16Array} */ grid, /** @type {number[]} */ c, /** @type {{n:number[],u:number[],v:number[]}} */ dir, /** @type {number} */ cu, /** @type {number} */ cv) {
  const { n, u, v } = dir;
  const su = cu ? 1 : -1;
  const sv = cv ? 1 : -1;
  const solid = (/** @type {number} */ a, /** @type {number} */ b) => {
    const x = c[0] + n[0] + u[0] * a + v[0] * b;
    const y = c[1] + n[1] + u[1] * a + v[1] * b;
    const z = c[2] + n[2] + u[2] * a + v[2] * b;
    return y < 0 || isOccluder(at(grid, x, y, z)) ? 1 : 0;
  };
  const s1 = solid(su, 0);
  const s2 = solid(0, sv);
  return s1 && s2 ? 0 : 3 - (s1 + s2 + solid(su, sv));
}

/** Which of a face's four edges are real corners of the building rather than joins between like blocks. */
function openEdges(/** @type {Uint16Array} */ grid, /** @type {number[]} */ c, /** @type {{u:number[],v:number[]}} */ { u, v }, /** @type {number} */ value) {
  const joined = (/** @type {number[]} */ a, /** @type {number} */ s) => at(grid, c[0] + a[0] * s, c[1] + a[1] * s, c[2] + a[2] * s) === value;
  return (joined(u, -1) ? 0 : 1) | (joined(u, 1) ? 0 : 2) | (joined(v, -1) ? 0 : 4) | (joined(v, 1) ? 0 : 8);
}

/**
 * @typedef {Object} CellContext
 * @property {GeometryWriter} out
 * @property {Uint16Array} grid
 * @property {number[]} c - cell coordinates
 * @property {number} v
 * @property {number} id - vertex cell id for the pop animation
 */

/** @param {CellContext} ctx */
function writeCube({ out, grid, c, v, id }) {
  const m = MATERIALS[matOf(v)];
  const tint = cachedTint(m);
  const shade = 1 + (hash(cellIndex(c[0], c[1], c[2]) + 1) - 0.5) * m.jitter * 2;
  for (let d = 0; d < 6; d++) {
    const dir = DIRS[d];
    const other = at(grid, c[0] + dir.n[0], c[1] + dir.n[1], c[2] + dir.n[2]);
    if (isOccluder(other) || other === v || (d === 3 && c[1] === 0)) continue;
    const edges = openEdges(grid, c, dir, v);
    const ao = CORNERS.map(([cu, cv]) => cornerAo(grid, c, dir, cu, cv));
    const first = out.verts;
    CORNERS.forEach(([cu, cv], k) => {
      const q = [0, 1, 2].map((a) => Math.max(0, dir.n[a]) + axisAt(dir.u[a], cu) + axisAt(dir.v[a], cv));
      const [tu, tv] = planarUv(dir.n, c[0] + q[0], c[1] + q[1], c[2] + q[2]);
      out.vertex(...toUnits(c, q), dir.n, tu, tv, tint, shade, AO_LEVELS[ao[k]], id, m.pattern, edges, cu, cv, 1, 1);
    });
    // Split along the diagonal that keeps the occlusion gradient symmetric.
    if (ao[0] + ao[2] > ao[1] + ao[3]) {
      out.triangle(first, first + 1, first + 2);
      out.triangle(first, first + 2, first + 3);
    } else {
      out.triangle(first + 1, first + 2, first + 3);
      out.triangle(first + 1, first + 3, first);
    }
  }
}

/** Cell coordinates + offset → plot-local world units. @returns {[number, number, number]} */
const toUnits = (/** @type {number[]} */ c, /** @type {number[]} */ q) =>
  [(c[0] + q[0] - SIZE / 2) * CELL, (c[1] + q[1]) * CELL, (c[2] + q[2] - SIZE / 2) * CELL];

/** Edge k of a quad (left, right, bottom, top in face space) as corner pairs; order matches the shader's bits. */
const EDGE_CORNERS = [[0, 3], [1, 2], [0, 1], [3, 2]];

/** openEdges() for angled shapes: a run of slopes, sideways or up a roof, reads as one surface. */
function openPolyEdges(/** @type {Uint16Array} */ grid, /** @type {number[]} */ c, /** @type {Poly} */ p, /** @type {number} */ v) {
  let bits = 0;
  EDGE_CORNERS.forEach(([a, b], k) => {
    const step = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      if (p.side >> 1 === axis && p.side >= 0) continue;
      const t = p.pts[a][axis];
      if (Math.abs(t - p.pts[b][axis]) < 1e-6 && (t < 1e-6 || t > 1 - 1e-6)) step[axis] = t > 0.5 ? 1 : -1;
    }
    const joined = (step[0] || step[1] || step[2]) && at(grid, c[0] + step[0], c[1] + step[1], c[2] + step[2]) === v;
    if (!joined) bits |= 1 << k;
  });
  return bits;
}

/** @param {CellContext} ctx @param {Poly[]} polys @param {BlockMaterial} m */
function writePolys({ out, grid, c, v, id }, polys, m) {
  const tint = cachedTint(m);
  const shade = 1 + (hash(cellIndex(c[0], c[1], c[2]) + 1) - 0.5) * m.jitter * 2;
  for (const p of polys) {
    if (p.side >= 0) {
      const n = DIRS[p.side].n;
      const other = at(grid, c[0] + n[0], c[1] + n[1], c[2] + n[2]);
      if (isOccluder(other) || (p.twin && other === v) || (p.side === 3 && c[1] === 0)) continue;
    }
    const quad = p.pts.length === 4;
    const edges = quad ? openPolyEdges(grid, c, p, v) : 0;
    const first = out.verts;
    p.pts.forEach((q, k) => {
      const ao = p.n[1] < -0.3 ? 0.62 : c[1] === 0 && q[1] === 0 ? 0.7 : 1;
      const [cu, cv] = quad ? CORNERS[k] : [0.5, 0.5];
      const [tu, tv] = planarUv(p.n, c[0] + q[0], c[1] + q[1], c[2] + q[2]);
      out.vertex(...toUnits(c, q), p.n, tu, tv, tint, shade, ao, id, m.pattern, edges, cu, cv, p.w, p.h);
    });
    for (let k = 1; k + 1 < p.pts.length; k++) out.triangle(first, first + k, first + k + 1);
  }
}

/** @param {number[]} lo @param {number[]} hi */
const boxPart = (lo, hi) => boxPolys(lo, hi).map((pts) => poly(pts, false));
const LANTERN_PARTS = [
  { polys: boxPart([0.32, 0.12, 0.32], [0.68, 0.62, 0.68]), m: MATERIALS[MAT.LANTERN] },
  { polys: [...boxPart([0.26, 0, 0.26], [0.74, 0.12, 0.74]), ...boxPart([0.24, 0.62, 0.24], [0.76, 0.72, 0.76]), ...boxPart([0.4, 0.72, 0.4], [0.6, 0.82, 0.6])], m: MATERIALS[MAT.INK] },
];
const LANTERN_CHAIN = boxPart([0.46, 0.82, 0.46], [0.54, 1, 0.54]);
const PLANTER = boxPart([0.04, 0, 0.14], [0.96, 0.34, 0.86]);
const PETALS = [MAT.CORAL, MAT.BUTTER, MAT.ROSE, MAT.WHITE, MAT.PLUM];
const FLOWER_SPOTS = [[0.2, 0.36], [0.5, 0.3], [0.8, 0.4], [0.33, 0.66], [0.66, 0.68]];

/** @param {CellContext} ctx */
function writeThing(ctx) {
  const [x, y, z] = ctx.c;
  if (matOf(ctx.v) === MAT.LANTERN) {
    for (const part of LANTERN_PARTS) writePolys(ctx, part.polys, part.m);
    if (at(ctx.grid, x, y + 1, z)) writePolys(ctx, LANTERN_CHAIN, MATERIALS[MAT.INK]);
    return;
  }
  writePolys(ctx, PLANTER, MATERIALS[MAT.WALNUT]);
  FLOWER_SPOTS.forEach(([fx, fz], k) => {
    const h = hash(cellIndex(x, y, z) * 5 + k);
    const top = 0.5 + h * 0.3;
    writePolys(ctx, boxPart([fx - 0.11, 0.34, fz - 0.11], [fx + 0.11, top, fz + 0.11]), MATERIALS[MAT.LEAF]);
    writePolys(ctx, boxPart([fx - 0.12, top, fz - 0.12], [fx + 0.12, top + 0.2, fz + 0.12]), MATERIALS[PETALS[(h * 97) % 5 | 0]]);
  });
}

const solidOut = new GeometryWriter();
const clearOut = new GeometryWriter(512);

/** @param {CellContext} ctx */
function writeBlock(ctx) {
  const mat = matOf(ctx.v);
  if (isThing(mat)) writeThing(ctx);
  else if (shapeOf(ctx.v) === SHAPE.BLOCK) writeCube(ctx);
  else writePolys(ctx, shapePolys(shapeOf(ctx.v), rotOf(ctx.v)), MATERIALS[mat]);
}

/**
 * Mesh a whole plot. Glass and water come back separately so they can blend.
 * @param {Uint16Array} grid @param {number} plot
 */
export function buildPlotGeometry(grid, plot) {
  solidOut.clear();
  clearOut.clear();
  const base = plot * grid.length;
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i];
    if (!v) continue;
    const c = [i % SIZE, Math.floor(i / (SIZE * SIZE)), Math.floor(i / SIZE) % SIZE];
    writeBlock({ out: isClear(matOf(v)) ? clearOut : solidOut, grid, c, v, id: base + i });
  }
  return { solid: solidOut.build(), clear: clearOut.build() };
}

const lone = new Uint16Array(SIZE * SIZE * PLOTS.HEIGHT);

/** One block on its own, centred on the origin: the cursor ghost. @param {number} v */
export function buildGhostGeometry(v) {
  const c = [SIZE / 2, 1, SIZE / 2]; // off the ground so every face is written
  solidOut.clear();
  writeBlock({ out: solidOut, grid: lone, c, v, id: STATIC_CELL });
  const geo = solidOut.build();
  geo?.translate(-CELL / 2, -CELL * 1.5, -CELL / 2);
  return geo;
}

const CUBE = boxPart([0, 0, 0], [1, 1, 1]);

/**
 * Flat polygons of a block in a unit cell, for drawing palette icons on a 2D canvas.
 * @param {number} v @returns {Array<{ pts: number[][], n: number[], m: BlockMaterial }>}
 */
export function iconFaces(v) {
  const mat = matOf(v);
  const m = MATERIALS[mat];
  const list = (/** @type {Poly[]} */ polys, /** @type {BlockMaterial} */ of) => polys.map(({ pts, n }) => ({ pts, n, m: of }));
  if (mat === MAT.LANTERN) return LANTERN_PARTS.flatMap((part) => list(part.polys, part.m));
  if (mat === MAT.FLOWERS) {
    return [
      ...list(PLANTER, MATERIALS[MAT.WALNUT]),
      ...FLOWER_SPOTS.flatMap(([x, z], k) => [
        ...list(boxPart([x - 0.1, 0.34, z - 0.1], [x + 0.1, 0.6, z + 0.1]), MATERIALS[MAT.LEAF]),
        ...list(boxPart([x - 0.13, 0.6, z - 0.13], [x + 0.13, 0.86, z + 0.13]), MATERIALS[PETALS[k]]),
      ]),
    ];
  }
  return list(shapeOf(v) === SHAPE.BLOCK ? CUBE : shapePolys(shapeOf(v), rotOf(v)), m);
}
