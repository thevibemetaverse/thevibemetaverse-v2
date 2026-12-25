// @ts-check
import { REGIONS } from '../../shared/land.js';
import { fbm, nearestOn, smoothRoute, valueNoise } from './cold-storage-solid.js';

/**
 * Where everything in the desert is, in its own axes: u east, v south, from the middle of the disc.
 * The Green lies due east, so people arrive at u = 460 with the road under their feet.
 */

export const CX = REGIONS.CHIP_MESA.x;
export const CZ = REGIONS.CHIP_MESA.z;
export const RADIUS = REGIONS.CHIP_MESA.r;

/** Cut corners and right angles, worn round: rx, rz half sizes, h height. */
export const MESAS = [
  { u: -150, v: -262, rx: 98, rz: 66, h: 158, turn: 0.12, seed: 3 },
  { u: 52, v: -345, rx: 84, rz: 52, h: 118, turn: -0.08, seed: 11 },
  { u: 226, v: -240, rx: 58, rz: 46, h: 92, turn: 0.2, seed: 23 },
  { u: -316, v: 16, rx: 56, rz: 66, h: 124, turn: -0.1, seed: 31 },
  { u: 262, v: 246, rx: 78, rz: 50, h: 104, turn: 0.16, seed: 43 },
  { u: 22, v: 306, rx: 58, rz: 48, h: 72, turn: -0.2, seed: 57 },
  { u: -182, v: 338, rx: 70, rz: 42, h: 90, turn: 0.05, seed: 61 },
  { u: 346, v: -66, rx: 21, rz: 18, h: 74, turn: 0.3, seed: 71 },
  { u: -62, v: -112, rx: 17, rz: 15, h: 58, turn: 0.5, seed: 83 },
];

/** [u, v, y] */
export const ROAD = smoothRoute([[640, -8, 0], [520, 4, 0.2], [440, 18, 0.7], [300, 32, 0.9], [180, 40, 0.9], [60, 42, 0.9], [-60, 62, 0.9], [-180, 112, 0.9], [-290, 178, 0.9], [-390, 262, 0.7], [-470, 340, 0.2], [-540, 410, 0]], 5);
export const ROAD_HALF = 9.5;

/** The diner stands on the north side of the road, front to the south. */
export const DINER = { u: 112, v: 0, w: 72, d: 32, h: 17, y: 1.2 };
export const FAB = { u: -352, v: -146, w: 128, d: 58, h: 38, y: 0.6 };

/** Dry washes that run like wires: straight, and turning by eighths. */
const bus = (/** @type {number[][]} */ points, /** @type {number} */ count, gap = 15) => Array.from({ length: count }, (_, i) => {
  const off = (i - (count - 1) / 2) * gap;
  return points.map((p, k) => {
    const a = points[Math.max(0, k - 1)];
    const b = points[Math.min(points.length - 1, k + 1)];
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const d1 = k ? [(p[0] - a[0]) / la, (p[1] - a[1]) / la] : [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
    const d2 = k < points.length - 1 ? [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb] : d1;
    const nx = -(d1[1] + d2[1]);
    const nz = d1[0] + d2[0];
    const s = off * 2 / (nx * nx + nz * nz);
    return [p[0] + nx * s, p[1] + nz * s, 0];
  });
});
export const TRACES = [
  ...bus([[-150, -196], [-150, -70], [-46, 34], [-46, 176], [-96, 226]], 3),
  ...bus([[64, -292], [64, -166], [184, -46], [184, 128], [212, 156], [212, 196]], 2),
  ...bus([[-288, -150], [-228, -150], [-172, -94]], 1),
  ...bus([[-316, 84], [-316, 236], [-232, 320]], 2),
  ...bus([[262, -194], [262, -110], [398, 26], [398, 170]], 2),
  ...bus([[22, 256], [22, 190], [-30, 138]], 1),
];
/** Where a trace ends it widens round a hole. */
export const PADS = [[-96, 226], [212, 206], [398, 178], [-226, 326], [-172, -94]];
const TRACE_HALF = 4.2;

/** The old track. Nobody put up a sign. [u, v, 0], closed. */
const CORNERS = [[236, 116], [150, 92], [70, 124], [-14, 196], [-92, 232], [-176, 236], [-244, 204], [-222, 128], [-176, 44], [-122, -20], [-118, -104], [-52, -174], [40, -206], [130, -160], [206, -128], [300, -132], [392, -96], [420, -4], [386, 92], [310, 138]];
export const TRACK = (() => {
  const closed = [...CORNERS.slice(-2), ...CORNERS, ...CORNERS.slice(0, 2)].map((p) => [p[0], p[1], 0]);
  const steps = 5;
  const all = smoothRoute(closed, steps);
  return all.slice(2 * steps, (CORNERS.length + 2) * steps + 1);
})();
export const TRACK_HALF = 8;
/** The line itself: middle, and the way it is crossed. */
export const START = (() => {
  const i = 3;
  const a = TRACK[i];
  const b = TRACK[i + 1];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { u: a[0], v: a[1], du: (b[0] - a[0]) / l, dv: (b[1] - a[1]) / l };
})();

const ramp = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Outline of a mesa: how far out its foot reaches in a direction. */
export function mesaReach(/** @type {typeof MESAS[number]} */ m, /** @type {number} */ angle) {
  const c = Math.cos(angle - m.turn);
  const s = Math.sin(angle - m.turn);
  // A package with its corners cut off.
  const box = Math.min(m.rx / Math.max(1e-4, Math.abs(c)), m.rz / Math.max(1e-4, Math.abs(s)), (m.rx + m.rz) * 0.78 / (Math.abs(c) + Math.abs(s)));
  const n = valueNoise(Math.cos(angle) * 3.1 + m.seed, Math.sin(angle) * 3.1, m.seed) * 0.6 + valueNoise(Math.cos(angle) * 8.3 + m.seed, Math.sin(angle) * 8.3, m.seed + 1) * 0.4;
  return box * (0.9 + 0.18 * n);
}

/** Cliff and shelf, from the foot up: [share of the reach, height]. Hard beds stand out, soft ones have slid. */
export function mesaProfile(/** @type {typeof MESAS[number]} */ m) {
  const rows = [[1.42, -1.5], [1.22, m.h * 0.06], [1.05, m.h * 0.19]];
  let y = m.h * 0.19;
  let r = 1.0;
  const small = m.rx < 30;
  for (let k = 0; y < m.h - 3; k++) {
    const q = valueNoise(k * 1.7 + m.seed, 4.4, m.seed);
    const cliff = Math.min(m.h - y, (6 + q * 15) * (small ? 0.6 : 1));
    rows.push([r, y]);
    y += cliff;
    r -= 0.008;
    rows.push([r, y]);
    if (y >= m.h - 3) break;
    const shelf = (0.012 + valueNoise(k * 2.9, 8.1, m.seed) ** 2 * 0.055) * (small ? 1.4 : 1);
    rows.push([r - 0.006, y + 0.5]);
    r -= shelf;
    y += 1 + q * 1.6;
  }
  rows.push([r - 0.05, m.h], [0, m.h + 1.5]);
  return rows;
}
const profiles = MESAS.map(mesaProfile);

/** Height of the rock at (u, v), or -Infinity where there is none. `skirts` false leaves the talus to the sand. */
export function mesaHeight(/** @type {number} */ u, /** @type {number} */ v) {
  for (let i = 0; i < MESAS.length; i++) {
    const m = MESAS[i];
    const du = u - m.u;
    const dv = v - m.v;
    const d = Math.hypot(du, dv);
    if (d > (m.rx + m.rz) * 1.5) continue;
    const q = d / mesaReach(m, Math.atan2(dv, du));
    if (q >= 1.42) continue;
    return profileAt(profiles[i], q);
  }
  return -Infinity;
}
function profileAt(/** @type {number[][]} */ rows, /** @type {number} */ q) {
  for (let k = 1; k < rows.length; k++) {
    if (q <= rows[k][0]) continue;
    const a = rows[k - 1];
    const b = rows[k];
    if (a[0] - b[0] < 1e-6) return b[1];
    return a[1] + (b[1] - a[1]) * ((a[0] - q) / (a[0] - b[0]));
  }
  return rows[rows.length - 1][1];
}
/** Push someone at foot height y back out of a cliff. */
export function clearOfMesas(/** @type {import('three').Vector3} */ pos, /** @type {number} */ radius, /** @type {number} */ step) {
  const u = pos.x - CX;
  const v = pos.z - CZ;
  for (let i = 0; i < MESAS.length; i++) {
    const m = MESAS[i];
    const du = u - m.u;
    const dv = v - m.v;
    const d = Math.hypot(du, dv);
    if (d > (m.rx + m.rz) * 1.5 || d < 0.01) continue;
    const reach = mesaReach(m, Math.atan2(dv, du));
    const rows = profiles[i];
    const inner = Math.max(0, d - radius) / reach;
    if (profileAt(rows, inner) <= pos.y + step) return;
    // Walk outward until the rock is low enough to step on.
    let q = inner;
    for (let k = rows.length - 1; k >= 0; k--) if (rows[k][0] >= q && rows[k][1] <= pos.y + step) { q = rows[k][0]; break; }
    const out = Math.min(q * reach + radius, d + 2.5);
    pos.x = CX + m.u + (du / d) * out;
    pos.z = CZ + m.v + (dv / d) * out;
    return;
  }
}

/** Distances everything on the ground is drawn from: nearest trace, along it, the track, the road. */
export function groundLines(/** @type {number} */ u, /** @type {number} */ v) {
  let trace = 60;
  let along = 0;
  TRACES.forEach((t, i) => {
    const n = nearestOn(t, u, v);
    if (n.d < trace) {
      trace = n.d;
      let l = 0;
      const k = Math.floor(n.along);
      for (let s = 1; s <= k; s++) l += Math.hypot(t[s][0] - t[s - 1][0], t[s][1] - t[s - 1][1]);
      if (k < t.length - 1) l += (n.along - k) * Math.hypot(t[k + 1][0] - t[k][0], t[k + 1][1] - t[k][1]);
      along = l + i * 37;
    }
  });
  for (const [pu, pv] of PADS) trace = Math.min(trace, Math.abs(Math.hypot(u - pu, v - pv) - 7));
  const road = nearestOn(ROAD, u, v);
  return { trace, along, track: Math.min(60, nearestOn(TRACK, u, v).d), road: Math.min(60, road.d), roadY: road.y };
}

const flat = (/** @type {number} */ u, /** @type {number} */ v, /** @type {{ u: number, v: number, w: number, d: number }} */ b, margin = 14) =>
  1 - ramp(Math.max(Math.abs(u - b.u) - b.w / 2, Math.abs(v - b.v) - b.d / 2), margin * 0.4, margin * 1.8);

/** The sand. */
export function desertHeight(/** @type {number} */ u, /** @type {number} */ v, lines = groundLines(u, v)) {
  const d = Math.hypot(u, v);
  const edge = 1 - ramp(d, RADIUS - 110, RADIUS + 14);
  // Long low dunes, steeper on the lee side.
  const swell = fbm(u / 150 + 3, v / 90, 3, 5);
  const ridge = 1 - Math.abs(fbm(u / 88 + v / 210, v / 64, 2, 9) * 2 - 1);
  let y = 0.6 + swell * 6.5 + ridge ** 3 * 4.2;
  y = y + (2.4 - y) * (1 - ramp(lines.track, 6, 26)) * 0.72;
  y -= 2.1 * (1 - ramp(lines.trace, TRACE_HALF * 0.55, TRACE_HALF * 1.5));
  y = y + (lines.roadY - y) * (1 - ramp(lines.road, ROAD_HALF + 1, ROAD_HALF + 20));
  y += (DINER.y - y) * flat(u, v, DINER, 16) + (FAB.y - y) * flat(u, v, FAB, 16) * (1 - flat(u, v, DINER, 16));
  return y * edge - 0.35 * (1 - edge);
}

/** How far out from the middle a mesa is at a height, in a direction. */
export function mesaEdge(/** @type {typeof MESAS[number]} */ m, /** @type {number} */ angle, /** @type {number} */ y) {
  const rows = profiles[MESAS.indexOf(m)];
  for (const [q, h] of rows) if (h >= y) return q * mesaReach(m, angle);
  return 0;
}
/** The spire with a way up, if you walk round behind it. */
export const SPIRE = MESAS[8];
