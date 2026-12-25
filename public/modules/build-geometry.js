// @ts-check
/**
 * What each building piece looks like, drawn once per piece and material and then copied into the house.
 * A template is plain arrays per surface; build-mesh.js does the copying. Local axes as in shared/pieces.js.
 */
import * as THREE from 'three';
import { BY_KEY, MAT, PIECES, WALL, slopeTop } from '../shared/pieces.js';
import { seededRandom } from './utils.js';
import { drawComponent } from './components-shapes.js';
import { KEEPSAKES } from './build-keepsakes.js';

/** One mesh per surface per house, so this list is also the draw-call bill. */
export const SURFACES = /** @type {const} */ (['wood', 'plaster', 'concrete', 'brick', 'steel', 'paint', 'slate', 'brass', 'glass']);
/** @typedef {(typeof SURFACES)[number]} Surface */

/** @type {Record<number, Surface>} */
export const SURFACE_OF = {
  [MAT.TIMBER]: 'wood', [MAT.PLASTER]: 'plaster', [MAT.CONCRETE]: 'concrete', [MAT.BRICK]: 'brick', [MAT.STEEL]: 'steel',
  [MAT.TILE]: 'slate', [MAT.GLASS]: 'glass', [MAT.BRASS]: 'brass', [MAT.IRON]: 'paint', [MAT.FABRIC]: 'plaster',
};
/** What a material multiplies its surface by, linear. */
const NATURAL = /** @type {Record<number, number[]>} */ ({
  [MAT.TIMBER]: [1.6, 1.6, 1.52], [MAT.PLASTER]: [1.12, 1.1, 1.05], [MAT.CONCRETE]: [1, 1, 1], [MAT.BRICK]: [1, 1, 1], [MAT.STEEL]: [1, 1, 1],
  [MAT.TILE]: [0.42, 0.47, 0.55], [MAT.GLASS]: [1, 1, 1], [MAT.BRASS]: [1, 1, 1], [MAT.IRON]: [0.034, 0.037, 0.043], [MAT.FABRIC]: [0.42, 0.4, 0.36],
});

/** Flags carried by every vertex. */
export const GLOW = 1;
export const MOVE = 2;
export const TINTED = 4;

/**
 * @typedef {{ pos: number[], nrm: number[], col: number[], flag: number[], grain: number[], idx: number[] }} Part
 * @typedef {{ kind: 'turn' | 'slide', pivot: number[], axis: number[] }} Mover
 * @typedef {{ parts: Partial<Record<Surface, Part>>, mover: Mover | null, vertices: number }} Template
 */

/** Fixed looks used by details, whatever the piece is made of. @type {Record<string, [Surface, number[]]>} */
const LOOKS = {
  iron: ['paint', [0.03, 0.032, 0.037]],
  rubber: ['paint', [0.012, 0.012, 0.014]],
  grey: ['paint', [0.16, 0.17, 0.18]],
  enamel: ['paint', [0.75, 0.74, 0.7]],
  white: ['plaster', [1.45, 1.44, 1.4]],
  linen: ['plaster', [1.2, 1.15, 1.02]],
  wool: ['plaster', [0.34, 0.38, 0.4]],
  rust: ['plaster', [0.62, 0.26, 0.15]],
  mustard: ['plaster', [0.86, 0.56, 0.14]],
  denim: ['plaster', [0.2, 0.33, 0.48]],
  moss: ['plaster', [0.26, 0.36, 0.2]],
  cream: ['paint', [0.8, 0.74, 0.68]],
  coral: ['paint', [0.78, 0.24, 0.17]],
  soil: ['plaster', [0.1, 0.065, 0.04]],
  leaf: ['plaster', [0.12, 0.24, 0.07]],
  leafDark: ['plaster', [0.06, 0.15, 0.05]],
  wood: ['wood', [1.6, 1.6, 1.52]],
  woodDark: ['wood', [0.66, 0.62, 0.58]],
  brass: ['brass', [1, 1, 1]],
  steel: ['steel', [1, 1, 1]],
  concrete: ['concrete', [1, 1, 1]],
  glass: ['glass', [1, 1, 1]],
  water: ['glass', [0.7, 1.3, 1.4]],
  warm: ['paint', [1.9, 1.15, 0.52]],
  cool: ['paint', [0.55, 1.35, 1.7]],
  amber: ['paint', [1.9, 0.8, 0.16]],
  green: ['paint', [0.3, 1.5, 0.6]],
  rose: ['paint', [1.8, 0.5, 0.55]],
  violet: ['paint', [0.95, 0.75, 1.9]],
};
const GLOWING = new Set(['warm', 'cool', 'amber', 'green', 'rose', 'violet']);

const v = new THREE.Vector3();
const n = new THREE.Vector3();

/** Collects triangles. Bevels reuse the corner normals of the faces they join, so an edge catches the light for almost nothing. */
export class Pen {
  constructor(/** @type {number} */ mat) {
    this.mat = mat;
    /** @type {Template} */
    this.out = { parts: {}, mover: null, vertices: 0 };
    /** @type {THREE.Matrix4 | null} */
    this.matrix = null;
    this.random = seededRandom(mat * 31 + 7);
    this.moving = false;
    this.use('main');
  }

  /** @param {string} look 'main' or a name in LOOKS @param {number} [shade] */
  use(look, shade = 1) {
    this.look = look;
    const [surface, color] = look === 'main' ? [SURFACE_OF[this.mat], NATURAL[this.mat]] : LOOKS[look];
    this.color = color.map((c) => c * shade);
    this.flag = (GLOWING.has(look) ? GLOW : 0) | (look === 'main' ? TINTED : 0) | (this.moving ? MOVE : 0);
    this.part = (this.out.parts[surface] ??= { pos: [], nrm: [], col: [], flag: [], grain: [], idx: [] });
    this.surface = surface;
    this.grain = 0;
    return this;
  }

  /** Everything drawn in `fn` sits under this transform. @param {THREE.Matrix4} m @param {() => void} fn */
  at(m, fn) {
    const before = this.matrix;
    this.matrix = before ? before.clone().multiply(m) : m;
    fn();
    this.matrix = before;
  }

  /** @param {Mover} mover @param {() => void} fn */
  move(mover, fn) {
    this.out.mover = mover;
    this.moving = true;
    fn();
    this.moving = false;
  }

  vertex(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ nx, /** @type {number} */ ny, /** @type {number} */ nz, shade = 1) {
    const p = this.part;
    if (this.matrix) {
      v.set(x, y, z).applyMatrix4(this.matrix);
      n.set(nx, ny, nz).transformDirection(this.matrix);
      p.pos.push(v.x, v.y, v.z);
      p.nrm.push(n.x, n.y, n.z);
    } else {
      p.pos.push(x, y, z);
      p.nrm.push(nx, ny, nz);
    }
    p.col.push(this.color[0] * shade, this.color[1] * shade, this.color[2] * shade);
    p.flag.push(this.flag);
    p.grain.push(this.grain);
    this.out.vertices++;
    return p.flag.length - 1;
  }

  /** Winds itself to agree with the vertex normals. */
  tri(/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c) {
    const { pos: p, nrm, idx } = this.part;
    const ux = p[b * 3] - p[a * 3];
    const uy = p[b * 3 + 1] - p[a * 3 + 1];
    const uz = p[b * 3 + 2] - p[a * 3 + 2];
    const wx = p[c * 3] - p[a * 3];
    const wy = p[c * 3 + 1] - p[a * 3 + 1];
    const wz = p[c * 3 + 2] - p[a * 3 + 2];
    const d = (uy * wz - uz * wy) * (nrm[a * 3] + nrm[b * 3] + nrm[c * 3])
      + (uz * wx - ux * wz) * (nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1])
      + (ux * wy - uy * wx) * (nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2]);
    if (d >= 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  }

  quad(/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {number} */ d) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** Flat four-cornered face through points in order. @param {number[]} a @param {number[]} b @param {number[]} c @param {number[]} d @param {number[]} normal */
  face(a, b, c, d, normal, shade = 1) {
    const at = (/** @type {number[]} */ p) => this.vertex(p[0], p[1], p[2], normal[0], normal[1], normal[2], shade);
    this.quad(at(a), at(b), at(c), at(d));
  }

  /** @param {number} x0 @param {number} y0 @param {number} z0 @param {number} x1 @param {number} y1 @param {number} z1 @param {number} [b] bevel */
  box(x0, y0, z0, x1, y1, z1, b = 0.09, shade = 1) {
    const lo = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)];
    const hi = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
    const size = hi.map((h, a) => h - lo[a]);
    b = Math.min(b, size[0] * 0.45, size[1] * 0.45, size[2] * 0.45);
    // Boards run along the longest side of anything beam-shaped.
    const long = size.indexOf(Math.max(...size));
    this.grain = Math.max(...size) > 2.5 * [...size].sort((p, q) => p - q)[1] ? [0, 1, 2][long] : 0;
    /** vertex of the face along `axis` (sign s) at the corner with the given signs @type {(axis: number, signs: number[]) => number} */
    const corner = (axis, signs) => {
      const p = [0, 0, 0];
      const nn = [0, 0, 0];
      for (let a = 0; a < 3; a++) p[a] = (signs[a] < 0 ? lo[a] : hi[a]) - (a === axis ? 0 : signs[a] * b);
      nn[axis] = signs[axis];
      return this.vertex(p[0], p[1], p[2], nn[0], nn[1], nn[2], shade);
    };
    /** @type {Record<string, number>} */
    const at = {};
    for (let axis = 0; axis < 3; axis++) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) at[`${axis}${sx}${sy}${sz}`] = corner(axis, [sx, sy, sz]);
    }
    const id = (/** @type {number} */ axis, /** @type {number[]} */ s) => at[`${axis}${s[0]}${s[1]}${s[2]}`];
    for (let axis = 0; axis < 3; axis++) {
      const [p, q] = [(axis + 1) % 3, (axis + 2) % 3];
      const s = [0, 0, 0];
      for (const side of [-1, 1]) {
        s[axis] = side;
        const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { s[p] = i; s[q] = j; return id(axis, s); });
        this.quad(ring[0], ring[1], ring[2], ring[3]);
      }
      if (b < 0.02) continue;
      // Edges running along this axis.
      for (const i of [-1, 1]) {
        for (const j of [-1, 1]) {
          s[p] = i;
          s[q] = j;
          s[axis] = -1;
          const a0 = id(p, s);
          const b0 = id(q, s);
          s[axis] = 1;
          this.quad(a0, id(p, s), id(q, s), b0);
        }
      }
    }
    if (b < 0.02) return;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) this.tri(id(0, [sx, sy, sz]), id(1, [sx, sy, sz]), id(2, [sx, sy, sz]));
  }

  /** Turned shape around the y axis at (x, z). @param {number} x @param {number} z @param {Array<[number, number]>} profile [radius, y] bottom to top @param {number} [seg] */
  turned(x, z, profile, seg = 14, smooth = true) {
    this.grain = 1;
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0] = profile[k];
      const [r1, y1] = profile[k + 1];
      const len = Math.hypot(r1 - r0, y1 - y0) || 1;
      const nr = (y1 - y0) / len;
      const ny = -(r1 - r0) / len;
      let before = [0, 0];
      for (let i = 0; i <= seg; i++) {
        const a = ((i + (smooth ? 0 : 0.5)) / seg) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const now = [this.vertex(x + c * r0, y0, z + s * r0, c * nr, ny, s * nr), this.vertex(x + c * r1, y1, z + s * r1, c * nr, ny, s * nr)];
        if (i) this.quad(before[0], before[1], now[1], now[0]);
        before = now;
      }
    }
  }

  /** Upright rod or drum with softened ends. */
  drum(/** @type {number} */ x, /** @type {number} */ y0, /** @type {number} */ z, /** @type {number} */ r, /** @type {number} */ y1, seg = 14, b = Math.min(0.12, r * 0.3)) {
    this.turned(x, z, [[0, y0], [r - b, y0], [r, y0 + b], [r, y1 - b], [r - b, y1], [0, y1]], seg);
  }

  /** Round bar through points. @param {number[][]} points @param {number} r @param {number} [seg] */
  tube(points, r, seg = 6) {
    this.grain = 0;
    const dir = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();
    /** @type {number[]} */
    let before = [];
    points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      side.set(0, 1, 0);
      if (Math.abs(dir.y) > 0.95) side.set(1, 0, 0);
      side.cross(dir).normalize();
      up.crossVectors(dir, side);
      const ring = Array.from({ length: seg }, (_, k) => {
        const t = (k / seg) * Math.PI * 2;
        const nx = side.x * Math.cos(t) + up.x * Math.sin(t);
        const ny = side.y * Math.cos(t) + up.y * Math.sin(t);
        const nz = side.z * Math.cos(t) + up.z * Math.sin(t);
        return this.vertex(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz);
      });
      if (i) for (let k = 0; k < seg; k++) this.quad(before[k], before[(k + 1) % seg], ring[(k + 1) % seg], ring[k]);
      before = ring;
    });
  }

  /** Ball or egg. */
  ball(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ rx, ry = rx, rz = rx, seg = 10) {
    this.grain = 0;
    const rows = Math.max(4, Math.round(seg * 0.6));
    /** @type {number[]} */
    let before = [];
    for (let j = 0; j <= rows; j++) {
      const t = (j / rows) * Math.PI;
      const ring = Array.from({ length: seg + 1 }, (_, i) => {
        const a = (i / seg) * Math.PI * 2;
        const nx = Math.sin(t) * Math.cos(a);
        const ny = Math.cos(t);
        const nz = Math.sin(t) * Math.sin(a);
        return this.vertex(x + nx * rx, y + ny * ry, z + nz * rz, nx, ny, nz);
      });
      if (j) for (let i = 0; i < seg; i++) this.quad(before[i], before[i + 1], ring[i + 1], ring[i]);
      before = ring;
    }
  }

  /**
   * Upright slab cut to an outline, with holes. Points are [x, y]; faces look along ±z.
   * @param {number[][]} outline counterclockwise @param {number[][][]} holes clockwise @param {number} z0 @param {number} z1 @param {number} [b]
   */
  slab(outline, holes, z0, z1, b = 0.07) {
    this.grain = 0;
    /** @type {THREE.Vector2[][]} */
    const rings = [outline, ...holes].map((ring) => ring.map((p) => new THREE.Vector2(p[0], p[1])));
    /** Cap vertices, front then back. @type {number[][]} */
    const caps = [[], []];
    for (const ring of rings) {
      const count = ring.length;
      const normals = ring.map((p, i) => {
        const q = ring[(i + 1) % count];
        const len = p.distanceTo(q) || 1;
        return [(q.y - p.y) / len, -(q.x - p.x) / len];
      });
      const inset = ring.map((p, i) => {
        const [a, c] = [normals[(i + count - 1) % count], normals[i]];
        const k = b / Math.max(0.35, 1 + a[0] * c[0] + a[1] * c[1]);
        return [p.x - (a[0] + c[0]) * k, p.y - (a[1] + c[1]) * k];
      });
      const [front, back] = [1, -1].map((side) => inset.map((p) => this.vertex(p[0], p[1], side > 0 ? z1 : z0, 0, 0, side)));
      caps[0].push(...front);
      caps[1].push(...back);
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        // Curves shade smoothly, corners stay crisp.
        const soft = (/** @type {number} */ a, /** @type {number} */ c) => {
          const [p, q] = [normals[a], normals[c]];
          if (p[0] * q[0] + p[1] * q[1] < 0.85) return p;
          const len = Math.hypot(p[0] + q[0], p[1] + q[1]);
          return [(p[0] + q[0]) / len, (p[1] + q[1]) / len];
        };
        const ni = soft(i, (i + count - 1) % count);
        const nj = soft(i, j);
        const f0 = this.vertex(ring[i].x, ring[i].y, z1 - b, ni[0], ni[1], 0);
        const f1 = this.vertex(ring[j].x, ring[j].y, z1 - b, nj[0], nj[1], 0);
        const b0 = this.vertex(ring[i].x, ring[i].y, z0 + b, ni[0], ni[1], 0);
        const b1 = this.vertex(ring[j].x, ring[j].y, z0 + b, nj[0], nj[1], 0);
        this.quad(f0, f1, b1, b0);
        this.quad(front[i], front[j], f1, f0);
        this.quad(back[i], back[j], b1, b0);
      }
    }
    for (const [a, c, d] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
      for (const cap of caps) this.tri(cap[a], cap[c], cap[d]);
    }
  }

  /** Box whose top and bottom follow a slope: y = k·s + h, s along z. @param {number} x0 @param {number} x1 @param {number} s0 @param {number} s1 @param {number} h0 @param {number} h1 @param {number} k */
  sheared(x0, x1, s0, s1, h0, h1, k) {
    const m = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, k, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    const before = this.matrix;
    this.matrix = null;
    const first = this.part.flag.length;
    this.box(x0, h0, s0, x1, h1, s1, 0.06);
    // Shear by hand: normals need the inverse transpose.
    const { pos, nrm } = this.part;
    this.matrix = before;
    for (let i = first; i < this.part.flag.length; i++) {
      v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(m);
      n.set(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2] - k * nrm[i * 3 + 1]).normalize();
      if (before) {
        v.applyMatrix4(before);
        n.transformDirection(before);
      }
      v.toArray(pos, i * 3);
      n.toArray(nrm, i * 3);
    }
    if (this.surface === 'wood') for (let i = first; i < this.part.flag.length; i++) this.part.grain[i] = s1 - s0 > x1 - x0 ? 2 : 0;
  }

  /** Leaves in clumps: bent blades from a point. */
  leaves(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ count, /** @type {number} */ length, /** @type {number} */ width, rise = 0.8) {
    const r = this.random;
    this.grain = 0;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r() * 0.9;
      const l = length * (0.7 + r() * 0.5);
      const up = rise * (0.5 + r() * 0.8);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const shade = 0.75 + r() * 0.6;
      const mid = [x + c * l * 0.45, y + l * up * 0.62, z + s * l * 0.45];
      const tip = [x + c * l, y + l * up * 0.55, z + s * l];
      const wx = -s * width * 0.5;
      const wz = c * width * 0.5;
      for (const side of [1, -1]) {
        const root = this.vertex(x, y, z, 0, side, 0, shade * 0.7);
        const l0 = this.vertex(mid[0] + wx, mid[1], mid[2] + wz, -c * 0.3, side, -s * 0.3, shade);
        const l1 = this.vertex(mid[0] - wx, mid[1], mid[2] - wz, -c * 0.3, side, -s * 0.3, shade);
        const end = this.vertex(tip[0], tip[1], tip[2], c * 0.4, side, s * 0.4, shade * 1.1);
        this.tri(root, l0, l1);
        this.tri(l0, end, l1);
      }
    }
  }
}

// ── Walls ─────────────────────────────────────────────────────

const T = WALL / 2;
/** Walls stop a hair short of the next floor, so the slab always wins where they meet. */
const TOP = 0.08;
const rect = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const hole = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];

/** Stretches of a line at `t` that are inside the outline and outside the holes. axis 0: along x at height t; 1: along y at x = t. @param {number[][][]} rings @param {number} t @param {0 | 1} axis */
function spans(rings, t, axis) {
  const cuts = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const [p, q] = [a[1 - axis], b[1 - axis]];
      if ((p > t) === (q > t)) continue;
      cuts.push(a[axis] + ((b[axis] - a[axis]) * (t - p)) / (q - p));
    }
  }
  cuts.sort((a, b) => a - b);
  /** @type {number[][]} */
  const out = [];
  for (let i = 0; i + 1 < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > 0.05) out.push([cuts[i], cuts[i + 1]]);
  return out;
}

/** Any wall: the material decides how it is put together. @param {Pen} g @param {number[][]} outline @param {number[][][]} [holes] */
function wall(g, outline, holes = []) {
  const rings = [outline, ...holes];
  const xs = outline.map((p) => p[0]);
  const ys = outline.map((p) => p[1]);
  const [x0, x1, y1] = [Math.min(...xs), Math.max(...xs), Math.max(...ys)];
  if (g.mat === MAT.TIMBER) {
    g.slab(outline, holes, -T + 0.2, T - 0.2, 0.02);
    // Lapped boards, both sides.
    const rows = Math.round(y1 / 1.5);
    const h = y1 / rows;
    for (let r = 0; r < rows; r++) {
      const shade = 0.88 + g.random() * 0.24;
      for (const [a, b] of spans(rings, (r + 0.5) * h, 0)) {
        for (const side of [1, -1]) {
          const low = side * T;
          const high = side * (T - 0.17);
          const nz = side * 0.99;
          g.face([a, r * h, low], [b, r * h, low], [b, (r + 1) * h, high], [a, (r + 1) * h, high], [0, 0.11, nz], shade);
          g.face([a, r * h, low], [b, r * h, low], [b, r * h, high], [a, r * h, high], [0, -1, 0], shade * 0.6);
        }
      }
    }
  } else if (g.mat === MAT.STEEL) {
    // Trapezoid ribs, both sides.
    const pitch = 1.6;
    const count = Math.round((x1 - x0) / pitch);
    for (let i = 0; i < count; i++) {
      const a = x0 + i * pitch;
      for (const [lo, hi] of spans(rings, a + pitch / 2, 1)) {
        for (const side of [1, -1]) {
          const out = side * T;
          const back = side * (T - 0.32);
          const p = [a, a + 0.35, a + 0.6, a + 1.35, a + 1.6];
          const z = [back, back, out, out, back];
          for (let k = 0; k < 4; k++) {
            const dz = z[k + 1] - z[k];
            const dx = p[k + 1] - p[k];
            const len = Math.hypot(dx, dz) * side;
            g.face([p[k], lo, z[k]], [p[k + 1], lo, z[k + 1]], [p[k + 1], hi, z[k + 1]], [p[k], hi, z[k]], [-dz / len, 0, dx / len]);
          }
        }
      }
    }
    g.slab(outline, holes, -T + 0.3, T - 0.3, 0.02);
    g.box(x0, y1 - 0.5, -T - 0.03, x1, y1, T + 0.03, 0.05);
    g.box(x0, 0, -T - 0.03, x1, 0.5, T + 0.03, 0.05);
  } else {
    g.slab(outline, holes, -T, T, 0.07);
  }
  // Under the wall: closes the hairline between storeys.
  g.box(x0 + 0.02, -0.4, -T + 0.12, x1 - 0.02, 0.1, T - 0.12, 0);
}

/** Fills the corner where two walls meet, and hides inside the next wall when they run on. @param {Pen} g @param {number} half @param {number} h */
function ends(g, half, h) {
  const plain = g.mat !== MAT.TIMBER && g.mat !== MAT.STEEL;
  for (const side of [-1, 1]) {
    if (plain) g.box(side * (half - 0.02), 0, -T + 0.02, side * (half + T - 0.02), h, T - 0.02, 0.02);
    else {
      const t = T + (side > 0 ? 0.07 : 0.055);
      g.box(side * half - T - 0.03, 0, -t, side * half + T + 0.03, h, t, 0.06, 0.9);
      g.box(side * half - T + 0.1, -0.4, -T + 0.12, side * half + T - 0.1, 0.1, T - 0.12, 0);
    }
  }
}

/** Frame, bars and pane in a rectangular opening. @param {Pen} g @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} across @param {number} up */
function glazing(g, x0, y0, x1, y1, across, up, look = 'iron') {
  g.use(look);
  const f = 0.36;
  const d = 0.42;
  g.box(x0, y0, -d, x0 + f, y1, d, 0.05);
  g.box(x1 - f, y0, -d, x1, y1, d, 0.05);
  g.box(x0 + f, y0, -d, x1 - f, y0 + f, d, 0.05);
  g.box(x0 + f, y1 - f, -d, x1 - f, y1, d, 0.05);
  for (let i = 1; i < across; i++) {
    const x = x0 + ((x1 - x0) * i) / across;
    g.box(x - 0.13, y0 + f, -0.24, x + 0.13, y1 - f, 0.24, 0.04);
  }
  for (let i = 1; i < up; i++) {
    const y = y0 + ((y1 - y0) * i) / up;
    g.box(x0 + f, y - 0.13, -0.22, x1 - f, y + 0.13, 0.22, 0.04);
  }
  g.use('glass');
  g.face([x0 + f, y0 + f, 0], [x1 - f, y0 + f, 0], [x1 - f, y1 - f, 0], [x0 + f, y1 - f, 0], [0, 0, 1]);
}

const wallWith = (/** @type {number} */ half, /** @type {number} */ h, /** @type {number[][][]} */ holes, /** @type {(g: Pen) => void} */ more = () => {}) => (/** @type {Pen} */ g) => {
  wall(g, rect(-half, 0, half, h - TOP), holes);
  ends(g, half, h - TOP);
  more(g);
};

const arch = (() => {
  const pts = [[-5.5, 0]];
  for (let i = 0; i <= 16; i++) pts.push([-Math.cos((i / 16) * Math.PI) * 5.5, 10 + Math.sin((i / 16) * Math.PI) * 5.5]);
  pts.push([5.5, 0]);
  return pts;
})();
const circle = Array.from({ length: 24 }, (_, i) => [Math.cos(-(i / 24) * Math.PI * 2) * 4.5, 9.5 + Math.sin(-(i / 24) * Math.PI * 2) * 4.5]);

/** Openings that reach the floor are cut from the outline, not punched through it. @param {number} half @param {number} h @param {number[][]} gap from left foot to right foot */
const notched = (half, h, gap) => [[-half, 0], ...gap, [half, 0], [half, h - TOP], [-half, h - TOP]];

/** Bent slab for the round corner. @param {Pen} g @param {number} r0 @param {number} r1 @param {number} y0 @param {number} y1 @param {number} [seg] */
function bend(g, r0, r1, y0, y1, seg = 14, shade = 1) {
  g.grain = 0;
  const ring = (/** @type {number} */ i) => {
    const a = (i / seg) * (Math.PI / 2);
    return [Math.cos(a), Math.sin(a)];
  };
  for (let i = 0; i < seg; i++) {
    const [c0, s0] = ring(i);
    const [c1, s1] = ring(i + 1);
    for (const [r, side] of [[r1, 1], [r0, -1]]) {
      const a = g.vertex(-8 + c0 * r, y0, -8 + s0 * r, c0 * side, 0, s0 * side, shade);
      const b = g.vertex(-8 + c1 * r, y0, -8 + s1 * r, c1 * side, 0, s1 * side, shade);
      const c = g.vertex(-8 + c1 * r, y1, -8 + s1 * r, c1 * side, 0, s1 * side, shade);
      const d = g.vertex(-8 + c0 * r, y1, -8 + s0 * r, c0 * side, 0, s0 * side, shade);
      g.quad(a, b, c, d);
    }
    for (const [y, side] of [[y1, 1], [y0, -1]]) {
      g.face([-8 + c0 * r0, y, -8 + s0 * r0], [-8 + c0 * r1, y, -8 + s0 * r1], [-8 + c1 * r1, y, -8 + s1 * r1], [-8 + c1 * r0, y, -8 + s1 * r0], [0, side, 0], shade);
    }
  }
}

// ── Roofs ─────────────────────────────────────────────────────

/** How far the eaves hang over. */
const LIP = 1.7;
/**
 * One roof plane. `map(a, s, h)` gives the local point for `a` along the eaves, `s` up the slope, `h` above it.
 * `from(s)` / `to(s)` are where the plane starts and ends along the eaves.
 * @param {Pen} g @param {(a: number, s: number, h: number) => number[]} map @param {number} run @param {number} k rise over run
 * @param {(s: number) => number} from @param {(s: number) => number} to @param {number[]} normal @param {boolean} [lip]
 */
function plane(g, map, run, k, from, to, normal, lip = true) {
  const start = lip ? -LIP : 0;
  const face = (/** @type {number} */ s0, /** @type {number} */ s1, /** @type {number} */ h0, /** @type {number} */ h1, /** @type {(s: number) => number} */ a, /** @type {(s: number) => number} */ b, /** @type {number[]} */ nn, shade = 1) =>
    g.face(map(a(s0), s0, h0), map(b(s0), s0, h0), map(b(s1), s1, h1), map(a(s1), s1, h1), nn, shade);
  const down = normal.map((c) => -c);
  const outward = [normal[0], 0, normal[2]];
  const m = g.mat;
  if (m === MAT.GLASS) {
    g.use('glass');
    face(0, run, 0.7, 0.7, from, to, normal);
    g.use('iron');
    for (let i = 0; i <= 4; i++) {
      const a = (/** @type {number} */ s) => Math.max(from(s), Math.min(to(s), from(0) + ((to(0) - from(0)) * i) / 4));
      const w = 0.17;
      const l = (/** @type {number} */ s) => a(s) - w;
      const r = (/** @type {number} */ s) => a(s) + w;
      face(0, run, 0.9, 0.9, l, r, normal);
      face(0, run, 0.2, 0.2, l, r, down);
      for (const [e, side] of [[l, -1], [r, 1]]) {
        const edge = /** @type {(s: number) => number} */ (e);
        const o = map(1, 0, 0).map((c, x) => (c - map(0, 0, 0)[x]) * /** @type {number} */ (side));
        g.face(map(edge(0), 0, 0.2), map(edge(run), run, 0.2), map(edge(run), run, 0.9), map(edge(0), 0, 0.9), o);
      }
    }
    return;
  }
  // The deck underneath, seen from inside.
  g.use(m === MAT.STEEL || m === MAT.CONCRETE ? 'main' : 'wood', 0.92);
  face(start, run, 0, 0, from, to, down);
  g.use('main');
  if (m === MAT.TILE || m === MAT.TIMBER) {
    // Courses of slate or shingle, each lapping the one below, no two tiles quite alike.
    const step = 2;
    const wide = m === MAT.TILE ? 2.9 : 2.2;
    for (let s = start, c = 0; s < run - 0.01; c++) {
      const e = Math.min(run, s === start && lip ? step - LIP + 0 : s + step);
      const lo = from(s);
      const hi = to(s);
      const shift = (c % 2) * wide * 0.5;
      const count = Math.ceil((hi - lo) / wide) + 1;
      for (let i = 0; i < count; i++) {
        const a = (/** @type {number} */ q) => Math.min(to(q), Math.max(from(q), lo - shift + i * wide));
        const b = (/** @type {number} */ q) => Math.min(to(q), Math.max(from(q), lo - shift + (i + 1) * wide));
        if (b(s) - a(s) < 0.02 && b(e) - a(e) < 0.02) continue;
        const shade = 0.78 + g.random() * 0.46;
        const h = 1.12 + g.random() * 0.1;
        face(s, e, h, 0.9, a, b, normal, shade);
        g.face(map(a(s), s, h), map(b(s), s, h), map(b(s), s, 0.86), map(a(s), s, 0.86), outward, shade * 0.5);
      }
      s = e;
    }
  } else {
    face(start, run, 0.9, 0.9, from, to, normal);
    if (m === MAT.STEEL) {
      const count = Math.round((to(0) - from(0)) / 2);
      for (let i = 0; i <= count; i++) {
        const x = from(0) + i * 2;
        const at = (/** @type {number} */ d) => (/** @type {number} */ q) => Math.min(to(q), Math.max(from(q), x + d));
        face(start, run, 1.2, 1.2, at(-0.1), at(0.1), normal);
        for (const d of [-0.1, 0.1]) {
          const e = at(d);
          const o = map(1, 0, 0).map((c, j) => (c - map(0, 0, 0)[j]) * Math.sign(d));
          g.face(map(e(start), start, 0.9), map(e(run), run, 0.9), map(e(run), run, 1.2), map(e(start), start, 1.2), o);
        }
      }
    }
  }
  if (!lip) return;
  // Fascia along the eaves.
  g.use(m === MAT.TILE || m === MAT.TIMBER ? 'woodDark' : 'main', 0.8);
  g.face(map(from(start), start, -0.28), map(to(start), start, -0.28), map(to(start), start, 0.9), map(from(start), start, 0.9), outward);
  g.face(map(from(start), start, -0.28), map(to(start), start, -0.28), map(to(start + 0.4), start + 0.4, 0), map(from(start + 0.4), start + 0.4, 0), [0, -1, 0]);
}

/** @param {Pen} g @param {number} half @param {number} run @param {number} rise @param {'slope' | 'hip' | 'valley'} kind */
function roof(g, half, run, rise, kind) {
  const k = rise / run;
  const len = Math.hypot(1, k);
  const front = (/** @type {number} */ a, /** @type {number} */ s, /** @type {number} */ h) => [a, k * s + h, s];
  const side = (/** @type {number} */ a, /** @type {number} */ s, /** @type {number} */ h) => [half - s, k * s + h, a];
  const nf = [0, 1 / len, -k / len];
  const ns = [k / len, 1 / len, 0];
  if (kind === 'slope') {
    // Sideways the deck runs on a little under the next piece, so a gable end gets a proper overhang.
    plane(g, front, run, k, () => -half, () => half, nf);
    if (g.mat === MAT.GLASS) return;
    for (const s of [-1, 1]) {
      g.use(g.mat === MAT.TILE || g.mat === MAT.TIMBER ? 'woodDark' : 'main', 0.85);
      g.sheared(s > 0 ? half - 0.02 : -half - 1, s > 0 ? half + 1 : -half + 0.02, -LIP + 0.03, run - 0.03, 0.02, 0.84, k);
    }
    g.use('wood', 0.8);
    if (g.mat !== MAT.CONCRETE && g.mat !== MAT.STEEL) for (const x of [-4, 4]) g.sheared(x - 0.35, x + 0.35, -LIP + 0.4, run, -0.75, 0.05, k);
  } else if (kind === 'hip') {
    plane(g, front, run, k, () => -half, (s) => half - s, nf);
    plane(g, side, run, k, (s) => s, () => run, ns);
  } else {
    plane(g, front, run, k, (s) => half - s, () => half, nf, false);
    plane(g, side, run, k, () => 0, (s) => s, ns, false);
  }
}

// ── Stairs ────────────────────────────────────────────────────

/** @param {Pen} g @param {number} half @param {number} run @param {number} rise @param {number} count */
function flight(g, half, run, rise, count) {
  const dz = run / count;
  const dy = rise / count;
  if (g.mat === MAT.CONCRETE || g.mat === MAT.BRICK) {
    /** @type {number[][]} */
    const pts = [[0, 0]];
    pts.push([1.6, 0], [run, rise - 1.7], [run, rise]);
    for (let i = count - 1; i >= 0; i--) pts.push([i * dz, (i + 1) * dy], [i * dz, i * dy]);
    pts.pop();
    // Sawtooth drawn in (z, y), turned to face sideways.
    g.at(new THREE.Matrix4().makeRotationY(-Math.PI / 2), () => g.slab(pts, [], -half, half, 0.05));
    return;
  }
  const thin = g.mat === MAT.IRON;
  for (let i = 0; i < count; i++) g.box(-half + 0.3, (i + 1) * dy - (thin ? 0.22 : 0.42), i * dz - 0.25, half - 0.3, (i + 1) * dy, (i + 1) * dz + 0.02, 0.07, 0.94 + g.random() * 0.12);
  for (const s of [-1, 1]) g.sheared(s * half - (s > 0 ? 0.42 : 0), s * half + (s > 0 ? 0 : 0.42), 0, run, -0.9 + dy, 0.55 + dy * 0.5, rise / run);
}

/** Posts, bars and a handrail along x. @param {Pen} g @param {number} half @param {boolean} [glass] @param {number} [y] */
function balustrade(g, half, glass = false, y = 6.2) {
  const wood = g.mat === MAT.TIMBER;
  const t = wood ? 0.32 : 0.17;
  for (const s of [-1, 1]) g.box(s * half - t, 0, -t, s * half + t, y - 0.1, t, 0.05);
  g.box(-half - t, y - (wood ? 0.45 : 0.3), -t - 0.12, half + t, y, t + 0.12, 0.09);
  if (glass) {
    g.box(-half, 0.1, -0.16, half, 0.5, 0.16, 0.04);
    g.use('glass');
    g.face([-half + 0.25, 0.5, 0], [half - 0.25, 0.5, 0], [half - 0.25, y - 0.3, 0], [-half + 0.25, y - 0.3, 0], [0, 0, 1]);
    g.use('main');
    return;
  }
  g.box(-half, 0.55, -t * 0.7, half, 0.85, t * 0.7, 0.04);
  const count = Math.round(half * (wood ? 1 : 1.25));
  for (let i = 1; i < count * 1; i++) {
    const x = -half + (2 * half * i) / count;
    g.box(x - t * 0.5, 0.8, -t * 0.5, x + t * 0.5, y - 0.3, t * 0.5, 0.03);
  }
}

// ── The kit ───────────────────────────────────────────────────

/** A floor laid on a foundation shows, rather than fighting it for the same plane. */
const LAID = 0.06;

/** @param {Pen} g @param {number} hx @param {number} hz */
function floorPlate(g, hx, hz) {
  if (g.mat !== MAT.TIMBER) {
    if (g.mat !== MAT.TILE) {
      g.box(-hx, -1, -hz, hx, LAID, hz, 0.05);
      return;
    }
    // Quarried tiles with a joint between them.
    g.box(-hx, -1, -hz, hx, LAID - 0.03, hz, 0.02, 0.45);
    for (let x = -hx; x < hx; x += 4) {
      for (let z = -hz; z < hz; z += 4) {
        const [a, b, c, d] = [x + 0.06, x + 3.94, z + 0.06, z + 3.94];
        g.face([a, LAID, c], [b, LAID, c], [b, LAID, d], [a, LAID, d], [0, 1, 0], 0.84 + g.random() * 0.32);
      }
    }
    return;
  }
  // Boards on joists: the ceiling below is worth looking at.
  g.box(-hx, -0.55, -hz, hx, LAID, hz, 0.04);
  g.grain = 0;
  g.use('main', 0.82);
  for (let z = -hz + 0.5; z <= hz; z += (2 * hz - 1) / Math.max(1, Math.round(hz / 2.6))) g.box(-hx, -1.35, z - 0.42, hx, -0.5, z + 0.42, 0.05);
}

/** Flat shape in (x, z). @param {Pen} g @param {number[][]} pts @param {number} y0 @param {number} y1 @param {number} [b] */
const flat = (g, pts, y0, y1, b = 0.05) => g.at(new THREE.Matrix4().makeRotationX(Math.PI / 2), () => g.slab(pts, [], -y1, -y0, b));
const TRI = [[-8, -8], [8, -8], [-8, 8]];
const ARC = [[-8, -8], ...Array.from({ length: 13 }, (_, i) => [-8 + Math.cos((i / 12) * Math.PI / 2) * 16, -8 + Math.sin((i / 12) * Math.PI / 2) * 16])];

/** @param {Pen} g @param {number} hx @param {number} h @param {number} hz @param {number} [t] four legs */
function legs(g, hx, h, hz, t = 0.28) {
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.box(x * hx - t, 0, z * hz - t, x * hx + t, h, z * hz + t, 0.05);
}

/** @type {Record<string, (g: Pen) => void>} */
const SHAPES = {
  foundation: (g) => {
    g.box(-8, -2, -8, 8, 2, 8, 0.12);
  },
  'foundation-half': (g) => g.box(-8, -2, -4, 8, 2, 4, 0.12),
  'foundation-corner': (g) => flat(g, TRI, -2, 2, 0.12),
  'foundation-round': (g) => flat(g, ARC, -2, 2, 0.12),
  steps: (g) => {
    g.box(-8, -1, 0, 8, 1.95, 2.2, 0.1);
    g.box(-8, -1, 2.1, 8, 0.98, 4.4, 0.1);
  },
  floor: (g) => floorPlate(g, 8, 8),
  'floor-half': (g) => floorPlate(g, 8, 4),
  'floor-quarter': (g) => floorPlate(g, 4, 4),
  'floor-corner': (g) => flat(g, TRI, -1, LAID),
  'floor-round': (g) => flat(g, ARC, -1, LAID),
  deck: (g) => {
    for (let i = 0; i < 10; i++) g.box(-8, -0.45, -8 + i * 1.6 + 0.06, 8, LAID, -8 + (i + 1) * 1.6 - 0.06, 0.05, 0.86 + g.random() * 0.26);
    for (const x of [-7.4, 0, 7.4]) g.box(x - 0.4, -1.3, -8, x + 0.4, -0.42, 8, 0.05, 0.8);
  },
  balcony: (g) => {
    if (g.mat === MAT.TIMBER) SHAPES.deck.call(null, /** @type {any} */ (shifted(g, 0, 0, 4, 1, 1, 0.5)));
    else g.box(-8, -1, 0, 8, 0, 8, 0.08);
    for (const x of [-6, 6]) {
      g.use('iron');
      g.box(x - 0.25, -1.5, 0.2, x + 0.25, -1, 7.4, 0.04);
      g.tube([[x, -5.4, 0.7], [x, -1.4, 6]], 0.2, 5);
    }
    const mat = g.mat;
    g.mat = mat === MAT.CONCRETE ? MAT.IRON : mat;
    g.use('main');
    g.flag &= ~TINTED;
    g.at(new THREE.Matrix4().makeTranslation(0, 0, 7.7), () => balustrade(g, 7.75));
    for (const s of [-1, 1]) g.at(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(s * 7.75, 0, 4.15), () => balustrade(g, 3.55));
    g.mat = mat;
  },
  'floor-glass': (g) => {
    for (const s of [-1, 1]) {
      g.box(-8, -1, s * 7.6 - 0.4, 8, LAID, s * 7.6 + 0.4, 0.05);
      g.box(s * 7.6 - 0.4, -1, -7.2, s * 7.6 + 0.4, LAID, 7.2, 0.05);
    }
    g.box(-0.3, -0.9, -7.2, 0.3, -0.12, 7.2, 0.05);
    g.box(-7.2, -0.9, -0.3, 7.2, -0.12, 0.3, 0.05);
    g.use('glass');
    g.face([-7.3, -0.1, -7.3], [7.3, -0.1, -7.3], [7.3, -0.1, 7.3], [-7.3, -0.1, 7.3], [0, 1, 0]);
  },
  wall: wallWith(8, 18, []),
  'wall-half': wallWith(4, 18, []),
  'wall-low': wallWith(8, 9, []),
  'wall-quarter': wallWith(4, 9, []),
  window: wallWith(8, 18, [hole(-5, 5, 5, 14)], (g) => {
    g.use(g.mat === MAT.TIMBER ? 'woodDark' : 'concrete', 0.95);
    g.box(-5.6, 4.45, -T - 0.4, 5.6, 5, T + 0.6, 0.08);
    glazing(g, -5, 5, 5, 14, 2, 2);
  }),
  'window-half': wallWith(4, 18, [hole(-2.4, 2, 2.4, 15)], (g) => glazing(g, -2.4, 2, 2.4, 15, 1, 3)),
  clerestory: wallWith(8, 18, [hole(-7, 12, 7, 16.4)], (g) => glazing(g, -7, 12, 7, 16.4, 4, 1)),
  porthole: wallWith(8, 18, [circle], (g) => {
    g.use('brass');
    const ring = Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * Math.PI * 2) * 4.45, 9.5 + Math.sin((i / 24) * Math.PI * 2) * 4.45]);
    for (const z of [-T, T]) g.tube(ring.map(([x, y]) => [x, y, z]), 0.26, 6);
    g.use('iron');
    g.box(-0.14, 5.1, -0.2, 0.14, 13.9, 0.2, 0.03);
    g.box(-4.4, 9.36, -0.2, 4.4, 9.64, 0.2, 0.03);
    g.use('glass');
    for (let i = 0; i < 24; i++) g.tri(g.vertex(0, 9.5, 0, 0, 0, 1), g.vertex(ring[i][0], ring[i][1], 0, 0, 0, 1), g.vertex(ring[i + 1][0], ring[i + 1][1], 0, 0, 0, 1));
  }),
  'glass-wall': (g) => {
    for (const s of [-1, 1]) g.box(s * 8 - (s > 0 ? 0.45 : 0), -0.05, -0.5, s * 8 + (s > 0 ? 0 : 0.45), 17.92, 0.5, 0.06);
    for (const [y0, y1] of [[0, 0.5], [13.2, 13.6], [17.42, 17.92]]) g.box(-7.55, y0, -0.45, 7.55, y1, 0.45, 0.06);
    for (const x of [-2.6, 2.6]) g.box(x - 0.17, 0.5, -0.35, x + 0.17, 17.42, 0.35, 0.05);
    g.use('glass');
    g.face([-7.55, 0.5, 0], [7.55, 0.5, 0], [7.55, 17.42, 0], [-7.55, 17.42, 0], [0, 0, 1]);
  },
  doorway: (g) => {
    wall(g, notched(8, 18, [[-4, 0], [-4, 14], [4, 14], [4, 0]]));
    ends(g, 8, 18 - TOP);
    g.use(g.mat === MAT.TIMBER ? 'woodDark' : 'iron');
    for (const s of [-1, 1]) g.box(s * 4 - 0.12, 0, -T - 0.14, s * 4 + 0.5 * s, 14.4, T + 0.14, 0.06);
    g.box(-4.4, 14, -T - 0.14, 4.4, 14.5, T + 0.14, 0.06);
  },
  archway: (g) => {
    wall(g, notched(8, 18, arch));
    ends(g, 8, 18 - TOP);
  },
  opening: (g) => {
    wall(g, notched(8, 18, [[-7.2, 0], [-7.2, 15.4], [7.2, 15.4], [7.2, 0]]));
    ends(g, 8, 18 - TOP);
  },
  gable: (g) => wall(g, [[-8, 0], [8, 0], [8, 9]]),
  'gable-steep': (g) => wall(g, [[-8, 0], [8, 0], [8, 18]]),
  'gable-half': (g) => wall(g, [[-4, 0], [4, 0], [4, 4.5]]),
  'wall-curved': (g) => {
    if (g.mat === MAT.TIMBER) for (let r = 0; r < 12; r++) bend(g, 16 - T + 0.04 * (r % 2), 16 + T - 0.1 * (r % 2), r * 1.5, Math.min(17.92, (r + 1) * 1.5), 14, 0.88 + g.random() * 0.24);
    else bend(g, 16 - T, 16 + T, -0.02, 17.92);
  },
  'glass-curved': (g) => {
    for (const [a, b] of [[0, 0.5], [13.2, 13.6], [17.42, 17.92]]) bend(g, 15.55, 16.45, a, b, 14);
    for (let i = 0; i <= 5; i++) {
      const a = (i / 5) * (Math.PI / 2);
      g.box(-8 + Math.cos(a) * 16 - 0.28, 0, -8 + Math.sin(a) * 16 - 0.28, -8 + Math.cos(a) * 16 + 0.28, 17.9, -8 + Math.sin(a) * 16 + 0.28, 0.05);
    }
    g.use('glass');
    for (let i = 0; i < 14; i++) {
      const [p, q] = [i, i + 1].map((j) => (j / 14) * (Math.PI / 2));
      const at = (/** @type {number} */ a, /** @type {number} */ y) => g.vertex(-8 + Math.cos(a) * 16, y, -8 + Math.sin(a) * 16, Math.cos(a), 0, Math.sin(a));
      g.quad(at(p, 0.5), at(q, 0.5), at(q, 17.42), at(p, 17.42));
    }
  },
  slats: (g) => {
    g.box(-8, 0, -0.45, 8, 0.6, 0.45, 0.06);
    g.box(-8, 17.3, -0.45, 8, 17.92, 0.45, 0.06);
    for (let i = 0; i < 12; i++) g.box(-7.7 + i * 1.4 - 0.26, 0.6, -0.4, -7.7 + i * 1.4 + 0.26, 17.3, 0.4, 0.05, 0.86 + g.random() * 0.26);
  },
  parapet: (g) => {
    wall(g, rect(-8, 0, 8, 3.8));
    ends(g, 8, 3.8);
    g.use(g.mat === MAT.TIMBER ? 'woodDark' : g.mat === MAT.STEEL || g.mat === MAT.IRON ? 'iron' : 'concrete', 0.95);
    g.box(-8.6, 3.78, -T - 0.22, 8.6, 4.2, T + 0.22, 0.08);
  },
  door: (g) => g.move({ kind: 'turn', pivot: [0, 0, 0], axis: [0, 1, 0] }, () => {
    g.use('main');
    g.box(0.2, 0.1, -0.2, 7.85, 13.85, 0.2, 0.03, 0.9);
    for (const [a, b] of [[0.12, 1.3], [6.7, 7.88]]) g.box(a, 0.08, -0.36, b, 13.87, 0.36, 0.06);
    for (const [a, b] of [[0.08, 1.7], [7, 8.1], [12.7, 13.87]]) g.box(1.3, a, -0.35, 6.7, b, 0.35, 0.06);
    handle(g, 7.25, 6.3, 0.36);
  }),
  'door-glass': (g) => g.move({ kind: 'turn', pivot: [0, 0, 0], axis: [0, 1, 0] }, () => {
    g.use('main');
    for (const [a, b] of [[0.12, 0.75], [7.25, 7.88]]) g.box(a, 0.08, -0.3, b, 13.87, 0.3, 0.05);
    for (const [a, b] of [[0.08, 0.9], [13.2, 13.87]]) g.box(0.75, a, -0.29, 7.25, b, 0.29, 0.05);
    g.use('brass');
    for (const z of [-0.75, 0.75]) g.tube([[6.7, 4.6, z], [6.7, 9.4, z]], 0.13, 6);
    for (const y of [4.8, 9.2]) g.box(6.6, y, -0.75, 6.8, y + 0.16, 0.75, 0.02);
    g.use('glass');
    g.face([0.75, 0.9, 0], [7.25, 0.9, 0], [7.25, 13.2, 0], [0.75, 13.2, 0], [0, 0, 1]);
  }),
  'door-slide': (g) => {
    g.use('iron');
    g.box(-8, 16, 0.75, 8, 16.35, 1.25, 0.04);
    g.move({ kind: 'slide', pivot: [0, 0, 0], axis: [1, 0, 0] }, () => {
      g.use('main');
      for (let i = 0; i < 9; i++) g.box(-7.7 + i * 1.71, 0.3, 0.85, -7.7 + (i + 1) * 1.71 - 0.05, 15.4, 1.2, 0.05, 0.86 + g.random() * 0.26);
      for (const y of [1.2, 7.6, 13.6]) g.box(-7.75, y, 1.15, 7.75, y + 1, 1.4, 0.05, 0.85);
      g.use('iron');
      for (const x of [-5.4, 5.4]) {
        g.box(x - 0.25, 14.4, 1.3, x + 0.25, 16.5, 1.5, 0.03);
        g.at(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, 16.5, 1.1), () => g.drum(0, -0.2, 0, 0.55, 0.3, 12));
      }
      g.box(6.6, 6.2, 1.35, 6.9, 9.4, 1.75, 0.05);
    });
  },
  post: (g) => g.box(-0.8, -0.05, -0.8, 0.8, 17.95, 0.8, 0.14),
  'post-half': (g) => g.box(-0.8, -0.05, -0.8, 0.8, 8.95, 0.8, 0.14),
  beam: (g) => g.box(-8, -1.6, -0.7, 8, -0.03, 0.7, 0.12),
  'beam-half': (g) => g.box(-4, -1.6, -0.7, 4, -0.03, 0.7, 0.12),
  brace: (g) => g.at(new THREE.Matrix4().makeRotationX(-Math.PI / 4), () => g.box(-0.5, -0.5, 0.2, 0.5, 0.5, 11.1, 0.1)),
  pillar: (g) => {
    g.box(-1.6, 0, -1.6, 1.6, 0.8, 1.6, 0.1);
    g.box(-1.6, 17.2, -1.6, 1.6, 17.95, 1.6, 0.1);
    g.turned(0, 0, [[1.45, 0.8], [1.45, 1.2], [1.25, 1.5], [1.15, 16.4], [1.45, 16.9], [1.45, 17.2]], 20);
  },
  girder: (g) => {
    g.box(-16, -0.35, -0.8, 16, -0.03, 0.8, 0.05);
    g.box(-16, -2.2, -0.8, 16, -1.85, 0.8, 0.05);
    g.box(-16, -1.85, -0.14, 16, -0.35, 0.14, 0);
    for (let x = -14; x <= 14; x += 4) g.box(x - 0.08, -1.85, -0.7, x + 0.08, -0.35, 0.7, 0);
  },
  verge: (g) => g.sheared(-0.5, 0.5, -LIP, 16, -0.75, 1.3, 9 / 16),
  roof: (g) => roof(g, 8, 16, 9, 'slope'),
  'roof-half': (g) => roof(g, 8, 8, 4.5, 'slope'),
  'roof-steep': (g) => roof(g, 8, 16, 18, 'slope'),
  hip: (g) => roof(g, 8, 16, 9, 'hip'),
  'hip-half': (g) => roof(g, 4, 8, 4.5, 'hip'),
  valley: (g) => roof(g, 8, 16, 9, 'valley'),
  skylight: (g) => {
    const k = 9 / 16;
    for (const [a, b] of [[-8, -5.6], [5.6, 8]]) {
      const half = (b - a) / 2;
      g.at(new THREE.Matrix4().makeTranslation((a + b) / 2, 0, 0), () => plane(g, (x, s, h) => [x, k * s + h, s], 16, k, () => -half, () => half, [0, 0.87, -0.49]));
    }
    for (const s of [-1, 1]) {
      g.use('woodDark', 0.85);
      g.sheared(s > 0 ? 7.98 : -9, s > 0 ? 9 : -7.98, -LIP + 0.03, 15.97, 0.02, 0.84, k);
    }
    g.use('iron');
    for (const [a, b] of [[-5.75, -5.35], [5.35, 5.75], [-0.18, 0.18]]) g.sheared(a, b, -LIP, 16, 0, 1.35, k);
    for (const s of [-LIP, 7, 15.4]) g.sheared(-5.6, 5.6, s, s + 0.5, 0.1, 1.2, k);
    g.use('glass');
    g.face([-5.5, 0.9, 0], [5.5, 0.9, 0], [5.5, 9.9, 16], [-5.5, 9.9, 16], [0, 0.87, -0.49]);
    g.face([-5.5, 0.9 - k * LIP, -LIP], [5.5, 0.9 - k * LIP, -LIP], [5.5, 0.9, 0], [-5.5, 0.9, 0], [0, 0.87, -0.49]);
  },
  ridge: (g) => {
    const k = 9 / 16;
    for (const s of [-1, 1]) {
      const len = Math.hypot(1, k);
      g.face([-8, 1.62, 0], [8, 1.62, 0], [8, 1.62 - k * 1.9, s * 1.9], [-8, 1.62 - k * 1.9, s * 1.9], [0, 1 / len, (s * k) / len]);
      g.face([-8, 1.62 - k * 1.9, s * 1.9], [8, 1.62 - k * 1.9, s * 1.9], [8, 1 - k * 1.9, s * 1.9], [-8, 1 - k * 1.9, s * 1.9], [0, 0, s], 0.7);
      g.tri(g.vertex(s * 8, 1.62, 0, s, 0, 0), g.vertex(s * 8, 1.62 - k * 1.9, 1.9, s, 0, 0), g.vertex(s * 8, 1.62 - k * 1.9, -1.9, s, 0, 0));
    }
    g.tube([[-8, 1.55, 0], [8, 1.55, 0]], 0.34, 7);
  },
  canopy: (g) => {
    if (g.mat === MAT.GLASS) {
      g.use('iron');
      for (const x of [-7.8, -2.6, 2.6, 7.8]) g.box(x - 0.15, -0.5, 0, x + 0.15, -0.1, 9, 0.04);
      g.box(-8, -0.55, 8.7, 8, -0.05, 9, 0.04);
      g.use('glass');
      g.face([-8, 0, 0], [8, 0, 0], [8, 0, 9], [-8, 0, 9], [0, 1, 0]);
    } else g.box(-8, -0.5, 0, 8, 0, 9, 0.07);
    g.use('iron');
    for (const x of [-6.5, 6.5]) g.tube([[x, 5.5, 0.5], [x, 0, 7.6]], 0.13, 5);
  },
  pergola: (g) => {
    for (const s of [-1, 1]) g.box(-8, -1.6, s * 7.5 - 0.5, 8, -0.6, s * 7.5 + 0.5, 0.08);
    for (let i = 0; i < 9; i++) g.box(-7.6 + i * 1.9 - 0.22, -0.85, -8.6, -7.6 + i * 1.9 + 0.22, 0, 8.6, 0.05, 0.86 + g.random() * 0.26);
  },
  stairs: (g) => flight(g, 4, 16, 9, 6),
  'stairs-tall': (g) => flight(g, 4, 24, 18, 12),
  spiral: (g) => {
    g.drum(0, 0, 0, 0.6, 23.4, 12);
    const rail = [];
    for (let i = 0; i < 12; i++) {
      const y = (i + 1) * 1.5;
      const [a0, a1] = [i, i + 1.12].map((k) => (k / 12) * Math.PI * 1.5);
      const pts = [[Math.cos(a0) * 0.5, Math.sin(a0) * 0.5]];
      for (let k = 0; k <= 3; k++) {
        const a = a0 + ((a1 - a0) * k) / 3;
        pts.push([Math.cos(a) * 7.8, Math.sin(a) * 7.8]);
      }
      flat(g, pts, y - 0.4, y, 0.05);
      const am = (a0 + a1) / 2;
      g.box(Math.cos(am) * 7.6 - 0.1, y - 0.1, Math.sin(am) * 7.6 - 0.1, Math.cos(am) * 7.6 + 0.1, y + 5.8, Math.sin(am) * 7.6 + 0.1, 0.03);
    }
    for (let i = 0; i <= 30; i++) {
      const a = (i / 30) * Math.PI * 1.5 + 0.06;
      rail.push([Math.cos(a) * 7.6, 1.5 + (i / 30) * 17.2 + 5.6, Math.sin(a) * 7.6]);
    }
    g.tube(rail, 0.2, 6);
  },
  ramp: (g) => g.sheared(-8, 8, 0, 16, -1.2, 0, 9 / 16),
  rail: (g) => balustrade(g, 8),
  'rail-half': (g) => balustrade(g, 4),
  'rail-glass': (g) => balustrade(g, 8, true),
  'rail-stair': (g) => {
    const k = 9 / 16;
    const t = g.mat === MAT.TIMBER ? 0.3 : 0.16;
    g.sheared(-t - 0.1, t + 0.1, 0, 16, 5.9, 6.2, k);
    for (let i = 0; i <= 8; i++) {
      const z = 0.2 + i * 1.95;
      const w = i % 8 ? t * 0.5 : t;
      g.box(-w, k * z - 0.2, z - w, w, k * z + 5.95, z + w, 0.03);
    }
  },
  planter: (g) => {
    g.box(-8, 0, -1.6, 8, 2.7, 1.6, 0.1);
    g.use('soil');
    g.box(-7.6, 2.4, -1.25, 7.6, 2.85, 1.25, 0.05);
    for (let i = 0; i < 11; i++) {
      g.use(i % 3 ? 'leaf' : 'leafDark');
      g.leaves(-7 + i * 1.4, 2.7, (g.random() - 0.5) * 1.4, 7, 2 + g.random() * 1.6, 0.5, 1.5);
    }
  },
  hedge: (g) => {
    g.use('leafDark');
    g.box(-7.9, 0, -1.4, 7.9, 6, 1.4, 0.5);
    for (let i = 0; i < 44; i++) {
      g.use(i % 2 ? 'leaf' : 'leafDark');
      const top = g.random() < 0.4;
      g.leaves(-7.6 + g.random() * 15.2, top ? 5.9 : 0.8 + g.random() * 5, top ? (g.random() - 0.5) * 2.4 : (g.random() < 0.5 ? -1.3 : 1.3), 5, 1.1, 0.6, 0.7);
    }
  },
  bed: (g) => {
    legs(g, 4.2, 1.2, 6, 0.3);
    g.box(-4.6, 0.8, -6.4, 4.6, 1.6, 6.4, 0.1);
    g.box(-4.6, 0.8, -6.5, 4.6, 5.6, -6, 0.15);
    g.use('white');
    g.box(-4.3, 1.5, -5.9, 4.3, 2.7, 6.1, 0.35);
    g.box(-3.9, 2.6, -5.6, -0.3, 3.5, -3.4, 0.38);
    g.box(0.3, 2.6, -5.6, 3.9, 3.5, -3.4, 0.38);
    g.use('wool');
    g.box(-4.5, 1.9, -1.8, 4.5, 2.95, 6.25, 0.3);
  },
  sofa: (g) => couch(g, 6, 3),
  armchair: (g) => couch(g, 2.8, 1),
  table: (g) => {
    g.box(-5.2, 3.8, -2.8, 5.2, 4.2, 2.8, 0.1);
    if (g.mat === MAT.CONCRETE) for (const x of [-3.4, 3.4]) g.box(x - 0.5, 0, -2, x + 0.5, 3.8, 2, 0.1);
    else legs(g, 4.6, 3.8, 2.2, 0.26);
  },
  chair: (g) => {
    legs(g, 1.15, 2.4, 1.15, 0.14);
    g.box(-1.4, 2.35, -1.4, 1.4, 2.65, 1.4, 0.1);
    for (const x of [-1.15, 1.15]) g.box(x - 0.13, 2.6, -1.35, x + 0.13, 5.6, -1.1, 0.04);
    for (const y of [3.7, 4.9]) g.box(-1.2, y, -1.32, 1.2, y + 0.7, -1.12, 0.06);
  },
  desk: (g) => {
    g.box(-4.6, 3.85, -2.2, 4.6, 4.2, 2.2, 0.08);
    legs(g, 4.2, 3.85, 1.8, 0.18);
    g.box(1.6, 2.4, -1.9, 4.3, 3.85, 1.9, 0.07, 0.9);
    g.use('brass');
    g.box(2.6, 3.05, 1.9, 3.3, 3.2, 2.08, 0.03);
  },
  shelves: (g) => {
    for (const x of [-4, 3.7]) g.box(x, 0, -1.1, x + 0.3, 12, 1.1, 0.05);
    for (let i = 0; i < 5; i++) g.box(-3.7, i * 2.9 + 0.2, -1.05, 3.7, i * 2.9 + 0.45, 1.05, 0.04);
    g.box(-3.7, 0.2, -1.1, 3.7, 12, -0.95, 0, 0.8);
    const looks = ['wool', 'rust', 'linen', 'leafDark', 'grey'];
    for (let i = 0; i < 4; i++) {
      for (let x = -3.4; x < 2.9;) {
        const w = 0.28 + g.random() * 0.34;
        if (g.random() < 0.18) x += 1.1;
        g.use(looks[Math.floor(g.random() * 5)], 0.7 + g.random() * 0.6);
        g.box(x, i * 2.9 + 0.45, -0.6, x + w, i * 2.9 + 1.7 + g.random() * 0.8, 0.6, 0.03);
        x += w + 0.03;
      }
    }
  },
  counter: (g) => kitchen(g),
  sink: (g) => {
    kitchen(g);
    g.use('steel');
    g.box(-2, 5, -1.1, 2, 5.08, 1.2, 0.03);
    g.use('rubber');
    g.box(-1.75, 5.05, -0.9, 1.75, 5.1, 1, 0);
    g.use('brass');
    g.tube([[0, 5, -1.4], [0, 7.2, -1.4], [0, 7.7, -1], [0, 7.6, -0.3], [0, 7.1, -0.1]], 0.13, 6);
  },
  rug: (g) => {
    g.box(-6, 0.01, -4, 6, 0.12, 4, 0.05);
    g.use('linen', 0.8);
    g.box(-5.4, 0.1, -3.4, 5.4, 0.14, 3.4, 0.01);
    g.use('main', 0.8);
    g.box(-5, 0.12, -3, 5, 0.16, 3, 0.01);
  },
  plant: (g) => {
    pot(g, 1.3, 2.4);
    g.use('leaf');
    g.leaves(0, 2.3, 0, 11, 4.4, 1, 1.2);
    g.use('leafDark');
    g.leaves(0, 2.3, 0, 7, 3.4, 0.9, 1.9);
  },
  tree: (g) => {
    pot(g, 1.7, 2.8);
    g.use('woodDark');
    g.tube([[0, 2.4, 0], [0.2, 6, 0.1], [-0.2, 9.4, 0.2]], 0.24, 6);
    for (const [x, y, z] of [[0.2, 6.4, 0], [-0.3, 9.2, 0.3], [0.9, 8, -0.5], [-0.8, 7.4, -0.4], [0, 10.4, 0]]) {
      g.use(y > 8 ? 'leaf' : 'leafDark');
      g.leaves(x, y, z, 12, 3.1, 1.15, 0.7);
    }
  },
  bath: (g) => {
    g.box(-3, 0.5, -5.4, 3, 3.2, 5.4, 0.55);
    g.use('water');
    g.box(-2.4, 2.9, -4.7, 2.4, 3.22, 4.7, 0.02);
    g.use('brass');
    g.tube([[0, 0, -5.9], [0, 5, -5.9], [0, 5.3, -5.4], [0, 4.8, -4.9]], 0.14, 6);
    for (const x of [-2, 2]) for (const z of [-4, 4]) g.drum(x, 0, z, 0.3, 0.7, 8);
  },
  bench: (g) => {
    if (g.mat === MAT.CONCRETE) g.box(-5, 1.8, -1.3, 5, 2.6, 1.3, 0.1);
    else for (const z of [-0.88, 0, 0.88]) g.box(-5, 2.25, z - 0.4, 5, 2.6, z + 0.4, 0.07, 0.9 + g.random() * 0.2);
    for (const x of [-3.8, 3.8]) g.box(x - 0.3, 0, -1.1, x + 0.3, 2.25, 1.1, 0.07);
  },
  stool: (g) => {
    g.drum(0, 3.45, 0, 1, 3.85, 16);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      g.tube([[Math.cos(a) * 0.5, 3.5, Math.sin(a) * 0.5], [Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05]], 0.12, 5);
    }
  },
  cabinet: (g) => {
    g.box(-4.4, 0.6, -1.7, 4.4, 4, 1.6, 0.08);
    for (const x of [-2.2, 2.2]) g.box(x - 2.05, 0.8, 1.55, x + 2.05, 3.7, 1.72, 0.05, 0.92);
    legs(g, 3.9, 0.7, 1.2, 0.16);
    g.use('brass');
    for (const x of [-0.5, 0.5]) g.box(x - 0.08, 1.9, 1.7, x + 0.08, 2.7, 1.85, 0.03);
  },
  picture: (g) => {
    g.box(-2.4, 5, 0, 2.4, 12, 0.3, 0.06);
    g.use('linen');
    g.box(-2.05, 5.35, 0.25, 2.05, 11.65, 0.33, 0);
    g.use('wool');
    g.box(-1.5, 6, 0.3, 1.5, 7.9, 0.36, 0);
    g.use('rust');
    g.at(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0.4, 9.3, 0.36), () => g.drum(0, -0.02, 0, 0.95, 0.02, 20, 0.01));
  },
  /** Taller than you, on two feet. Stand at it to change clothes. */
  mirror: (g) => {
    for (const s of [-1, 1]) {
      g.box(s * 2.3 - 0.2, 0.3, -0.25, s * 2.3 + 0.2, 12.4, 0.25, 0.07);
      g.box(s * 2.3 - 0.22, 0, -0.8, s * 2.3 + 0.22, 0.35, 0.8, 0.06);
    }
    for (const y of [0.9, 12]) g.box(-2.2, y, -0.22, 2.2, y + 0.4, 0.22, 0.06);
    g.box(-2.15, 1.2, -0.18, 2.15, 12.1, 0.02, 0);
    g.use('steel', 1.5);
    g.box(-2.1, 1.3, 0, 2.1, 12, 0.08, 0);
  },
  lounger: (g) => {
    for (const x of [-2, 2]) g.box(x - 0.18, 1.1, -5.4, x + 0.18, 1.5, 5.4, 0.05);
    legs(g, 1.9, 1.2, 4.4, 0.16);
    g.use('linen');
    g.box(-1.9, 1.45, -2.2, 1.9, 2, 5.3, 0.2);
    g.at(new THREE.Matrix4().makeRotationX(0.65).setPosition(0, 1.6, -2.1), () => g.box(-1.9, -0.1, -3.9, 1.9, 0.45, 0.2, 0.2));
  },
  'coffee-table': (g) => {
    g.box(-3.6, 1.7, -2.2, 3.6, 2.05, 2.2, 0.1);
    legs(g, 3, 1.7, 1.6, 0.2);
    g.use('linen');
    g.box(-1.6, 2.05, -0.8, 0, 2.2, 0.4, 0.03);
    g.use('rust');
    g.drum(1.6, 2.05, 0.3, 0.32, 2.7, 10);
  },
};

/** Draw through another frame. @param {Pen} g @param {number} x @param {number} y @param {number} z @param {number} sx @param {number} sy @param {number} sz */
function shifted(g, x, y, z, sx, sy, sz) {
  const m = new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z);
  return new Proxy(g, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (key !== 'box') return typeof value === 'function' ? value.bind(target) : value;
      return (/** @type {any[]} */ ...a) => target.at(m, () => /** @type {any} */ (target).box(...a));
    },
  });
}

/** @param {Pen} g @param {number} x @param {number} y @param {number} z */
function handle(g, x, y, z) {
  g.use('brass');
  for (const s of [-1, 1]) {
    g.box(x - 0.2, y - 0.9, s * z, x + 0.2, y + 0.9, s * (z + 0.07), 0.03);
    g.tube([[x, y, s * z], [x, y, s * (z + 0.42)], [x - 0.25, y, s * (z + 0.5)], [x - 1.1, y, s * (z + 0.5)]], 0.11, 6);
  }
}

/** @param {Pen} g @param {number} half @param {number} seats */
function couch(g, half, seats) {
  g.use('iron');
  legs(g, half - 0.5, 0.7, 2, 0.14);
  g.use('main');
  g.box(-half, 0.6, -2.6, half, 1.5, 2.6, 0.2);
  g.box(-half, 1.2, -2.7, half, 4.9, -1.5, 0.4);
  for (const s of [-1, 1]) g.box(s * half - (s > 0 ? 0.95 : 0), 1.2, -2.4, s * half + (s > 0 ? 0 : 0.95), 3.5, 2.6, 0.35);
  const w = (2 * half - 2) / seats;
  for (let i = 0; i < seats; i++) {
    const x = -half + 1 + i * w;
    g.box(x + 0.04, 1.45, -1.6, x + w - 0.04, 2.55, 2.55, 0.32, 1.12);
    g.box(x + 0.1, 2.5, -1.7, x + w - 0.1, 4.7, -0.7, 0.4, 1.05);
  }
}

/** @param {Pen} g */
function kitchen(g) {
  g.box(-4, 0.5, -2, 4, 4.7, 1.8, 0.05);
  for (const x of [-2, 2]) g.box(x - 1.92, 0.75, 1.75, x + 1.92, 4.5, 1.95, 0.05, 0.93);
  g.use('rubber');
  g.box(-3.9, 0, -1.9, 3.9, 0.5, 1.5, 0);
  g.use('concrete', 0.8);
  g.box(-4.02, 4.68, -2.02, 4.02, 5, 2.15, 0.06);
  g.use('brass');
  for (const x of [-0.6, 0.6]) g.box(x - 0.07, 3, 1.93, x + 0.07, 4.1, 2.1, 0.03);
}

/** @param {Pen} g @param {number} r @param {number} h */
function pot(g, r, h) {
  g.turned(0, 0, [[0, 0], [r * 0.7, 0], [r, h * 0.85], [r * 1.08, h * 0.86], [r * 1.08, h], [r * 0.9, h], [r * 0.88, h * 0.9], [0, h * 0.9]], 18);
  g.use('soil');
  g.drum(0, h * 0.85, 0, r * 0.88, h * 0.93, 12, 0.02);
}

/** @type {Map<string, Template>} */
const cache = new Map();

/** @param {number} type @param {number} mat @returns {Template} */
export function template(type, mat) {
  const key = `${type}:${mat}`;
  let made = cache.get(key);
  if (made) return made;
  const pen = new Pen(mat);
  const d = PIECES[type];
  if (d.component) drawComponent(d.key, pen);
  else (KEEPSAKES[d.key] ?? SHAPES[d.key])?.(pen);
  made = pen.out;
  cache.set(key, made);
  return made;
}

/** The same piece seen from across the street: its solids and nothing else. @param {number} type @param {number} mat @returns {Template} */
export function farTemplate(type, mat) {
  const key = `far:${type}:${mat}`;
  let made = cache.get(key);
  if (made) return made;
  const pen = new Pen(mat);
  const d = PIECES[type];
  if (!d.loose && d.bears) {
    const thin = d.group === 'stairs' && d.key.startsWith('rail');
    for (const s of d.solids) {
      if (s[6] === 'glass') {
        if (thin || d.key === 'slats' || d.key === 'pergola' || d.key === 'balcony') continue;
        pen.use('glass');
        const flatZ = s[5] - s[2] < 1;
        const [x, y, z] = [(s[0] + s[3]) / 2, (s[1] + s[4]) / 2, (s[2] + s[5]) / 2];
        if (flatZ) pen.face([s[0], s[1], z], [s[3], s[1], z], [s[3], s[4], z], [s[0], s[4], z], [0, 0, 1]);
        else if (s[4] - s[1] > 4) pen.box(x - 0.2, s[1], s[2], x + 0.2, s[4], s[5], 0);
        else pen.face([s[0], y, s[2]], [s[3], y, s[2]], [s[3], y, s[5]], [s[0], y, s[5]], [0, 1, 0]);
        pen.use('main');
      } else if (s[6] === 'ramp') {
        pen.sheared(s[0], s[3], s[2], s[5], s[1] - s[7], s[1], (s[4] - s[1]) / (s[5] - s[2]));
      } else if (s[6] === 'hip' || s[6] === 'valley') {
        const at = (/** @type {number} */ x, /** @type {number} */ z) => [x, slopeTop(s, x, z), z];
        const k = (s[4] - s[1]) / (s[5] - s[2]);
        const c = 1 / Math.hypot(1, k);
        const nf = [0, c, -k * c];
        const ns = [k * c, c, 0];
        const t = (/** @type {number[][]} */ p, /** @type {number[]} */ nn) => pen.tri(...(/** @type {[number, number, number]} */ (p.map((q) => pen.vertex(q[0], q[1], q[2], nn[0], nn[1], nn[2])))));
        const [a, b, e, f] = [at(s[0], s[2]), at(s[3], s[2]), at(s[3], s[5]), at(s[0], s[5])];
        t([a, b, f], s[6] === 'hip' ? nf : ns);
        t([b, e, f], s[6] === 'hip' ? ns : nf);
      } else if (s[6] === 'tri') flat(pen, TRI, s[1], s[4], 0);
      else if (s[6] === 'arc') flat(pen, ARC, s[1], s[4], 0);
      else pen.box(s[0], s[1], s[2], s[3], s[4], s[5], 0);
    }
  }
  made = pen.out;
  cache.set(key, made);
  return made;
}

export const pieceId = (/** @type {string} */ key) => BY_KEY[key].id;
