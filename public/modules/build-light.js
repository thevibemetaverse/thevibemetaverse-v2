// @ts-check
/**
 * How light it is inside. A coarse volume over each house: how much sky each spot can see, and how much lamplight
 * reaches it around walls and through windows. Worked out a few milliseconds at a time whenever the house changes.
 */
import * as THREE from 'three';
import { PIECES, insideSolid, rotate, unrotate } from '../shared/pieces.js';

/** Cells, sized so that the air beside a wall and above a floor each get their own. */
const CX = 4;
const CY = 3;
const Y0 = 1.25; // first cell centre is at 2.75, just above a ground floor
/** Finer grid of what blocks light, straddling walls and slabs. */
const VX = 2;
const VY = 1.5;
const MAX_XZ = 48;
const MAX_Y = 40;
const SKY_REACH = 44;
const LAMP_REACH = 34;

/** Directions to look for sky: mostly up, some sideways, none down. */
const RAYS = (() => {
  const out = [[0, 1, 0, 1]];
  for (const [y, n, w] of [[0.8, 5, 0.9], [0.42, 8, 0.75], [0.1, 8, 0.4]]) {
    for (let i = 0; i < n; i++) {
      const a = ((i + y) / n) * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      out.push([Math.cos(a) * r, y, Math.sin(a) * r, w]);
    }
  }
  const total = out.reduce((s, r) => s + r[3], 0);
  return out.map((r) => [r[0], r[1], r[2], r[3] / total]);
})();

/** @typedef {{ x: number, y: number, z: number, power: number }} Lamp */

/**
 * Yields often; the last value is the finished volume.
 * @param {Array<import('../shared/pieces.js').Piece | null>} pieces @param {Lamp[]} lamps
 * @returns {Generator<void, { data: Uint8Array, size: number[], min: number[] } | null>}
 */
export function* lightVolume(pieces, lamps) {
  const lo = [Infinity, 0, Infinity];
  const hi = [-Infinity, 0, -Infinity];
  for (const p of pieces) {
    if (!p) continue;
    lo[0] = Math.min(lo[0], p.x); lo[2] = Math.min(lo[2], p.z);
    hi[0] = Math.max(hi[0], p.x); hi[1] = Math.max(hi[1], p.y); hi[2] = Math.max(hi[2], p.z);
  }
  if (hi[0] < lo[0]) return null;
  // A border of open air all round, so nothing outside is ever darkened by the edge.
  const span = (/** @type {number} */ a) => {
    const from = Math.floor((lo[a] - 18) / CX);
    const to = Math.ceil((hi[a] + 18) / CX);
    if (to - from <= MAX_XZ) return [from, to - from];
    const mid = Math.max(from + MAX_XZ / 2, Math.min(to - MAX_XZ / 2, 0));
    return [Math.round(mid - MAX_XZ / 2), MAX_XZ];
  };
  const [ix, nx] = span(0);
  const [iz, nz] = span(2);
  const ny = Math.min(MAX_Y, Math.ceil((hi[1] + 22) / CY));
  const min = [ix * CX, Y0, iz * CX];

  // What blocks light.
  const vx = nx * 2 + 1;
  const vz = nz * 2 + 1;
  const vy = ny * 2 + 1;
  const solid = new Uint8Array(vx * vy * vz);
  const c = [0, 0, 0];
  const l = [0, 0, 0];
  let work = 0;
  for (const p of pieces) {
    if (!p) continue;
    const d = PIECES[p.t];
    if (!d.bears || d.key === 'rail' || d.key === 'brace') continue;
    if (d.solids.every((s) => s[6] === 'glass')) continue;
    rotate(p.turn, d.centre[0], d.centre[1], d.centre[2], c);
    const r = Math.hypot(d.half[0], d.half[2]);
    const ry = p.turn >= 24 ? Math.hypot(d.half[1], r) : d.half[1];
    const rx = p.turn >= 24 ? Math.max(r, ry) : r;
    const [x, y, z] = [p.x + c[0], p.y + c[1], p.z + c[2]];
    const i0 = Math.max(0, Math.floor((x - rx - min[0]) / VX));
    const i1 = Math.min(vx - 1, Math.ceil((x + rx - min[0]) / VX));
    const j0 = Math.max(0, Math.floor((y - ry - min[1]) / VY));
    const j1 = Math.min(vy - 1, Math.ceil((y + ry - min[1]) / VY));
    const k0 = Math.max(0, Math.floor((z - rx - min[2]) / VX));
    const k1 = Math.min(vz - 1, Math.ceil((z + rx - min[2]) / VX));
    const skylight = d.solids.some((s) => s[8] === 'light') || p.m === 7;
    if (skylight) continue;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      unrotate(p.turn, min[0] + i * VX - p.x, min[1] + j * VY - p.y, min[2] + k * VX - p.z, l);
      if (!solid[(k * vy + j) * vx + i] && lightStops(d, l[0], l[1], l[2])) solid[(k * vy + j) * vx + i] = 1;
    }
    if ((work += (i1 - i0) * (j1 - j0) * (k1 - k0)) > 6000) { work = 0; yield; }
  }

  const blocked = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
    const i = Math.round(x * 2);
    const j = Math.round(y * 2);
    const k = Math.round(z * 2);
    if (i < 0 || j < 0 || k < 0 || i >= vx || j >= vy || k >= vz) return -1;
    return solid[(k * vy + j) * vx + i];
  };

  // Sky. Positions in cells, so one step is a cell in every direction.
  const n = nx * ny * nz;
  const open = new Float32Array(n);
  const at = (/** @type {number} */ i, /** @type {number} */ j, /** @type {number} */ k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let seen = 0;
        for (const [dx, dy, dz, w] of RAYS) {
          let free = 1;
          for (let t = 1.4; t < SKY_REACH; t += 1.7) {
            const b = blocked(i + 0.5 + (dx * t) / CX, j + 0.5 + (dy * t) / CY, k + 0.5 + (dz * t) / CX);
            if (b < 0) break;
            if (b) { free = 0; break; }
          }
          seen += free * w;
        }
        open[at(i, j, k)] = seen;
      }
      if (j % 3 === 2) yield;
    }
  }
  // Daylight bounces: spread it around the room, never through a wall.
  const passable = new Uint8Array(n);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let bits = 0;
    if (blocked(i + 1, j + 0.5, k + 0.5) === 0) bits |= 1;
    if (blocked(i + 0.5, j + 1, k + 0.5) === 0) bits |= 2;
    if (blocked(i + 0.5, j + 0.5, k + 1) === 0) bits |= 4;
    passable[at(i, j, k)] = bits;
  }
  yield;
  /** @type {(field: Float32Array, rounds: number, keep: number) => Generator<void>} */
  const spread = function* (field, rounds, keep) {
    const steps = [1, nx, nx * ny];
    for (let r = 0; r < rounds; r++) {
      const sum = field.slice();
      const count = new Uint8Array(n).fill(1);
      for (let o = 0; o < n; o++) {
        for (let a = 0; a < 3; a++) {
          if (!(passable[o] & (1 << a)) || o + steps[a] >= n) continue;
          sum[o] += field[o + steps[a]]; count[o]++;
          sum[o + steps[a]] += field[o]; count[o + steps[a]]++;
        }
      }
      for (let o = 0; o < n; o++) field[o] = Math.max(field[o] * keep, sum[o] / count[o]);
      yield;
    }
  };
  yield* spread(open, 5, 0.82);

  // Lamps: straight lines first, then the same bounce.
  const lamp = new Float32Array(n);
  for (const s of lamps) {
    if (s.power < 0.02) continue;
    const [sx, sy, sz] = [(s.x - min[0]) / CX, (s.y - min[1]) / CY, (s.z - min[2]) / CX];
    const r = LAMP_REACH / CX;
    const rj = LAMP_REACH / CY;
    for (let k = Math.max(0, Math.floor(sz - r)); k < Math.min(nz, sz + r); k++) {
      for (let j = Math.max(0, Math.floor(sy - rj)); j < Math.min(ny, sy + rj); j++) {
        for (let i = Math.max(0, Math.floor(sx - r)); i < Math.min(nx, sx + r); i++) {
          const dx = i + 0.5 - sx;
          const dy = j + 0.5 - sy;
          const dz = k + 0.5 - sz;
          const d = Math.hypot(dx * CX, dy * CY, dz * CX);
          if (d > LAMP_REACH) continue;
          let free = 1;
          const steps = Math.ceil(d / 1.6);
          for (let t = 1; t < steps; t++) {
            const u = t / steps;
            if (blocked(sx + dx * u, sy + dy * u, sz + dz * u) === 1 && d * u > 1.6) { free = 0; break; }
          }
          if (free) lamp[at(i, j, k)] += (s.power * (1 - (d / LAMP_REACH) ** 2) ** 2) / (0.75 + (d / 11) ** 2);
        }
      }
    }
    yield;
  }
  yield* spread(lamp, 4, 0.86);

  const data = new Uint8Array(n * 2);
  for (let o = 0; o < n; o++) {
    data[o * 2] = Math.min(255, open[o] * 1.12 * 255);
    // Squared again in the shader, which keeps the dim end smooth.
    data[o * 2 + 1] = Math.min(255, Math.sqrt(lamp[o] / 2.4) * 255);
  }
  return { data, size: [nx, ny, nz], min };
}

/** @param {import('../shared/pieces.js').PieceDef} d @param {number} x @param {number} y @param {number} z */
function lightStops(d, x, y, z) {
  if (!insideSolid(d, x, y, z, 0.42)) return false;
  // Inside only the pane of a window: light goes through.
  if (!d.solids.some((s) => s[6] === 'glass')) return true;
  return d.solids.some((s) => s[6] !== 'glass' && x >= s[0] - 0.42 && x <= s[3] + 0.42 && y >= s[1] - 0.42 && y <= s[4] + 0.42 && z >= s[2] - 0.42 && z <= s[5] + 0.42);
}

/** @param {{ data: Uint8Array, size: number[], min: number[] }} v @param {import('./build-material.js').HouseUniforms} house */
export function applyVolume(v, house) {
  const [w, h, d] = v.size;
  let map = house.uLight.value;
  if (map.image.width !== w || map.image.height !== h || map.image.depth !== d) {
    if (map.image.width > 1) map.dispose();
    map = new THREE.Data3DTexture(v.data, w, h, d);
    map.format = THREE.RGFormat;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.unpackAlignment = 1;
    house.uLight.value = map;
  } else map.image.data = v.data;
  map.needsUpdate = true;
  house.uBoxMin.value.fromArray(v.min);
  house.uBoxSize.value.set(w * CX, h * CY, d * CX);
}
