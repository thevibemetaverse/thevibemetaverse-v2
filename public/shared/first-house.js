// @ts-check
/**
 * Where the next piece of a first house could go. It follows what's already standing, wherever and whichever way
 * round somebody laid it, so the hint is always about their house and never about ours. Pure data.
 */
import { GROUND_FLOOR, PIECES, BY_KEY, STOREY, isComponent, packTurn, rotate, unrotate } from './pieces.js';

/** @typedef {import('./pieces.js').Piece} Piece */
/** @typedef {{ x: number, y: number, z: number, turn: number }} Spot */

const SIDE = 16;
/** Quarter turns that face a wall's outside this way. */
const FACING = [[0, 1, 0], [1, 0, 6], [0, -1, 12], [-1, 0, 18]];
/** Two pieces of ground, a little back from the street. */
const FIRST = [[-8, 0], [8, 0]];

/**
 * @param {import('./pieces.js').Structure} structure
 * @param {number} t the piece in hand
 * @returns {Spot[]} best first; empty when we have nothing useful to say
 */
export function spotsFor(structure, t) {
  const d = PIECES[t];
  const all = /** @type {Piece[]} */ (structure.pieces.filter(Boolean));
  const ground = all.filter((p) => p.t === BY_KEY.foundation.id);
  const spot = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, turn = 0) => ({ x, y, z, turn: packTurn(turn) });

  if (d.key === 'foundation') {
    const [a] = ground;
    if (!a) return FIRST.map(([x, z]) => spot(x, 0, z));
    return FACING.map(([x, z]) => { const v = rotate(a.turn, x * SIDE, 0, z * SIDE); return { x: a.x + v[0], y: a.y, z: a.z + v[2], turn: a.turn }; })
      // Along the street first: a wide front, and room for two at the door.
      .sort((p, q) => Math.abs(p.z) - Math.abs(q.z) || Math.abs(p.x) - Math.abs(q.x));
  }

  // The two that lie side by side.
  const [a] = ground;
  const b = ground.find((p) => p !== a && Math.abs(Math.hypot(p.x - a.x, p.z - a.z) - SIDE) < 0.2 && p.y === a.y);
  if (!a || !b) return [];
  const floor = a.y + GROUND_FLOOR;
  const [ox, , oz] = unrotate(a.turn, b.x - a.x, 0, b.z - a.z);
  if (Math.abs(ox) > 0.2 && Math.abs(oz) > 0.2) return [];
  const long = Math.abs(ox) > 0.2;
  /** From the first piece's own axes. @param {number} x @param {number} y @param {number} z @param {number} turn */
  const here = (x, y, z, turn) => { const v = rotate(a.turn, x, 0, z); return spot(a.x + v[0], y, a.z + v[2], a.turn + turn); };
  const cells = [[0, 0], [ox, oz]];
  const near = (/** @type {Spot} */ s, /** @type {Piece} */ p, within = 1) => Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < within;

  if (d.key === 'roof-half') {
    // Up from both long sides, to meet over the middle.
    return cells.flatMap(([x, z]) => (long
      ? [here(x, floor + STOREY, z + 8, 12), here(x, floor + STOREY, z - 8, 0)]
      : [here(x + 8, floor + STOREY, z, 18), here(x - 8, floor + STOREY, z, 6)]))
      .filter((s) => !all.some((p) => PIECES[p.t].group === 'roof' && near(s, p, 3)));
  }

  if (d.group === 'wall' && !d.door) {
    /** @type {Spot[]} */
    const edges = [];
    for (const [x, z] of cells) {
      for (const [fx, fz, turn] of FACING) {
        if (cells.some(([u, v]) => Math.hypot(u - x - fx * SIDE, v - z - fz * SIDE) < 0.2)) continue;
        edges.push(here(x + fx * 8, floor, z + fz * 8, turn));
      }
    }
    const open = edges.filter((s) => !all.some((p) => PIECES[p.t].group === 'wall' && !PIECES[p.t].door && near(s, p)));
    // Plain walls go up at the back, windows and ways in face the street.
    const back = d.key === 'wall' ? 1 : -1;
    return open.sort((p, q) => (p.z - q.z) * back || (p.x - q.x) * back);
  }

  if (d.key === 'door') {
    return all.filter((p) => PIECES[p.t].key === 'doorway' && !all.some((q) => PIECES[q.t].door && near(p, q, 5)))
      .map((p) => { const v = rotate(p.turn, -4, 0, 0); return { x: p.x + v[0], y: p.y, z: p.z + v[2], turn: p.turn }; });
  }

  const xs = [a.x, b.x];
  const zs = [a.z, b.z];
  if (d.key === 'generator') return [spot(Math.max(...xs) + 16, 0, Math.max(...zs) + 4), spot(Math.min(...xs) - 16, 0, Math.max(...zs) + 4)];
  if (d.key === 'lamp') return [here(4.5, floor, 4.5, 0), here(-4.5, floor, -4.5, 0)];
  return [];
}

/** The first of those that would really stand. @param {import('./pieces.js').Structure} structure @param {number} t @param {number} m @returns {Spot | null} */
export function nextSpot(structure, t, m) {
  for (const s of spotsFor(structure, t)) {
    const p = { t, m, tint: 0, ...s };
    if (!structure.taken(p) && (isComponent(t) || structure.test(p) > 0)) return s;
  }
  return null;
}
