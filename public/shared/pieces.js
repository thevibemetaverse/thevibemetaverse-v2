// @ts-check
/**
 * The building kit as plain data: what every piece is, where it snaps, what is solid, how builds are stored and what
 * holds them up. Browser and server agree by running this same file. How pieces look lives in modules/build-geometry.js.
 *
 * Local axes: x across, y up, z through. Walls stand on their origin; floors hang from theirs (origin = walking level).
 * World = Ry(yaw) · Rx(tilt) · local + position.
 *
 * @typedef {{ t: number, m: number, x: number, y: number, z: number, turn: number, tint: number }} Piece
 * @typedef {any[]} Solid  [x0, y0, z0, x1, y1, z1, kind?, thickness?]
 *   kind: none = box · 'glass' = box that lets light through · 'tri' = half a square, cut from (x1,z0) to (x0,z1)
 *   'arc' = quarter disc around (x0,z0) · 'ramp' = top runs from y0 at z0 to y1 at z1
 *   'hip' / 'valley' = roof corner, lower / higher of a ramp along z and one along -x
 * @typedef {[number, number, number, string]} Snap  kinds: c corner · m middle · d door hinge · f floor (free things)
 * @typedef {{ id: number, key: string, name: string, group: string, tier: number, mats: number[], solids: Solid[],
 *   snaps: Snap[], bears: boolean, door?: 'swing' | 'slide', walk?: boolean, component?: boolean, loose?: boolean,
 *   centre: number[], half: number[], probes: number[][], reach: number }} PieceDef
 */
import { LOT } from './land.js';

/** Width of a module, height of a storey, thickness of a wall. */
export const MODULE = 16;
export const STOREY = 18;
export const WALL = 1.2;
/** Walking level of a ground floor: what a foundation, or a floor laid on the grass, gives you. */
export const GROUND_FLOOR = 2;

export const MAX_PIECES = 4000;
export const MAX_COMPONENTS = 160;
export const MAX_WIRES = 320;
export const MAX_HEIGHT = 220;
/** Longest cable, units. */
export const WIRE_REACH = 72;
/** Furthest a piece can sit from its lot's centre: what sixteenths fit in 16 bits. Where you may build is up to land.js. */
export const PIECE_REACH = 2040;
export const PIECE_BYTES = 10;
/** What someone who isn't crew may add to a house: pieces and machines each, pieces from all of them, and how far from the lamp. */
export const GUEST = Object.freeze({ pieces: 24, parts: 4, all: 120, lamp: 16 });
/** The space kept clear before and behind a door. */
const DOORSTEP = 10;
export const YAWS = 24;
export const TILTS = 8;
export const FIRST_COMPONENT = 160;

export const MAT = Object.freeze({ TIMBER: 1, PLASTER: 2, CONCRETE: 3, BRICK: 4, STEEL: 5, TILE: 6, GLASS: 7, BRASS: 8, IRON: 9, FABRIC: 10 });

/**
 * side / up: strength lost per module sideways and per storey. Start at 1 on the ground; 0 won't stand.
 * @type {Record<number, { name: string, color: string, side: number, up: number, tier: number }>}
 */
export const MATERIALS = Object.freeze({
  [MAT.TIMBER]: { name: 'Timber', color: '#86613f', side: 0.24, up: 0.1, tier: 0 },
  [MAT.PLASTER]: { name: 'Plaster', color: '#cfc6b6', side: 0.28, up: 0.1, tier: 0 },
  [MAT.CONCRETE]: { name: 'Concrete', color: '#8d8b86', side: 0.18, up: 0.05, tier: 1 },
  [MAT.BRICK]: { name: 'Brick', color: '#85503f', side: 0.32, up: 0.06, tier: 1 },
  [MAT.STEEL]: { name: 'Corrugated steel', color: '#8b959b', side: 0.14, up: 0.045, tier: 1 },
  [MAT.TILE]: { name: 'Dark tile', color: '#3d4249', side: 0.24, up: 0.1, tier: 0 },
  [MAT.GLASS]: { name: 'Glass', color: '#9db6bc', side: 0.28, up: 0.12, tier: 2 },
  [MAT.BRASS]: { name: 'Brass', color: '#a87f42', side: 0.18, up: 0.07, tier: 2 },
  [MAT.IRON]: { name: 'Black steel', color: '#2b2e33', side: 0.12, up: 0.04, tier: 1 },
  [MAT.FABRIC]: { name: 'Cloth', color: '#7f796d', side: 0.4, up: 0.2, tier: 1 },
});

/** Paint. 0 leaves the material as it is. */
export const TINTS = Object.freeze(['', '#ece7dc', '#cfc4ae', '#b9a27c', '#a8673f', '#7c3426', '#5b2a2a', '#6e7350', '#4a5a41', '#2f4238',
  '#33525a', '#4e6470', '#7d919b', '#2c3a50', '#4a4c53', '#202126', '#96948f', '#c08b3e', '#a77f78', '#5a4458',
  // Given to you, not found in a tin (shared/unlocks.js).
  '#4f86c6', '#3f7d5c', '#e0b62e']);

/** @type {Record<number, PieceDef>} */
export const PIECES = {};
/** @type {Record<string, PieceDef>} */
export const BY_KEY = {};

const { TIMBER, PLASTER, CONCRETE, BRICK, STEEL, TILE, GLASS, BRASS, IRON, FABRIC } = MAT;
const WALLS = [TIMBER, PLASTER, CONCRETE, BRICK, STEEL, IRON];
const FLOORS = [TIMBER, CONCRETE, TILE, STEEL, BRICK];
const FRAME = [TIMBER, IRON, CONCRETE, BRASS, STEEL];
const ROOFS = [TILE, TIMBER, STEEL, CONCRETE, GLASS];
const METAL = [IRON, BRASS, TIMBER];
const T = WALL / 2;

/** @type {(x0: number, z0: number, x1: number, z1: number, y?: number) => Snap[]} */
const corners = (x0, z0, x1, z1, y = 0) => [[x0, y, z0, 'c'], [x1, y, z0, 'c'], [x0, y, z1, 'c'], [x1, y, z1, 'c']];
/** Corners and edge middles of a flat thing. @type {(x0: number, z0: number, x1: number, z1: number, y?: number) => Snap[]} */
const plate = (x0, z0, x1, z1, y = 0) => {
  const mx = (x0 + x1) / 2;
  const mz = (z0 + z1) / 2;
  return [...corners(x0, z0, x1, z1, y), [mx, y, z0, 'm'], [mx, y, z1, 'm'], [x0, y, mz, 'm'], [x1, y, mz, 'm']];
};
/** Ends of an upright panel. @type {(half: number, h: number) => Snap[]} */
const upright = (half, h) => [[-half, 0, 0, 'c'], [half, 0, 0, 'c'], [-half, h, 0, 'c'], [half, h, 0, 'c'], [0, 0, 0, 'm'], [0, h, 0, 'm']];
/** Along a line on the floor. @type {(half: number) => Snap[]} */
const line = (half) => [[-half, 0, 0, 'c'], [half, 0, 0, 'c'], [0, 0, 0, 'm']];
/** The four ends of a slope and the middles of its edges. @type {(half: number, run: number, rise: number) => Snap[]} */
const slope = (half, run, rise) => [[-half, 0, 0, 'c'], [half, 0, 0, 'c'], [-half, rise, run, 'c'], [half, rise, run, 'c'], [0, 0, 0, 'm'], [0, rise, run, 'm']];

/** Wall with a rectangular opening, as solids. @type {(half: number, h: number, a: number, y0: number, y1: number, glazed?: boolean) => Solid[]} */
const holed = (half, h, a, y0, y1, glazed = false) => {
  /** @type {Solid[]} */
  const out = [[-half, 0, -T, -a, h, T], [a, 0, -T, half, h, T]];
  if (y0 > 0) out.push([-a, 0, -T, a, y0, T]);
  if (y1 < h) out.push([-a, y1, -T, a, h, T]);
  if (glazed) out.push([-a, y0, -0.15, a, y1, 0.15, 'glass']);
  return out;
};

const isSloped = (/** @type {Solid} */ s) => s[6] === 'ramp' || s[6] === 'hip' || s[6] === 'valley';

/** Top of a sloped solid at local (x, z). @param {Solid} s @param {number} x @param {number} z */
export function slopeTop(s, x, z) {
  const u = Math.min(1, Math.max(0, (z - s[2]) / (s[5] - s[2])));
  if (s[6] === 'ramp') return s[1] + (s[4] - s[1]) * u;
  const v = Math.min(1, Math.max(0, (s[3] - x) / (s[3] - s[0])));
  return s[1] + (s[4] - s[1]) * (s[6] === 'hip' ? Math.min(u, v) : Math.max(u, v));
}

/** Points used to feel for neighbors: a grid over each solid, thin directions collapsed to the middle. */
function probesOf(/** @type {Solid[]} */ solids) {
  /** @type {number[][]} */
  const out = [];
  const along = (/** @type {number} */ a, /** @type {number} */ b) => {
    if (b - a < 2.2) return [(a + b) / 2];
    const n = Math.max(1, Math.min(8, Math.round((b - a) / 6)));
    return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  };
  for (const s of solids) {
    if (s[6] === 'glass') continue;
    for (const x of along(s[0], s[3])) {
      for (const z of along(s[2], s[5])) {
        if (isSloped(s)) {
          out.push([x, slopeTop(s, x, z) - s[7] / 2, z]);
          continue;
        }
        if (s[6] === 'tri' && (x - s[0]) / (s[3] - s[0]) + (z - s[2]) / (s[5] - s[2]) > 1.01) continue;
        if (s[6] === 'arc' && Math.hypot(x - s[0], z - s[2]) > s[3] - s[0] + 0.01) continue;
        for (const y of along(s[1], s[4])) out.push([x, y, z]);
      }
    }
  }
  return out;
}

/** @param {number} id @param {string} key @param {string} name @param {string} group @param {number} tier @param {number[]} mats @param {Solid[]} solids @param {Snap[]} snaps @param {Partial<PieceDef>} [extra] */
function def(id, key, name, group, tier, mats, solids, snaps, extra = {}) {
  const lo = [0, 1, 2].map((a) => Math.min(...solids.map((s) => Math.min(s[a], s[a + 3]) - (isSloped(s) && a === 1 ? s[7] : 0))));
  const hi = [0, 1, 2].map((a) => Math.max(...solids.map((s) => Math.max(s[a], s[a + 3]))));
  const probes = probesOf(solids);
  if (extra.loose) for (const s of solids) if (s[1] === 0) for (const x of [s[0] * 0.8, 0, s[3] * 0.8]) for (const z of [s[2] * 0.8, 0, s[5] * 0.8]) probes.push([x, 0, z]);
  PIECES[id] = BY_KEY[key] = {
    id, key, name, group, tier, mats, solids, snaps, bears: true,
    centre: lo.map((v, a) => (v + hi[a]) / 2), half: lo.map((v, a) => (hi[a] - v) / 2),
    // Pieces made only of glass or lamplight feel with their snaps instead.
    probes: probes.length ? probes : snaps.map((s) => [s[0], s[1], s[2]]),
    reach: Math.hypot(...lo.map((v, a) => Math.max(Math.abs(v), Math.abs(hi[a])))), ...extra,
  };
}

// ── Ground up ─────────────────────────────────────────────────
const BASE = [CONCRETE, BRICK, TIMBER];
def(1, 'foundation', 'Foundation', 'floor', 0, BASE, [[-8, -2, -8, 8, 2, 8]], [...plate(-8, -8, 8, 8, 2), ...corners(-8, -8, 8, 8, -2)]);
def(2, 'foundation-half', 'Half foundation', 'floor', 1, BASE, [[-8, -2, -4, 8, 2, 4]], [...plate(-8, -4, 8, 4, 2), ...corners(-8, -4, 8, 4, -2)]);
def(3, 'foundation-corner', 'Cut foundation', 'floor', 2, BASE, [[-8, -2, -8, 8, 2, 8, 'tri']], [[-8, 2, -8, 'c'], [8, 2, -8, 'c'], [-8, 2, 8, 'c']]);
def(4, 'foundation-round', 'Round foundation', 'floor', 2, BASE, [[-8, -2, -8, 8, 2, 8, 'arc']], [[-8, 2, -8, 'c'], [8, 2, -8, 'c'], [-8, 2, 8, 'c']]);
def(5, 'steps', 'Front steps', 'stairs', 1, BASE, [[-8, 0, 0, 8, 1.95, 2.2], [-8, 0, 2.2, 8, 1, 4.4]], [[-8, 2, 0, 'c'], [8, 2, 0, 'c'], [0, 2, 0, 'm']]);

// ── Floors ────────────────────────────────────────────────────
def(10, 'floor', 'Floor', 'floor', 0, FLOORS, [[-8, -1, -8, 8, 0, 8]], plate(-8, -8, 8, 8));
def(11, 'floor-half', 'Half floor', 'floor', 1, FLOORS, [[-8, -1, -4, 8, 0, 4]], plate(-8, -4, 8, 4));
def(12, 'floor-quarter', 'Quarter floor', 'floor', 1, FLOORS, [[-4, -1, -4, 4, 0, 4]], plate(-4, -4, 4, 4));
def(13, 'floor-corner', 'Cut floor', 'floor', 2, FLOORS, [[-8, -1, -8, 8, 0, 8, 'tri']], [[-8, 0, -8, 'c'], [8, 0, -8, 'c'], [-8, 0, 8, 'c']]);
def(14, 'floor-round', 'Round floor', 'floor', 2, FLOORS, [[-8, -1, -8, 8, 0, 8, 'arc']], [[-8, 0, -8, 'c'], [8, 0, -8, 'c'], [-8, 0, 8, 'c']]);
def(15, 'deck', 'Deck', 'floor', 1, [TIMBER, STEEL, IRON], [[-8, -1, -8, 8, 0, 8]], plate(-8, -8, 8, 8));
def(16, 'balcony', 'Balcony', 'floor', 1, [CONCRETE, TIMBER, IRON],
  [[-8, -1, 0, 8, 0, 8], [-8, 0, 7.5, 8, 6.2, 8, 'glass'], [-8, 0, 0.6, -7.5, 6.2, 8, 'glass'], [7.5, 0, 0.6, 8, 6.2, 8, 'glass']], line(8));
def(17, 'floor-glass', 'Glass floor', 'floor', 2, METAL, [[-8, -1, -8, 8, 0, 8, 'glass'], [-8, -1, -8, 8, 0, -7.2], [-8, -1, 7.2, 8, 0, 8]], plate(-8, -8, 8, 8));

// ── Walls ─────────────────────────────────────────────────────
def(20, 'wall', 'Wall', 'wall', 0, WALLS, [[-8, 0, -T, 8, 18, T]], upright(8, 18));
def(21, 'wall-half', 'Narrow wall', 'wall', 1, WALLS, [[-4, 0, -T, 4, 18, T]], upright(4, 18));
def(22, 'wall-low', 'Low wall', 'wall', 1, WALLS, [[-8, 0, -T, 8, 9, T]], upright(8, 9));
def(34, 'wall-quarter', 'Quarter wall', 'wall', 1, WALLS, [[-4, 0, -T, 4, 9, T]], upright(4, 9));
def(23, 'window', 'Window', 'wall', 0, WALLS, holed(8, 18, 5, 5, 14, true), upright(8, 18));
def(36, 'window-half', 'Tall window', 'wall', 1, WALLS, holed(4, 18, 2.4, 2, 15, true), upright(4, 18));
def(24, 'glass-wall', 'Glass wall', 'wall', 1, METAL, [[-8, 0, -0.4, 8, 18, 0.4, 'glass'], [-8, 0, -0.4, -7.4, 18, 0.4], [7.4, 0, -0.4, 8, 18, 0.4]], upright(8, 18));
def(25, 'doorway', 'Doorway', 'wall', 0, WALLS, holed(8, 18, 4, 0, 14), [...upright(8, 18), [-4, 0, 0, 'd']]);
def(26, 'archway', 'Archway', 'wall', 2, WALLS, holed(8, 18, 5.5, 0, 14), upright(8, 18));
def(27, 'gable', 'Gable', 'wall', 1, WALLS, [[-8, 0, -T, 0, 4, T], [0, 0, -T, 8, 7, T]], [[-8, 0, 0, 'c'], [8, 0, 0, 'c'], [8, 9, 0, 'c'], [0, 0, 0, 'm']]);
def(33, 'gable-steep', 'Steep gable', 'wall', 2, WALLS, [[-8, 0, -T, 0, 8, T], [0, 0, -T, 8, 14, T]], [[-8, 0, 0, 'c'], [8, 0, 0, 'c'], [8, 18, 0, 'c'], [0, 0, 0, 'm']]);
def(37, 'gable-half', 'Small gable', 'wall', 1, WALLS, [[-4, 0, -T, 0, 2, T], [0, 0, -T, 4, 3.5, T]], [[-4, 0, 0, 'c'], [4, 0, 0, 'c'], [4, 4.5, 0, 'c']]);
/** A quarter circle of radius 16 around (-8, -8), as short boxes the collision code can use. @param {string} [kind] @returns {Solid[]} */
const curved = (kind) => {
  /** @type {Solid[]} */
  const out = [];
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * (Math.PI / 2);
    const x = -8 + Math.cos(a) * 16;
    const z = -8 + Math.sin(a) * 16;
    const hx = 0.5 + Math.sin(a) * 1.55;
    const hz = 0.5 + Math.cos(a) * 1.55;
    out.push(kind ? [x - hx, 0, z - hz, x + hx, 18, z + hz, kind] : [x - hx, 0, z - hz, x + hx, 18, z + hz]);
  }
  if (kind) out.push([7.4, 0, -8, 8.6, 18, -7.2], [-8, 0, 7.4, -7.2, 18, 8.6]);
  return out;
};
/** @type {Snap[]} */
const BEND = [[8, 0, -8, 'c'], [-8, 0, 8, 'c'], [8, 18, -8, 'c'], [-8, 18, 8, 'c']];
def(28, 'wall-curved', 'Curved wall', 'wall', 2, WALLS, curved(), BEND);
def(38, 'glass-curved', 'Curved glass', 'wall', 2, METAL, curved('glass'), BEND);
def(29, 'porthole', 'Round window', 'wall', 2, WALLS, holed(8, 18, 4.5, 5, 14, true), upright(8, 18));
def(30, 'clerestory', 'High window', 'wall', 2, WALLS, holed(8, 18, 7, 12, 16.4, true), upright(8, 18));
def(31, 'opening', 'Wide opening', 'wall', 2, WALLS, holed(8, 18, 7.2, 0, 15.4), upright(8, 18));
def(32, 'slats', 'Slatted screen', 'wall', 1, METAL, [[-8, 0, -0.5, 8, 18, 0.5, 'glass'], [-8, 0, -0.5, -7, 18, 0.5], [7, 0, -0.5, 8, 18, 0.5]], upright(8, 18));
def(35, 'parapet', 'Parapet', 'wall', 2, WALLS, [[-8, 0, -T, 8, 4.2, T]], line(8));

// ── Doors. Hinge on the origin, leaf along +x ─────────────────
def(40, 'door', 'Door', 'wall', 0, [TIMBER, IRON, BRASS, STEEL], [[0.1, 0, -0.35, 7.9, 13.9, 0.35]], [[0, 0, 0, 'd']], { door: 'swing', bears: false });
def(41, 'door-glass', 'Glass door', 'wall', 1, METAL, [[0.1, 0, -0.35, 7.9, 13.9, 0.35, 'glass'], [0.1, 0, -0.35, 0.6, 13.9, 0.35]], [[0, 0, 0, 'd']], { door: 'swing', bears: false });
def(42, 'door-slide', 'Sliding door', 'wall', 2, [TIMBER, STEEL, IRON], [[-7.8, 0, 0.7, 7.8, 15.8, 1.3]], line(8), { door: 'slide', bears: false });

// ── Frame ─────────────────────────────────────────────────────
def(50, 'post', 'Post', 'frame', 0, FRAME, [[-0.8, 0, -0.8, 0.8, 18, 0.8]], [[0, 0, 0, 'c'], [0, 18, 0, 'c'], [0, 9, 0, 'm']]);
def(51, 'post-half', 'Short post', 'frame', 1, FRAME, [[-0.8, 0, -0.8, 0.8, 9, 0.8]], [[0, 0, 0, 'c'], [0, 9, 0, 'c']]);
def(52, 'beam', 'Beam', 'frame', 0, FRAME, [[-8, -1.6, -0.7, 8, 0, 0.7]], line(8));
def(53, 'beam-half', 'Short beam', 'frame', 1, FRAME, [[-4, -1.6, -0.7, 4, 0, 0.7]], line(4));
def(54, 'brace', 'Brace', 'frame', 1, FRAME, [[-0.5, 0.6, 0, 0.5, 8.6, 8, 'ramp', 1.4]], [[0, 0, 0, 'c'], [0, 8, 8, 'c']]);
def(55, 'pillar', 'Pillar', 'frame', 1, [CONCRETE, PLASTER, BRASS, IRON], [[-1.4, 0, -1.4, 1.4, 18, 1.4]], [[0, 0, 0, 'c'], [0, 18, 0, 'c']]);
def(56, 'girder', 'Girder', 'frame', 2, [IRON, BRASS], [[-16, -2.2, -0.8, 16, 0, 0.8]], [...line(16), [-8, 0, 0, 'm'], [8, 0, 0, 'm']]);
def(57, 'verge', 'Roof edge', 'roof', 1, METAL, [[-0.5, 1.2, 0, 0.5, 10.2, 16, 'ramp', 2]], [[0, 0, 0, 'c'], [0, 9, 16, 'c']]);

// ── Roofs. Origin on the eaves; they rise along +z ────────────
def(60, 'roof', 'Roof', 'roof', 0, ROOFS, [[-8, 0.9, 0, 8, 9.9, 16, 'ramp', 1]], slope(8, 16, 9));
def(65, 'roof-half', 'Short roof', 'roof', 1, ROOFS, [[-8, 0.9, 0, 8, 5.4, 8, 'ramp', 1]], slope(8, 8, 4.5));
def(64, 'roof-steep', 'Steep roof', 'roof', 2, ROOFS, [[-8, 1.2, 0, 8, 19.2, 16, 'ramp', 1.4]], slope(8, 16, 18));
def(61, 'ridge', 'Ridge', 'roof', 1, [TILE, TIMBER, STEEL, BRASS, IRON], [[-8, 0, -1.6, 8, 1.5, 1.6]], line(8));
def(62, 'hip', 'Roof corner', 'roof', 1, ROOFS, [[-8, 0.9, 0, 8, 9.9, 16, 'hip', 1]], [[-8, 0, 0, 'c'], [8, 0, 0, 'c'], [8, 0, 16, 'c'], [-8, 9, 16, 'c']]);
def(63, 'valley', 'Roof valley', 'roof', 1, ROOFS, [[-8, 0.9, 0, 8, 9.9, 16, 'valley', 1]], [[8, 0, 0, 'c'], [-8, 9, 0, 'c'], [-8, 9, 16, 'c'], [8, 9, 16, 'c']]);
def(67, 'hip-half', 'Short roof corner', 'roof', 1, ROOFS, [[-4, 0.9, 0, 4, 5.4, 8, 'hip', 1]], [[-4, 0, 0, 'c'], [4, 0, 0, 'c'], [4, 0, 8, 'c'], [-4, 4.5, 8, 'c']]);
def(66, 'skylight', 'Skylight', 'roof', 2, [TILE, TIMBER, STEEL], [[-8, 0.9, 0, 8, 9.9, 16, 'ramp', 1, 'light']], slope(8, 16, 9));
def(68, 'canopy', 'Canopy', 'roof', 2, [IRON, TIMBER, BRASS, GLASS], [[-8, -0.5, 0, 8, 0, 9]], line(8));
def(69, 'pergola', 'Pergola', 'roof', 2, METAL, [[-8, -1, -8, 8, 0, 8, 'glass'], [-8, -1.6, -8, 8, 0, -7], [-8, -1.6, 7, 8, 0, 8]], plate(-8, -8, 8, 8));

// ── Stairs and rails ──────────────────────────────────────────
const TREADS = [TIMBER, CONCRETE, IRON];
def(70, 'stairs', 'Stairs', 'stairs', 0, TREADS, [[-4, 0.2, 0, 4, 9, 15, 'ramp', 1.6], [-4, 8, 14.8, 4, 9, 16]], slope(4, 16, 9));
def(71, 'stairs-tall', 'Long stairs', 'stairs', 1, TREADS, [[-4, 0.2, 0, 4, 18, 23, 'ramp', 1.6], [-4, 17, 22.8, 4, 18, 24]], slope(4, 24, 18));
const spiral = () => {
  /** @type {Solid[]} */
  const out = [[-0.9, 0, -0.9, 0.9, 18, 0.9]];
  // Twelve treads over three quarters of a turn, wide enough to walk up without thinking about it.
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 1.5;
    for (const r of [3.1, 6]) {
      const h = r < 4 ? 1.7 : 2;
      out.push([Math.cos(a) * r - h, (i + 1) * 1.5 - 0.5, Math.sin(a) * r - h, Math.cos(a) * r + h, (i + 1) * 1.5, Math.sin(a) * r + h]);
    }
  }
  return out;
};
def(72, 'spiral', 'Spiral stairs', 'stairs', 2, [IRON, TIMBER, CONCRETE, BRASS], spiral(), [...corners(-8, -8, 8, 8), ...corners(-8, -8, 8, 8, 18)]);
def(73, 'ramp', 'Ramp', 'stairs', 1, [CONCRETE, TIMBER, STEEL], [[-8, 0, 0, 8, 9, 16, 'ramp', 1.2]], slope(8, 16, 9));
/** Rails stop people, not light. @type {(half: number) => Solid[]} */
const railing = (half) => [[-half, 0, -0.3, half, 6.2, 0.3, 'glass'], [-half, 0, -0.3, 0.4 - half, 6.2, 0.3], [half - 0.4, 0, -0.3, half, 6.2, 0.3]];
def(80, 'rail', 'Railing', 'stairs', 1, METAL, railing(8), line(8));
def(81, 'rail-half', 'Short railing', 'stairs', 1, METAL, railing(4), line(4));
def(82, 'rail-glass', 'Glass railing', 'stairs', 2, METAL, railing(8), line(8));
def(83, 'rail-stair', 'Stair rail', 'stairs', 1, METAL, [[-0.2, 6.2, 0, 0.2, 15.2, 16, 'ramp', 6.2]], [[0, 0, 0, 'c'], [0, 9, 16, 'c']]);

// ── Garden ────────────────────────────────────────────────────
def(84, 'planter', 'Planter', 'inside', 1, [CONCRETE, TIMBER, BRICK, BRASS], [[-8, 0, -1.6, 8, 3, 1.6]], line(8), { bears: false });
def(85, 'hedge', 'Hedge', 'inside', 2, [TIMBER], [[-8, 0, -1.8, 8, 6.5, 1.8]], line(8), { bears: false });

// ── Furniture. Rests on things; holds nothing up ──────────────
/** @type {(id: number, key: string, name: string, tier: number, mats: number[], hx: number, h: number, hz: number, extra?: Partial<PieceDef>) => void} */
const thing = (id, key, name, tier, mats, hx, h, hz, extra = {}) =>
  def(id, key, name, 'inside', tier, mats, [[-hx, 0, -hz, hx, h, hz]], [[0, 0, 0, 'f']], { bears: false, loose: true, ...extra });
thing(100, 'bed', 'Bed', 1, [TIMBER, IRON], 4.6, 3, 6.4);
thing(101, 'sofa', 'Sofa', 1, [FABRIC], 6, 2.5, 2.7);
thing(102, 'armchair', 'Armchair', 1, [FABRIC], 2.8, 2.5, 2.7);
thing(103, 'table', 'Table', 1, [TIMBER, CONCRETE, BRASS], 5.2, 4.2, 2.8);
thing(104, 'chair', 'Chair', 1, [TIMBER, IRON], 1.4, 2.6, 1.4);
thing(105, 'desk', 'Desk', 1, [TIMBER, IRON], 4.6, 4.2, 2.2);
thing(106, 'shelves', 'Shelves', 1, [TIMBER, IRON], 4, 12, 1.1);
thing(107, 'counter', 'Kitchen counter', 1, [TIMBER, PLASTER, CONCRETE], 4, 5, 2);
thing(108, 'sink', 'Sink', 2, [TIMBER, PLASTER, CONCRETE], 4, 5, 2);
thing(109, 'rug', 'Rug', 1, [FABRIC], 6, 0.12, 4);
thing(110, 'plant', 'House plant', 1, [CONCRETE, BRASS, PLASTER], 1.4, 3, 1.4);
thing(111, 'tree', 'Potted tree', 2, [CONCRETE, BRASS, TIMBER], 1.8, 3, 1.8);
thing(112, 'bath', 'Bath', 2, [PLASTER, BRASS, CONCRETE], 3, 3.2, 5.4);
thing(113, 'bench', 'Bench', 1, [TIMBER, CONCRETE], 5, 2.6, 1.3);
thing(114, 'stool', 'Stool', 1, METAL, 1, 3.8, 1);
thing(115, 'cabinet', 'Cabinet', 1, [TIMBER, PLASTER, IRON], 4.4, 4, 1.7);
def(116, 'picture', 'Picture', 'inside', 1, METAL, [[-2.4, 5, 0, 2.4, 12, 0.3]], [[0, 0, 0, 'f']], { bears: false, loose: true });
thing(117, 'lounger', 'Lounger', 2, [TIMBER, IRON], 2.2, 2, 5.4);
thing(118, 'coffee-table', 'Low table', 1, [TIMBER, CONCRETE, BRASS], 3.6, 2, 2.2);
thing(119, 'mirror', 'Mirror', 1, [TIMBER, BRASS, IRON], 2.5, 12.4, 0.8);

// ── Things people gave you. Each needs its item (shared/unlocks.js, same key) ──
/** @type {(id: number, key: string, name: string, mats: number[], solid: Solid, extra?: Partial<PieceDef>) => void} */
const gift = (id, key, name, mats, solid, extra = {}) =>
  def(id, key, name, 'gift', 0, mats, [solid], [[0, 0, 0, 'f']], { bears: false, loose: true, ...extra });
gift(120, 'mug', 'Mika’s spare mug', [PLASTER, BRASS], [-0.6, 0, -0.45, 0.45, 0.95, 0.45]);
gift(121, 'small-radio', 'Small radio', [TIMBER, IRON], [-1.3, 0, -0.55, 1.3, 1.7, 0.6]);
gift(122, 'photo-street', 'Photograph of a street', METAL, [-1.5, 6.4, 0, 1.5, 8.6, 0.25]);
gift(123, 'curtain', 'Patchwork curtain', [BRASS, IRON, TIMBER], [-5.6, 1, 0.7, 5.6, 15.6, 1.4, 'glass']);
def(124, 'odd-door', 'Odd door', 'gift', 0, [TIMBER, BRASS], [[0.1, 0, -0.35, 7.9, 13.9, 0.35]], [[0, 0, 0, 'd']], { door: 'swing', bears: false });
gift(125, 'bell', 'Door bell', [BRASS, IRON], [-0.7, 9.4, 0, 0.7, 12, 1.7, 'glass']);
def(126, 'free-door', 'Free door', 'gift', 0, [PLASTER], [[0.1, 0, -0.35, 7.9, 13.9, 0.35]], [[0, 0, 0, 'd']], { door: 'swing', bears: false });
gift(127, 'goodnight-radio', 'Radio that says goodnight', [TIMBER, BRASS], [-1.9, 0, -0.8, 1.9, 3.1, 0.9]);
gift(128, 'tape-deck', 'Tape of the street', [IRON, PLASTER, TIMBER], [-1.7, 0, -1.1, 1.7, 0.95, 1.1]);
gift(129, 'bakery', 'Bakery sign', [TIMBER, IRON], [-0.5, 0, -0.5, 0.5, 15, 0.5]);
gift(130, 'elm', 'Young elm', [CONCRETE, TIMBER, BRASS], [-1.7, 0, -1.7, 1.7, 3, 1.7]);
gift(131, 'corner', 'Street corner', [CONCRETE, BRICK], [-3.2, 0, -3.2, 3.2, 0.7, 3.2]);
gift(132, 'photo-elbow', 'Half a photograph', METAL, [-1.1, 6.2, 0, 1.1, 8.8, 0.25]);
gift(133, 'folding-chair', 'Folding chair', [TIMBER, IRON], [-1.5, 0, -1.7, 1.5, 3, 1.6]);
gift(134, 'free-chair', 'Free chair', [PLASTER], [-1.5, 0, -1.6, 1.5, 3, 1.6]);
gift(135, 'rocker', 'Rocking chair', [TIMBER], [-1.7, 0, -2.2, 1.7, 3.1, 2]);
gift(136, 'lake-jar', 'Jar of lake light', [BRASS, IRON], [-0.75, 0, -0.75, 0.75, 2.3, 0.75, 'glass']);
gift(137, 'paper-boat', 'Paper boat', [PLASTER], [-1.4, 0, -0.6, 1.4, 1.5, 0.6]);
gift(138, 'letterbox', 'Letterbox', [IRON, BRASS, TIMBER], [-1, 0, -0.8, 1, 7.6, 1.2]);

// ── Components: things that run on power. The rules are in power.js ──
/** @type {(id: number, key: string, name: string, tier: number, mats: number[], solid: Solid) => void} */
const part = (id, key, name, tier, mats, solid) =>
  def(id, key, name, 'power', tier, mats, [solid], [[0, 0, 0, 'f']], { bears: false, loose: true, component: true });
part(160, 'generator', 'Generator', 0, [IRON, STEEL, BRASS], [-2.6, 0, -1.7, 2.6, 4.4, 1.7]);
part(161, 'battery', 'Battery', 1, [IRON, PLASTER, BRASS], [-1.7, 0, -1, 1.7, 5.6, 1]);
part(162, 'solar', 'Solar panel', 1, [IRON, BRASS], [-4, 0, -2.6, 4, 2.6, 2.6]);
part(163, 'screen', 'Screen', 1, METAL, [-4.4, 4.6, 0, 4.4, 9.8, 0.5]);
part(164, 'server', 'Server rack', 1, [IRON, PLASTER], [-1.9, 0, -2.2, 1.9, 11, 2.2]);
part(165, 'fan', 'Fan', 1, [IRON, BRASS, PLASTER], [-2.4, 0, -1.1, 2.4, 5.4, 1.1]);
part(166, 'antenna', 'Antenna', 1, [IRON, BRASS], [-1.2, 0, -1.2, 1.2, 16, 1.2]);
part(167, 'tank', 'Water tank', 1, [STEEL, BRASS, TIMBER], [-2.6, 0, -2.6, 2.6, 8, 2.6]);
part(168, 'lamp', 'Floor lamp', 0, METAL, [-0.9, 0, -0.9, 0.9, 9, 0.9]);
part(169, 'speaker', 'Speaker', 1, [TIMBER, IRON, PLASTER], [-1.5, 0, -1.3, 1.5, 6.4, 1.3]);
part(170, 'pendant', 'Hanging light', 1, [BRASS, IRON, PLASTER], [-1.2, -6.4, -1.2, 1.2, 0, 1.2, 'glass']);
part(171, 'sconce', 'Wall light', 0, [BRASS, IRON, PLASTER], [-0.7, 9, 0, 0.7, 11.6, 1.3, 'glass']);
part(172, 'neon', 'Light tube', 1, [IRON, BRASS], [-4, -0.2, -0.2, 4, 0.2, 0.2, 'glass']);
part(173, 'panel-light', 'Ceiling light', 1, [PLASTER, IRON, BRASS], [-4, -0.5, -1, 4, 0, 1, 'glass']);
part(174, 'heat-engine', 'Heat engine', 2, [BRASS, IRON], [-2, 0, -1.8, 2, 5.6, 1.8]);
part(175, 'radiator', 'Radiator', 1, [PLASTER, IRON, BRASS], [-3, 0, -0.5, 3, 4.6, 0.5]);
part(176, 'garden-bed', 'Growing bed', 1, [TIMBER, STEEL, BRICK], [-4, 0, -2.2, 4, 2.4, 2.2]);
part(177, 'synth', 'Synth', 1, [TIMBER, IRON], [-3.6, 0, -1.4, 3.6, 5, 1.4]);
part(178, 'arcade', 'Arcade cabinet', 2, [IRON, TIMBER], [-1.9, 0, -1.9, 1.9, 9.6, 1.9]);
part(179, 'workbench', 'Workbench', 1, [TIMBER, STEEL], [-4.4, 0, -1.9, 4.4, 4.8, 1.9]);
part(180, 'kettle', 'Coffee maker', 1, [BRASS, IRON, STEEL], [-1.2, 0, -1, 1.2, 3, 1]);
part(181, 'socket', 'Socket', 0, [PLASTER, BRASS, IRON], [-0.7, 1.6, 0, 0.7, 3.2, 0.35]);
part(182, 'bollard', 'Path light', 1, [IRON, BRASS, CONCRETE], [-0.5, 0, -0.5, 0.5, 5, 0.5]);
part(183, 'turbine', 'Wind turbine', 2, [IRON, BRASS], [-0.8, 0, -0.8, 0.8, 18, 0.8]);
part(184, 'core', 'Signal core', 2, [IRON, BRASS], [-2, 0, -2, 2, 7.6, 2]);
part(185, 'fridge', 'Fridge', 1, [PLASTER, STEEL, IRON], [-1.9, 0, -1.8, 1.9, 9.6, 1.8]);
part(186, 'duct', 'Vent duct', 2, [STEEL, BRASS], [-8, -2.4, -1, 8, -0.4, 1]);
part(187, 'telescope', 'Telescope', 2, [BRASS, IRON], [-1.6, 0, -1.6, 1.6, 8, 1.6]);
part(188, 'aquarium', 'Aquarium', 2, [IRON, TIMBER], [-3.6, 0, -1.4, 3.6, 7.6, 1.4]);

/** @param {number} t */
export const isComponent = (t) => t >= FIRST_COMPONENT;

// ── Placing ───────────────────────────────────────────────────

/** @param {number} yaw 15° steps @param {number} [tilt] 45° steps */
export const packTurn = (yaw, tilt = 0) => (((yaw % YAWS) + YAWS) % YAWS) + YAWS * (((tilt % TILTS) + TILTS) % TILTS);
export const yawOf = (/** @type {number} */ turn) => turn % YAWS;
export const tiltOf = (/** @type {number} */ turn) => Math.floor(turn / YAWS);

/** Exact at the quarter turns, so walls that should meet do. */
const table = (/** @type {number} */ n, /** @type {(a: number) => number} */ f) => Array.from({ length: n }, (_, i) => {
  const v = f((i * Math.PI * 2) / n);
  return Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : v;
});
const COS = table(YAWS, Math.cos);
const SIN = table(YAWS, Math.sin);
const TCOS = table(TILTS, Math.cos);
const TSIN = table(TILTS, Math.sin);

/** Local direction or offset → lot space, without the position. @param {number} turn @param {number} x @param {number} y @param {number} z @param {number[]} [out] */
export function rotate(turn, x, y, z, out = [0, 0, 0]) {
  const yaw = turn % YAWS;
  const tilt = (turn - yaw) / YAWS;
  const tz = TSIN[tilt] * y + TCOS[tilt] * z;
  out[1] = TCOS[tilt] * y - TSIN[tilt] * z;
  out[0] = COS[yaw] * x + SIN[yaw] * tz;
  out[2] = -SIN[yaw] * x + COS[yaw] * tz;
  return out;
}

/** The way back. @param {number} turn @param {number} x @param {number} y @param {number} z @param {number[]} [out] */
export function unrotate(turn, x, y, z, out = [0, 0, 0]) {
  const yaw = turn % YAWS;
  const tilt = (turn - yaw) / YAWS;
  const tz = SIN[yaw] * x + COS[yaw] * z;
  out[0] = COS[yaw] * x - SIN[yaw] * z;
  out[1] = TCOS[tilt] * y + TSIN[tilt] * tz;
  out[2] = -TSIN[tilt] * y + TCOS[tilt] * tz;
  return out;
}

/** Whether a local point is within `eps` of something solid. @param {PieceDef} d @param {number} x @param {number} y @param {number} z @param {number} eps */
export function insideSolid(d, x, y, z, eps) {
  for (const s of d.solids) {
    if (x < s[0] - eps || x > s[3] + eps || z < s[2] - eps || z > s[5] + eps) continue;
    if (isSloped(s)) {
      const top = slopeTop(s, x, z);
      if (y <= top + eps && y >= top - s[7] - eps) return true;
      continue;
    }
    if (y < s[1] - eps || y > s[4] + eps) continue;
    if (s[6] === 'tri' && (x - s[0]) / (s[3] - s[0]) + (z - s[2]) / (s[5] - s[2]) > 1 + eps / 8) continue;
    if (s[6] === 'arc' && Math.hypot(x - s[0], z - s[2]) > s[3] - s[0] + eps) continue;
    return true;
  }
  return false;
}

const q16 = (/** @type {number} */ v) => Math.round(v * 16);
/** Round to what the save can hold. @param {Piece} p @returns {Piece} */
export const quantize = (p) => ({ t: p.t, m: p.m, x: q16(p.x) / 16, y: q16(p.y) / 16, z: q16(p.z) / 16, turn: p.turn, tint: p.tint });

/** Whether a piece from outside may exist at all. @param {any} p @returns {p is Piece} */
export function validPiece(p) {
  const d = p && Object.hasOwn(PIECES, p.t) ? PIECES[p.t] : null;
  return !!d && Number.isInteger(p.t) && d.mats.includes(p.m)
    && Number.isInteger(p.turn) && p.turn >= 0 && p.turn < YAWS * TILTS
    && Number.isInteger(p.tint) && p.tint >= 0 && p.tint < TINTS.length
    && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
    && Math.abs(p.x) <= PIECE_REACH && Math.abs(p.z) <= PIECE_REACH && p.y >= -2 && p.y <= MAX_HEIGHT;
}

/** @typedef {{ pieces: Array<Piece | null>, wires?: number[][] }} Build  wires: [from slot, to slot, slack] */

/** A little pen for writing builds in code. @returns {Build & { put: (key: string, x: number, y: number, z: number, o?: { yaw?: number, tilt?: number, m?: number, tint?: number }) => number, wire: (a: number, b: number, slack?: number) => void }} */
export function draft() {
  /** @type {Array<Piece | null>} */
  const pieces = [];
  /** @type {number[][]} */
  const wires = [];
  return {
    pieces, wires,
    /** yaw in quarter turns; fractions are fine down to 15°. */
    put(key, x, y, z, { yaw = 0, tilt = 0, m, tint = 0 } = {}) {
      const d = BY_KEY[key];
      pieces.push(quantize({ t: d.id, m: m ?? d.mats[0], x, y, z, turn: packTurn(Math.round(yaw * 6), tilt), tint }));
      return pieces.length - 1;
    },
    wire: (a, b, slack = 2) => { wires.push([a, b, slack]); },
  };
}

// ── Saving ────────────────────────────────────────────────────

/** Pieces as a base64 list of 10-byte records. An empty slot is type 0, so a piece keeps its number for life. @param {Array<Piece | null | undefined>} pieces */
export function encodeBuild(pieces) {
  let n = pieces.length;
  while (n && !pieces[n - 1]) n--;
  const view = new DataView(new ArrayBuffer(n * PIECE_BYTES));
  for (let i = 0; i < n; i++) {
    const p = pieces[i];
    if (!p) continue;
    const o = i * PIECE_BYTES;
    view.setUint8(o, p.t);
    view.setUint8(o + 1, p.m);
    view.setInt16(o + 2, q16(p.x), true);
    view.setInt16(o + 4, q16(p.y), true);
    view.setInt16(o + 6, q16(p.z), true);
    view.setUint8(o + 8, p.turn);
    view.setUint8(o + 9, p.tint);
  }
  return toBase64(new Uint8Array(view.buffer));
}

function toBase64(/** @type {Uint8Array} */ bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(s);
}

/** @param {string} text */
export function fromBase64(text) {
  try {
    return Uint8Array.from(atob(text || ''), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array(0);
  }
}

/** @param {string} text @returns {Array<Piece | null>} anything unreadable becomes an empty slot */
export function decodeBuild(text) {
  const bytes = fromBase64(text);
  const view = new DataView(bytes.buffer);
  return Array.from({ length: Math.min(MAX_PIECES, Math.floor(bytes.length / PIECE_BYTES)) }, (_, i) => {
    const o = i * PIECE_BYTES;
    const p = {
      t: view.getUint8(o), m: view.getUint8(o + 1),
      x: view.getInt16(o + 2, true) / 16, y: view.getInt16(o + 4, true) / 16, z: view.getInt16(o + 6, true) / 16,
      turn: view.getUint8(o + 8), tint: view.getUint8(o + 9),
    };
    return validPiece(p) ? p : null;
  });
}

// ── What holds it up ──────────────────────────────────────────

const CELL = 16;
/** How close counts as touching. */
const TOUCH = 0.45;
/** Lowest point at or under this rests on the ground. */
const GROUND_REACH = 1.3;
/** Weaker than this falls. */
export const MIN_STRENGTH = 0.06;

/**
 * A build and its strength, kept up to date edit by edit. Strength starts at 1 on the ground and drains with distance;
 * the material decides how fast. Slot numbers never move.
 */
export class Structure {
  constructor(/** @type {Array<Piece | null>} */ pieces = []) {
    /** @type {Array<Piece | null>} */
    this.pieces = [];
    /** @type {number[]} */
    this.strength = [];
    /** @type {Array<Set<number>>} */
    this.links = [];
    /** @type {Map<number, Set<number>>} */
    this.cells = new Map();
    /** @type {number[]} */
    this.free = [];
    this.count = 0;
    pieces.forEach((p, i) => {
      this.pieces[i] = null;
      this.links[i] = new Set();
      this.strength[i] = 0;
      if (!p) this.free.push(i);
    });
    pieces.forEach((p, i) => { if (p) this.#insert(p, i); });
    this.free.reverse();
    this.settle();
  }

  /** @param {Piece} p @param {(key: number) => void} visit */
  #eachCell(p, visit) {
    const { centre: c, half: h } = PIECES[p.t];
    const w = rotate(p.turn, c[0], c[1], c[2]);
    const flat = Math.hypot(h[0], tiltOf(p.turn) ? Math.max(h[1], h[2]) : h[2]) + TOUCH;
    const tall = (tiltOf(p.turn) ? Math.hypot(h[1], h[2]) : h[1]) + TOUCH;
    const at = (/** @type {number} */ v) => Math.floor(v / CELL);
    const [x, y, z] = [p.x + w[0], p.y + w[1], p.z + w[2]];
    for (let i = at(x - flat); i <= at(x + flat); i++) {
      for (let k = at(z - flat); k <= at(z + flat); k++) {
        for (let j = at(y - tall); j <= at(y + tall); j++) visit((i + 256) * 1048576 + (k + 256) * 1024 + j + 8);
      }
    }
  }

  /** What would come down if these went; nothing moves. @param {number[]} slots @returns {number[]} */
  falls(slots) {
    const gone = new Set(slots);
    const rest = new Structure(this.pieces.map((p, i) => (gone.has(i) ? null : p)));
    return rest.remove([]);
  }

  /** Slots around a piece. @param {Piece} p @returns {Set<number>} */
  near(p) {
    /** @type {Set<number>} */
    const out = new Set();
    this.#eachCell(p, (key) => { for (const i of this.cells.get(key) ?? []) out.add(i); });
    return out;
  }

  /** @param {Piece} a @param {Piece} b */
  static touching(a, b) {
    const reach = PIECES[a.t].reach + PIECES[b.t].reach + 1;
    if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 > reach * reach) return false;
    return feels(a, b) || feels(b, a);
  }

  /** @param {Piece} p @param {number} slot */
  #insert(p, slot) {
    const links = new Set();
    for (const i of this.near(p)) if (Structure.touching(p, /** @type {Piece} */ (this.pieces[i]))) links.add(i);
    this.pieces[slot] = p;
    this.links[slot] = links;
    this.strength[slot] = 0;
    for (const i of links) this.links[i].add(slot);
    this.#eachCell(p, (key) => {
      let set = this.cells.get(key);
      if (!set) this.cells.set(key, (set = new Set()));
      set.add(slot);
    });
    this.count++;
  }

  /** How well `p` would stand if it were added now; 0 when it wouldn't. @param {Piece} p */
  test(p) {
    let best = grounded(p) ? 1 : 0;
    for (const i of this.near(p)) {
      const q = /** @type {Piece} */ (this.pieces[i]);
      if (!holds(q, p)) continue;
      const s = this.strength[i] - lossBetween(q, p);
      if (s > best && Structure.touching(p, q)) best = s;
    }
    return best < MIN_STRENGTH ? 0 : best;
  }

  /** The same kind of thing is already exactly here. @param {Piece} p */
  taken(p) {
    for (const i of this.near(p)) {
      const q = /** @type {Piece} */ (this.pieces[i]);
      if (q.t === p.t && Math.abs(q.x - p.x) + Math.abs(q.y - p.y) + Math.abs(q.z - p.z) < 0.3
        && (q.turn === p.turn || (p.t === BY_KEY.floor.id && q.turn % 6 === p.turn % 6))) return true;
    }
    return false;
  }

  /** Add a piece that `test` accepted. @param {Piece} p @param {number} [slot] @returns {number} its slot */
  add(p, slot) {
    if (slot === undefined) slot = this.free.pop() ?? this.pieces.length;
    else if (this.free.includes(slot)) this.free.splice(this.free.indexOf(slot), 1);
    while (this.pieces.length < slot) {
      this.free.push(this.pieces.length);
      this.links.push(new Set());
      this.strength.push(0);
      this.pieces.push(null);
    }
    const s = this.test(p);
    this.#insert(p, slot);
    this.strength[slot] = s;
    // A new prop can make its neighbors stronger too.
    const queue = [slot];
    while (queue.length) {
      const i = /** @type {number} */ (queue.pop());
      const from = /** @type {Piece} */ (this.pieces[i]);
      for (const j of this.links[i]) {
        if (!holds(from, /** @type {Piece} */ (this.pieces[j]))) continue;
        const gain = this.strength[i] - lossBetween(from, /** @type {Piece} */ (this.pieces[j]));
        if (gain <= this.strength[j] + 1e-6) continue;
        this.strength[j] = gain;
        queue.push(j);
      }
    }
    return slot;
  }

  /** @param {number} slot */
  #drop(slot) {
    const p = this.pieces[slot];
    if (!p) return;
    this.#eachCell(p, (key) => this.cells.get(key)?.delete(slot));
    for (const i of this.links[slot]) this.links[i].delete(slot);
    this.links[slot] = new Set();
    this.pieces[slot] = null;
    this.strength[slot] = 0;
    this.free.push(slot);
    this.count--;
  }

  /** Take pieces out. @param {number[]} slots @returns {number[]} what lost its support and came down with them */
  remove(slots) {
    for (const i of slots) this.#drop(i);
    this.settle();
    /** @type {number[]} */
    const fell = [];
    this.pieces.forEach((p, i) => { if (p && this.strength[i] < MIN_STRENGTH) fell.push(i); });
    for (const i of fell) this.#drop(i);
    return fell;
  }

  /** Work every strength out again from the ground up. */
  settle() {
    this.strength.fill(0);
    /** Strongest first, in buckets: a late improvement simply queues again. @type {number[][]} */
    const buckets = Array.from({ length: 65 }, () => []);
    const put = (/** @type {number} */ i, /** @type {number} */ s) => {
      this.strength[i] = s;
      buckets[Math.floor(s * 64)].push(i);
    };
    this.pieces.forEach((p, i) => { if (p && grounded(p)) put(i, 1); });
    for (let b = 64; b >= 0; b--) {
      for (let n = 0; n < buckets[b].length; n++) {
        const i = buckets[b][n];
        const from = /** @type {Piece} */ (this.pieces[i]);
        for (const j of this.links[i]) {
          if (!holds(from, /** @type {Piece} */ (this.pieces[j]))) continue;
          const s = this.strength[i] - lossBetween(from, /** @type {Piece} */ (this.pieces[j]));
          if (s > this.strength[j] + 1e-6 && s >= MIN_STRENGTH) put(j, s);
        }
      }
    }
  }
}

/** Walls hold anything; a table holds a kettle but not a roof. @param {Piece} a @param {Piece} b */
const holds = (a, b) => PIECES[a.t].bears || (!!PIECES[a.t].loose && !!PIECES[b.t].loose);

const w = [0, 0, 0];
const l = [0, 0, 0];

/** Any of a's feelers inside b. @param {Piece} a @param {Piece} b */
function feels(a, b) {
  const db = PIECES[b.t];
  for (const probe of PIECES[a.t].probes) {
    rotate(a.turn, probe[0], probe[1], probe[2], w);
    unrotate(b.turn, w[0] + a.x - b.x, w[1] + a.y - b.y, w[2] + a.z - b.z, l);
    if (insideSolid(db, l[0], l[1], l[2], TOUCH)) return true;
  }
  return false;
}

/** @param {Piece} p */
function grounded(p) {
  if (p.y > 40) return false;
  for (const probe of PIECES[p.t].probes) if (rotate(p.turn, probe[0], probe[1], probe[2], w)[1] + p.y <= GROUND_REACH) return true;
  return false;
}

const ca = [0, 0, 0];
const cb = [0, 0, 0];
/** Strength lost going from a piece to one it holds. @param {Piece} from @param {Piece} to */
function lossBetween(from, to) {
  const d = PIECES[to.t];
  if (!d.bears) return 0;
  const m = MATERIALS[to.m];
  const [fx, fy, fz] = PIECES[from.t].centre;
  rotate(from.turn, fx, fy, fz, ca);
  rotate(to.turn, d.centre[0], d.centre[1], d.centre[2], cb);
  const side = Math.hypot(to.x + cb[0] - from.x - ca[0], to.z + cb[2] - from.z - ca[2]) / MODULE;
  const up = Math.abs(to.y + cb[1] - from.y - ca[1]) / STOREY;
  return 0.004 + side * m.side * (d.group === 'frame' ? 0.65 : 1) + up * m.up;
}

/** Strength of every slot, for anyone who only wants to look. @param {Array<Piece | null>} pieces */
/** Inside the lot itself. @param {{ x: number, z: number }} p */
export const onLot = (p) => Math.abs(p.x) <= LOT / 2 && Math.abs(p.z) <= LOT / 2;

/** Ways in and out, and how wide: door leaves hang from their edge. @type {Record<string, [number, number]>} */
const WAYS = { doorway: [-4, 4], archway: [-5.5, 5.5], opening: [-7.2, 7.2], door: [0, 8], 'door-glass': [0, 8], 'door-slide': [-7.8, 7.8] };
/** Whether a guest's piece would stand in a way through, against the lamp, or over something that's already there. @param {Structure} s @param {Piece} p @param {{ x: number, z: number }} lamp in lot axes */
export function inTheWay(s, p, lamp) {
  const { centre: c, half: h } = PIECES[p.t];
  /** @type {number[][]} */
  const corners = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) corners.push([...rotate(p.turn, c[0] + i * h[0], c[1] + j * h[1], c[2] + k * h[2])].map((v, a) => v + [p.x, p.y, p.z][a]));
  const span = (/** @type {number[][]} */ list, /** @type {number} */ a) => [Math.min(...list.map((q) => q[a])), Math.max(...list.map((q) => q[a]))];
  const [x, z] = [span(corners, 0), span(corners, 2)];
  if (Math.hypot(Math.max(x[0] - lamp.x, 0, lamp.x - x[1]), Math.max(z[0] - lamp.z, 0, lamp.z - z[1])) < GUEST.lamp) return true;
  return s.pieces.some((q) => {
    if (!q) return false;
    const thing = PIECES[q.t];
    if (thing.loose || thing.component) {
      const [a, b, d] = rotate(q.turn, thing.centre[0], thing.centre[1], thing.centre[2]);
      const [u, v, w] = unrotate(p.turn, q.x + a - p.x, q.y + b - p.y, q.z + d - p.z);
      if (Math.abs(u - c[0]) < h[0] && Math.abs(v - c[1]) < h[1] && Math.abs(w - c[2]) < h[2]) return true;
    }
    const way = WAYS[thing.key];
    if (!way || Math.hypot(q.x - p.x, q.z - p.z) > 48) return false;
    const own = corners.map((v) => [...unrotate(q.turn, v[0] - q.x, v[1] - q.y, v[2] - q.z)]);
    const [a, b, d] = [span(own, 0), span(own, 1), span(own, 2)];
    return a[1] > way[0] + 0.1 && a[0] < way[1] - 0.1 && b[1] > 0.5 && b[0] < 11 && d[1] > -DOORSTEP && d[0] < DOORSTEP;
  });
}

export const supportOf = (pieces) => new Structure(pieces).strength;

// ── Seen from far away ────────────────────────────────────────

/** Side of a silhouette cell, and how many of them across. */
export const SHAPE_CELL = 8;
export const SHAPE_SIDE = 24;

/** Height of the build over each cell in steps of 2, as base64: a few hundred bytes that stand in for thousands of pieces. @param {Array<Piece | null>} pieces */
export function shapeOf(pieces) {
  const h = new Uint8Array(SHAPE_SIDE * SHAPE_SIDE);
  const at = (/** @type {number} */ v) => Math.floor(v / SHAPE_CELL + SHAPE_SIDE / 2);
  for (const p of pieces) {
    if (!p || !PIECES[p.t].bears) continue;
    for (const probe of PIECES[p.t].probes) {
      rotate(p.turn, probe[0] * 0.97, probe[1], probe[2] * 0.97, w);
      const i = at(w[0] + p.x);
      const j = at(w[2] + p.z);
      if (i < 0 || j < 0 || i >= SHAPE_SIDE || j >= SHAPE_SIDE) continue;
      h[j * SHAPE_SIDE + i] = Math.max(h[j * SHAPE_SIDE + i], Math.min(255, Math.round((w[1] + p.y) / 2)));
    }
  }
  return toBase64(h);
}
