// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { on } from './bus.js';
import { env } from './env.js';
import { material } from './materials.js';
import { patchLoad } from './load-field.js';
import { addBox } from './physics.js';
import { addCarryable } from './carry.js';
import { createNpc } from './npc.js';
import { hangBulb } from './lamps.js';
import { ending, flag, setFlag } from './story.js';
import { seededRandom } from './utils.js';
import { DOCK_POSITION } from './constants.js';

/**
 * The four who live on the Green: Wren with the broom, Ferris at the last tram stop, Odile on the dock after dark,
 * and Tam, who is on a break. And the matter of the chair.
 */

/** Where forty people once stood on nothing. */
const RING = { x: 0, z: 48, r: 17.5 };
/** Middle of the platform, facing +Z over the rails. */
const STOP = { x: 104, z: 96 };
const DECK = 1.5;
const RAILS_Z = STOP.z + 10.5;
const FERRIS_CHAIR = { x: STOP.x + 5.5, y: DECK, z: STOP.z + 0.6 };
/** Where Tam takes a break, and where the free one stands. */
const TAM = { x: 40, z: 90 };
const FREE_CHAIR = { x: 45.5, z: 96 };
/** Things you carry are held by a point this far off the ground. */
const HELD = 0.9;

/** @type {THREE.Object3D} */
let folding;
/** @type {THREE.Mesh} */
let free;
/** @type {THREE.Mesh} */
let bulb;
/** @type {THREE.MeshStandardMaterial} */
let clock;

const box = (x0 = 0, x1 = 1, y0 = 0, y1 = 1, z0 = 0, z1 = 1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const pole = (r = 0.2, h = 1, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(r, r, h, 10).translate(x, y + h / 2, z);

/** @param {THREE.BufferGeometry[]} parts @param {THREE.Material} mat */
function build(parts, mat) {
  const geo = /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts.map((p) => { const g = p.index ? p.toNonIndexed() : p; g.deleteAttribute('uv'); return g; })));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// -- The ring --

const round = (/** @type {number} */ deg, r = 20.6) => ({ x: RING.x + Math.cos(THREE.MathUtils.degToRad(deg)) * r, z: RING.z + Math.sin(THREE.MathUtils.degToRad(deg)) * r });
/** Heading, on the ring at `deg`, that looks to the middle. */
const facing = (/** @type {number} */ deg) => Math.atan2(-Math.cos(THREE.MathUtils.degToRad(deg)), -Math.sin(THREE.MathUtils.degToRad(deg)));

/** Forty stones, no two alike, each with a pair of feet worn into it, facing out. Nothing in the middle. */
function createRing() {
  const rand = seededRandom(40);
  const stones = [];
  const soles = [];
  const sole = (/** @type {number} */ side) => {
    const s = new THREE.Shape();
    s.moveTo(-0.24, -0.95).quadraticCurveTo(0, -1.2, 0.24, -0.95).lineTo(0.22, -0.2).quadraticCurveTo(0.46, 0.5, 0.26, 0.95).quadraticCurveTo(0, 1.25, -0.3, 0.85).quadraticCurveTo(-0.42, 0.4, -0.22, -0.2);
    return new THREE.ShapeGeometry(s, 5).rotateX(-Math.PI / 2).rotateY(Math.PI - side * 0.14).translate(side * 0.62, 0.215, 0);
  };
  for (let i = 0; i < 40; i++) {
    const deg = i * 9 + (rand() - 0.5) * 1.6;
    const { x, z } = round(deg, RING.r + (rand() - 0.5) * 0.7);
    const turn = facing(deg) + Math.PI + (rand() - 0.5) * 0.24;
    const w = 1.05 + rand() * 0.2;
    const d = 1.5 + rand() * 0.5;
    const n = 7;
    const s = new THREE.Shape(Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2 + rand() * 0.35;
      return new THREE.Vector2(Math.cos(a) * w * 1.12, Math.sin(a) * d);
    }));
    stones.push(new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelSize: 0.1, bevelThickness: 0.08, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, -0.18, 0).rotateY(turn).translate(x, 0, z));
    for (const side of [-1, 1]) soles.push(sole(side).rotateY(turn).translate(x, 0, z));
  }
  const worn = build(soles, material('concrete', { tint: 0x8d8474, rough: 1.3 }));
  worn.castShadow = false;
  // One bench, for looking at it from.
  const bench = [box(-3.6, 3.6, 2.6, 2.95, -1.2, 1.1), box(-3.6, 3.6, 4, 5.8, -1.7, -1.4)];
  const legs = [-2.9, 2.9].flatMap((x) => [box(x - 0.18, x + 0.18, 0, 2.6, -1, 0.9), box(x - 0.18, x + 0.18, 2.6, 5.8, -1.75, -1.4)]);
  const at = round(112.5, 24.4);
  const put = (/** @type {THREE.BufferGeometry[]} */ parts) => parts.map((p) => p.rotateY(facing(112.5)).translate(at.x, 0, at.z));
  state.scene?.add(build(stones, material('concrete', { tint: 0xf2ead8 })), worn, build(put(bench), material('wood')), build(put(legs), material('steel', { tint: 0x5b6166 })));
  addBox({ minX: at.x - 3.2, maxX: at.x + 3.2, minZ: at.z - 2.2, maxZ: at.z + 2.2, minY: -1, maxY: 2.95 });
}

// -- The stop --

/** The clock stopped a minute early. Under it, six stops, and what happened to five of them. */
function paintBoard() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 640;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#16263f';
  g.fillRect(0, 0, 512, 640);
  g.translate(256, 150);
  g.fillStyle = '#efe8d6';
  g.beginPath();
  g.arc(0, 0, 122, 0, 7);
  g.fill();
  g.fillStyle = g.strokeStyle = '#1b2233';
  g.lineCap = 'butt';
  const hand = (/** @type {number} */ turn, /** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ w) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(Math.sin(turn * Math.PI * 2) * from, -Math.cos(turn * Math.PI * 2) * from);
    g.lineTo(Math.sin(turn * Math.PI * 2) * to, -Math.cos(turn * Math.PI * 2) * to);
    g.stroke();
  };
  for (let i = 0; i < 12; i++) hand(i / 12, 96, 112, i % 3 ? 5 : 10);
  hand((9 + 39 / 60) / 12, -14, 62, 11);
  hand(39 / 60, -18, 92, 7);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.font = '500 38px "Inter", system-ui, sans-serif';
  g.textBaseline = 'middle';
  ['The Green', 'Lakeside', 'Foundry', 'Long Row', 'Halfway', 'Default'].forEach((name, i) => {
    const y = 322 + i * 54;
    g.fillStyle = '#efe8d6';
    g.beginPath();
    g.arc(74, y, 9, 0, 7);
    g.fill();
    if (i) g.fillRect(71, y - 54, 6, 54);
    g.fillText(name, 108, y + 2);
    // Somebody painted over the ones that weren't there any more. Default is still going.
    if (i && i < 5) {
      g.fillStyle = '#16263fd8';
      g.fillRect(98, y - 24, 300, 48);
    }
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function createStop() {
  const stop = new THREE.Group();
  stop.name = 'tram-stop';
  stop.position.set(STOP.x, 0, STOP.z);
  const steel = material('steel', { tint: 0xa88468, rough: 1.4 });
  const green = material('paint', { tint: 0x3f6b5c });
  stop.add(
    build([box(-19, 19, -1, DECK, -6, 6), box(19, 22.5, -1, DECK * 0.5, -6, 6)], material('concrete')),
    build([box(-19, 19, DECK - 0.2, DECK + 0.04, 4.6, 6.08)], material('paint', { tint: 0xe0b23c })),
    // Shelter: four posts, a bench, a back wall that keeps the wind off half of you.
    build([
      ...[-15, -3].flatMap((x) => [box(x - 0.35, x + 0.35, DECK, 16.6, -5.4, -4.7), box(x - 0.35, x + 0.35, DECK, 15.6, 1, 1.7)]),
      box(-16.6, -1.4, 16.4, 16.9, -5.6, -4.5), box(-16.6, -1.4, 15.5, 16, 0.9, 1.8),
    ], green),
    build([box(-17.4, -0.6, 0, 0.5, 0, 9.4).rotateX(0.11).translate(0, 16.8, -6.4)], steel),
    build([box(-14.6, -3.4, DECK + 1.6, DECK + 9, -5.2, -4.9), box(-13.6, -4.4, DECK + 2.6, DECK + 3, -4.6, -1.9)], material('wood', { tint: 0xa58f74 })),
    build([box(-13, -12.6, DECK, DECK + 2.6, -4.4, -2.1), box(-5.4, -5, DECK, DECK + 2.6, -4.4, -2.1)], steel),
    // The wire it ran on, and the pole that still holds it up.
    build([
      pole(0.38, 30, 14, 0, -4.4), box(13.8, 14.2, 27.4, 27.8, -4.4, 11.5), pole(0.32, 14.5, 10.8, DECK, 3.4),
      ...rails(), ...wire(),
    ], steel),
  );
  const board = new THREE.Mesh(new THREE.BoxGeometry(5.6, 7, 0.4), (() => {
    const map = paintBoard();
    const face = patchLoad(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.5 }));
    const side = patchLoad(new THREE.MeshStandardMaterial({ color: 0x16263f, roughness: 0.5 }));
    return [side, side, side, side, face, face];
  })());
  board.position.set(10.8, DECK + 11.4, 3.4);
  board.castShadow = true;
  bulb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), patchLoad(new THREE.MeshStandardMaterial({ color: 0xfff1d8, emissive: 0xffbe72, emissiveIntensity: 0 })));
  bulb.position.set(-9, 15.4, -1.4);
  stop.add(board, bulb);
  hangBulb({ x: STOP.x + bulb.position.x, y: bulb.position.y, z: STOP.z + bulb.position.z + 2.6 });
  clock = board.material[4];
  state.scene?.add(stop);
  const wall = (x0 = 0, x1 = 0, z0 = 0, z1 = 0, maxY = 0) => addBox({ minX: STOP.x + x0, maxX: STOP.x + x1, minZ: STOP.z + z0, maxZ: STOP.z + z1, minY: -1, maxY });
  wall(-19, 19, -6, 6, DECK);
  wall(19, 22.5, -6, 6, DECK * 0.5);
  wall(-15, -3, -5.4, -4.8, 16);
  wall(-13.6, -4.4, -4.6, -1.9, DECK + 3);
  for (const x of [-15, -3]) wall(x - 0.35, x + 0.35, 1, 1.7, 16);
  wall(10.4, 11.2, 3, 3.8, 18);
  wall(13.6, 14.4, -4.8, -4, 30);
}

/** Two rails and their sleepers, which give out one end at a time. */
function rails() {
  const z = RAILS_Z - STOP.z;
  const parts = [box(-34, 38, 0.3, 0.75, z - 2.7, z - 2.35), box(-29, 33, 0.3, 0.75, z + 2.35, z + 2.7)];
  // The last lengths curl up, as if whatever they were fixed to had been lifted out.
  parts.push(new THREE.BoxGeometry(11, 0.45, 0.35).rotateZ(-0.3).translate(-39, 2.1, z - 2.6), new THREE.BoxGeometry(8, 0.45, 0.35).rotateZ(0.22).rotateY(0.12).translate(36.7, 1.4, z + 2.1));
  for (let x = -30; x <= 32; x += 4.2) parts.push(box(x - 0.6, x + 0.6, 0.08, 0.34, z - 4, z + 4));
  return parts;
}

/** Overhead line: out to one side it sags away and simply stops. */
function wire() {
  const z = RAILS_Z - STOP.z;
  const line = new THREE.CatmullRomCurve3([[-40, 13], [-34, 20], [-20, 25.4], [0, 26.9], [14, 27.4], [28, 25.8], [38, 21], [41, 14]].map(([x, y]) => new THREE.Vector3(x, y, z)));
  return [new THREE.TubeGeometry(line, 40, 0.09, 5)];
}

// -- Chairs --

/** Eleven years of the same person. Canvas seat, one leg shimmed with a folded timetable. */
function foldingChair() {
  const chair = new THREE.Group();
  const legs = [];
  for (const x of [-1.35, 1.35]) {
    legs.push(new THREE.BoxGeometry(0.2, 4.4, 0.26).rotateX(0.62).translate(x, 1.72, 0), new THREE.BoxGeometry(0.2, 8.2, 0.26).rotateX(-0.42).translate(x * 0.86, 3.5, -0.5));
  }
  legs.push(box(-1.4, 1.4, 6.4, 7.2, -2.15, -1.85), box(-1.4, 1.4, 5, 5.7, -1.6, -1.3));
  const timetable = box(1.15, 1.6, 0, 0.14, 1, 1.6);
  chair.add(
    build(legs, material('wood', { tint: 0x8d6f52, local: true })),
    build([box(-1.5, 1.5, 2.75, 2.98, -1.2, 1.5)], material('paint', { tint: 0xa3462f, local: true })),
    build([timetable], material('paint', { tint: 0xe8e2d0, local: true })),
  );
  return chair;
}

/** The free one. It goes with everything. */
function freeChair() {
  const paint = (/** @type {THREE.BufferGeometry} */ g, /** @type {string} */ hex) => {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    const { r, g: gr, b } = new THREE.Color(hex);
    geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: geo.attributes.position.count * 3 }, (_, i) => [r, gr, b][i % 3]), 3));
    return geo;
  };
  const pad = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ r) => {
    const s = new THREE.Shape();
    s.moveTo(-w + r, -h).lineTo(w - r, -h).quadraticCurveTo(w, -h, w, -h + r).lineTo(w, h - r).quadraticCurveTo(w, h, w - r, h).lineTo(-w + r, h).quadraticCurveTo(-w, h, -w, h - r).lineTo(-w, -h + r).quadraticCurveTo(-w, -h, -w + r, -h);
    return new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelSize: 0.16, bevelThickness: 0.14, bevelSegments: 4, curveSegments: 8 }).translate(0, 0, -0.06);
  };
  const parts = [
    paint(pad(1.45, 1.4, 0.9).rotateX(Math.PI / 2).translate(0, 2.8, 0.1), '#f1e9e2'),
    paint(pad(1.4, 1.35, 0.95).rotateX(-0.16).translate(0, 5.1, -1.5), '#f1e9e2'),
    paint(new THREE.TorusGeometry(0.42, 0.06, 8, 24).translate(0, 5.25, -1.32), '#e8836f'),
  ];
  for (const x of [-1, 1]) for (const z of [-1, 1.1]) parts.push(paint(new THREE.CylinderGeometry(0.16, 0.12, 2.8, 12).rotateX(z * 0.08).rotateZ(-x * 0.08).translate(x * 1.1, 1.4, z), '#e8836f'));
  parts.push(paint(new THREE.BoxGeometry(0.5, 2, 0.16).rotateX(-0.12).translate(0, 3.4, -1.4), '#e8836f'));
  const geo = /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)).translate(0, -HELD, 0);
  const mesh = new THREE.Mesh(geo, patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24 })));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Which chair is where: Tam's offer, a gap on the platform, or the one you brought back. */
function setChairs() {
  // Yours squeaks too. It's the wrong note.
  folding.visible = !flag('tam_gift') || flag('chair_new');
  free.visible = flag('tam_offer');
  if (flag('chair_back')) {
    free.position.set(FERRIS_CHAIR.x, FERRIS_CHAIR.y + HELD, FERRIS_CHAIR.z);
    free.rotation.y = 0;
  }
}

// -- People --


export function initGreenFolk() {
  createRing();
  createStop();
  folding = foldingChair();
  folding.position.set(FERRIS_CHAIR.x, FERRIS_CHAIR.y, FERRIS_CHAIR.z);
  free = freeChair();
  free.position.set(FREE_CHAIR.x, HELD, FREE_CHAIR.z);
  free.rotation.y = 0.4;
  state.scene?.add(folding, free);
  setChairs();
  const off = addCarryable({
    id: 'free-chair', object: free, label: 'Take it',
    socket: () => (flag('chair_new') ? null : {
      position: { x: FERRIS_CHAIR.x, y: DECK, z: FERRIS_CHAIR.z }, radius: 16, label: 'Give it back',
      onPlace: () => { setFlag('chair_back'); off(); },
    }),
  });
  on('carry:pick', ({ id }) => { if (id === 'free-chair') setFlag('tam_gift'); });
  for (const e of ['story:beat', 'quests']) on(e, setChairs);
  on('story:ready', () => { setChairs(); if (flag('chair_back')) off(); });

  // Wren goes round the outside of it and never quite closes the circle.
  createNpc({
    id: 'wren', position: round(70), pace: 5,
    routine: [
      { from: 0, path: [40, 62, 84, 100, 126, 148, 126, 100, 84, 62].map((d) => round(d)), stay: 13, pose: 'sweep' },
      { from: 0.47, at: { ...round(112.5, 24.4), y: 0 }, heading: facing(112.5), pose: 'sit' },
      { from: 0.66, away: true },
      { from: 0.95, path: [40, 62, 84, 100].map((d) => round(d)), stay: 13, pose: 'sweep' },
    ],
  });

  const seat = { ...FERRIS_CHAIR };
  const edge = (/** @type {number} */ x) => ({ x: STOP.x + x, y: DECK, z: STOP.z + 3 });
  const gone = { needs: ['tam_gift'], not: ['chair_back', 'chair_new'] };
  createNpc({
    id: 'ferris', position: seat, heading: 0, pace: 6,
    routine: [
      { from: 0, at: seat, via: [edge(5.5)], heading: 0, pose: 'sitRead' },
      { from: 0.2, path: [edge(4), edge(-9), edge(-1)], stay: 14, pose: 'behindBack' },
      { from: 0.36, at: seat, via: [edge(5.5)], heading: 0, pose: 'sitRead' },
      { from: 0.7, at: seat, via: [edge(5.5)], heading: 0, pose: 'sleep' },
      // No chair. He stands where it was.
      { from: 0, at: { ...seat, z: seat.z + 0.6 }, heading: 0, pose: 'behindBack', ...gone },
      { from: 0.36, at: { ...seat, z: seat.z + 0.6 }, heading: 0, pose: 'behindBack', ...gone },
      { from: 0.7, at: { ...seat, z: seat.z + 0.6 }, heading: 0, pose: 'folded', ...gone },
    ],
  });

  const end = { x: DOCK_POSITION.x - 5.4, y: DOCK_POSITION.y, z: DOCK_POSITION.z };
  const after = ['end_open', 'end_ask'].map((id) => ({ from: 0, at: { ...end, x: end.x + 4 }, heading: Math.PI / 2, pose: 'stand', needs: [id] }));
  createNpc({
    id: 'odile', position: end, heading: -Math.PI / 2,
    routine: [
      { from: 0, away: true }, ...after,
      { from: 0.56, at: end, heading: -Math.PI / 2, pose: 'fish' },
      { from: 0.95, away: true },
      { from: 0.95, at: end, heading: -Math.PI / 2, pose: 'fish', needs: ['end_open'] },
      { from: 0.95, at: end, heading: -Math.PI / 2, pose: 'fish', needs: ['end_ask'] },
    ],
  });

  createNpc({
    id: 'tam', position: TAM, heading: 0.3,
    // From across the lawn he's a T. Nobody's watching, as far as he knows. Come closer and his arms come down. Nearly.
    onUpdate(npc) {
      if (npc.busy) return; // out at the lamp (night.js)
      const how = ending();
      npc.pose(how === 'finish' ? 'tpose' : how ? 'pockets' : npc.talking || npc.distance < 38 ? 'almost' : 'tpose');
    },
  });
}

export function updateGreenFolk() {
  /** @type {THREE.MeshStandardMaterial} */ (bulb.material).emissiveIntensity = env.night * 3.2;
  clock.emissiveIntensity = 0.12 + env.night * 0.5;
}
