// @ts-check
/**
 * Homes written in code, from the same pieces everyone has. `showHomes.big` is what the kit can do;
 * `mika` and `oz` are the modest places next door.
 */
import { MAT, draft } from '../shared/pieces.js';

const { TIMBER, PLASTER, CONCRETE, BRICK, STEEL, TILE, GLASS, BRASS, IRON } = MAT;
const G = 2; // ground floor
const S = 18;

/** @typedef {ReturnType<typeof draft>} Draft */

/** A few ways of laying many pieces at once. @param {Draft} b */
function builder(b) {
  /** Walls along a z line (yaw 0 faces the street, 2 away). @param {number} i0 @param {number} i1 modules @param {number} y @param {number} z @param {number} yaw @param {(i: number) => string | null | [string, number]} pick @param {number} m @param {number} [tint] */
  const alongX = (i0, i1, y, z, yaw, pick, m, tint = 0) => {
    for (let i = i0; i <= i1; i++) one(pick(i), i * 16, y, z, yaw, m, tint);
  };
  /** Walls along an x line (yaw 1 faces +x, 3 faces -x). @param {number} j0 @param {number} j1 @param {number} y @param {number} x @param {number} yaw @param {(j: number) => string | null | [string, number]} pick @param {number} m @param {number} [tint] */
  const alongZ = (j0, j1, y, x, yaw, pick, m, tint = 0) => {
    for (let j = j0; j <= j1; j++) one(pick(j), x, y, j * 16, yaw, m, tint);
  };
  /** @param {string | null | [string, number]} what @param {number} x @param {number} y @param {number} z @param {number} yaw @param {number} m @param {number} tint */
  const one = (what, x, y, z, yaw, m, tint) => {
    if (!what) return;
    const [key, mat] = Array.isArray(what) ? what : [what, m];
    b.put(key, x, y, z, { yaw, m: mat, tint: Array.isArray(what) ? 0 : tint });
  };
  /** @param {string} key @param {number} i0 @param {number} j0 @param {number} i1 @param {number} j1 @param {number} y @param {number} m @param {number} [tint] @param {(i: number, j: number) => boolean} [skip] */
  const area = (key, i0, j0, i1, j1, y, m, tint = 0, skip = () => false) => {
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!skip(i, j)) b.put(key, i * 16, y, j * 16, { m, tint });
  };
  /** Door in a doorway at the same spot. */
  const door = (/** @type {string} */ key, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ yaw, /** @type {number} */ m, tint = 0) => {
    const c = [[1, 0], [0, 1], [-1, 0], [0, -1]][((yaw % 4) + 4) % 4];
    b.put(key, x - 4 * c[0], y, z + 4 * c[1], { yaw, m, tint });
  };
  return { alongX, alongZ, area, door };
}

/** The big one: brick stair tower, a timber house under dark tile, a concrete wing with a garden on its roof. */
function big() {
  const b = draft();
  const { put, wire } = b;
  const { alongX, alongZ, area, door } = builder(b);
  const UP = G + S;
  const EAVES = UP + S;

  // ── Ground ──
  area('foundation', -2, -2, 1, 0, 0, CONCRETE);
  area('foundation', 2, -2, 3, 1, 0, CONCRETE, 0, (i, j) => i === 3 && j === 1);
  put('foundation-round', 48, 0, 16, { m: CONCRETE });
  put('foundation', -48, 0, 0, { m: BRICK });
  area('foundation', -2, 1, 1, 1, 0, CONCRETE);
  area('floor', -2, -2, 1, 0, G, TIMBER);
  area('floor', 2, -2, 3, 1, G, TILE, 0, (i, j) => i === 3 && j === 1);
  put('floor-round', 48, G, 16, { m: TILE });
  put('floor', -48, G, 0, { m: TILE });
  area('deck', -2, 1, 1, 1, G, TIMBER);

  // ── Ground floor walls ──
  // Front: glass either side of the door, under the porch.
  alongX(-2, 1, G, 8, 0, (i) => (i === -1 ? ['doorway', TIMBER] : ['glass-wall', IRON]), IRON);
  door('door', -16, G, 8, 0, TIMBER, 9);
  alongX(-2, 1, G, -40, 2, (i) => (i === 0 ? 'window' : i === -2 ? 'clerestory' : i === 1 ? 'doorway' : 'wall'), TIMBER);
  door('door-glass', 16, G, -40, 2, IRON);
  alongZ(-2, -1, G, -40, 3, (j) => (j === -2 ? 'window' : 'wall'), TIMBER);
  put('archway', -40, G, 0, { yaw: 3, m: BRICK });
  // Between house and wing: one wide opening, one wall.
  alongZ(-2, 0, G, 24, 1, (j) => (j === 0 ? 'opening' : j === -2 ? 'doorway' : 'wall'), PLASTER, 1);
  door('door', 24, G, -32, 1, TIMBER);

  // ── Wing ──
  alongX(2, 3, G, -40, 2, (i) => (i === 2 ? 'clerestory' : 'window'), CONCRETE);
  alongZ(-2, 0, G, 56, 1, (j) => (j === 0 ? ['glass-wall', IRON] : j === -1 ? null : 'porthole'), CONCRETE);
  put('wall', 56, G, -16, { yaw: 1, m: CONCRETE });
  put('glass-curved', 48, G, 16, { m: IRON });
  put('glass-wall', 32, G, 24, { m: IRON });
  put('glass-wall', 24, G, 16, { yaw: 3, m: IRON });
  // A wall across it: machines behind, living room in front.
  alongX(2, 3, G, -8, 0, (i) => (i === 2 ? 'doorway' : 'wall'), PLASTER, 12);
  door('door-glass', 32, G, -8, 0, BRASS);

  // ── Upstairs ──
  area('floor', -2, -2, 1, 0, UP, TIMBER, 0, (i, j) => i === 0 && j === 0);
  put('floor-half', 0, UP, -4, { m: TIMBER });
  area('floor', 2, -2, 3, 1, UP, CONCRETE, 0, (i, j) => j === 0 || j === -1 || (i === 3 && j === 1));
  put('floor-round', 48, UP, 16, { m: CONCRETE });
  alongX(-2, 1, UP, 8, 0, (i) => (i === -1 ? 'doorway' : i === 0 ? ['glass-wall', IRON] : 'window'), TIMBER);
  door('door-glass', -16, UP, 8, 0, IRON);
  alongX(-2, 1, UP, -40, 2, (i) => (i === -1 || i === 1 ? 'window' : i === 0 ? 'wall' : 'clerestory'), TIMBER);
  alongZ(-2, -1, UP, -40, 3, (j) => (j === -2 ? 'window' : 'wall'), TIMBER);
  put('archway', -40, UP, 0, { yaw: 3, m: BRICK });
  alongZ(-2, 0, UP, 24, 1, (j) => (j === -1 ? 'doorway' : j === 0 ? 'window' : 'wall'), TIMBER);
  door('door-glass', 24, UP, -16, 1, IRON);
  put('wall', -8, UP, -32, { yaw: 1, m: PLASTER, tint: 1 });
  put('doorway', -8, UP, -16, { yaw: 1, m: PLASTER, tint: 1 });
  door('door', -8, UP, -16, 1, TIMBER);
  alongX(-2, -1, UP, -8, 0, (i) => (i === -2 ? 'wall' : 'opening'), PLASTER, 1);
  // A hole in the floor over the entrance, with a rail round it.
  put('rail', 0, UP, 0, { m: BRASS });
  put('rail-half', -8, UP, 4, { yaw: 1, m: BRASS });
  put('rail-half', 8, UP, 4, { yaw: 1, m: BRASS });

  // ── Roof: tile on timber, both slopes and their gables ──
  for (let i = -2; i <= 1; i++) {
    const x = i * 16;
    put(i === -1 ? 'skylight' : 'roof', x, EAVES, 8, { yaw: 2, m: TILE });
    put('roof-half', x, EAVES + 9, -8, { yaw: 2, m: TILE });
    put(i === 0 ? 'skylight' : 'roof', x, EAVES, -40, { m: TILE });
    put('roof-half', x, EAVES + 9, -24, { m: TILE });
    put('ridge', x, EAVES + 13.5, -16, { m: TILE });
  }
  for (const [x, out] of [[-40, 3], [24, 1]]) {
    put('gable', x, EAVES, 0, { yaw: 1, m: TIMBER });
    put('gable', x, EAVES, -32, { yaw: 3, m: TIMBER });
    for (const [z, yaw] of [[-12, 1], [-20, 3]]) {
      put('wall-quarter', x, EAVES, z, { yaw: out, m: TIMBER });
      put('gable-half', x, EAVES + 9, z, { yaw, m: TIMBER });
    }
  }
  for (const x of [-16, 0]) {
    for (const z of [0, -16, -32]) put('beam', x - 8, EAVES, z, { yaw: 1, m: TIMBER });
    put('post', x - 8, EAVES - 4.6, -16, { m: TIMBER });
  }

  // ── Tower: three storeys of brick round a spiral stair, a lantern on top ──
  for (let s = 0; s < 3; s++) {
    const y = G + s * S;
    put(s === 2 ? 'window' : 'window-half', -48 + (s === 2 ? 0 : 4), y, 8, { m: BRICK });
    if (s < 2) put('window-half', -52, y, 8, { m: BRICK });
    put(s === 2 ? 'window' : s ? 'porthole' : 'wall', -48, y, -8, { yaw: 2, m: BRICK });
    put(s === 2 ? 'window' : 'wall', -56, y, 0, { yaw: 3, m: BRICK });
    if (s === 2) put('window', -40, y, 0, { yaw: 1, m: BRICK });
  }
  const LANTERN = G + 3 * S;
  put('floor', -48, LANTERN, 0, { m: TIMBER });
  for (const [x, z, yaw] of [[-48, 8, 0], [-48, -8, 2], [-56, 0, 3], [-40, 0, 1]]) put('glass-wall', x, LANTERN, z, { yaw, m: IRON });
  const lantern = put('telescope', -46, LANTERN, 1, { yaw: 0.5, m: BRASS });
  put('spiral', -48, G, 0, { yaw: 3, m: IRON });
  const cap = LANTERN + S;
  for (const [x, z, yaw] of [[-44, 4, 3], [-52, 4, 2], [-52, -4, 1], [-44, -4, 0]]) put('hip-half', x, cap, z, { yaw, m: TILE });
  for (const [x, z] of [[-56, 8], [-40, 8], [-56, -8], [-40, -8]]) for (let s = 0; s < 4; s++) if (s > 1 || x + z !== -48) put('post', x, G + s * S, z, { m: IRON });

  // ── Porch and balcony ──
  for (const x of [-40, -24, -8, 8, 24]) {
    put('post', x, G, 24, { m: TIMBER });
    put('beam', x, UP, 16, { yaw: 1, m: TIMBER });
  }
  for (let i = -2; i <= 1; i++) {
    put('beam', i * 16, UP, 24, { m: TIMBER });
    put('deck', i * 16, UP, 16, { m: TIMBER });
    put('rail-glass', i * 16, UP, 23.6, { m: BRASS });
  }
  put('rail-glass', -40, UP, 16, { yaw: 1, m: BRASS });
  put('steps', -16, 0, 24, { m: CONCRETE });
  put('steps', 0, 0, 24, { m: CONCRETE });
  for (const x of [-32, 16]) put('planter', x, 0, 26.4, { m: CONCRETE });

  // ── Garden on the wing's roof ──
  area('deck', 2, -1, 3, 0, UP, TIMBER);
  put('pergola', 48, UP + S, 0, { m: TIMBER });
  put('pergola', 32, UP + S, 0, { m: TIMBER });
  for (const [x, z] of [[24, 8], [40, 8], [56, 8], [56, -8], [40, -8], [24, -8]]) put('post', x, UP, z, { m: TIMBER });
  alongX(2, 3, UP, -40, 2, () => 'parapet', CONCRETE);
  alongZ(-2, 0, UP, 56, 1, () => 'parapet', CONCRETE);
  put('rail-glass', 32, UP, 23.6, { m: BRASS });
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) / 6) * (Math.PI / 2);
    put('rail-half', 40 + Math.cos(a) * 15.2, UP, 8 + Math.sin(a) * 15.2, { yaw: 1 - (k + 0.5) / 6, m: BRASS });
  }
  put('planter', 32, UP, -37, { m: BRASS });
  put('planter', 48, UP, -37, { m: BRASS });
  put('hedge', 53.6, UP, -28, { yaw: 1 });
  put('lounger', 30, UP + 0.12, 14, { yaw: 0.5, m: TIMBER });
  put('lounger', 37, UP + 0.12, 15, { yaw: 0.5, m: TIMBER });
  put('table', 44, UP + 0.12, 0, { m: TIMBER });
  for (const x of [41, 47]) for (const z of [-4, 4]) put('chair', x, UP + 0.12, z, { yaw: z < 0 ? 0 : 2, m: TIMBER });
  put('tree', 51, UP + 0.12, -14, { m: BRASS });
  put('tree', 28.5, UP + 0.12, -22, { m: CONCRETE });

  // ── Garden ──
  for (let i = 0; i < 4; i++) {
    put('floor-half', -8, 1, 34 + i * 8.6, { m: CONCRETE });
    if (i % 2) for (const x of [-18, 2]) put('bollard', x, 0, 34 + i * 8.6, { m: IRON });
  }
  for (let i = -3; i <= 3; i++) {
    if (i === 0 || i === -1) continue;
    put('hedge', i * 16, 0, 60);
  }
  for (const x of [-21.5, 5.5]) put('post-half', x, 0, 60, { m: CONCRETE });
  for (let j = -3; j <= 2; j++) {
    for (const [x, yaw] of [[64, 1], [-64, 3]]) {
      put('wall-low', x, 0, j * 16, { yaw, m: BRICK });
      put('post-half', x, 0, j * 16 + 8, { m: CONCRETE });
    }
  }
  for (let i = -3; i <= 3; i++) if (i !== 1 && i !== 2) put('wall-low', i * 16, 0, -64, { yaw: 2, m: BRICK });

  // ── A terrace by the street, under a frame of beams ──
  for (const [i, j] of [[-3, 2], [-3, 3], [-2, 3]]) {
    put('deck', i * 16, G, j * 16, { m: TIMBER });
    put('pergola', i * 16, G + S, j * 16, { m: TIMBER });
  }
  for (const [x, z] of [[-56, 24], [-40, 24.8], [-56, 40], [-40, 40], [-56, 56], [-40, 56], [-24, 56], [-24, 40]]) put('post', x, G, z, { m: TIMBER });
  put('sofa', -51.5, G, 44, { yaw: 1, tint: 7 });
  put('coffee-table', -45, G, 44, { yaw: 1, m: TIMBER });
  put('armchair', -38, G, 44, { yaw: 3, tint: 4 });
  put('bench', -32, G, 50.5, { yaw: 2, m: TIMBER });
  for (const z of [30, 46]) put('pendant', -48, G + S - 1.2, z, { m: BRASS });
  put('pendant', -32, G + S - 1.2, 46, { m: BRASS });
  put('planter', -48, G, 26.5, { m: BRICK });

  // ── Glasshouse at the back ──
  for (const x of [16, 32]) {
    put('foundation', x, 0, -56, { m: BRICK });
    put('floor', x, G, -56, { m: TILE });
    put('glass-wall', x, G, -64, { yaw: 2, m: IRON });
    put(x === 16 ? 'glass-wall' : 'doorway', x, G, -48, { m: IRON });
    put('roof-half', x, G + S, -48, { yaw: 2, m: GLASS });
    put('roof-half', x, G + S, -64, { m: GLASS });
    put('ridge', x, G + S + 4.5, -56, { m: IRON });
  }
  door('door-glass', 32, G, -48, 0, IRON);
  for (const [x, yaw] of [[8, 3], [40, 1]]) {
    put('glass-wall', x, G, -56, { yaw, m: IRON });
    put('gable-half', x, G + S, -52, { yaw: 1, m: IRON });
    put('gable-half', x, G + S, -60, { yaw: 3, m: IRON });
  }
  const warm = [13, 21.5].map((x) => put('garden-bed', x, G, -60.5, { m: TIMBER }));
  warm.push(put('garden-bed', 13, G, -51.5, { m: TIMBER }), put('garden-bed', 35, G, -60.5, { m: TIMBER }));
  const grow = put('lamp', 26, G, -60, { m: IRON });

  // ── Edges: boards up the gables, braces under the porch ──
  for (const x of [-40, 24]) {
    put('verge', x, EAVES, 8, { yaw: 2, m: IRON });
    put('verge', x, EAVES, -40, { m: IRON });
  }
  area('deck', -3, -3, -1, -3, G, TIMBER, 0, (i) => i === -3);
  for (const x of [-32, -16]) put('bench', x, G, -52, { m: TIMBER });
  put('tree', -44, 0, -30, { m: CONCRETE });
  put('planter', -54, 0, 14, { m: BRICK });
  put('tree', -34, 0, 36, { m: CONCRETE });
  put('tree', 20, 0, 36, { m: CONCRETE });
  put('foundation', 48, 0, 40, { m: CONCRETE });
  put('bench', 48, G, 45.5, { m: CONCRETE });
  const core = put('core', 48, G, 38, { m: BRASS });

  // ── Ground floor rooms ──
  put('rug', -30, G, -2, { m: 10, tint: 11 });
  put('sofa', -30, G, -7, { tint: 9 });
  put('armchair', -20.5, G, -1, { yaw: 3, tint: 4 });
  put('coffee-table', -30, G, 0, { m: TIMBER });
  put('shelves', -34, G, -38.2, { m: TIMBER });
  put('shelves', -25.6, G, -38.2, { m: TIMBER });
  put('table', -30, G, -24, { m: TIMBER });
  for (const x of [-33, -27]) for (const z of [-28, -20]) put('chair', x, G, z, { yaw: z < -24 ? 0 : 2, m: TIMBER });
  for (const x of [-4, 4]) put(x < 0 ? 'counter' : 'sink', x, G, -37.3, { m: PLASTER, tint: 9 });
  put('counter', -12, G, -37.3, { m: PLASTER, tint: 9 });
  const fridge = put('fridge', -18, G, -37.4, { m: PLASTER, tint: 9 });
  const kettle = put('kettle', -12, G + 5, -37.4, { m: BRASS });
  put('counter', -8, G, -24, { yaw: 2, m: TIMBER });
  put('counter', 0, G, -24, { yaw: 2, m: TIMBER });
  for (const x of [-10, -4, 2]) put('stool', x, G, -20, { m: BRASS });
  put('cabinet', 14, G, -14, { yaw: 3, m: TIMBER });
  put('plant', 21, G, 5, { m: BRASS });
  put('plant', -37, G, -14, { m: CONCRETE });
  put('picture', 23.3, G, -16, { yaw: 3, m: BRASS });

  // ── Wing: listening room in front, machines behind ──
  put('sofa', 34, G, 15, { yaw: 2, tint: 5 });
  put('rug', 38, G, 8, { m: 10, tint: 3 });
  const synth = put('synth', 47, G, 2, { yaw: 3.5, m: TIMBER });
  const left = put('speaker', 40, G, -5.5, { m: TIMBER });
  const right = put('speaker', 53, G, -5.5, { yaw: 3.7, m: TIMBER });
  const arcade = put('arcade', 27, G, 2, { yaw: 1, m: IRON, tint: 11 });
  const tank = put('aquarium', 50, G, 12, { yaw: 2.7, m: TIMBER });
  put('tree', 53, G, 7, { m: BRASS });
  const gen = put('generator', 50, G, -30, { yaw: 3, m: IRON, tint: 18 });
  const rack = [0, 1, 2].map((i) => put('server', 36 + i * 4.2, G, -36.8, { m: IRON }));
  const fan = put('fan', 44, G, -14, { yaw: 2, m: BRASS });
  const engine = put('heat-engine', 42, G, -28, { yaw: 1, m: BRASS });
  const water = put('tank', 52, G, -21, { m: STEEL });
  const store = put('battery', 28, G, -36.5, { m: IRON });
  const screen = put('screen', 40, G, -8.7, { yaw: 2, m: IRON });
  const bench = put('workbench', 29, G, -18, { yaw: 1, m: TIMBER });
  const duct = put('duct', 48, UP - 1, -22, { m: STEEL });

  // ── Upstairs rooms ──
  put('bed', -30, UP, -33, { m: TIMBER });
  put('cabinet', -36, UP, -20, { yaw: 1, m: TIMBER });
  put('rug', -26, UP, -24, { yaw: 1, m: 10, tint: 7 });
  put('plant', -14, UP, -36, { m: BRASS });
  put('picture', -8.7, UP, -30, { yaw: 3, m: BRASS });
  put('bath', 18, UP, -30, { m: PLASTER, tint: 1 });
  put('sink', 4, UP, -37.3, { m: TIMBER });
  put('tree', -2, UP, -36, { m: BRASS });
  put('desk', -32, UP, 4.5, { yaw: 2, m: TIMBER });
  put('chair', -32, UP, 0, { m: TIMBER });
  put('shelves', -37.8, UP, -5, { yaw: 1, m: TIMBER });
  const heat = put('radiator', 18, UP, -14, { yaw: 3, m: PLASTER });
  put('armchair', 14, UP, -2, { yaw: 1.5, tint: 4 });
  put('plant', 21, UP, 5, { m: CONCRETE });
  const scope = put('telescope', -34, UP + 0.1, 18, { yaw: 0.6, m: BRASS });

  // ── Light ──
  const ceiling = UP - 1.35;
  for (const [x, z] of [[-30, -24], [-30, -2], [-8, -24], [0, -24]]) put('pendant', x, ceiling, z, { m: BRASS });
  put('pendant', 16, ceiling, -24, { m: PLASTER, tint: 9 });
  put('panel-light', 40, UP - 1, -30, { m: PLASTER });
  put('panel-light', 34, UP - 1, 4, { m: BRASS });
  put('pendant', 46, UP - 1, 14, { m: BRASS });
  for (const [x, z] of [[-24, 8.6], [-8, 8.6], [-40, 0], [24, -16]]) {
    if (z === 8.6) put('sconce', x, G + 1, z, { m: BRASS });
  }
  for (const x of [-32, 16]) put('sconce', x, UP, 7.4, { yaw: 2, m: BRASS });
  put('sconce', -48, G + 5, -7.4, { m: BRASS });
  put('sconce', -48, UP + 5, -7.4, { m: BRASS });
  put('sconce', -55.4, EAVES, 0, { yaw: 1, m: BRASS });
  put('sconce', -24, UP, -39.4, { m: BRASS });
  put('sconce', 8, UP, -39.4, { m: BRASS });
  put('neon', 40, G + 15, -8.7, { yaw: 2, m: IRON, tint: 18 });
  const lamps = [put('lamp', -38, G, -7, { m: BRASS }), put('lamp', -13, UP, 5, { m: BRASS }), put('lamp', 28, G, 20, { m: BRASS })];
  put('bollard', 28, UP + 0.12, 5, { m: BRASS });
  put('bollard', 53, UP + 0.12, 5, { m: BRASS });

  // ── Machines on the roof garden, wired down ──
  const sun = [0, 1].map((i) => put('solar', 34 + i * 9, UP, -32, { m: IRON }));
  const mast = put('antenna', 52, UP, -34, { m: IRON });
  const beds = [put('garden-bed', 32, UP + 0.12, -20, { m: TIMBER }), put('garden-bed', 42, UP + 0.12, -20, { m: TIMBER })];
  const mill = put('turbine', -6, 0, -58, { m: IRON });
  const spare = put('generator', 46, 0, -56, { yaw: 1, m: IRON, tint: 18 });
  const hush = put('fan', 51, 0, -56, { yaw: 1, m: IRON });
  const well = put('tank', 46, 0, -49.5, { m: STEEL });
  const bank = [-57, -49, -41].map((x) => put('generator', x, 0, -57, { m: IRON, tint: 18 }));
  const sail = put('turbine', 27, UP, -37, { m: IRON });
  const porch = put('lamp', 12, G, 20.5, { m: BRASS });
  const path = put('lamp', -54, G, 37.5, { m: BRASS });

  for (const [a, c, slack] of [
    [gen, rack[2], 3], [rack[0], rack[1], 1], [rack[1], rack[2], 1], [rack[0], store, 2], [gen, engine, 2], [gen, fan, 3], [water, engine, 2],
    [screen, bench, 2], [bench, store, 3], [duct, fan, 2], [sun[0], sun[1], 1.5], [sun[1], mast, 2], [mast, rack[2], 3], [sun[0], beds[0], 2], [beds[0], beds[1], 1.5],
    [screen, left, 3], [left, synth, 2], [synth, right, 2], [left, arcade, 3], [right, tank, 3], [arcade, lamps[2], 2],
    [store, fridge, 5], [fridge, kettle, 1.5], [kettle, lamps[0], 4], [heat, scope, 4], [beds[0], heat, 3], [heat, lamps[1], 3], [fridge, mill, 5],
    [spare, hush, 1.5], [spare, well, 1.5], [spare, warm[3], 2], [warm[3], warm[1], 1.5], [warm[1], warm[0], 1], [warm[0], warm[2], 1.5], [spare, gen, 4], [mill, warm[0], 4],
    [lamps[2], core, 4], [lamps[2], porch, 3], [scope, lantern, 3], [bank[0], bank[1], 1], [bank[1], bank[2], 1], [bank[2], mill, 4], [grow, warm[3], 1], [sail, sun[0], 1], [lamps[0], path, 5],
  ]) wire(a, c, slack);
  return b;
}

/**
 * Three rooms' worth of house: a porch, a door, a lamp in the window.
 * @param {{ wall: number, tint?: number, trim: number, roof: number, base: number }} o
 */
function small({ wall, tint = 0, trim, roof, base }) {
  const b = draft();
  const { put, wire } = b;
  const { alongX, alongZ, area, door } = builder(b);
  area('foundation', -1, -1, 1, 0, 0, base);
  area('floor', -1, -1, 1, 0, G, TIMBER);
  alongX(-1, 1, G, 8, 0, (i) => (i === 0 ? 'doorway' : 'window'), wall, tint);
  door('door', 0, G, 8, 0, TIMBER, trim);
  alongX(-1, 1, G, -24, 2, (i) => (i === 1 ? 'window' : i === 0 ? 'clerestory' : 'wall'), wall, tint);
  alongZ(-1, 0, G, 24, 1, (j) => (j ? 'wall' : 'window'), wall, tint);
  alongZ(-1, 0, G, -24, 3, (j) => (j ? 'window' : 'wall'), wall, tint);
  put('doorway', 8, G, -16, { yaw: 1, m: PLASTER, tint: 1 });
  put('wall', 8, G, 0, { yaw: 1, m: PLASTER, tint: 1 });
  const top = G + S;
  for (let i = -1; i <= 1; i++) {
    put('roof', i * 16, top, 8, { yaw: 2, m: roof });
    put(i ? 'roof' : 'skylight', i * 16, top, -24, { m: roof });
    put('ridge', i * 16, top + 9, -8, { m: roof });
  }
  for (const [x, yaw] of [[24, 1], [-24, 1]]) {
    put('gable', x, top, 0, { yaw, m: wall, tint });
    put('gable', x, top, -16, { yaw: 3, m: wall, tint });
  }
  for (const x of [-8, 8]) put('beam', x, top, -16, { yaw: 1, m: TIMBER }), put('beam', x, top, 0, { yaw: 1, m: TIMBER });
  // Porch.
  area('deck', -1, 1, 1, 1, G, TIMBER);
  area('foundation-half', -1, 1, 1, 1, 0, base);
  for (const x of [-23, -8, 8, 23]) put('post', x, G, 23, { m: TIMBER });
  for (let i = -1; i <= 1; i++) {
    put('beam', i * 16, top, 23, { m: TIMBER });
    put('canopy', i * 16, top - 0.4, 8, { m: roof === STEEL ? IRON : TIMBER });
    put('canopy', i * 16, top - 0.4, 16.5, { m: roof === STEEL ? IRON : TIMBER });
  }
  for (const x of [-16, 16]) put('rail', x, G, 23.4, { m: TIMBER });
  put('steps', 0, 0, 24, { m: base });
  put('bench', -16, G, 11, { m: TIMBER });
  put('plant', 12, G, 11, { m: CONCRETE });
  put('planter', 16, 0, 26.4, { m: base });
  // Inside.
  put('rug', -10, G, -4, { m: 10, tint: trim });
  put('sofa', -10, G, -10, { tint: trim });
  put('coffee-table', -10, G, -3, { m: TIMBER });
  put('shelves', -19, G, -22.2, { m: TIMBER });
  put('counter', 0, G, -21.3, { m: TIMBER });
  put('table', 0, G, -15, { yaw: 0, m: TIMBER });
  put('bed', 17, G, -16.4, { m: TIMBER });
  put('plant', -21, G, 5, { m: BRASS });
  const gen = put('generator', 30, 0, -14, { yaw: 1, m: IRON });
  const lamp = put('lamp', -20, G, -12, { m: BRASS });
  const screen = put('screen', 7.3, G, 0, { yaw: 3, m: IRON });
  put('pendant', -8, top - 1.6, -8, { m: BRASS });
  put('sconce', 12, G, -23.4, { m: BRASS });
  put('sconce', -8, G + 1, 8.6, { m: IRON });
  put('sconce', 8, G + 1, 8.6, { m: IRON });
  wire(gen, screen, 4);
  wire(screen, lamp, 4);
  return b;
}

/** @type {Record<'big' | 'mika' | 'oz', () => Draft>} Made when asked for; the big one is over 500 pieces of thought. */
const recipes = {
  big,
  mika: () => small({ wall: TIMBER, trim: 9, roof: TILE, base: BRICK }),
  oz: () => small({ wall: PLASTER, tint: 2, trim: 5, roof: STEEL, base: CONCRETE }),
};
/** @type {Map<string, Draft>} */
const made = new Map();
/** @param {keyof typeof recipes} name */
const home = (name) => {
  let b = made.get(name);
  if (!b) made.set(name, (b = recipes[name]()));
  return b;
};

/** Finished homes, as builds: `spawnBuild(scene, showHomes.big, { x, z, yaw })`. */
export const showHomes = {
  get big() { return home('big'); },
  get mika() { return home('mika'); },
  get oz() { return home('oz'); },
};
void GLASS;
