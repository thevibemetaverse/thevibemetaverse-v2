import { PLOTS } from '../../public/modules/constants.js';
import { CELL_COUNT, MAT as M, SHAPE as S, cellIndex, inGrid, packBlock } from '../../public/shared/plots-codec.js';

/**
 * Ready-made homes, authored in code. Every build faces +z (the street); x runs
 * left to right, y up. Slopes, stairs, arches and panels turn toward the named
 * direction: FRONT +z, RIGHT +x, BACK −z, LEFT −x.
 */
const FRONT = 0;
const RIGHT = 1;
const BACK = 2;
const LEFT = 3;
const MAX = PLOTS.SIZE - 1;

/** Small drawing kit over a block grid. Out-of-bounds writes are ignored. */
class Build {
  grid = new Uint16Array(CELL_COUNT);

  set(x, y, z, mat, shape = S.BLOCK, rot = 0) {
    if (inGrid(x, y, z)) this.grid[cellIndex(x, y, z)] = mat ? packBlock(mat, shape, rot) : 0;
    return this;
  }

  has(x, y, z) {
    return inGrid(x, y, z) && this.grid[cellIndex(x, y, z)] !== 0;
  }

  fill(x0, y0, z0, x1, y1, z1, mat, shape = S.BLOCK, rot = 0) {
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, mat, shape, rot);
    return this;
  }

  walls(x0, y0, z0, x1, y1, z1, mat) {
    this.fill(x0, y0, z0, x1, y1, z0, mat).fill(x0, y0, z1, x1, y1, z1, mat);
    return this.fill(x0, y0, z0, x0, y1, z1, mat).fill(x1, y0, z0, x1, y1, z1, mat);
  }

  /** Vertical posts at the four corners of a rectangle. */
  posts(x0, y0, z0, x1, y1, z1, mat, shape = S.BLOCK) {
    for (const x of [x0, x1]) for (const z of [z0, z1]) this.fill(x, y0, z, x, y1, z, mat, shape);
    return this;
  }

  /** Filled disc, or a one-block ring when `ring` is set. */
  disc(cx, cz, r, y, mat, ring = false) {
    const inside = (x, z) => Math.hypot(x - cx, z - cz) <= r;
    for (let z = 0; z <= MAX; z++) {
      for (let x = 0; x <= MAX; x++) {
        if (!inside(x, z)) continue;
        const edge = !inside(x - 1, z) || !inside(x + 1, z) || !inside(x, z - 1) || !inside(x, z + 1);
        if (!ring || edge) this.set(x, y, z, mat);
      }
    }
    return this;
  }

  /** Half blocks on every exposed ledge of `mat` that has more of it rising behind, so domes step up gently. */
  soften(mat, fromY) {
    const like = (x, y, z) => inGrid(x, y, z) && (this.grid[cellIndex(x, y, z)] & 31) === mat;
    const ledges = [];
    for (let y = fromY; y < PLOTS.HEIGHT; y++) {
      for (let z = 0; z <= MAX; z++) {
        for (let x = 0; x <= MAX; x++) {
          if (this.has(x, y, z) || !this.has(x, y - 1, z)) continue;
          if (like(x - 1, y, z) || like(x + 1, y, z) || like(x, y, z - 1) || like(x, y, z + 1)) ledges.push([x, y, z]);
        }
      }
    }
    for (const [x, y, z] of ledges) this.set(x, y, z, mat, S.HALF);
    return this;
  }

  /** Turn the full blocks of `mat` on layer `y` into half blocks. */
  lower(y, mat) {
    for (let i = cellIndex(0, y, 0); i < cellIndex(0, y + 1, 0); i++) {
      if (this.grid[i] === mat) this.grid[i] = packBlock(mat, S.HALF);
    }
    return this;
  }

  /** Doorway two blocks wide with a rounded head. `y1` is the top row of the opening. */
  door(x, y0, z, y1) {
    this.fill(x, y0, z, x + 1, y1, z, 0);
    return this.set(x, y1, z, M.WALNUT, S.ARCH, RIGHT).set(x + 1, y1, z, M.WALNUT, S.ARCH, LEFT);
  }

  /** Pitched roof with its ridge along x. Covers z0…z1 (even depth) from row `y` up; gable ends get `wall`. */
  gable(x0, x1, z0, z1, y, roof, wall) {
    for (let k = 0; z0 + k < z1 - k; k++) {
      this.fill(x0, y + k, z1 - k, x1, y + k, z1 - k, roof, S.SLOPE, FRONT);
      this.fill(x0, y + k, z0 + k, x1, y + k, z0 + k, roof, S.SLOPE, BACK);
      for (const x of [x0 + 1, x1 - 1]) this.fill(x, y + k, z0 + k + 1, x, y + k, z1 - k - 1, wall);
    }
    return this;
  }

  /** One storey of sloped roof all the way round a rectangle. */
  hipRing(x0, x1, z0, z1, y, mat) {
    this.fill(x0 + 1, y, z1, x1 - 1, y, z1, mat, S.SLOPE, FRONT).fill(x0 + 1, y, z0, x1 - 1, y, z0, mat, S.SLOPE, BACK);
    this.fill(x0, y, z0 + 1, x0, y, z1 - 1, mat, S.SLOPE, LEFT).fill(x1, y, z0 + 1, x1, y, z1 - 1, mat, S.SLOPE, RIGHT);
    return this.posts(x0, y, z0, x1, y, z1, mat, S.HALF);
  }

  tree(x, z, trunk, leaves) {
    this.fill(x, 0, z, x, trunk, z, M.WALNUT, S.POLE);
    this.fill(x - 1, trunk, z - 1, x + 1, trunk + 1, z + 1, leaves);
    this.set(x, trunk + 2, z, leaves).set(x, trunk, z, M.WALNUT);
    // Knock two corners off so it reads as a crown, not a crate.
    return this.set(x - 1, trunk + 1, z + 1, 0).set(x + 1, trunk, z - 1, 0);
  }
}

/** The home every new neighbour gets. Walls and roof vary by plot so a street never looks copy-pasted. */
function starter(variant = 0) {
  const wall = [M.WHITE, M.SKY, M.SAND, M.ROSE, M.BUTTER, M.SAGE][variant % 6];
  const roof = [M.RED_TILE, M.SLATE, M.WALNUT, M.SLATE][variant % 4];
  const b = new Build();
  b.fill(2, 0, 3, 9, 0, 8, M.OAK).walls(2, 0, 3, 9, 0, 8, M.STONE);
  b.walls(2, 1, 3, 9, 5, 8, wall).posts(2, 1, 3, 9, 5, 8, M.WALNUT);
  b.door(5, 1, 8, 4);
  b.set(3, 3, 8, M.GLASS).set(8, 3, 8, M.GLASS).set(3, 2, 9, M.FLOWERS).set(8, 2, 9, M.FLOWERS);
  b.fill(2, 3, 5, 2, 3, 6, M.GLASS).fill(9, 3, 5, 9, 3, 6, M.GLASS).fill(5, 3, 3, 6, 3, 3, M.GLASS);
  b.gable(1, 10, 2, 9, 5, roof, wall);
  b.set(2, 7, 5, M.GLASS).set(9, 7, 5, M.GLASS).set(2, 7, 6, M.GLASS).set(9, 7, 6, M.GLASS);
  b.fill(8, 6, 4, 8, 10, 4, M.BRICK);
  b.set(5, 5, 5, M.LANTERN);
  b.set(3, 1, 4, M.OAK, S.HALF, 1).set(3, 1, 5, M.CORAL, S.STAIRS, FRONT);
  b.fill(5, 0, 9, 6, 0, 11, M.STONE, S.HALF);
  b.fill(0, 0, 11, 3, 0, 11, M.WHITE, S.FENCE).fill(8, 0, 11, 11, 0, 11, M.WHITE, S.FENCE);
  b.set(4, 0, 11, M.LANTERN).set(7, 0, 9, M.LEAF, S.HALF).set(4, 0, 9, M.LEAF, S.HALF);
  b.set(1, 0, 10, M.FLOWERS).set(10, 0, 10, M.FLOWERS);
  return b.grid;
}

/** Jettied timber-frame house: brick below, white and oak beams above. */
function timberHouse() {
  const b = new Build();
  b.fill(1, 0, 2, 9, 0, 7, M.OAK).walls(1, 0, 2, 9, 0, 7, M.STONE);
  b.walls(1, 1, 2, 9, 4, 7, M.BRICK).posts(1, 1, 2, 9, 4, 7, M.STONE);
  b.door(4, 1, 7, 4);
  b.fill(2, 2, 7, 2, 3, 7, M.GLASS).fill(7, 2, 7, 8, 3, 7, M.GLASS).fill(1, 2, 4, 1, 3, 5, M.GLASS).fill(9, 2, 4, 9, 3, 5, M.GLASS);
  // Upper floor overhangs the street by one block.
  b.fill(1, 5, 2, 9, 5, 8, M.WALNUT);
  for (const x of [1, 3, 6, 9]) b.set(x, 4, 8, M.WALNUT, S.ARCH, FRONT);
  b.walls(1, 6, 2, 9, 8, 8, M.WHITE).posts(1, 6, 2, 9, 8, 8, M.WALNUT);
  for (const x of [3, 7]) b.fill(x, 6, 8, x, 8, 8, M.WALNUT);
  b.fill(4, 7, 8, 6, 7, 8, M.GLASS).set(2, 7, 8, M.GLASS).set(8, 7, 8, M.GLASS);
  b.fill(4, 6, 9, 6, 6, 9, M.FLOWERS);
  b.fill(1, 7, 4, 1, 7, 6, M.GLASS).fill(9, 7, 4, 9, 7, 6, M.GLASS);
  b.set(5, 8, 5, M.LANTERN).set(3, 4, 4, M.LANTERN).set(7, 4, 5, M.LANTERN);
  b.gable(0, 10, 1, 10, 8, M.RED_TILE, M.WHITE);
  // The roof's lowest row would bury the upper walls' tops; close the seam under it.
  b.fill(1, 8, 2, 9, 8, 2, M.WHITE).fill(1, 9, 5, 1, 9, 6, M.GLASS).fill(9, 9, 5, 9, 9, 6, M.GLASS);
  b.fill(8, 9, 3, 8, 14, 3, M.BRICK).set(8, 15, 3, M.STONE, S.HALF);
  // Ivy creeping up the sunny corner.
  b.fill(10, 0, 5, 10, 3, 6, M.LEAF).set(10, 4, 6, M.LEAF).set(10, 0, 7, M.LEAF).set(10, 1, 7, M.LEAF).set(10, 5, 6, M.LEAF, S.HALF);
  b.fill(4, 0, 8, 5, 0, 11, M.STONE, S.HALF);
  b.fill(0, 0, 11, 3, 0, 11, M.OAK, S.FENCE).fill(6, 0, 11, 11, 0, 11, M.OAK, S.FENCE);
  b.set(3, 0, 10, M.LANTERN).set(6, 0, 10, M.LANTERN);
  for (const [x, z] of [[1, 9], [2, 9], [7, 9], [8, 9]]) b.set(x, 0, z, M.FLOWERS);
  b.set(0, 0, 9, M.LEAF).set(0, 0, 10, M.LEAF, S.HALF).set(11, 0, 9, M.LEAF, S.HALF);
  return b.grid;
}

function lighthouse() {
  const b = new Build();
  const cx = 5.5;
  const cz = 5;
  b.disc(cx, cz, 5.4, 0, M.WATER).lower(0, M.WATER).disc(cx, cz, 4.4, 0, M.STONE);
  for (const [x, z, h] of [[1, 3, 1], [2, 8, 0], [9, 2, 1], [10, 6, 0], [9, 8, 0], [2, 1, 0]]) b.fill(x, 0, z, x, h, z, M.STONE);
  for (let y = 1; y <= 12; y++) {
    const r = y <= 6 ? 3.1 : 2.6;
    b.disc(cx, cz, r, y, Math.floor((y - 1) / 2) % 2 ? M.CORAL : M.WHITE, true);
  }
  b.disc(cx, cz, 2.2, 1, M.OAK);
  b.walls(4, 1, 8, 7, 5, 8, M.WHITE).door(5, 1, 8, 4).fill(5, 5, 8, 6, 5, 8, M.WHITE);
  b.fill(5, 7, 7, 6, 8, 7, M.GLASS).fill(5, 10, 7, 6, 10, 7, M.GLASS).fill(5, 4, 2, 6, 5, 2, M.GLASS);
  b.disc(cx, cz, 3.7, 13, M.INK);
  for (let z = 1; z <= 9; z++) {
    for (let x = 1; x <= 10; x++) {
      const d = Math.hypot(x - cx, z - cz);
      if (d <= 3.7 && d > 2.9) b.set(x, 14, z, M.WHITE, S.FENCE, Math.abs(x - cx) > Math.abs(z - cz) ? 1 : 0);
    }
  }
  b.disc(cx, cz, 1.9, 14, M.GLASS, true).disc(cx, cz, 1.9, 15, M.GLASS, true);
  b.fill(5, 14, 5, 6, 15, 5, M.GLOW);
  b.disc(cx, cz, 2.6, 16, M.RED_TILE).disc(cx, cz, 1.2, 17, M.RED_TILE);
  b.soften(M.RED_TILE, 17).set(5, 18, 5, M.INK, S.POLE).set(5, 14, 4, M.GLOW).set(6, 14, 6, M.GLOW);
  b.fill(5, 0, 9, 6, 0, 11, M.OAK, S.HALF);
  for (const x of [4, 7]) b.set(x, 0, 10, M.WALNUT, S.POLE).set(x, 0, 11, M.LANTERN);
  b.set(3, 1, 8, M.LANTERN).set(8, 1, 8, M.FLOWERS);
  b.fill(0, 0, 11, 2, 0, 11, M.WHITE, S.FENCE).fill(9, 0, 11, 11, 0, 11, M.WHITE, S.FENCE);
  return b.grid;
}

function teaHouse() {
  const b = new Build();
  b.fill(1, 0, 1, 10, 0, 7, M.OAK).posts(1, 0, 1, 10, 0, 7, M.STONE);
  b.fill(2, 1, 2, 9, 4, 2, M.WHITE).fill(2, 1, 2, 2, 4, 6, M.WHITE).fill(9, 1, 2, 9, 4, 6, M.WHITE).fill(2, 1, 6, 9, 4, 6, M.WHITE);
  // Shoji: glass panes between dark posts, solid paper below.
  for (const x of [2, 4, 7, 9]) b.fill(x, 1, 6, x, 4, 6, M.WALNUT).fill(x, 1, 2, x, 4, 2, M.WALNUT);
  for (const x of [3, 8]) b.fill(x, 2, 6, x, 3, 6, M.GLASS).fill(x, 2, 2, x, 3, 2, M.GLASS);
  for (const x of [2, 9]) b.fill(x, 2, 3, x, 3, 5, M.GLASS);
  b.fill(5, 1, 6, 6, 4, 6, 0);
  b.posts(1, 1, 1, 10, 4, 7, M.WALNUT, S.POLE);
  b.hipRing(0, 11, 0, 8, 5, M.SLATE).fill(1, 5, 1, 10, 5, 7, M.WALNUT).fill(3, 5, 3, 8, 5, 5, 0);
  b.hipRing(1, 10, 1, 7, 6, M.SLATE).fill(2, 6, 2, 9, 6, 6, M.SLATE);
  b.fill(2, 7, 5, 9, 7, 5, M.SLATE, S.SLOPE, FRONT).fill(2, 7, 3, 9, 7, 3, M.SLATE, S.SLOPE, BACK).fill(2, 7, 4, 9, 7, 4, M.SLATE);
  b.fill(1, 8, 4, 10, 8, 4, M.INK, S.HALF);
  b.set(4, 4, 4, M.LANTERN).set(7, 4, 4, M.LANTERN).fill(5, 1, 4, 6, 1, 4, M.WALNUT, S.HALF);
  // Torii over the garden path.
  for (const x of [3, 8]) b.fill(x, 0, 10, x, 6, 10, M.CORAL).set(x, 0, 10, M.INK);
  b.fill(3, 5, 10, 8, 5, 10, M.CORAL, S.POLE, 1).fill(3, 5, 10, 3, 5, 10, M.CORAL).set(8, 5, 10, M.CORAL);
  b.fill(2, 7, 10, 9, 7, 10, M.CORAL).fill(2, 8, 10, 9, 8, 10, M.INK, S.HALF);
  b.set(1, 8, 10, M.INK, S.SLOPE, RIGHT).set(10, 8, 10, M.INK, S.SLOPE, LEFT);
  b.fill(5, 0, 8, 6, 0, 11, M.STONE, S.HALF);
  b.fill(9, 0, 9, 11, 0, 11, M.STONE, S.HALF).set(10, 0, 10, M.WATER, S.HALF).set(10, 0, 9, M.WATER, S.HALF).set(9, 0, 9, M.WATER, S.HALF);
  b.tree(1, 9, 5, M.BLOSSOM).set(2, 6, 9, M.BLOSSOM).set(0, 6, 8, M.BLOSSOM);
  b.set(4, 0, 9, M.LANTERN).set(7, 0, 9, M.LANTERN).set(2, 0, 11, M.LEAF, S.HALF).set(0, 0, 11, M.LEAF);
  return b.grid;
}

function mushroomHouse() {
  const b = new Build();
  const cx = 5.5;
  const cz = 5;
  b.disc(cx, cz, 2.6, 0, M.OAK);
  for (let y = 0; y <= 6; y++) b.disc(cx, cz, y < 2 ? 3.1 : 2.6, y, M.SAND, true);
  // Cap: a squashed dome shell with pale gills under the brim.
  b.disc(cx, cz, 5.2, 6, M.WHITE).disc(cx, cz, 1.6, 6, 0);
  for (let y = 7; y <= 12; y++) b.disc(cx, cz, 5.7 * Math.sqrt(1 - ((y - 7) / 6) ** 2), y, M.CORAL);
  b.soften(M.CORAL, 8);
  for (const [x, y, z] of [[3, 8, 10], [4, 8, 10], [8, 9, 9], [0, 8, 4], [0, 8, 5], [11, 8, 6], [2, 10, 7], [7, 11, 7], [5, 12, 4], [9, 10, 2], [3, 9, 1], [4, 11, 3]]) {
    if (b.has(x, y, z)) b.set(x, y, z, M.WHITE);
  }
  b.fill(4, 0, 8, 7, 4, 8, M.SAND).door(5, 1, 8, 4).fill(5, 1, 7, 6, 4, 7, 0);
  for (const x of [3, 8]) b.fill(x, 3, 5, x, 4, 5, M.GLASS).fill(x, 3, 4, x, 4, 4, M.GLASS);
  b.set(5, 5, 5, M.LANTERN);
  // Little ones out front.
  for (const [x, z, h, cap] of [[1, 9, 1, M.CORAL], [2, 10, 0, M.PLUM], [10, 9, 2, M.CORAL], [9, 10, 0, M.BUTTER]]) {
    b.fill(x, 0, z, x, h, z, M.WHITE, S.POLE).set(x, h + 1, z, cap, S.HALF);
  }
  b.fill(5, 0, 9, 6, 0, 11, M.STONE, S.HALF).set(4, 0, 9, M.LANTERN).set(7, 0, 9, M.FLOWERS);
  b.set(1, 0, 6, M.LEAF, S.HALF).set(10, 0, 3, M.LEAF, S.HALF).set(0, 0, 11, M.FLOWERS).set(11, 0, 11, M.FLOWERS);
  b.set(3, 0, 11, M.LEAF, S.HALF).set(8, 0, 11, M.LEAF, S.HALF);
  return b.grid;
}

function castleTower(b, x, z, top) {
  b.walls(x, 0, z, x + 2, top, z + 2, M.STONE);
  b.fill(x, top + 1, z, x + 2, top + 1, z + 2, M.SAND);
  b.hipRing(x, x + 2, z, z + 2, top + 2, M.SLATE).set(x + 1, top + 2, z + 1, M.SLATE).set(x + 1, top + 3, z + 1, M.SLATE);
  b.set(x + 1, top + 4, z + 1, M.INK, S.POLE).set(x + 1, top - 2, z + 2, M.GLOW).set(x + 1, top - 2, z, M.GLOW);
}

function castle() {
  const b = new Build();
  b.walls(1, 0, 1, 10, 4, 8, M.STONE);
  for (let i = 2; i <= 9; i += 2) b.set(i, 5, 8, M.STONE, S.HALF).set(i, 5, 1, M.STONE, S.HALF);
  for (let z = 2; z <= 7; z += 2) b.set(1, 5, z, M.STONE, S.HALF).set(10, 5, z, M.STONE, S.HALF);
  // Keep
  b.walls(4, 0, 3, 7, 9, 6, M.SAND).fill(4, 9, 3, 7, 9, 6, M.STONE).door(5, 0, 6, 4);
  for (const [x, z] of [[4, 3], [6, 3], [5, 6], [7, 6], [4, 5], [7, 4]]) b.set(x, 10, z, M.STONE);
  b.fill(5, 7, 6, 6, 7, 6, M.GLASS).set(4, 7, 4, M.GLASS).set(7, 7, 4, M.GLASS).set(5, 6, 4, M.LANTERN);
  b.fill(5, 10, 4, 5, 13, 4, M.INK, S.POLE).fill(6, 12, 4, 7, 13, 4, M.CORAL, S.PANEL, FRONT);
  castleTower(b, 0, 0, 6);
  castleTower(b, 9, 0, 6);
  castleTower(b, 0, 7, 7);
  castleTower(b, 9, 7, 7);
  // Gatehouse
  b.fill(4, 0, 8, 7, 6, 8, M.STONE).fill(4, 0, 9, 4, 6, 9, M.STONE).fill(7, 0, 9, 7, 6, 9, M.STONE).fill(5, 5, 9, 6, 6, 9, M.STONE);
  b.fill(5, 0, 8, 6, 4, 8, 0).door(5, 0, 9, 4);
  b.set(4, 7, 9, M.STONE).set(6, 7, 9, M.STONE, S.HALF).set(5, 7, 9, M.STONE, S.HALF).set(7, 7, 9, M.STONE);
  b.fill(4, 3, 10, 4, 5, 10, M.CORAL, S.PANEL, FRONT).fill(7, 3, 10, 7, 5, 10, M.CORAL, S.PANEL, FRONT);
  b.fill(5, 0, 10, 6, 0, 11, M.OAK, S.HALF);
  b.set(4, 0, 11, M.LANTERN).set(7, 0, 11, M.LANTERN);
  for (const x of [1, 2, 9, 10]) b.set(x, 0, 11, M.LEAF, S.HALF);
  b.set(3, 0, 11, M.FLOWERS).set(8, 0, 11, M.FLOWERS);
  return b.grid;
}

/** Builds a plot owner can swap in. Keys are wire ids. */
export const BUILDS = Object.freeze({
  starter,
  cottage: timberHouse,
  lighthouse,
  teahouse: teaHouse,
  mushroom: mushroomHouse,
  castle,
});

/** Unowned show homes seeded into a fresh world: plot index → build id. */
export const SHOW_HOMES = Object.freeze({ 0: 'lighthouse', 5: 'cottage', 7: 'castle', 11: 'teahouse', 15: 'mushroom' });
