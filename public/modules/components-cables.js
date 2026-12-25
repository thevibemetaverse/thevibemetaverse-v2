// @ts-check
/** A cable between two machines: hangs in a real curve, and lies on the floor when it's long enough to reach it. */
import { COMPONENTS } from '../shared/power.js';
import { rotate } from '../shared/pieces.js';
import { PLUGS } from './components-shapes.js';

const RADIUS = 0.13;
const SIDES = 5;

/** Where a cable meets a machine, in the house. @param {import('../shared/pieces.js').Piece} p */
export function plugOf(p) {
  const l = PLUGS[COMPONENTS[p.t]?.key] ?? [0, 1, 0];
  const w = rotate(p.turn, l[0], l[1], l[2]);
  return [p.x + w[0], p.y + w[1], p.z + w[2]];
}

/** @param {number[]} a @param {number[]} b @param {number} slack @param {(x: number, y: number, z: number) => number} floor @returns {number[][]} */
export function hang(a, b, slack, floor) {
  const flat = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const n = Math.max(8, Math.min(26, Math.round((flat + Math.abs(a[1] - b[1])) / 2)));
  const sag = slack + flat * 0.06;
  /** @type {number[][]} */
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    let y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
    const straight = a[1] + (b[1] - a[1]) * t;
    if (i && i < n) y = Math.max(y, Math.min(straight, floor(x, straight, z) + RADIUS));
    out.push([x, y, z]);
  }
  return out;
}

/**
 * @param {import('../shared/pieces.js').Piece} a @param {import('../shared/pieces.js').Piece} b @param {number} slack
 * @param {(x: number, y: number, z: number) => number} floor
 */
export function cablePart(a, b, slack, floor) {
  const path = hang(plugOf(a), plugOf(b), slack, floor);
  return { part: tubePart(path), path };
}

/** @param {number[][]} path @param {number} [radius] */
export function tubePart(path, radius = RADIUS) {
  const n = path.length * SIDES;
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const col = new Float32Array(n * 3).fill(0.02);
  const idx = new Uint32Array((path.length - 1) * SIDES * 6);
  let o = 0;
  let q = 0;
  path.forEach((p, i) => {
    const from = path[Math.max(0, i - 1)];
    const to = path[Math.min(path.length - 1, i + 1)];
    let [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    // Any side at right angles, then the third.
    let [sx, sy, sz] = Math.abs(dy) > 0.95 ? [1, 0, 0] : [dz, 0, -dx];
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl; sy /= sl; sz /= sl;
    const [ux, uy, uz] = [dy * sz - dz * sy, dz * sx - dx * sz, dx * sy - dy * sx];
    for (let k = 0; k < SIDES; k++) {
      const c = Math.cos((k / SIDES) * Math.PI * 2);
      const s = Math.sin((k / SIDES) * Math.PI * 2);
      nrm[o] = sx * c + ux * s; nrm[o + 1] = sy * c + uy * s; nrm[o + 2] = sz * c + uz * s;
      pos[o] = p[0] + nrm[o] * radius; pos[o + 1] = p[1] + nrm[o + 1] * radius; pos[o + 2] = p[2] + nrm[o + 2] * radius;
      o += 3;
      if (i === path.length - 1) continue;
      const [a, b] = [i * SIDES + k, i * SIDES + ((k + 1) % SIDES)];
      idx.set([a, b, b + SIDES, a, b + SIDES, a + SIDES], q);
      q += 6;
    }
  });
  return { n, pos, nrm, col, flag: new Uint8Array(n), grain: new Uint8Array(n), idx };
}
