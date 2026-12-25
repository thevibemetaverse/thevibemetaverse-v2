// @ts-check
/** The way Juno goes. Ward coordinates; y only where there's nothing underfoot. */
import { WARD } from '../../shared/ward.js';

/** @typedef {{ x: number, y: number, z: number, fly: boolean }} Point */
const FEET = [
  [73, 0.1, 3], [30, 0.1, -40], [-2, 0.1, -77], [-2, 20, -121], [16, 20, -129], [106, 20, -129], [123, 20, -123.6],
  [124, 40, -150.4], [112, 40, -153], [111.5, 60, -123.6], [116, 60, -121], [135, 60, -121], [156, 60, -97], [155.5, 60, -60], [154, 60, -26],
  [154, 60, 26], [128, 60, 80], [116, 60, 95.6], [116, 84, 126.4], [120, 84, 130], [127, 84, 126.4], [127, 108, 95.6], [118, 108, 91], [104, 108, 91.5], [72, 108.1, 95], [60, 108.1, 90],
];
const WINGS = [[52, 114, 81], [20, 112, 52], [-40, 101, 16], [-110, 82, 3], [-200, 54, 0], [-300, 30, 2], [-380, 12, 8], [-424, 1, 16], [-430, 0.1, 17]];

export const POINTS = /** @type {Point[]} */ ([
  ...FEET.map(([x, y, z]) => ({ x: x + WARD.x, y, z: z + WARD.z, fly: false })),
  ...WINGS.map(([x, y, z]) => ({ x: x + WARD.x, y, z: z + WARD.z, fly: true })),
]);
/** How far along each point is. */
export const MARKS = POINTS.reduce((out, p, i) => {
  const q = POINTS[i - 1];
  out.push(q ? out[i - 1] + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) : 0);
  return out;
}, /** @type {number[]} */ ([]));
export const LENGTH = MARKS[MARKS.length - 1];
export const TAKEOFF = MARKS[FEET.length - 1];

/** @param {number} s - along @param {{ x: number, y: number, z: number, fly?: boolean }} out */
export function alongRoute(s, out) {
  let i = 1;
  while (i < MARKS.length - 1 && MARKS[i] < s) i++;
  const k = Math.min(1, Math.max(0, (s - MARKS[i - 1]) / (MARKS[i] - MARKS[i - 1])));
  const a = POINTS[i - 1];
  const b = POINTS[i];
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.z = a.z + (b.z - a.z) * k;
  out.fly = b.fly;
  return out;
}

/** How far along somebody is, looking near where they last were. @param {{ x: number, y: number, z: number }} p @param {number} from */
export function progress(p, from) {
  let best = Infinity;
  let at = from;
  for (let i = 1; i < POINTS.length; i++) {
    if (MARKS[i] < from - 40 || MARKS[i - 1] > from + 160) continue;
    const a = POINTS[i - 1];
    const b = POINTS[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz)));
    const d = Math.hypot(a.x + dx * k - p.x, (a.y + dy * k - p.y) * 1.5, a.z + dz * k - p.z);
    if (d < best) { best = d; at = MARKS[i - 1] + (MARKS[i] - MARKS[i - 1]) * k; }
  }
  return { at, away: best };
}
