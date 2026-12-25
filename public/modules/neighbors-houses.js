// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { material } from './materials.js';

/**
 * The two houses that stand beside every lit lot: Mika's low wooden one, and Oz's tall brick one. Plain data and
 * geometry, facing +Z, origin on the ground in the middle. neighbors.js places them, lights them and moves the doors.
 *
 * To swap one for a build made of pieces, return no `parts` for it, spawn the build at the same spot, and keep
 * `windows`, `door` and `spots` in step with it.
 *
 * @typedef {{ x: number, y: number, z: number, w: number, h: number, turn?: number }} Window - centre of the glass; turn: 0 faces +Z, π/2 faces +X
 * @typedef {Object} House
 * @property {Array<{ geometry: THREE.BufferGeometry, material: THREE.Material }>} parts
 * @property {Window[]} windows - in the order they come on
 * @property {{ x: number, y: number, z: number, w: number, h: number }} door - bottom middle of the opening
 * @property {Record<string, { x: number, y?: number, z: number, heading?: number }>} spots - where its person stands
 * @property {Array<{ minX: number, maxX: number, minZ: number, maxZ: number, maxY: number }>} solid
 */

/** @typedef {'wood' | 'brick' | 'roof' | 'trim' | 'stone' | 'room' | 'iron'} Stuff */

class Yard {
  constructor() {
    /** @type {Map<Stuff, THREE.BufferGeometry[]>} */
    this.lots = new Map();
  }

  put(/** @type {Stuff} */ stuff, /** @type {THREE.BufferGeometry} */ geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    if (!this.lots.has(stuff)) this.lots.set(stuff, []);
    /** @type {THREE.BufferGeometry[]} */ (this.lots.get(stuff)).push(g);
  }

  /** A box by its corners. */
  box(/** @type {Stuff} */ s, x0 = 0, x1 = 1, y0 = 0, y1 = 1, z0 = 0, z1 = 1) {
    this.put(s, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  }

  /** A slab between two lines running along x: roofs. */
  slope(/** @type {Stuff} */ s, x0 = 0, x1 = 1, a = [0, 0], b = [1, 1], thick = 0.7) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.put(s, new THREE.BoxGeometry(x1 - x0, thick, len)
      .rotateX(-Math.atan2(b[1] - a[1], b[0] - a[0]))
      .translate((x0 + x1) / 2, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2));
  }

  /** A flat shape in the YZ plane, `thick` wide: gable ends. */
  gable(/** @type {Stuff} */ s, x = 0, thick = 1, points = [[0, 0]]) {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
    this.put(s, new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x, 0, 0));
  }

  /** Frame, sill and glazing bars around a window. */
  frame(/** @type {Window} */ { x, y, z, w, h, turn = 0 }, bars = 1) {
    const parts = [
      new THREE.BoxGeometry(w + 1.3, 0.75, 0.55).translate(0, h / 2 + 0.3, 0.16),
      new THREE.BoxGeometry(w + 1.9, 0.5, 1.15).translate(0, -h / 2 - 0.2, 0.36),
      new THREE.BoxGeometry(0.65, h + 0.2, 0.5).translate(w / 2 + 0.3, 0, 0.14),
      new THREE.BoxGeometry(0.65, h + 0.2, 0.5).translate(-w / 2 - 0.3, 0, 0.14),
      new THREE.BoxGeometry(w, 0.24, 0.26).translate(0, h * 0.12, 0.08),
    ];
    for (let i = 1; i <= bars; i++) parts.push(new THREE.BoxGeometry(0.24, h, 0.26).translate(-w / 2 + (w * i) / (bars + 1), 0, 0.08));
    for (const p of parts) this.put('trim', p.rotateY(turn).translate(x, y, z));
  }

  /** A wall facing +Z with a doorway in it. */
  doorWall(/** @type {Stuff} */ s, x0 = 0, x1 = 1, h = 1, z0 = 0, z1 = 1, /** @type {House['door']} */ door) {
    const [l, r] = [door.x - door.w / 2, door.x + door.w / 2];
    this.box(s, x0, l, 0, h, z0, z1);
    this.box(s, r, x1, 0, h, z0, z1);
    this.box(s, l, r, door.y + door.h, h, z0, z1);
    // What you see through it: a hallway, a rug, a back wall.
    const back = z0 - 8;
    this.box('room', l - 3, r + 3, 0.4, door.y, back, z0);
    this.box('room', l - 3, r + 3, door.y, door.y + door.h + 1, back - 0.4, back);
    this.box('room', l - 3.4, l - 3, door.y, door.y + door.h + 1, back, z0);
    this.box('room', r + 3, r + 3.4, door.y, door.y + door.h + 1, back, z0);
    this.box('room', l - 3, r + 3, door.y + door.h + 1, door.y + door.h + 1.4, back, z0);
    for (const x of [l - 0.35, r + 0.35]) this.box('trim', x - 0.45, x + 0.45, door.y, door.y + door.h + 0.1, z1 - 0.2, z1 + 0.35);
    this.box('trim', l - 1.1, r + 1.1, door.y + door.h, door.y + door.h + 0.95, z1 - 0.2, z1 + 0.45);
  }

  /** @param {Partial<Record<Stuff, THREE.Material>>} materials */
  parts(materials) {
    return [...this.lots].map(([stuff, list]) => ({
      geometry: /** @type {THREE.BufferGeometry} */ (mergeGeometries(list)),
      material: /** @type {THREE.Material} */ (materials[stuff]),
    }));
  }
}

const tube = (r = 1, h = 1, seg = 8) => new THREE.CylinderGeometry(r, r, h, seg);

/** Low, wooden, handmade. Eleven years of small repairs, and a blanket for a door. @returns {House} */
export function mikaHouse() {
  const y = new Yard();
  const floor = 1.4;
  const door = { x: 7, y: floor, z: 10, w: 6, h: 13.4 };
  const deck = 19;
  y.box('stone', -17.5, 17.5, -1, floor - 0.2, -15.5, 10.4);
  y.doorWall('wood', -17, 17, 17, 9.2, 10, door);
  y.box('wood', -17, 17, 0.5, 17, -15, -14.2);
  y.box('wood', -17, -16.2, 0.5, 17, -14.2, 9.2);
  y.box('wood', 16.2, 17, 0.5, 17, -14.2, 9.2);
  const profile = [[-15, 16.9], [10, 16.9], [10, 20], [-4.4, 27.7], [-15, 18.4]];
  y.gable('wood', -17, 0.8, profile);
  y.gable('wood', 16.2, 0.8, profile);
  // The roof runs on over the porch.
  y.slope('roof', -18.6, 18.6, [-17.6, 16.6], [-4.4, 28.2]);
  y.slope('roof', -18.6, 18.6, [21, 13.9], [-4.4, 28.2]);
  y.box('roof', -18.8, 18.8, 28.1, 28.8, -5.1, -3.7);
  for (const x of [17, -17.6]) {
    y.slope('trim', x, x + 0.7, [-17.7, 15.7], [-4.4, 27.4], 1);
    y.slope('trim', x, x + 0.7, [21.1, 13.1], [-4.4, 27.4], 1);
  }
  y.box('trim', -18.4, 18.4, 13.2, 14.1, 20, 20.8);
  // Porch: boards, posts, a rail with one odd replacement, two steps.
  y.box('wood', -17.4, 17.4, 0.7, floor, 10, deck + 1);
  y.box('stone', -17, 17, -0.5, 0.7, 11, deck);
  for (const x of [-16.6, -5, 3, 16.6]) y.box('trim', x - 0.5, x + 0.5, floor, 14, deck - 0.4, deck + 0.6);
  for (const [a, b] of [[-16.1, -5.5], [-4.5, 2.5]]) {
    y.box('trim', a, b, floor + 4.6, floor + 5.1, deck - 0.2, deck + 0.4);
    y.box('trim', a, b, floor + 0.9, floor + 1.2, deck - 0.1, deck + 0.3);
    for (let x = a + 0.8; x < b - 0.3; x += 1.35) y.box('trim', x - 0.12, x + 0.12, floor + 1.2, floor + 4.6, deck, deck + 0.24);
  }
  y.box('stone', 3.6, 16, -0.5, 0.7, deck + 1, deck + 3.2);
  // Chimney, and the aerial for the radio, held up by hope and wire.
  y.box('brick', -12.6, -9, 20, 33, -10, -6.6);
  y.box('stone', -13, -8.6, 33, 33.7, -10.4, -6.2);
  y.put('iron', tube(0.17, 15).translate(12, 33.5, -4.4));
  for (const [h, w] of [[40, 5.4], [38.2, 6.6], [36.4, 4.2]]) y.put('iron', tube(0.09, w, 5).rotateZ(Math.PI / 2).translate(12, h, -4.4));
  y.put('iron', tube(0.05, 15.2, 4).rotateZ(0.52).translate(8.3, 34, -4.4));
  // On the porch: an old chair, a crate, and the radio.
  const seat = floor + 3;
  y.box('wood', -13.6, -10.6, seat - 0.35, seat, 12, 15);
  for (const [x, z] of [[-13.4, 12.2], [-10.8, 12.2], [-13.4, 14.8], [-10.8, 14.8]]) y.box('wood', x - 0.16, x + 0.16, floor, seat, z - 0.16, z + 0.16);
  y.box('wood', -13.6, -10.6, seat + 1.4, seat + 3.4, 11.7, 12);
  for (const x of [-13.4, -10.8]) y.box('wood', x - 0.16, x + 0.16, seat, seat + 3.4, 11.7, 12);
  y.box('wood', -9.4, -6.2, floor, floor + 2.9, 11.6, 14);
  y.box('iron', -9, -6.6, floor + 2.9, floor + 4.5, 12, 13.3);
  y.put('trim', tube(0.5, 0.12, 14).rotateX(Math.PI / 2).translate(-8.3, floor + 3.7, 13.36));
  y.put('iron', tube(0.05, 3.4, 4).rotateZ(-0.35).translate(-6.4, floor + 6, 12.4));

  /** @type {Window[]} */
  const windows = [
    { x: 17.12, y: 21, z: -4.4, w: 3.6, h: 4, turn: Math.PI / 2 },
    { x: 17.12, y: 9.6, z: -8, w: 5.2, h: 6.6, turn: Math.PI / 2 },
    { x: 17.12, y: 9.6, z: 3, w: 5.2, h: 6.6, turn: Math.PI / 2 },
    { x: -11, y: 9.8, z: 10.12, w: 7, h: 6.6 },
    { x: -1.4, y: 9.8, z: 10.12, w: 5, h: 6.6 },
  ];
  windows.forEach((w, i) => y.frame(w, i === 3 ? 2 : 1));
  return {
    windows, door,
    parts: y.parts({
      wood: material('wood', { tint: 0xc3cfcf }), roof: material('steel', { tint: 0x8d9aa0, rough: 1.2 }), trim: material('paint', { tint: 0xd9cfbb }),
      stone: material('concrete'), brick: material('brick'), room: material('plaster', { tint: 0xd8b98c, side: THREE.DoubleSide }), iron: material('steel', { tint: 0x6a6f76 }),
    }),
    spots: {
      inside: { x: 7, y: floor, z: 4, heading: 0 },
      step: { x: 7, y: floor, z: 17, heading: 0 },
      path: { x: 9, z: 27, heading: 0 },
      yard: { x: 20, z: 25, heading: 0.6 },
      chair: { x: -12.1, y: floor, z: 13.9, heading: 0 },
      radio: { x: -7.8, y: floor, z: 16, heading: Math.PI },
      rail: { x: -1, y: floor, z: 17.6, heading: 0 },
    },
    solid: [
      { minX: -17, maxX: 17, minZ: -15, maxZ: 10, maxY: 28 },
      { minX: -17.4, maxX: 17.4, minZ: 10, maxZ: deck + 1, maxY: floor },
      { minX: 3.6, maxX: 16, minZ: deck + 1, maxZ: deck + 3.2, maxY: 0.7 },
      { minX: -16.6, maxX: 3, minZ: deck - 0.4, maxZ: deck + 0.6, maxY: floor + 5 },
      { minX: -13.6, maxX: -6.2, minZ: 11.6, maxZ: 14.4, maxY: floor + 3 },
    ],
  };
}

/** Tall, brick, square to the street. Everything in it is old and correct except the door. @returns {House} */
export function ozHouse() {
  const y = new Yard();
  const floor = 2.1;
  const door = { x: 4.6, y: floor, z: 12, w: 6, h: 13.8 };
  y.box('stone', -13.6, 13.6, -1, 1.6, -13.6, 12.5);
  y.doorWall('brick', -13, 13, 38.4, 11.2, 12, door);
  y.box('brick', -13, 13, 0.5, 38.4, -13, -12.2);
  y.box('brick', -13, -12.2, 0.5, 38.4, -12.2, 11.2);
  y.box('brick', 12.2, 13, 0.5, 38.4, -12.2, 11.2);
  y.box('roof', -12.4, 12.4, 36.6, 37.2, -12.4, 11.4);
  y.box('stone', -13.5, 13.5, 19.1, 19.9, 11.8, 12.5);
  y.box('stone', -13.5, -12.8, 19.1, 19.9, -13.5, 12.5);
  // A cornice, and a parapet to stand behind.
  y.box('stone', -13.7, 13.7, 38.4, 39.3, 11, 12.9);
  y.box('stone', -13.7, 13.7, 38.4, 39.3, -13.7, -12);
  y.box('stone', -13.9, -12, 38.4, 39.3, -13.7, 12.9);
  y.box('stone', 12, 13.9, 38.4, 39.3, -13.7, 12.9);
  for (const x of [-9.6, -3.2, 3.2, 9.6]) y.box('stone', x - 0.5, x + 0.5, 37.1, 38.4, 12, 12.7);
  y.box('brick', 7, 11, 36, 46, -10, -7);
  y.box('stone', 6.6, 11.4, 46, 46.7, -10.4, -6.6);
  y.put('iron', tube(0.55, 2.4, 10).translate(8.2, 47.8, -8.5));
  // Steps, a rail, a small hood over the door.
  for (let i = 0; i < 3; i++) y.box('stone', 0.4, 8.8, -0.5, 0.7 * (i + 1), 12.4, 17.6 - i * 1.5);
  for (const x of [0.9, 8.3]) {
    y.put('iron', tube(0.13, 4.6, 6).translate(x, 3, 17));
    y.put('iron', tube(0.13, 4.6, 6).translate(x, 4.4, 13));
    y.slope('iron', x - 0.13, x + 0.13, [17.1, 5.3], [12.6, 6.8], 0.26);
  }
  y.box('roof', 0, 9.2, 17.1, 17.6, 12, 16);
  for (const x of [0.6, 8.6]) y.slope('iron', x - 0.12, x + 0.12, [12.1, 13.6], [15.6, 17], 0.24);
  // A downpipe and a bench he has never sat on.
  y.put('iron', tube(0.36, 37, 8).translate(-12.2, 19, 12.5));
  y.box('wood', -10.6, -3.2, 2.7, 3.05, 14, 16.4);
  y.box('wood', -10.6, -3.2, 4.2, 6, 13.6, 13.9);
  for (const x of [-10, -3.8]) y.box('iron', x - 0.15, x + 0.15, 0, 6, 13.6, 16.2);

  /** @type {Window[]} */
  const windows = [
    { x: -6.6, y: 28.4, z: 12.12, w: 5, h: 8.4 },
    { x: 5, y: 28.4, z: 12.12, w: 5, h: 8.4 },
    { x: -13.12, y: 28.4, z: 4.4, w: 5, h: 8.4, turn: -Math.PI / 2 },
    { x: -13.12, y: 28.4, z: -6.2, w: 5, h: 8.4, turn: -Math.PI / 2 },
    { x: -13.12, y: 11, z: 3, w: 5.4, h: 8, turn: -Math.PI / 2 },
    { x: -6.6, y: 11, z: 12.12, w: 5.4, h: 8 },
  ];
  for (const w of windows) {
    y.frame(w, 1);
    const lintel = new THREE.BoxGeometry(w.w + 2.4, 1.1, 0.4).translate(0, w.h / 2 + 1.2, 0.1).rotateY(w.turn ?? 0).translate(w.x, w.y, w.z);
    y.put('stone', lintel);
  }
  return {
    windows, door,
    parts: y.parts({
      brick: material('brick', { tint: 0xd8cbc4 }), stone: material('concrete', { tint: 0xd8d2c4 }), roof: material('steel', { tint: 0x70777d, rough: 1.2 }), trim: material('paint', { tint: 0x4d564f }),
      wood: material('wood', { tint: 0x9a9186 }), room: material('plaster', { tint: 0xb99a77, side: THREE.DoubleSide }), iron: material('steel', { tint: 0x4a4e54 }),
    }),
    spots: {
      inside: { x: 4.6, y: floor, z: 5, heading: 0 },
      step: { x: 4.6, y: floor, z: 14.2, heading: 0 },
      path: { x: 4.6, z: 23, heading: 0 },
      edge: { x: 14, z: 30, heading: 0.5 },
      bench: { x: -6.9, y: 0.05, z: 15.8, heading: 0 },
      corner: { x: -16, z: 22, heading: -0.7 },
    },
    solid: [
      { minX: -13, maxX: 13, minZ: -13, maxZ: 12, maxY: 39 },
      { minX: 0.4, maxX: 8.8, minZ: 12, maxZ: 14.6, maxY: 2.1 },
      { minX: 0.4, maxX: 8.8, minZ: 14.6, maxZ: 16.1, maxY: 1.4 },
      { minX: 0.4, maxX: 8.8, minZ: 16.1, maxZ: 17.6, maxY: 0.7 },
      { minX: -10.6, maxX: -3.2, minZ: 13.6, maxZ: 16.4, maxY: 3 },
    ],
  };
}

/** A blanket hung in a doorway, gathered at its left edge so it can be drawn aside by narrowing it. */
export function blanket(/** @type {number} */ w, /** @type {number} */ h, bands = ['#c9bda3', '#46607a', '#7d2f22', '#93432c']) {
  const geo = new THREE.PlaneGeometry(w, h, 20, 46).translate(w / 2, h / 2, 0);
  const p = geo.attributes.position;
  const color = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const drop = 1 - y / h;
    p.setZ(i, Math.sin(x * 3.1) * (0.16 + drop * 0.14) + Math.sin(x * 1.1 + 1) * 0.2 * drop);
    // Woven bands: rust, bone, and a thin blue one somebody ran out of.
    const band = (y * 0.62) % 4;
    c.set(band < 0.5 ? bands[0] : band > 2 && band < 2.25 && x < w * 0.62 ? bands[1] : band > 2 && band < 2.7 ? bands[2] : bands[3]);
    c.multiplyScalar(0.8 + 0.2 * Math.sin(x * 3.1)).toArray(color, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}

/** The free one: no hinges, no handle, no marks. Hung at its left edge. @returns {THREE.BufferGeometry} */
export function perfectDoor(/** @type {number} */ w, /** @type {number} */ h) {
  const paint = (/** @type {THREE.BufferGeometry} */ g, /** @type {string} */ hex, k = 1) => {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    const c = new THREE.Color(hex).multiplyScalar(k);
    const n = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return geo;
  };
  const leaf = new THREE.Shape();
  const r = 1.1;
  leaf.moveTo(0, 0).lineTo(w, 0).lineTo(w, h - r).quadraticCurveTo(w, h, w - r, h).lineTo(r, h).quadraticCurveTo(0, h, 0, h - r);
  const slab = new THREE.ExtrudeGeometry(leaf, { depth: 0.3, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 3, curveSegments: 6 }).translate(0, 0, -0.2);
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries([
    paint(slab, '#d3c8bc'),
    paint(new THREE.TorusGeometry(1.15, 0.14, 10, 32).translate(w / 2, h * 0.7, 0.24), '#e8836f'),
    paint(new THREE.CircleGeometry(1.1, 32).translate(w / 2, h * 0.7, 0.23), '#ffd9b8', 1.25),
    paint(new THREE.SphereGeometry(0.26, 14, 10).translate(w - 0.8, h * 0.45, 0.36), '#e8836f'),
  ]));
}

/** Squares of other people's winters, right down to the floor. */
export function quilt(/** @type {number} */ w, /** @type {number} */ h) {
  const geo = blanket(w, h).translate(0, 0, 0.1);
  const p = geo.attributes.position;
  const color = /** @type {THREE.BufferAttribute} */ (geo.attributes.color);
  const c = new THREE.Color();
  const cloth = ['#8a3b30', '#c08a3a', '#35506b', '#d8cbb0', '#5a6b47', '#6b3f52'];
  for (let i = 0; i < p.count; i++) {
    const [col, row] = [Math.floor((p.getX(i) / w) * 3.99), Math.floor((p.getY(i) / h) * 7.99)];
    c.set(cloth[(col * 2 + row * 5 + ((col * row) % 3)) % 6]).multiplyScalar(0.82 + 0.18 * Math.sin(p.getX(i) * 3.1)).toArray(color.array, i * 3);
    // Weighted at the hem: no four inches.
    if (p.getY(i) < 0.4) p.setY(i, p.getY(i) - 0.12);
  }
  return geo;
}

/** The door you made her: four different trees, two braces, and it doesn't quite fit. Hung at its left edge. */
export function madeDoor(/** @type {number} */ w, /** @type {number} */ h) {
  /** @type {THREE.BufferGeometry[]} */
  const parts = [];
  const board = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {number} */ z0, /** @type {number} */ z1, /** @type {string} */ hex, turn = 0) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed();
    g.deleteAttribute('uv');
    if (turn) g.rotateZ(turn);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const c = new THREE.Color(hex);
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    parts.push(g);
  };
  const cut = [0.04, 0.27, 0.5, 0.79, 0.98].map((k) => k * w);
  [['#6d4f35', 0.1, 0.12], ['#5d7a5c', 0.3, 0.75], ['#b08a5c', 0.06, 0.05], ['#48627c', 0.22, 0.5]].forEach(([hex, low, short], i) =>
    board(cut[i] + 0.05, cut[i + 1] - 0.05, Number(low), h - Number(short), -0.2, 0.18, String(hex)));
  for (const y of [1.9, h - 3.2]) board(0.3, w - 0.3, y, y + 0.9, 0.18, 0.4, '#8a6a48');
  board(-w * 0.12, w * 1.12, h * 0.47, h * 0.47 + 0.8, 0.16, 0.34, '#7d5f40', 0.92);
  board(w - 1, w - 0.7, h * 0.4, h * 0.52, 0.18, 0.72, '#b8903f');
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts));
}

/** A bell on a bracket, to hang beside a blanket. */
export function doorBell(/** @type {number} */ w, /** @type {number} */ h) {
  const dye = (/** @type {THREE.BufferGeometry} */ g, /** @type {string} */ hex) => {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    const c = new THREE.Color(hex);
    geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: geo.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return geo;
  };
  const bell = new THREE.LatheGeometry([[0.62, 0], [0.56, 0.14], [0.36, 0.62], [0.3, 1.06], [0, 1.24]].map(([x, y]) => new THREE.Vector2(x, y)), 18);
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries([
    blanketless(new THREE.BoxGeometry(0.5, 1.7, 0.16).translate(w + 1.2, h - 1.6, 0.1)), dye(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 8).rotateX(Math.PI / 2).translate(w + 1.2, h - 1.2, 0.7), '#2a2c31'),
    dye(bell.translate(w + 1.2, h - 2.7, 1.2), '#c79a45'), dye(new THREE.SphereGeometry(0.17, 10, 8).translate(w + 1.2, h - 2.74, 1.2), '#8a6a2c'),
  ]));
  function blanketless(/** @type {THREE.BufferGeometry} */ g) { return dye(g, '#2a2c31'); }
}

/** The door that went missing: planks, a brace, a dent, and pencil marks on the inside. */
export function oldDoor(/** @type {number} */ w, /** @type {number} */ h) {
  const y = new Yard();
  for (let i = 0; i < 5; i++) y.box('wood', (w / 5) * i + 0.03, (w / 5) * (i + 1) - 0.03, 0.1, h - (i % 2) * 0.06, -0.2, 0.2);
  y.box('wood', 0.2, w - 0.2, 2, 3.1, 0.2, 0.42);
  y.box('wood', 0.2, w - 0.2, h - 3.4, h - 2.3, 0.2, 0.42);
  return y.parts({ wood: material('wood', { tint: 0x8aa6a2, local: true }) })[0];
}
