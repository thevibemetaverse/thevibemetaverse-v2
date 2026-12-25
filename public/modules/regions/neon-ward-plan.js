// @ts-check
/**
 * The Ward's street plan. Everything here is in local coordinates: x east, z south, origin at the region's centre.
 * Streets are holes; the blocks between them are cut into plots and grown into towers. The same plan feeds the
 * skyline seen from the Green, the walls you bump into and the light that falls on the ground.
 *
 * Level 0: the canal (west), the plaza, the market (south), the avenue (east).
 * Level 20: Upper Row and its balcony. Level 60 and up: the roofs.
 */
import { WARD } from '../../shared/ward.js';

export { WARD };
export const RADIUS = 452;
export const UPPER = 20;
export const ROOF = 60;
export const VIEW_ROOF = 108;
export const RAIL = Object.freeze({ x: 33, y: 66, half: 9 });

/** @typedef {{ x0: number, x1: number, z0: number, z1: number }} Rect */
const R = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ z0, /** @type {number} */ z1) => ({ x0, x1, z0, z1 });

export const STREETS = {
  canal: R(-460, -60, -30, 30),
  water: R(-460, -72, -11, 11),
  plaza: R(-60, 90, -80, 80),
  avenue: R(90, 460, -24, 24),
  marketNorth: R(-52, -28, 80, 190),
  bend: R(-52, 16, 190, 228),
  marketSouth: R(-8, 16, 228, 330),
  gate: R(-60, 70, 330, 460),
  westAlley: R(-170, -150, -120, -30),
};
export const TERRACE = [R(-170, 130, -156, -120), R(-60, -30, -120, -80), R(10, 90, -120, -80)];
export const STAIRS_UP = R(-30, 10, -120, -80);
export const CLUB_ROOM = R(-150, -50, -270, -172);

/** Small repeatable random. */
export function rng(/** @type {number} */ seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @typedef {Rect & { y0: number, h: number, style: number, seed: number, lit: number, taper?: number, crown?: number, street?: boolean, ad?: boolean, name?: string }} Building
 * style 0 flats · 1 offices · 2 megastructure · 3 blank wall · 4 a wall-sized screen
 */

/** Buildings with a job. */
const NAMED = /** @type {Building[]} */ ([
  { ...R(-150, -50, -270, -172), y0: 38, h: 330, style: 1, seed: 11, lit: 0.2, name: 'screen', crown: 2 },
  { ...R(130, 190, -156, -24), y0: 0, h: ROOF, style: 0, seed: 21, lit: 0.34, name: 'roof-n' },
  { ...R(110, 190, 24, 160), y0: 0, h: ROOF, style: 0, seed: 22, lit: 0.3, name: 'roof-s' },
  { ...R(52, 110, 84, 150), y0: 0, h: VIEW_ROOF, style: 0, seed: 23, lit: 0.36, name: 'view' },
  { ...R(90, 110, 24, 84), y0: 0, h: 42, style: 0, seed: 24, lit: 0.4 },
  { ...R(90, 130, -120, -24), y0: 0, h: 46, style: 0, seed: 25, lit: 0.36 },
  { ...R(-28, 16, 80, 190), y0: 0, h: 58, style: 0, seed: 26, lit: 0.42 },
  { ...R(16, 52, 80, 146), y0: 0, h: 44, style: 0, seed: 27, lit: 0.36 },
  { ...R(16, 52, 146, 232), y0: 0, h: 52, style: 0, seed: 28, lit: 0.34 },
  { ...R(16, 52, 232, 330), y0: 0, h: 47, style: 0, seed: 29, lit: 0.4 },
  { ...R(-50, 16, -240, -172), y0: 0, h: 72, style: 0, seed: 30, lit: 0.32 },
  { ...R(-90, -10, -172, -156), y0: 40, h: 58, style: 0, seed: 31, lit: 0.3 },
  { ...R(-170, -90, -172, -156), y0: 0, h: 62, style: 0, seed: 32, lit: 0.3 },
  { ...R(-10, 16, -172, -156), y0: 0, h: 54, style: 0, seed: 33, lit: 0.34 },
  { ...R(16, 50, -300, -156), y0: 0, h: 50, style: 0, seed: 34, lit: 0.3 },
  { ...R(16, 50, -460, -300), y0: 0, h: 44, style: 0, seed: 35, lit: 0.3 },
  // The two shapes people see from the Green.
  { ...R(226, 296, -330, -260), y0: 0, h: 470, style: 1, seed: 40, lit: 0.36, taper: 0.03 },
  { ...R(236, 286, -320, -270), y0: 470, h: 690, style: 1, seed: 41, lit: 0.42, taper: 0.08 },
  { ...R(247, 275, -309, -281), y0: 690, h: 850, style: 1, seed: 42, lit: 0.5, taper: 0.35, crown: 3 },
  { ...R(226, 424, 184, 382), y0: 0, h: 420, style: 2, seed: 50, lit: 0.5, taper: 0.6, crown: 1 },
]);

const BLOCKS = [
  R(-460, -170, -156, -30), R(-150, -60, -120, -30),
  R(-460, -150, -460, -172), R(-460, -170, -172, -156), R(-150, -50, -460, -270), R(-50, 16, -460, -240),
  R(50, 460, -460, -156), R(190, 460, -156, -24), R(190, 460, 24, 160), R(110, 460, 160, 330), R(52, 110, 150, 330),
  R(70, 460, 330, 460), R(-75, -8, 228, 330), R(-460, -60, 330, 460), R(-460, -75, 228, 330), R(-460, -52, 30, 228),
];

const overlaps = (/** @type {Rect} */ a, /** @type {Rect} */ b, pad = 0) =>
  a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;

const smooth = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function cut(/** @type {Rect} */ r, /** @type {() => number} */ rand, /** @type {Rect[]} */ out) {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const most = 58 + rand() * 34;
  if (w <= most && d <= most) return void out.push(r);
  const share = 0.38 + rand() * 0.24;
  if (w > d) {
    const at = Math.round(r.x0 + w * share);
    cut({ ...r, x1: at }, rand, out);
    cut({ ...r, x0: at }, rand, out);
  } else {
    const at = Math.round(r.z0 + d * share);
    cut({ ...r, z1: at }, rand, out);
    cut({ ...r, z0: at }, rand, out);
  }
}

/** @returns {Building[]} */
function grow() {
  const rand = rng(90210);
  /** @type {Building[]} */
  const out = [...NAMED];
  const giants = NAMED.filter((b) => b.seed >= 40);
  const open = [...Object.values(STREETS), ...TERRACE];
  for (const block of BLOCKS) {
    /** @type {Rect[]} */
    const plots = [];
    cut(block, rand, plots);
    for (const p of plots) {
      const cx = (p.x0 + p.x1) / 2;
      const cz = (p.z0 + p.z1) / 2;
      const far = Math.hypot(cx, cz);
      const seed = Math.floor(rand() * 900) + 100;
      if (far > RADIUS - 26 || giants.some((g) => overlaps(p, g))) continue;
      const street = open.some((s) => overlaps(p, s, 1));
      const swell = (x, z, w, tall) => Math.exp(-(((cx - x) / w) ** 2) - ((cz - z) / w) ** 2) * tall;
      const r = rand();
      // One great massif in the north-east, a lesser one south-west, foothills toward the edge.
      let h = street ? 60 + rand() * 84 + (r > 0.75 ? 90 : 0) : 90 + r * r * 170 + swell(200, -230, 190, 330) + swell(-190, 170, 120, 150) + swell(330, 60, 120, 130) + swell(-200, -260, 110, 120);
      h *= 1 - smooth(far, 290, 455) * 0.72;
      // Kept low, so the plaza, the canal and the roofs all look up at the same face.
      if (cx > -210 && cx < 0 && cz > -156 && cz < -30) h = 40 + rand() * 14;
      const style = far < 260 && rand() < 0.7 && h < 170 ? 0 : 1;
      const lit = 0.13 + rand() * 0.27;
      if (h > 170 && !street) {
        // Setbacks: slimmer as they climb, which is what makes a skyline read as one.
        const w = p.x1 - p.x0;
        const d = p.z1 - p.z0;
        let y = 0;
        let box = { ...p };
        const steps = h > 300 ? 3 : 2;
        for (let i = 0; i < steps; i++) {
          const top = i === steps - 1 ? h : y + (h - y) * (0.42 + rand() * 0.24);
          out.push({ ...box, y0: y, h: top, style, seed: seed + i, lit, crown: i === steps - 1 ? 1 + Math.floor(rand() * 3) : 0, ad: i === steps - 1 && rand() < 0.2 });
          y = top;
          box = R(box.x0 + w * (0.06 + rand() * 0.12), box.x1 - w * (0.06 + rand() * 0.12), box.z0 + d * (0.06 + rand() * 0.12), box.z1 - d * (0.06 + rand() * 0.12));
        }
      } else out.push({ ...p, y0: 0, h, style, seed, lit, street, crown: rand() < 0.5 ? 1 : 0 });
    }
  }
  return out;
}

export const BUILDINGS = grow();
