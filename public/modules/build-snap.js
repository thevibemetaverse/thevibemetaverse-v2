// @ts-check
/**
 * Where the piece in your hand wants to go. You look; every way it could join what's there is tried, and the one
 * nearest to your line of sight wins. Pure data: no scene, no DOM.
 */
import { GROUND_FLOOR, PIECES, YAWS, isComponent, packTurn, quantize, rotate, tiltOf, unrotate, yawOf } from '../shared/pieces.js';

/** @typedef {import('../shared/pieces.js').Piece} Piece */
/** @typedef {{ x: number, y: number, z: number }} V3 */
/** @typedef {{ slot: number, t: number, normal: number[] } | null} Hit */

/** Furthest a joined piece may sit from the line of sight. */
const REACH = 13;
const GRID = 8;
const ROOF_FROM = 7;
const QUARTER = YAWS / 4;
/** Hang from ceilings / stand against walls. */
const CEILING = new Set(['pendant', 'panel-light', 'duct']);
const WALL = new Set(['picture', 'sconce', 'screen', 'socket', 'neon']);

/**
 * @param {import('./build-house.js').House} house
 * @param {{ from: V3, to: V3, hit: Hit, at: V3, deep: number, room?: number }} aim  in house axes; `at` is where a loose piece would land, `to` the far end of the line of sight, `deep` how far along it you're looking; `room`: indoors, how far along it you are standing
 * @param {{ t: number, m: number, tint: number, yaw: number, tilt: number, turned: boolean, free: boolean }} hand
 * @returns {{ piece: Piece, strength: number, joined: boolean }}
 */
export function findPlace(house, aim, hand) {
  const d = PIECES[hand.t];
  const { structure } = house;
  const make = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, turn = packTurn(hand.yaw, hand.tilt)) => quantize({ t: hand.t, m: hand.m, x, y: Math.max(-2, y), z, turn, tint: hand.tint });
  const judge = (/** @type {Piece} */ p, joined = false) => ({ piece: p, strength: structure.taken(p) ? 0 : structure.test(p), joined });

  if (d.loose) return judge(rest(house, aim, hand, d, make));
  if (hand.free) return judge(freely(aim, d, make));

  const found = joints(house, aim, hand, d);
  /** @type {ReturnType<typeof judge> | null} */
  let refused = null;
  for (const c of found) {
    const p = make(c.x, c.y, c.z, c.turn);
    if (blocked(structure, p, d)) continue;
    const r = judge(p, true);
    if (r.strength) return r;
    refused ??= r;
  }
  // Nothing to join: the first piece of something new, on a loose grid.
  const { at } = aim;
  const flat = d.group === 'floor';
  const half = d.half[2] < 7 && flat ? GRID / 2 : 0;
  const lone = judge(make(Math.round(at.x / GRID) * GRID, at.y < 1 ? (flat && !d.key.startsWith('foundation') ? GROUND_FLOOR : 0) : at.y, (Math.round((at.z - half) / GRID)) * GRID + half));
  return lone.strength || !refused ? lone : refused;
}

/** @param {{ at: V3, hit: Hit }} aim @param {import('../shared/pieces.js').PieceDef} d @param {(x: number, y: number, z: number) => Piece} make */
function freely({ at, hit }, d, make) {
  const n = hit?.normal ?? [0, 1, 0];
  const p = make(at.x, at.y, at.z);
  // Push it out until its box just touches what you're looking at.
  const c = rotate(p.turn, d.centre[0], d.centre[1], d.centre[2]);
  const x = rotate(p.turn, d.half[0], 0, 0);
  const y = rotate(p.turn, 0, d.half[1], 0);
  const z = rotate(p.turn, 0, 0, d.half[2]);
  const out = [0, 1, 2].reduce((s, a) => s + Math.abs(n[a]) * (Math.abs(x[a]) + Math.abs(y[a]) + Math.abs(z[a])), 0);
  const lift = out - (c[0] * n[0] + c[1] * n[1] + c[2] * n[2]);
  // Ground is dug in, whichever way it's laid.
  if (at.y < 0.1 && d.key.startsWith('foundation')) return make(at.x, 0, at.z);
  return make(at.x + n[0] * lift, at.y + n[1] * lift, at.z + n[2] * lift);
}

/** Furniture and machines: on the floor, against the wall, under the ceiling. */
function rest(/** @type {import('./build-house.js').House} */ house, /** @type {{ from: V3, to: V3, hit: Hit, at: V3 }} */ { at, hit }, /** @type {any} */ hand, /** @type {import('../shared/pieces.js').PieceDef} */ d, /** @type {(x: number, y: number, z: number, turn?: number) => Piece} */ make) {
  const n = hit?.normal ?? [0, 1, 0];
  const c = /** @type {NonNullable<typeof house.collider>} */ (house.collider);
  const step = hand.free ? 0.0625 : 0.5;
  const snap = (/** @type {number} */ v) => Math.round(v / step) * step;
  const upright = Math.abs(n[1]) < 0.5;
  const facing = Math.round((Math.atan2(n[0], n[2]) / (Math.PI * 2)) * YAWS);
  const floorAt = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ y) => {
    const w = house.toWorld(x, y, z);
    return Math.max(0, c.heightAt(w.x, w.z, w.y) - house.at.y);
  };
  if (CEILING.has(d.key)) {
    if (n[1] < -0.5) return make(snap(at.x), at.y, snap(at.z));
    const w = house.toWorld(at.x, at.y + 1, at.z);
    const up = c.pick(w, { x: w.x, y: w.y + 40, z: w.z });
    return make(snap(at.x), up ? at.y + 1 + up.t * 40 : at.y + 17, snap(at.z));
  }
  const turn = packTurn(facing + (hand.turned ? hand.yaw : 0));
  if (WALL.has(d.key) && upright) {
    if (d.key === 'neon') return make(at.x + n[0] * 0.2, Math.round(at.y * 2) / 2, at.z + n[2] * 0.2, turn);
    return make(snapAlong(at.x, n[0], snap), floorAt(at.x + n[0], at.z + n[2], at.y), snapAlong(at.z, n[2], snap), turn);
  }
  if (upright) {
    // Backed up against it.
    const back = -(d.centre[2] - d.half[2]) + 0.12;
    const x = at.x + n[0] * back;
    const z = at.z + n[2] * back;
    return make(snapAlong(x, n[0], snap), floorAt(at.x + n[0], at.z + n[2], at.y), snapAlong(z, n[2], snap), hand.turned ? undefined : turn);
  }
  return make(snap(at.x), n[1] < 0 ? floorAt(at.x, at.z, at.y - 1) : at.y, snap(at.z));
}
/** Leave the coordinate that touches the wall exact. */
const snapAlong = (/** @type {number} */ v, /** @type {number} */ n, /** @type {(v: number) => number} */ snap) => (Math.abs(n) > 0.5 ? v : snap(v));

/** @param {import('./build-house.js').House} house @param {{ from: V3, to: V3, hit: Hit, at: V3, deep: number, room?: number }} aim @param {any} hand @param {import('../shared/pieces.js').PieceDef} d */
function joints(house, { from, to, hit, at, deep: depth, room }, hand, d) {
  const floor = !!hit && hit.normal[1] > 0.5 && PIECES[house.pieces[hit.slot]?.t ?? -1]?.group === 'floor';
  const feet = d.snaps.filter((o) => o[1] === 0 && o[3] === 'c');
  const { structure } = house;
  const dir = [to.x - from.x, to.y - from.y, to.z - from.z];
  const span = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  for (let a = 0; a < 3; a++) dir[a] /= span;

  /** @type {Set<number>} */
  const around = new Set();
  const feel = { t: hand.t, m: hand.m, x: 0, y: 0, z: 0, turn: 0, tint: 0 };
  for (let s = Math.max(0, depth - 70); s <= depth + 8; s += 11) {
    Object.assign(feel, { x: from.x + dir[0] * s, y: from.y + dir[1] * s, z: from.z + dir[2] * s });
    for (const i of structure.near(feel)) around.add(i);
  }
  /** Every joint on offer, once. @type {Map<string, [number, number, number, string, number]>} */
  const joints = new Map();
  let mx = 0;
  let mz = 0;
  for (const i of around) {
    const q = /** @type {Piece} */ (structure.pieces[i]);
    const e = PIECES[q.t];
    if (!e.bears) continue;
    mx += q.x / around.size;
    mz += q.z / around.size;
    for (const s of e.snaps) {
      const w = rotate(q.turn, s[0], s[1], s[2]);
      const [x, y, z] = [q.x + w[0], q.y + w[1], q.z + w[2]];
      const key = `${Math.round(x * 4)},${Math.round(y * 4)},${Math.round(z * 4)},${s[3]}`;
      if (!joints.has(key)) joints.set(key, [x, y, z, s[3], q.turn]);
    }
  }
  const isJoint = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
    const k = `${Math.round(x * 4)},${Math.round(y * 4)},${Math.round(z * 4)},`;
    return joints.has(`${k}c`) || joints.has(`${k}m`);
  };

  const isFoot = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ t, /** @type {any[]} */ o) => {
    const v = rotate(t, o[0], o[1], o[2]);
    return isJoint(x + v[0], y + v[1], z + v[2]);
  };

  const outward = d.group === 'wall' ? 0.7 : d.group === 'roof' ? -5 : d.key === 'balcony' ? 0.7 : 0;
  /** @type {Map<string, { x: number, y: number, z: number, turn: number, score: number }>} */
  const found = new Map();
  // Only the ground itself goes below the grass.
  const lowest = d.key.startsWith('foundation') ? -2 : -0.01;
  for (const [x, y, z, kind, turn] of joints.values()) {
    if ((kind === 'd') !== (d.snaps[0][3] === 'd')) continue;
    // Only what's near the line of sight is worth the arithmetic.
    const along = (x - from.x) * dir[0] + (y - from.y) * dir[1] + (z - from.z) * dir[2];
    const off = Math.hypot(x - from.x - dir[0] * along, y - from.y - dir[1] * along, z - from.z - dir[2] * along);
    if (along < 4 || off > d.reach + REACH) continue;
    for (let q = 0; q < 4; q++) {
      const yaw = kind === 'd' ? yawOf(turn) + (q % 2) * (YAWS / 2) : hand.yaw + q * QUARTER;
      if (kind === 'd' && q > 1) break;
      if (hand.turned && q && kind !== 'd') break;
      const t = packTurn(yaw, hand.tilt);
      const c = rotate(t, d.centre[0], d.centre[1], d.centre[2]);
      for (const s of d.snaps) {
        const w = rotate(t, s[0], s[1], s[2]);
        const [px, py, pz] = [x - w[0], y - w[1], z - w[2]];
        if (py < lowest) continue;
        const [cx, cy, cz] = [px + c[0] - from.x, py + c[1] - from.y, pz + c[2] - from.z];
        const deep = cx * dir[0] + cy * dir[1] + cz * dir[2];
        let miss = Math.hypot(cx - dir[0] * deep, cy - dir[1] * deep, cz - dir[2] * deep);
        // A wall wants something under both its feet, a roof something to sit on top of. Point at a floor and the wall
        // goes along the edge you're pointing at.
        const standing = d.group === 'wall' && !d.door && !hand.tilt;
        const footed = standing && feet.every((o) => isFoot(px, py, pz, t, o));
        const eaves = d.group === 'roof' && feet.every((o) => isFoot(px, py, pz, t, o));
        if (footed && floor && Math.abs(py - at.y) < 1) miss = Math.min(miss, Math.hypot(px - at.x, pz - at.z) * 0.8);
        if (miss > (footed || (d.group === 'roof' && py >= ROOF_FROM && eaves) ? REACH * 1.7 : REACH)) continue;
        const key = `${Math.round(px * 4)},${Math.round(py * 4)},${Math.round(pz * 4)},${t}`;
        const uneven = s[3] !== kind && kind !== 'd' ? 2 : 0;
        // Edges stand out against what's behind them: nearer than what you're looking at costs little.
        // Indoors, a gap you can see through counts almost as if something were there.
        const nearer = room === undefined ? Math.min(4, (depth - deep) * 0.2) : deep < room ? 4 : Math.min(1.2, (depth - deep) * 0.06);
        let score = miss + (deep < depth ? nearer : (deep - depth) * 0.25) + uneven + (q ? 0.8 : 0);
        const known = found.get(key);
        if (known) {
          if (score < known.score) known.score = score;
          continue;
        }
        // The more corners meet, the more it belongs there.
        let meets = 0;
        for (const o of d.snaps) {
          const v = rotate(t, o[0], o[1], o[2]);
          if (isJoint(px + v[0], py + v[1], pz + v[2])) meets++;
        }
        score -= Math.min(5, meets) * 1.7;
        if (standing && !footed) score += 9;
        if (d.group === 'roof' && (py < ROOF_FROM || !eaves)) score += 14;
        if (outward) {
          const f = rotate(t, 0, 0, 1);
          score -= Math.sign((px - mx) * f[0] + (pz - mz) * f[2]) * outward;
        }
        found.set(key, { x: px, y: py, z: pz, turn: t, score });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.score - b.score).slice(0, 18);
}

/** Something of the same sort already fills this spot. @param {import('../shared/pieces.js').Structure} structure @param {Piece} p @param {import('../shared/pieces.js').PieceDef} d */
function blocked(structure, p, d) {
  if (structure.taken(p)) return true;
  const c = rotate(p.turn, d.centre[0], d.centre[1], d.centre[2]);
  for (const i of structure.near(p)) {
    const q = /** @type {Piece} */ (structure.pieces[i]);
    const e = PIECES[q.t];
    if (e.group !== d.group || isComponent(q.t) || e.door !== d.door || !(d.group === 'floor' || d.group === 'wall' || d.group === 'roof')) continue;
    const w = rotate(q.turn, e.centre[0], e.centre[1], e.centre[2]);
    const gap = [q.x + w[0] - p.x - c[0], q.y + w[1] - p.y - c[1], q.z + w[2] - p.z - c[2]];
    if (d.group === 'floor' && !tiltOf(p.turn) && !tiltOf(q.turn) && Math.abs(gap[1]) < 0.6 && d.key.startsWith('floor') === e.key.startsWith('floor')) {
      // Side by side, never half on top of each other.
      const v = unrotate(q.turn, gap[0], 0, gap[2]);
      const across = (yawOf(p.turn) - yawOf(q.turn) + YAWS) % (YAWS / 2) === YAWS / 4;
      if (Math.abs(v[0]) < e.half[0] + d.half[across ? 2 : 0] - 1.2 && Math.abs(v[2]) < e.half[2] + d.half[across ? 0 : 2] - 1.2) return true;
    }
    // Two walls in one plane stand end to end.
    if (d.group === 'wall' && !d.door && !tiltOf(p.turn) && !tiltOf(q.turn) && (yawOf(p.turn) - yawOf(q.turn) + YAWS) % (YAWS / 2) === 0) {
      const v = unrotate(p.turn, gap[0], 0, gap[2]);
      if (Math.abs(v[2]) < 0.6 && Math.abs(v[0]) < d.half[0] + e.half[0] - 1.2 && Math.abs(gap[1]) < d.half[1] + e.half[1] - 1.2) return true;
    }
    // Nor do two slopes share a piece of the roof.
    if (d.group === 'roof' && p.turn === q.turn && !tiltOf(p.turn) && d.half[2] > 3 && e.half[2] > 3 && Math.abs(gap[1]) < 1) {
      const v = unrotate(p.turn, gap[0], 0, gap[2]);
      if (Math.abs(v[0]) < d.half[0] + e.half[0] - 1.2 && Math.abs(v[2]) < d.half[2] + e.half[2] - 1.2) return true;
    }
    const same = Math.abs((yawOf(p.turn) - yawOf(q.turn)) % (YAWS / 2)) < 2;
    // A floor laid on its foundation is fine; two floors in one place aren't.
    if (Math.hypot(gap[0], gap[2]) < 3.5 && Math.abs(gap[1]) < Math.max(0.6, d.half[1] * 0.8) && (d.group !== 'wall' || same)) return !(d.key.startsWith('floor') !== e.key.startsWith('floor') && d.group === 'floor');
  }
  return false;
}
