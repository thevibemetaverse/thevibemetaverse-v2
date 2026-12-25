import { PLOTS } from '../public/modules/constants.js';
import { MAT as OLD, SHAPE, cellIndex, decodeGrid, inGrid, matOf, rotOf, shapeOf } from '../public/shared/plots-codec.js';
import { BY_KEY, MAT, MAX_PIECES, MIN_STRENGTH, PIECES, Structure, draft, rotate } from '../public/shared/pieces.js';

/**
 * A home from the first version, 12 × 12 × 20 blocks, rebuilt from real pieces.
 *
 * The two kits meet on one happy fact: a block 8 wide and 4.5 high is half a module by a quarter of a storey, so old
 * roofs climb at exactly the new pitch. Walls become thin panels along the middle of the old blocks, solid patches
 * become floors, a block of glass becomes a window, a gap with something over it becomes a door. Nothing here looks
 * at who built it or how: any grid gives a house that stands.
 */

const { SIZE, HEIGHT } = PLOTS;
/** One old block, in new units. */
const W = 8;
const H = 4.5;
const GROUND = 2;
/** A panel that overlaps its neighbour steps back this far, so the two never fight over a pixel. */
const STEP_BACK = 0.06;
const MAX_LAMPS = 9;
const WIRE = 68;

const { TIMBER, PLASTER, CONCRETE, BRICK, TILE, IRON, BRASS } = MAT;

/** Old material → [material, paint] for walls, floors and roofs. @type {Record<number, { wall: number[], floor: number[], roof: number[] }>} */
const LOOK = {};
const look = (/** @type {number} */ id, /** @type {number[]} */ wall, /** @type {number[]} */ floor, /** @type {number[]} */ roof) => { LOOK[id] = { wall, floor, roof }; };
for (const [id, paint] of [[OLD.WHITE, 1], [OLD.SAND, 2], [OLD.BUTTER, 3], [OLD.CORAL, 4], [OLD.ROSE, 18], [OLD.SAGE, 7], [OLD.SKY, 12], [OLD.PLUM, 19]]) {
  look(id, [PLASTER, paint], [CONCRETE, paint], [CONCRETE, paint]);
}
look(OLD.INK, [IRON, 0], [TILE, 15], [TILE, 15]);
look(OLD.OAK, [TIMBER, 3], [TIMBER, 0], [TIMBER, 3]);
look(OLD.WALNUT, [TIMBER, 0], [TIMBER, 0], [TIMBER, 0]);
look(OLD.STONE, [CONCRETE, 0], [CONCRETE, 0], [CONCRETE, 0]);
look(OLD.BRICK, [BRICK, 0], [BRICK, 0], [TILE, 5]);
look(OLD.RED_TILE, [BRICK, 5], [TILE, 5], [TILE, 5]);
look(OLD.SLATE, [CONCRETE, 14], [TILE, 0], [TILE, 0]);
look(OLD.GLASS, [IRON, 0], [TILE, 0], [TILE, 0]);
look(OLD.GLOW, [IRON, 0], [TILE, 0], [TILE, 0]);
look(OLD.WATER, [TIMBER, 0], [TILE, 10], [TILE, 10]);

const at = (/** @type {number} */ cell) => cell * W - ((SIZE - 1) * W) / 2;
/** Where layer y starts. Layer 0 is the ground floor itself, so what stands on the grass starts at the grass. */
const base = (/** @type {number} */ y) => (y ? GROUND + H * (y - 1) : 0);
const top = (/** @type {number} */ y) => GROUND + H * y;

/** @param {string} blocks a grid as the old version saved it @returns {{ pieces: Array<import('../public/shared/pieces.js').Piece | null>, wires: number[][] }} */
export function rebuild(blocks) {
  const grid = decodeGrid(blocks);
  const b = draft();
  /** Cells something else has already drawn. */
  const used = new Set();
  const cell = (x, y, z) => (inGrid(x, y, z) ? grid[cellIndex(x, y, z)] : 0);
  const isGlass = (v) => matOf(v) === OLD.GLASS || matOf(v) === OLD.GLOW;
  const isSolid = (v) => v !== 0 && matOf(v) <= OLD.GLOW && shapeOf(v) === SHAPE.BLOCK && ![OLD.LEAF, OLD.BLOSSOM, OLD.WATER].includes(matOf(v));
  const solid = (x, y, z) => isSolid(cell(x, y, z)) && !used.has(cellIndex(x, y, z));
  const eachCell = (fn) => {
    for (let y = 0; y < HEIGHT; y++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) if (cell(x, y, z)) fn(x, y, z, cell(x, y, z));
  };
  /** Four blocks around a corner: a patch of floor. */
  const patch = (x, y, z) => solid(x, y, z) && solid(x + 1, y, z) && solid(x, y, z + 1) && solid(x + 1, y, z + 1);
  const common = (list, fallback) => {
    const n = new Map();
    for (const m of list) n.set(m, (n.get(m) ?? 0) + (m === OLD.WALNUT ? 0.6 : 1));
    return [...n].sort((p, q) => q[1] - p[1])[0]?.[0] ?? fallback;
  };

  closeSeams();
  roofCaps();
  slopes();
  const greenery = trees();
  floors();
  panels();
  columns();
  rails();
  stairs();
  halves();
  garden(greenery);
  const wires = lights();
  mirror();
  return hold({ pieces: b.pieces, wires });

  /** Blocks could leave a course open where thin walls can't: under the eaves, and around a half block in a wall. */
  function closeSeams() {
    eachCell((x, y, z, v) => {
      if (y < 2) return;
      const below = cell(x, y - 1, z);
      const deep = cell(x, y - 2, z);
      if (shapeOf(v) === SHAPE.SLOPE && !below && isSolid(deep) && !isGlass(deep)) grid[cellIndex(x, y - 1, z)] = deep;
      if (isSolid(v) && shapeOf(below) === SHAPE.HALF && matOf(below) < OLD.LEAF && isSolid(deep)) grid[cellIndex(x, y - 1, z)] = matOf(below);
    });
  }

  // ── Roofs ───────────────────────────────────────────────────

  /** Three by three with sloping sides and cut corners: the top of a tower. Four corners of a real roof make one. */
  function roofCaps() {
    eachCell((x, y, z, v) => {
      if (shapeOf(v) !== SHAPE.HALF || !inGrid(x + 2, y, z + 2)) return;
      const slope = (dx, dz) => shapeOf(cell(x + dx, y, z + dz)) === SHAPE.SLOPE;
      const half = (dx, dz) => shapeOf(cell(x + dx, y, z + dz)) === SHAPE.HALF;
      if (!half(2, 0) || !half(0, 2) || !half(2, 2) || !slope(1, 0) || !slope(0, 1) || !slope(2, 1) || !slope(1, 2)) return;
      const [m, tint] = LOOK[matOf(cell(x + 1, y, z))]?.roof ?? [TILE, 0];
      for (const [sx, sz, yaw] of [[1, -1, 0], [-1, -1, 1], [-1, 1, 2], [1, 1, 3]]) {
        const [dx, , dz] = rotate(yaw * 6, 0, 0, 8);
        b.put('hip', at(x + 1) + sx * 8 - dx, Math.max(0, base(y) - H), at(z + 1) + sz * 8 - dz, { yaw, m, tint });
      }
      for (let k = 0; k < 3; k++) for (let dz = 0; dz < 3; dz++) for (let dx = 0; dx < 3; dx++) if (inGrid(x, y + k, z) && (k === 0 || shapeOf(cell(x + dx, y + k, z + dz)) !== SHAPE.POLE)) used.add(cellIndex(x + dx, y + k, z + dz));
    });
  }

  /** Rows of slopes. Eaves rest on the middle of the wall below, so everything comes down by half a block. */
  function slopes() {
    const down = H / 2;
    eachCell((x, y, z, v) => {
      if (shapeOf(v) !== SHAPE.SLOPE || used.has(cellIndex(x, y, z))) return;
      const turn = rotOf(v);
      const [ax, az] = turn % 2 ? [0, 1] : [1, 0];
      const same = (n) => cell(x + ax * n, y, z + az * n) === v && !used.has(cellIndex(x + ax * n, y, z + az * n));
      let n = 0;
      while (same(n)) n++;
      const [m, tint] = LOOK[matOf(v)]?.roof ?? [TILE, 0];
      const yaw = (turn + 2) % 4;
      const [ox, , oz] = rotate(turn * 6, 0, 0, W / 2); // the low edge
      const lay = (mid, lift = 0) => b.put('roof-half', at(x) + ax * mid * W + ox, Math.max(0, base(y) - down + lift), at(z) + az * mid * W + oz, { yaw, m, tint });
      if (n === 1) lay(0);
      for (let i = 0; i + 1 < n; i += 2) lay(i + 0.5);
      if (n > 1 && n % 2) lay(n - 1.5, STEP_BACK);
      // Two slopes back to back meet in a ridge.
      const [bx, bz] = turn % 2 ? [turn === 1 ? -1 : 1, 0] : [0, turn === 0 ? -1 : 1];
      const back = cell(x + bx, y, z + bz);
      if (turn < 2 && shapeOf(back) === SHAPE.SLOPE && rotOf(back) === turn + 2) {
        const ridge = (mid) => b.put('ridge', at(x) + ax * mid * W + (bx * W) / 2, top(y) - down - (y ? 0 : GROUND), at(z) + az * mid * W + (bz * W) / 2, { yaw: turn % 2, m: m === CONCRETE ? IRON : m, tint: m === CONCRETE ? 0 : tint });
        for (let i = 0; i + 1 < n; i += 2) ridge(i + 0.5);
        if (n > 1 && n % 2) ridge(n - 1.5);
      }
      for (let i = 0; i < n; i++) {
        used.add(cellIndex(x + ax * i, y, z + az * i));
        // The end of a roof wants a triangle of wall between the last block and the slope.
        const sx = x + ax * i;
        const sz = z + az * i;
        const wall = cell(sx + bx, y, sz + bz);
        if (y && isSolid(wall) && isSolid(cell(sx, y - 1, sz)) && !(isSolid(cell(sx + ax + bx, y, sz + az + bz)) && isSolid(cell(sx - ax + bx, y, sz - az + bz)))) {
          const [wm, wt] = LOOK[matOf(wall)].wall;
          b.put('gable-half', at(sx) + (bx * W) / 2, base(y), at(sz) + (bz * W) / 2, { yaw: [1, 2, 3, 0][turn], m: wm, tint: wt });
        }
      }
    });
    // Where a roof turns a corner the old kit used half blocks.
    eachCell((x, y, z, v) => {
      if (shapeOf(v) !== SHAPE.HALF || used.has(cellIndex(x, y, z))) return;
      const slope = (dx, dz, turn) => { const c = cell(x + dx, y, z + dz); return shapeOf(c) === SHAPE.SLOPE && rotOf(c) === turn; };
      for (const [sx, sz, yaw] of [[1, -1, 0], [-1, -1, 1], [-1, 1, 2], [1, 1, 3]]) {
        if (!slope(-sx, 0, sz > 0 ? 0 : 2) || !slope(0, -sz, sx > 0 ? 1 : 3)) continue;
        const [m, tint] = LOOK[matOf(v)]?.roof ?? [TILE, 0];
        const [dx, , dz] = rotate(yaw * 6, 0, 0, 4);
        b.put('hip-half', at(x) - dx, base(y) - down, at(z) - dz, { yaw, m, tint });
        used.add(cellIndex(x, y, z));
        return;
      }
    });
  }

  // ── Floors ──────────────────────────────────────────────────

  /** Cover a set of patches ("x,z" → old material) with the biggest pieces that fit. */
  function tile(patches, big, half, small, put) {
    const left = new Map(patches);
    const has = (x, z, m) => left.get(`${x},${z}`) === m;
    const take = (list) => { for (const [x, z] of list) left.delete(`${x},${z}`); };
    for (const [key, m] of patches) {
      if (!left.has(key)) continue;
      const [x, z] = key.split(',').map(Number);
      if (big && has(x + 1, z, m) && has(x, z + 1, m) && has(x + 1, z + 1, m)) {
        take([[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]);
        put(big, x + 1, z + 1, 0, m);
      } else if (has(x + 1, z, m)) {
        take([[x, z], [x + 1, z]]);
        put(half, x + 1, z + 0.5, 0, m);
      } else if (has(x, z + 1, m)) {
        take([[x, z], [x, z + 1]]);
        put(half, x + 0.5, z + 1, 1, m);
      } else {
        take([[x, z]]);
        put(small, x + 0.5, z + 0.5, 0, m);
      }
    }
  }

  function floors() {
    const mats = (x, y, z) => common([[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dz]) => matOf(cell(x + dx, y, z + dz))).filter((m) => m !== OLD.GLASS && m !== OLD.GLOW), OLD.STONE);
    const lay = (y) => (key, x, z, yaw, m) => {
      const [fm, tint] = LOOK[m]?.floor ?? [CONCRETE, 0];
      b.put(key, at(x), y, at(z), { yaw, m: fm, tint });
    };
    for (let y = 0; y < HEIGHT; y++) {
      const tops = new Map();
      const unders = new Map();
      for (let z = 0; z < SIZE - 1; z++) {
        for (let x = 0; x < SIZE - 1; x++) {
          if (!patch(x, y, z)) continue;
          if (!patch(x, y + 1, z)) tops.set(`${x},${z}`, mats(x, y, z));
          else if (y && !patch(x, y - 1, z)) unders.set(`${x},${z}`, mats(x, y, z));
        }
      }
      if (!y) {
        // Ground floor: a foundation under everything, boards or tiles on top of it.
        const all = new Map();
        for (let z = 0; z < SIZE - 1; z++) for (let x = 0; x < SIZE - 1; x++) if (patch(x, 0, z)) all.set(`${x},${z}`, OLD.STONE);
        tile(all, 'foundation', 'foundation-half', 'floor-quarter', (key, x, z, yaw) => b.put(key, at(x), key === 'floor-quarter' ? GROUND : 0, at(z), { yaw, m: CONCRETE }));
        tile(new Map([...tops].filter(([, m]) => LOOK[m]?.floor[0] !== CONCRETE)), 'floor', 'floor-half', 'floor-quarter', lay(GROUND));
        // Stepping stones and paths lie on the grass.
        const path = new Map();
        const low = (x, z) => { const v = cell(x, 0, z); return isSolid(v) || shapeOf(v) === SHAPE.HALF && LOOK[matOf(v)] && matOf(v) !== OLD.WATER; };
        for (let z = 0; z < SIZE - 1; z++) {
          for (let x = 0; x < SIZE - 1; x++) {
            if (patch(x, 0, z) || !(low(x, z) && low(x + 1, z) && low(x, z + 1) && low(x + 1, z + 1))) continue;
            path.set(`${x},${z}`, common([cell(x, 0, z), cell(x + 1, 0, z), cell(x, 0, z + 1), cell(x + 1, 0, z + 1)].filter((v) => shapeOf(v) === SHAPE.HALF).map(matOf), OLD.STONE));
          }
        }
        tile(path, 'floor', 'floor-half', 'floor-quarter', lay(1));
        const pool = new Map();
        for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) if (matOf(cell(x, 0, z)) === OLD.WATER) pool.set(`${x},${z}`, OLD.WATER);
        tile(pool, 'floor', 'floor-half', 'floor-quarter', (key, x, z, yaw, m) => lay(0.7)(key, x - 0.5, z - 0.5, yaw, m));
        continue;
      }
      tile(tops, 'floor', 'floor-half', 'floor-quarter', lay(top(y)));
      tile(unders, 'floor', 'floor-half', 'floor-quarter', lay(base(y) + 1));
    }
  }

  // ── Walls, windows and doors ────────────────────────────────

  function panels() {
    for (const along of ['x', 'z']) {
      for (let line = 0; line < SIZE; line++) wallLine(along, line);
    }
    corners();
  }

  /** Round walls went round in steps, touching only at the corners. A slanted panel closes each one. */
  function corners() {
    for (let z = 0; z < SIZE - 1; z++) {
      for (let x = 0; x < SIZE - 1; x++) {
        for (const lean of [1, -1]) {
          const [x0, x1] = lean > 0 ? [x, x + 1] : [x + 1, x];
          const open = (y) => solid(x0, y, z) && solid(x1, y, z + 1) && !solid(x1, y, z) && !solid(x0, y, z + 1);
          for (let y = 1; y < HEIGHT; y++) {
            if (!open(y)) continue;
            let n = 1;
            while (y + n < HEIGHT && open(y + n)) n++;
            for (let done = 0; done < n;) {
              const rows = n - done > 2 ? 4 : 2;
              const from = Math.max(1, Math.min(y + done, y + n - rows));
              const cells = [...Array(rows).keys()].flatMap((k) => [cell(x0, from + k, z), cell(x1, from + k, z + 1)]).filter(isSolid);
              const glass = cells.filter(isGlass).length;
              const [m, tint] = LOOK[common(cells.filter((v) => !isGlass(v)).map(matOf), OLD.INK)].wall;
              // One narrow panel is a little short of the diagonal, so two overlap.
              for (const s of [-1.66, 1.66]) b.put(rows === 4 ? (glass > 3 ? 'window-half' : 'wall-half') : 'wall-quarter', (at(x) + at(x + 1)) / 2 + lean * s * 0.707, base(from), (at(z) + at(z + 1)) / 2 + s * 0.707 + (s > 0 ? STEP_BACK : 0), { yaw: lean > 0 ? -0.5 : 0.5, m, tint });
              done = from + rows - y;
            }
            y += n - 1;
          }
        }
      }
    }
  }

  /** One row of blocks seen from the side: i runs along it, y goes up. */
  function wallLine(along, line) {
    const X = (i) => (along === 'x' ? i : line);
    const Z = (i) => (along === 'x' ? line : i);
    const on = (i, y) => solid(X(i), y, Z(i));
    const mat = (i, y) => matOf(cell(X(i), y, Z(i)));
    /** Floor either side of the edge between i and i + 1. */
    const sides = (i, y) => (along === 'x' ? [patch(i, y, line - 1), patch(i, y, line)] : [patch(line - 1, y, i), patch(line, y, i)]);
    const inside = (i, y) => { const [p, q] = sides(i, y); return p && q; };
    /** Panels here stop at the middle of a block; this is where edge i, or half way along one, is. */
    const put = (key, mid, y, m, tint, back = 0) => b.put(key, along === 'x' ? at(mid) : at(line) - back, y, along === 'x' ? at(line) - back : at(mid), { yaw: along === 'x' ? 0 : 1, m, tint });
    const taken = new Set();
    const key = (i, y) => i + y * SIZE;

    // Doors first: a gap with blocks either side and something over it.
    for (let y = 0; y < HEIGHT - 4; y++) {
      for (let i = 0; i < SIZE - 2; i++) {
        if (!on(i, y) || on(i + 1, y)) continue;
        let wide = 1;
        while (i + 1 + wide < SIZE && !on(i + 1 + wide, y)) wide++;
        const end = i + 1 + wide;
        if (wide > 3 || end >= SIZE) continue;
        if (y && !isSolid(cell(X(i + 1), y - 1, Z(i + 1)))) continue;
        if (!y && sides(i, 0).some(Boolean)) continue;
        let high = 0;
        while (high < 6 && !on(i + 1, y + high)) high++;
        if (high < 3 || high > 5) continue;
        let clear = true;
        for (let k = i + 1; k < end; k++) for (let h = 0; h <= high; h++) if (on(k, y + h) !== (h === high)) clear = false;
        for (let h = 0; h < 3; h++) if (!on(i, y + h) || !on(end, y + h)) clear = false;
        for (let k = i; k < end; k++) for (let h = 0; h < 4; h++) if (taken.has(key(k, y + h))) clear = false;
        if (!clear) continue;
        const [m, tint] = LOOK[common([mat(i, y + 1), mat(i, y + 2), mat(end, y + 1), i ? mat(i - 1, y + 1) : 0, end + 1 < SIZE ? mat(end + 1, y + 1) : 0].filter((v) => v && v !== OLD.GLASS && LOOK[v]), OLD.WHITE)].wall;
        const mid = (i + end) / 2;
        put(wide === 3 ? 'opening' : 'doorway', mid, base(y), m, tint);
        if (wide < 3) put('door', mid - (along === 'x' ? 0.5 : -0.5), base(y), TIMBER, m === TIMBER ? 9 : 0);
        if (wide > 1) for (const e of [i, end - 1]) put('wall-half', e + 0.5, base(y), m, tint, STEP_BACK);
        for (let k = i; k < end; k++) for (let h = 0; h < 4; h++) taken.add(key(k, y + h));
        if (high === 5) for (let k = i; k < end; k++) taken.delete(key(k, y + 4));
      }
    }

    // Everything else: each edge between two blocks is a strip of wall, cut into storeys from its foot up.
    /** @type {Map<string, { i: number, y: number, rows: number, back: number, m: number, tint: number, glass: number[] }>} */
    const strips = new Map();
    for (let i = 0; i < SIZE - 1; i++) {
      const wall = (y) => on(i, y) && on(i + 1, y) && !inside(i, y) && !taken.has(key(i, y)) && !(y === 0 && (sides(i, 0).some(Boolean) || !(on(i, 1) && on(i + 1, 1))));
      for (let y = 0; y < HEIGHT; y++) {
        if (!wall(y) || (y && wall(y - 1))) continue;
        let n = 1;
        while (y + n < HEIGHT && wall(y + n)) n++;
        const below = y > 0 && on(i, y - 1) && on(i + 1, y - 1);
        const cut = (from, rows, back) => {
          const list = [];
          const glass = [0, 0];
          for (let k = Math.max(0, from); k < from + rows; k++) {
            for (const s of [0, 1]) {
              const old = mat(i + s, k);
              if (isGlass(cell(X(i + s), k, Z(i + s)))) glass[s]++;
              else if (on(i + s, k)) {
                list.push(old);
                // A corner post shouldn't decide what the wall beside it is made of.
                const past = i + (s ? 2 : -1);
                if (past >= 0 && past < SIZE && on(past, k) && mat(past, k) === old) list.push(old);
              }
            }
          }
          if (list.every((old) => old === OLD.WALNUT)) for (let k = Math.max(0, from); k < from + rows; k++) for (let j = 0; j < SIZE; j++) if (on(j, k) && mat(j, k) !== OLD.WALNUT && !isGlass(cell(X(j), k, Z(j)))) list.push(mat(j, k));
          const [m, tint] = LOOK[common(list, OLD.INK)].wall;
          strips.set(`${from},${rows},${back},${i}`, { i, y: from, rows, back: back ? STEP_BACK : 0, m, tint, glass });
        };
        let done = 0;
        for (; n - done >= 4; done += 4) cut(y + done, 4, 0);
        const rest = n - done;
        if (!rest) continue;
        const glazed = [...Array(rest).keys()].some((k) => isGlass(cell(X(i), y + done + k, Z(i))) || isGlass(cell(X(i + 1), y + done + k, Z(i + 1))));
        if (glazed && (n >= 4 || y + n > 4)) cut(y + n - 4, 4, 1);
        else if (rest === 2) cut(y + done, 2, 0);
        else if (rest === 3) { cut(y + done, 2, 0); cut(y + done + 1, 2, 1); }
        else if (n > 1 || below) cut(y + done - 1, 2, 1);
        else if (!sides(i, y).some(Boolean)) {
          const m = LOOK[mat(i, y)].wall[0];
          put('beam-half', i + 0.5, top(y), [TIMBER, IRON, CONCRETE].includes(m) ? m : TIMBER, 0);
        }
      }
    }

    const groups = new Map();
    for (const s of strips.values()) {
      const g = `${s.y},${s.rows},${s.back}`;
      if (!groups.has(g)) groups.set(g, new Map());
      groups.get(g).set(s.i, s);
    }
    for (const row of groups.values()) {
      const paneOf = (i) => Math.max(row.get(i - 1)?.glass[1] ?? 0, row.get(i)?.glass[0] ?? 0);
      const place = (name, list, mid, plain = false) => {
        const { y, m, tint, back } = list[0];
        put(name, mid, base(y), plain ? IRON : m, plain ? 0 : tint, back);
        for (const s of list) row.delete(s.i);
      };
      if ([...row.values()][0].rows === 4) {
        const panes = Array.from({ length: SIZE }, (_, i) => paneOf(i));
        for (let i = 1; i < SIZE - 1; i++) {
          const pair = [row.get(i - 1), row.get(i)];
          if (!panes[i] || !pair[0] || !pair[1] || panes[i - 1] || panes[i + 1]) continue;
          place(panes[i] > 2 ? 'glass-wall' : 'window', /** @type {any[]} */ (pair), i, panes[i] > 2);
        }
        for (const s of [...row.values()].sort((p, q) => p.i - q.i)) {
          if (!row.has(s.i) || !panes[s.i] && !panes[s.i + 1]) continue;
          const next = row.get(s.i + 1);
          const all = (/** @type {any} */ q) => q && q.glass[0] > 2 && q.glass[1] > 2;
          if (all(s) && all(next)) place('glass-wall', [s, next], s.i + 1, true);
          else if ((panes[s.i] && panes[s.i + 1]) || Math.max(...s.glass) > 1) place('window-half', [s], s.i + 0.5);
        }
      }
      const tall = [...row.values()][0]?.rows === 4;
      for (const s of [...row.values()].sort((p, q) => p.i - q.i)) {
        if (!row.has(s.i)) continue;
        const next = row.get(s.i + 1);
        if (next && next.m === s.m && next.tint === s.tint) place(tall ? 'wall' : 'wall-low', [s, next], s.i + 1);
        else place(tall ? 'wall-half' : 'wall-quarter', [s], s.i + 0.5);
      }
    }
  }

  // ── Posts, rails, stairs ────────────────────────────────────

  /** A post from layer y, n layers high. */
  function post(key, x, y, z, n, m, tint) {
    const from = base(y);
    const to = top(y + n - 1);
    let h = from;
    for (; to - h >= 17; h += 18) b.put(key, at(x), h, at(z), { m, tint });
    if (to - h > 1) b.put(key === 'pillar' ? 'pillar' : to - h > 10 ? 'post' : 'post-half', at(x), key === 'pillar' || to - h > 10 ? Math.max(-1, to - 18) : Math.max(0, to - 9), at(z), { m, tint });
  }

  function columns() {
    const frame = [OLD.WALNUT, OLD.OAK, OLD.STONE, OLD.INK];
    for (let z = 0; z < SIZE; z++) {
      for (let x = 0; x < SIZE; x++) {
        for (let y = 0; y < HEIGHT; y++) {
          const v = cell(x, y, z);
          if (!v || used.has(cellIndex(x, y, z))) continue;
          const pole = shapeOf(v) === SHAPE.POLE;
          if (pole && rotOf(v)) {
            b.put('beam-half', at(x), base(y) + H, at(z), { yaw: rotOf(v) === 1 ? 0 : 1, m: matOf(v) === OLD.INK ? IRON : TIMBER, tint: 0 });
            continue;
          }
          if (!pole && !isSolid(v)) continue;
          let n = 1;
          while (y + n < HEIGHT && cell(x, y + n, z) === v && !used.has(cellIndex(x, y + n, z))) n++;
          const beside = (k, any) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => (any ? isSolid(cell(x + dx, k, z + dz)) : cell(x + dx, k, z + dz) === v));
          const m = matOf(v);
          let touched = 0;
          let odd = true;
          for (let k = y; k < y + n; k++) {
            if (beside(k, true)) touched++;
            if (beside(k, false)) odd = false;
          }
          // Something may lean on a pillar near its top; it's a pillar all the same.
          const alone = !touched || (n > 4 && touched < n * 0.45);
          if (pole) post('post', x, y, z, n, m === OLD.INK ? IRON : m === OLD.STONE ? CONCRETE : TIMBER, 0);
          else if (alone && n > 1) {
            const [wm, tint] = LOOK[m].wall;
            // Chimneys used to stop in mid air under the roof.
            let foot = y;
            while (foot > 1 && !cell(x, foot - 1, z)) foot--;
            post('pillar', x, foot, z, n + y - foot, wm === IRON ? IRON : wm === PLASTER ? PLASTER : wm === TIMBER ? BRASS : CONCRETE, wm === BRICK ? 5 : wm === TIMBER ? 6 : tint);
          } else if (odd && n > 2 && frame.includes(m)) post('post', x, Math.max(1, y), z, n - (y ? 0 : 1), m === OLD.STONE ? CONCRETE : m === OLD.INK ? IRON : TIMBER, 0);
          else if (alone && y && isSolid(cell(x, y - 1, z)) && patchUnder(x, y - 1, z)) b.put('coffee-table', at(x), base(y), at(z), { m: m === OLD.STONE ? CONCRETE : TIMBER });
          y += n - 1;
        }
      }
    }
  }

  /** Whether there is floor on every side of a block, rather than the top of a thin wall. */
  function patchUnder(x, y, z) {
    return patch(x, y, z) && patch(x - 1, y, z) && patch(x, y, z - 1) && patch(x - 1, y, z - 1);
  }

  function rails() {
    const seen = new Set();
    eachCell((x, y, z, v) => {
      const i = cellIndex(x, y, z);
      if (shapeOf(v) !== SHAPE.FENCE || matOf(v) > OLD.GLOW || seen.has(i)) return;
      const turned = rotOf(v) === 1;
      const j = turned ? [x, y, z + 1] : [x + 1, y, z];
      const pair = inGrid(...j) && cell(...j) === v;
      const m = matOf(v);
      b.put(pair ? 'rail' : 'rail-half', at(x) + (pair && !turned ? W / 2 : 0), base(y), at(z) + (pair && turned ? W / 2 : 0), { yaw: turned ? 1 : 0, m: m === OLD.INK ? IRON : TIMBER, tint: m === OLD.WHITE ? 1 : 0 });
      if (pair) seen.add(cellIndex(...j));
    });
  }

  function stairs() {
    const seen = new Set();
    eachCell((x, y, z, v) => {
      if (shapeOf(v) !== SHAPE.STAIRS || matOf(v) > OLD.GLOW || seen.has(cellIndex(x, y, z))) return;
      const turn = rotOf(v);
      const [ux, , uz] = rotate(((turn + 2) % 4) * 6, 0, 0, 1);
      const next = [x + ux, y + 1, z + uz];
      const m = [OLD.STONE, OLD.BRICK, OLD.SLATE].includes(matOf(v)) ? CONCRETE : matOf(v) === OLD.INK ? IRON : TIMBER;
      if (inGrid(...next) && shapeOf(cell(...next)) === SHAPE.STAIRS && rotOf(cell(...next)) === turn) {
        seen.add(cellIndex(...next));
        b.put('stairs', at(x) - (ux * W) / 2, base(y), at(z) - (uz * W) / 2, { yaw: (turn + 2) % 4, m });
        // Room for your head.
      } else if (y && isSolid(cell(x, y - 1, z))) b.put('armchair', at(x), base(y), at(z), { yaw: turn, tint: LOOK[matOf(v)]?.wall[1] || 4 });
    });
  }

  function halves() {
    const seen = new Set();
    eachCell((x, y, z, v) => {
      const i = cellIndex(x, y, z);
      if (!y || shapeOf(v) !== SHAPE.HALF || matOf(v) > OLD.GLOW || !LOOK[matOf(v)] || used.has(i) || seen.has(i)) return;
      const under = isSolid(cell(x, y - 1, z)) || used.has(cellIndex(x, y - 1, z));
      const [wm, wt] = LOOK[matOf(v)].wall;
      if (under && patchUnder(x, y - 1, z)) {
        const like = (dx, dz) => shapeOf(cell(x + dx, y, z + dz)) === SHAPE.HALF;
        if (like(1, 0) || like(-1, 0) || like(0, 1) || like(0, -1)) {
          const [m, tint] = LOOK[matOf(v)].floor;
          b.put('floor-quarter', at(x), base(y) + 1 + (rotOf(v) ? H / 2 : 0), at(z), { m, tint });
        } else b.put('coffee-table', at(x), base(y), at(z), { m: wm === CONCRETE ? CONCRETE : TIMBER });
      } else if (under && ![[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([dx, dz]) => patch(x + dx, y - 1, z + dz))) {
        // A tooth on top of a wall.
        const turned = isSolid(cell(x, y - 1, z - 1)) || isSolid(cell(x, y - 1, z + 1));
        b.put('wall-quarter', at(x), base(y) + H / 2 - 9, at(z), { yaw: turned ? 1 : 0, m: wm, tint: wt });
      }
    });
  }

  // ── Garden ──────────────────────────────────────────────────

  /** A pole with leaves on top. Found before anything else can mistake the trunk for a post. */
  function trees() {
    const out = [];
    eachCell((x, y, z, v) => {
      if (![OLD.LEAF, OLD.BLOSSOM].includes(matOf(v)) || cell(x, y - 1, z) === 0) return;
      let foot = y - 1;
      while (foot >= 0 && (shapeOf(cell(x, foot, z)) === SHAPE.POLE || matOf(cell(x, foot, z)) === OLD.WALNUT) && cell(x, foot, z)) foot--;
      const n = y - 1 - foot;
      if (n < 2 || (foot >= 0 && !isSolid(cell(x, foot, z)))) return;
      for (let k = foot + 1; k < y; k++) used.add(cellIndex(x, k, z));
      out.push({ x, z, y: foot + 1, n });
    });
    return out;
  }

  function garden(list) {
    for (const { x, y, z, n } of list) {
      post('post', x, y, z, n, TIMBER, 0);
      const crown = top(y + n - 1);
      for (const [yaw, dy] of [[0, -4], [1, -3.4], [0.5, 0.6], [1.5, 0]]) b.put('hedge', at(x), crown + dy, at(z), { yaw });
    }
    const seen = new Set();
    /** The first floor under a cell, for things that can't hang in the air. */
    eachCell((x, y, z, v) => {
      const m = matOf(v);
      const i = cellIndex(x, y, z);
      if (seen.has(i) || y > 1 || ![OLD.LEAF, OLD.BLOSSOM, OLD.FLOWERS].includes(m)) return;
      if (y && !isSolid(cell(x, y - 1, z))) return;
      const flowers = m === OLD.FLOWERS;
      const h = base(y);
      const pair = [[1, 0, 0], [0, 1, 1]].find(([dx, dz]) => matOf(cell(x + dx, y, z + dz)) === m && !seen.has(cellIndex(x + dx, y, z + dz)));
      seen.add(i);
      if (pair) {
        const [dx, dz, yaw] = pair;
        seen.add(cellIndex(x + dx, y, z + dz));
        b.put(flowers ? 'planter' : 'hedge', at(x) + dx * 4, h, at(z) + dz * 4, { yaw });
      } else b.put(flowers ? 'plant' : 'tree', at(x), h, at(z), { m: CONCRETE });
    });
  }

  /** Somewhere to change clothes: against a plain wall indoors, with room to stand in front of it. */
  function mirror() {
    const free = (x, z) => inGrid(x, 3, z) && isSolid(cell(x, 0, z)) && [1, 2, 3].every((y) => !cell(x, y, z));
    const indoors = (x, z) => { for (let y = 4; y < HEIGHT; y++) if (cell(x, y, z)) return true; return false; };
    for (let z = 0; z < SIZE; z++) {
      for (let x = 0; x < SIZE; x++) {
        for (const [yaw, dx, dz] of [[0, 0, 1], [1, 1, 0], [2, 0, -1], [3, -1, 0]]) {
          const wall = [1, 2, 3].every((y) => isSolid(cell(x - dx, y, z - dz)) && !isGlass(cell(x - dx, y, z - dz)));
          if (!wall || !free(x, z) || !free(x + dx, z + dz) || !indoors(x, z)) continue;
          const [px, pz] = [at(x - dx) + dx * 1.8, at(z - dz) + dz * 1.8];
          if (b.pieces.some((p) => p && (PIECES[p.t].group === 'inside' || PIECES[p.t].component) && Math.hypot(p.x - px, p.z - pz) < 7)) continue;
          b.put('mirror', px, GROUND, pz, { yaw, m: BRASS });
          return;
        }
      }
    }
  }

  /** The old lanterns, as lamps, and something behind the house to run them. */
  function lights() {
    const lamps = [];
    const spots = [];
    eachCell((x, y, z, v) => {
      // A block of light in the open is a lamp too; one in a wall became a window.
      const glow = matOf(v) === OLD.GLOW && matOf(cell(x, y - 1, z)) !== OLD.GLOW
        && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => isSolid(cell(x + dx, y, z + dz)) && !isGlass(cell(x + dx, y, z + dz)));
      if (matOf(v) !== OLD.LANTERN && !glow) return;
      let foot = y - 1;
      while (foot >= 0 && !isSolid(cell(x, foot, z)) && shapeOf(cell(x, foot, z)) !== SHAPE.HALF) foot--;
      spots.push({ x, z, h: foot < 0 ? 0 : shapeOf(cell(x, foot, z)) === SHAPE.HALF ? base(foot) + (foot ? 3.3 : 1) : top(foot), out: foot < 0 });
    });
    for (const s of spots.sort((p, q) => Number(p.out) - Number(q.out)).slice(0, 24)) {
      if (s.out) b.put('bollard', at(s.x), 0, at(s.z), { m: IRON });
      else if (lamps.length < MAX_LAMPS) lamps.push(b.put('lamp', at(s.x), s.h, at(s.z), { m: BRASS }));
    }
    if (!lamps.length && b.pieces.length) {
      // Every house gets one light in the window.
      const home = b.pieces.find((p) => p && (p.t === BY_KEY.floor.id || p.t === BY_KEY.foundation.id));
      if (home) lamps.push(b.put('lamp', home.x + 2, GROUND, home.z + 2, { m: BRASS }));
    }
    if (!lamps.length) return [];
    // A light either side of the way in, and one over the middle of each big room.
    const doors = b.pieces.filter((p) => p && p.t === BY_KEY.doorway.id && p.turn === 0).sort((p, q) => q.z - p.z).slice(0, 3);
    for (const d of doors) for (const dx of [-6, 6]) b.put('sconce', d.x + dx, d.y + 1, d.z + 0.6, { m: BRASS });
    const wires = [];
    const gen = b.put('generator', 0, 0, -57, { m: IRON });
    const joined = [gen];
    const spot = (i) => /** @type {any} */ (b.pieces[i]);
    const far = (i, j) => Math.hypot(spot(i).x - spot(j).x, spot(i).y - spot(j).y, spot(i).z - spot(j).z);
    const wait = new Set(lamps);
    while (wait.size) {
      let best = [Infinity, 0, 0];
      for (const i of joined) for (const j of wait) if (far(i, j) < best[0]) best = [far(i, j), i, j];
      if (best[0] > WIRE) {
        // Up a tower, say: it gets a generator of its own.
        const [lamp] = wait;
        joined.push(b.put('generator', spot(lamp).x + 4, spot(lamp).y, spot(lamp).z, { yaw: 1, m: IRON }));
        continue;
      }
      wires.push([best[1], best[2], 3]);
      joined.push(best[2]);
      wait.delete(best[2]);
    }
    return wires;
  }
}

/** Prop up what wouldn't stand, and leave out the little that still doesn't. @param {{ pieces: Array<import('../public/shared/pieces.js').Piece | null>, wires: number[][] }} build */
function hold({ pieces, wires }) {
  const weakest = MIN_STRENGTH + 0.02;
  // Two walls in one place would only flicker.
  const seen = new Set();
  pieces.forEach((p, i) => {
    if (!p) return;
    const key = `${p.t},${p.x},${p.y},${p.z},${p.turn}`;
    if (seen.has(key) || i >= MAX_PIECES - 100) pieces[i] = null;
    seen.add(key);
  });
  let s = new Structure(pieces);
  const propped = new Set();
  const walls = () => pieces.filter((p) => p && PIECES[p.t].group === 'wall' && !PIECES[p.t].door);
  for (let round = 0; round < 12; round++) {
    const weak = [];
    pieces.forEach((p, i) => { if (p && s.strength[i] < weakest) weak.push(p); });
    if (!weak.length) break;
    // Lowest first: one post often holds everything above it.
    weak.sort((p, q) => p.y - q.y);
    let added = 0;
    // A frame inside the nearest wall carries most things, and nobody sees it.
    for (const p of round < 6 ? weak : []) {
      let near = null;
      let best = 30;
      for (const w of walls()) {
        const high = PIECES[w.t].half[1] * 2;
        const d = Math.hypot(w.x - p.x, w.z - p.z) + Math.abs(w.y + high - p.y) * 0.4;
        if (d < best && !propped.has(`${w.x},${w.z}`)) [near, best] = [w, d];
      }
      if (!near || added >= 3) continue;
      added++;
      propped.add(`${near.x},${near.z}`);
      const b = draft();
      const to = near.y + PIECES[near.t].half[1] * 2;
      const key = PIECES[near.t].key;
      // Stand it at the edge of a window or a door, not across it.
      const off = ['window', 'doorway', 'glass-wall', 'opening'].includes(key) ? 8 : ['wall-half', 'wall-quarter', 'window-half'].includes(key) ? 4 : 0;
      const [dx, , dz] = rotate(near.turn, off, 0, 0);
      for (let h = Math.max(0, to - 18); ; h -= 18) {
        b.put('post', near.x + dx, Math.max(0, h), near.z + dz, { m: near.m === CONCRETE ? CONCRETE : near.m === IRON ? IRON : TIMBER });
        if (h <= 0) break;
      }
      pieces.push(...b.pieces);
    }
    if (added) {
      s = new Structure(pieces);
      continue;
    }
    for (const p of weak) {
      const key = `${Math.round(p.x / 24)},${Math.round(p.z / 24)}`;
      if (propped.has(key) || added >= 4 || pieces.length > MAX_PIECES - 20 || p.y > 60) continue;
      propped.add(key);
      added++;
      const b = draft();
      for (let h = Math.max(0, p.y - 17.5); ; h -= 18) {
        b.put('post', p.x, Math.max(0, h), p.z, { m: IRON });
        if (h <= 0) break;
      }
      pieces.push(...b.pieces);
    }
    if (!added) break;
    s = new Structure(pieces);
  }
  pieces.forEach((p, i) => { if (p && s.strength[i] < weakest) pieces[i] = null; });
  return { pieces, wires: wires.filter(([a, c]) => pieces[a] && pieces[c]) };
}
