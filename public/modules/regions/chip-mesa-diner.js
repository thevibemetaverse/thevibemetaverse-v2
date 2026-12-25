// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { emit } from '../bus.js';
import { headGeometry } from '../horizon.js';
import { createNpc } from '../npc.js';
import { HEAD as SOL } from '../npc-cast.js';
import { finishTalk, nextTalk } from '../story.js';
import { say } from '../say.js';
import { isSitting, sitOn, updateSeat } from './cold-storage-seat.js';
import { addInteractable } from '../interact.js';
import { addCarryable, carrying } from '../carry.js';
import { addRoom } from '../physics.js';
import { material } from '../materials.js';
import { Mesher } from './cold-storage-mesher.js';
import { addGlow } from './cold-storage-lights.js';
import { valueNoise } from './cold-storage-solid.js';
import { CX, CZ, DINER } from './chip-mesa-plan.js';

/** The Late Chip: open all night, on a road nobody takes. Local axes: x east, z toward the road, y from the floor. */

const X = CX + DINER.u;
const Z = CZ + DINER.v;
const F = DINER.y + 1;
const W = DINER.w / 2;
const D = DINER.d / 2;
const H = DINER.h;
const DOOR = 5.4;
const SILL = 4.9;
const HEAD = 13.2;

const RED = [0.62, 0.075, 0.06];
const CREAM = [0.86, 0.78, 0.62];
const TEAL = [0.2, 0.42, 0.4];
const DARK = [0.13, 0.1, 0.09];

export const JUKEBOX = { x: X + W - 4, y: F, z: Z - 9 };
/** Seats: where you sit and which way you look. */
/** @type {{ x: number, y: number, z: number, heading: number }[]} */
const seats = [];

/** @type {THREE.Group} */
let shell;
const neon = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
const warm = new THREE.MeshBasicMaterial({ color: 0xffffff });
/** @type {THREE.MeshBasicMaterial} */
let signFace;
/** @type {ReturnType<typeof addGlow>[]} */
let glows = [];
/** @type {THREE.Object3D[]} */
const mugs = [];
/** @type {typeof seats[number]} */
let vicSeat;
export const diner = { inside: 0, song: -1 };

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group @param {(x: number, z: number) => number} ground */
export async function buildDiner(solids, group, ground) {
  const chrome = new Mesher().at(X, F, Z);
  const paint = new Mesher().at(X, F, Z);
  const inner = new Mesher().at(X, F, Z);
  const metal = new Mesher().at(X, F, Z);
  const seat = new Mesher().at(X, F, Z);
  const tubes = new Mesher().at(X, F, Z);
  const bulbs = new Mesher().at(X, F, Z);
  const glass = new Mesher().at(X, F, Z);
  const stone = new Mesher().at(X, F, Z);

  // --- Ground, slab, step ---
  stone.box(0, -3, 0, W * 2 + 5, 3, D * 2 + 5, 0.8).box(0, -3.6, D + 5, 18, 2.4, 6, 0.7);
  solids.box({ x: X, z: Z, w: W * 2 + 5, d: D * 2 + 5, minY: F - 6, maxY: F });
  solids.box({ x: X, z: Z + D + 5, w: 18, d: 6, minY: F - 6, maxY: F - 1.2 });

  // --- Walls. Outside they are boxes; inside, a lining that only shows from within. ---
  /** A stretch of wall. along: 'x' on the long sides, 'z' on the short ones; out: which way it faces. */
  const wall = (/** @type {'x' | 'z'} */ along, /** @type {number} */ out, /** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {number[]} */ skin) => {
    const mid = (a + b) / 2;
    const len = b - a;
    const at = out * ((along === 'x' ? D : W) - 0.4);
    const band = y1 <= SILL ? chrome : paint;
    if (along === 'x') band.box(mid, y0, at, len, y1 - y0, 0.8, y1 <= SILL ? 1.1 : CREAM);
    else band.box(at, y0, mid, 0.8, y1 - y0, len, y1 <= SILL ? 1.1 : CREAM);
    const face = at - out * 0.42;
    const v = (/** @type {number} */ s, /** @type {number} */ y) => (along === 'x' ? new THREE.Vector3(s, y, face) : new THREE.Vector3(face, y, s));
    const flip = (along === 'x') === out > 0;
    const [l, r] = flip ? [b, a] : [a, b];
    inner.quad([v(l, y0), v(r, y0), v(r, y1), v(l, y1)], along === 'x' ? new THREE.Vector3(0, 0, -out) : new THREE.Vector3(-out, 0, 0), skin);
  };
  for (const [a, b] of [[-W, -DOOR], [DOOR, W]]) {
    wall('x', 1, a, b, 0, SILL, TEAL);
    wall('x', 1, a, b, HEAD, H, CREAM);
    const n = 3;
    for (let i = 0; i <= n; i++) {
      const s = a + ((b - a) * i) / n;
      wall('x', 1, Math.max(a, s - 0.6), Math.min(b, s + 0.6), SILL, HEAD, CREAM);
    }
    glass.box((a + b) / 2, SILL, D - 0.4, b - a, HEAD - SILL, 0.12, 1);
    // Two red bands and ribbed steel under the windows.
    for (const y of [0.9, 3.9]) paint.box((a + b) / 2, y, D + 0.1, b - a, 0.5, 0.3, RED);
    for (let i = 0; i < 5; i++) chrome.box((a + b) / 2, 1.55 + i * 0.46, D + 0.08, b - a, 0.2, 0.24, 1.5);
    solids.box({ x: X + (a + b) / 2, z: Z + D - 0.4, w: b - a, d: 1, minY: F - 1, maxY: F + H });
  }
  wall('x', 1, -DOOR, DOOR, HEAD, H, CREAM);
  for (const s of [-1, 1]) chrome.box(s * (DOOR + 0.1), 0, D, 0.6, HEAD, 1.3, 1.5);
  wall('x', -1, -W, W, 0, H, CREAM);
  solids.box({ x: X, z: Z - D + 0.4, w: W * 2, d: 1, minY: F - 1, maxY: F + H });
  for (const out of [-1, 1]) {
    wall('z', out, -D, D, 0, SILL, TEAL);
    wall('z', out, -D, D, HEAD, H, CREAM);
    for (const s of [-D + 1, -5, 5, D - 1]) wall('z', out, s - 0.9, s + 0.9, SILL, HEAD, CREAM);
    glass.box(out * (W - 0.4), SILL, 0, 0.12, HEAD - SILL, D * 2, 1);
    for (const y of [0.9, 3.9]) paint.box(out * (W + 0.1), y, 0, 0.3, 0.5, D * 2, RED);
    for (let i = 0; i < 5; i++) chrome.box(out * (W + 0.08), 1.55 + i * 0.46, 0, 0.24, 0.2, D * 2, 1.5);
    solids.box({ x: X + out * (W - 0.4), z: Z, w: 1, d: D * 2, minY: F - 1, maxY: F + H });
    for (const f of [-1, 1]) chrome.at(X + out * (W - 0.4), F, Z + f * (D - 0.4)).add(new THREE.CylinderGeometry(1.5, 1.5, H, 14).translate(0, H / 2, 0), 1.3);
    chrome.at(X, F, Z);
  }
  // Roof: a slab with a rounded lip and neon under it.
  chrome.box(0, H, 0, W * 2 + 5, 1.5, D * 2 + 5, 1.2).box(0, H + 1.5, 0, W * 2 + 3, 0.7, D * 2 + 3, 0.8);
  paint.box(0, H + 2.2, -2, W * 2 - 8, 2, D * 2 - 10, 0.55).box(-22, H + 4, -5, 7, 4, 6, 0.5).box(18, H + 4, -7, 4, 6, 4, 0.45);
  tubes.box(0, H - 0.5, D + 2.2, W * 2 + 4, 0.28, 0.28, [2.4, 0.32, 0.2]).box(0, H - 1.1, D + 1.9, W * 2 + 4, 0.2, 0.2, [0.25, 1.4, 1.3]);
  for (const s of [-1, 1]) tubes.box(s * (W + 2.2), H - 0.5, 0, 0.28, 0.28, D * 2 + 4, [2.4, 0.32, 0.2]);
  solids.box({ x: X, z: Z, w: W * 2 + 5, d: D * 2 + 5, minY: F + H, maxY: F + H + 2.2 });
  inner.quad([new THREE.Vector3(-W, H, -D), new THREE.Vector3(W, H, -D), new THREE.Vector3(W, H, D), new THREE.Vector3(-W, H, D)], new THREE.Vector3(0, -1, 0), [0.72, 0.62, 0.48]);

  // --- Inside ---
  addRoom({ minX: X - W + 1.5, maxX: X + W - 1.5, minZ: Z - D + 1.5, maxZ: Z + D - 1.5, minY: F, maxY: F + H - 1 });
  for (let i = 0; i < 18; i++) for (let k = 0; k < 8; k++) inner.box(-W + 2 + i * 4, -0.02, -D + 2 + k * 4, 3.96, 0.06, 3.96, (i + k) % 2 ? [0.8, 0.74, 0.62] : [0.12, 0.07, 0.065]);
  // Counter, back bar, hatch to a kitchen with the light on.
  inner.box(-9, 0, -6, 40, 4.3, 2.8, RED);
  metal.box(-9, 4.3, -5.8, 41, 0.35, 3.8, 1.3).box(-9, 0.5, -4.45, 40, 0.3, 0.3, 1.2).box(-9, 3.6, -4.52, 40, 0.24, 0.16, 1.4);
  solids.box({ x: X - 9, z: Z - 6, w: 41, d: 3.8, minY: F - 1, maxY: F + 4.65 });
  inner.box(-9, 0, -14.4, 44, 4.6, 2.6, TEAL);
  metal.box(-9, 4.6, -14.3, 44.4, 0.25, 3, 1.2);
  solids.box({ x: X - 9, z: Z - 14.4, w: 44, d: 3, minY: F - 1, maxY: F + 5 });
  bulbs.box(-14, 6.4, -15.45, 15, 4.6, 0.1, 1);
  metal.box(-14, 6.1, -15.2, 16, 0.4, 1, 1.2).box(-14, 11, -15.2, 16, 0.4, 0.8, 1.2);
  for (const y of [7, 9.6]) {
    inner.box(6, y, -14.9, 16, 0.25, 1.8, [0.4, 0.24, 0.13]);
    for (let i = 0; i < 11; i++) {
      const s = valueNoise(i * 1.9, y, 4);
      if (s > 0.2) inner.box(-1 + i * 1.42, y + 0.25, -14.9, 0.6 + s * 0.3, 0.7 + s * 1.2, 0.7, s > 0.62 ? RED : s > 0.45 ? CREAM : TEAL);
    }
  }
  // Coffee: a tall machine with two warm eyes.
  metal.box(-28, 4.85, -14, 5, 4.4, 2.4, 1.3).box(-28, 9.25, -14, 5.4, 0.4, 2.8, 1.5);
  for (const s of [-1.2, 1.2]) {
    bulbs.box(-28 + s, 8.1, -12.76, 0.5, 0.3, 0.06, 1);
    inner.at(X - 28 + s, F + 4.85, Z - 12.4).add(new THREE.CylinderGeometry(0.6, 0.8, 1.5, 12).translate(0, 0.75, 0), 0.12);
  }
  inner.at(X, F, Z);
  // Stools.
  for (let i = 0; i < 8; i++) {
    const x = -26 + i * 4.9;
    metal.at(X + x, F, Z - 1.9).add(new THREE.CylinderGeometry(0.9, 1.2, 0.3, 14).translate(0, 0.15, 0), 1.1).add(new THREE.CylinderGeometry(0.25, 0.25, 2.5, 8).translate(0, 1.4, 0), 1.3).add(new THREE.CylinderGeometry(1.32, 1.32, 0.24, 18).translate(0, 2.6, 0), 1.5);
    seat.at(X + x, F, Z - 1.9).add(new THREE.CylinderGeometry(1.15, 1.3, 0.5, 18).translate(0, 2.95, 0), 1);
    solids.box({ x: X + x, z: Z - 1.9, w: 2.2, d: 2.2, minY: F, maxY: F + 3.1 });
    seats.push({ x: X + x, y: F + 3.1, z: Z - 1.9, heading: Math.PI });
  }
  vicSeat = seats[3];
  metal.at(X, F, Z);
  seat.at(X, F, Z);
  // Booths by the windows.
  for (const c of [-28, -14.5, 14.5, 28]) {
    metal.box(c, 0, 10.6, 0.7, 3.7, 0.7, 1.2).box(c, 3.95, 10.6, 5, 0.12, 8.6, 1.4);
    inner.box(c, 3.7, 10.6, 4.8, 0.26, 8.4, CREAM);
    solids.box({ x: X + c, z: Z + 10.6, w: 4.4, d: 8.2, minY: F, maxY: F + 4.05 });
    for (const s of [-1, 1]) {
      seat.box(c + s * 4.4, 1.4, 10.8, 3, 0.9, 8, 1).box(c + s * 5.8, 1.4, 10.8, 0.8, 5, 8.2, 0.8);
      for (let i = 0; i < 5; i++) seat.box(c + s * 5.33, 2.4, 7.6 + i * 1.6, 0.36, 3.6, 1.4, 1.06);
      inner.box(c + s * 4.5, 0, 10.8, 2.7, 1.4, 7.6, DARK);
      metal.box(c + s * 5.8, 6.4, 10.8, 1, 0.22, 8.3, 1.4);
      solids.box({ x: X + c + s * 4.3, z: Z + 10.8, w: 2.8, d: 8, minY: F, maxY: F + 2.2 });
      solids.box({ x: X + c + s * 5.9, z: Z + 10.8, w: 0.8, d: 8.2, minY: F, maxY: F + 6.4 });
      seats.push({ x: X + c + s * 4.2, y: F + 2.3, z: Z + 9.4, heading: -s * Math.PI / 2 });
    }
    // Lamp over each table, sugar and a menu on it.
    metal.beam([c, H, 10.6], [c, 10.8, 10.6], 0.12, 0.5);
    seat.at(X + c, F + 10, Z + 10.6).add(new THREE.ConeGeometry(1.7, 1.3, 20, 1, true), 0.8).at(X, F, Z);
    bulbs.at(X + c, F + 9.55, Z + 10.6).add(new THREE.SphereGeometry(0.5, 10, 8), 1).at(X, F, Z);
    inner.box(c - 0.6, 4.07, 13.6, 0.5, 0.9, 0.5, 0.9).box(c + 0.5, 4.07, 13.7, 1.3, 1.6, 0.12, RED);
  }
  for (const c of [-22, 0, 22]) bulbs.box(c, H - 0.25, -2, 12, 0.2, 0.8, 1);
  buildJukebox(inner, metal, tubes, bulbs, solids);

  // --- The sign ---
  const sx = X + W + 17;
  const sz = Z + D + 6;
  const sy = ground(sx, sz);
  metal.at(sx, sy, sz).box(-6, -1, 0, 1.1, 34, 1.1, 0.8).box(6, -1, 0, 1.1, 34, 1.1, 0.8);
  paint.at(sx, sy + 24, sz).box(0, 0, 0, 30, 13, 1.6, [0.09, 0.055, 0.06]).box(0, 13, 0, 30.6, 0.6, 2.2, RED).box(0, -0.6, 0, 30.6, 0.6, 2.2, RED);
  solids.box({ x: sx, z: sz, w: 13.5, d: 1.4, minY: sy, maxY: sy + 24 });
  signFace = new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const plate = new THREE.PlaneGeometry(29, 12.5);
  const faces = [0, Math.PI].map((r) => {
    const f = new THREE.Mesh(plate, signFace);
    f.position.set(sx, sy + 30.5, sz + (r ? -0.86 : 0.86));
    f.rotation.y = r;
    f.name = 'diner-sign';
    return f;
  });

  shell = new THREE.Group();
  shell.name = 'diner-shell';
  /** @type {[Mesher, THREE.Material, string, THREE.Object3D][]} */
  const all = [
    [chrome, material('steel', { vertexColors: true, tint: 0xd6dade, rough: 0.55 }), 'chrome', shell],
    [paint, material('paint', { vertexColors: true }), 'paint', shell],
    [glass, material('glass'), 'glass', shell],
    [inner, material('paint', { vertexColors: true, rough: 0.8 }), 'inside', group],
    [metal, material('steel', { vertexColors: true, tint: 0xd6dade, rough: 0.55, side: THREE.DoubleSide }), 'fittings', group],
    [seat, material('paint', { vertexColors: true, tint: 0xa3201a, rough: 0.6, side: THREE.DoubleSide }), 'seats', group],
    [stone, material('concrete', { vertexColors: true, tint: 0xd8bfa4 }), 'slab', group],
    [tubes, neon, 'neon', group],
    [bulbs, warm, 'lamps', group],
  ];
  for (const [m, mat, name, to] of all) {
    const mesh = new THREE.Mesh(m.geometry(), mat);
    mesh.name = `diner-${name}`;
    mesh.castShadow = name === 'chrome' || name === 'fittings';
    mesh.receiveShadow = !(mat instanceof THREE.MeshBasicMaterial) && name !== 'glass';
    to.add(mesh);
  }
  group.add(shell, ...faces);
  glows = [
    addGlow(X - 17, F + 11, Z + 3, 0xffb469, 320, 62),
    addGlow(X + 17, F + 11, Z + 3, 0xffb469, 320, 62),
    addGlow(sx, sy + 27, sz + 9, 0xff5a3a, 160, 60),
  ];

  for (const s of seats) {
    addInteractable({
      position: s, radius: 4.6, label: 'Sit',
      enabled: () => !isSitting() && !carrying() && s !== vicSeat,
      onInteract: () => sitOn(s),
    });
  }
  pourCoffee(group);

  // Vic, on the fourth stool, and the small gray one beside the pie.
  createNpc({ id: 'vic', position: { x: vicSeat.x, y: F + 0.1, z: vicSeat.z }, heading: vicSeat.heading, pose: 'counter' });
  const geo = await headGeometry();
  if (!geo) return;
  const small = new THREE.Mesh(geo, material('plaster', { local: true, tint: 0xa9acb0 }));
  small.position.set(X - 1.5, F + 4.65 + 1.05, Z - 6.2);
  small.scale.setScalar(1.05);
  small.rotation.y = -0.35;
  small.name = 'diner-head';
  small.castShadow = true;
  group.add(small);
  let talking = false;
  addInteractable({
    position: { x: small.position.x, y: F + 3.1, z: Z - 2.6 }, radius: 8, label: 'Talk', enabled: () => !talking && !carrying(),
    onInteract: () => {
      const talk = nextTalk(SOL.diner) ?? SOL.idle[0];
      talking = true;
      say('sol', talk.lines, { at: small.position, onDone: () => { talking = false; finishTalk(talk); }, onLeave: () => { talking = false; } });
    },
  });
}

/** Three mugs on the counter. They stay hot for as long as you need them to. */
function pourCoffee(/** @type {THREE.Group} */ group) {
  const m = new Mesher();
  m.add(new THREE.CylinderGeometry(0.62, 0.54, 1.2, 16, 1, true).translate(0, 0.6, 0), 1).add(new THREE.CircleGeometry(0.54, 16).rotateX(-Math.PI / 2).translate(0, 0.04, 0), 1);
  m.add(new THREE.TorusGeometry(0.36, 0.1, 6, 12).translate(0.78, 0.6, 0), 1);
  const cup = m.geometry();
  const brew = new THREE.CircleGeometry(0.58, 16).rotateX(-Math.PI / 2).translate(0, 1.0, 0);
  const china = material('paint', { local: true, tint: 0xf0e6d2, side: THREE.DoubleSide, vertexColors: true });
  const coffee = new THREE.MeshStandardMaterial({ color: 0x1c0d06, roughness: 0.12 });
  [-24.6, -21, -17.6].forEach((x, i) => {
    const mug = new THREE.Group();
    mug.add(new THREE.Mesh(cup, china), new THREE.Mesh(brew, coffee));
    mug.position.set(X + x, F + 4.66, Z - 5);
    mug.name = `coffee-${i + 1}`;
    group.add(mug);
    mugs.push(mug);
    addCarryable({ id: mug.name, object: mug, label: 'Coffee' });
  });
}

/** @param {Mesher} inner @param {Mesher} metal @param {Mesher} tubes @param {Mesher} bulbs @param {any} solids */
function buildJukebox(inner, metal, tubes, bulbs, solids) {
  const { x, y, z } = JUKEBOX;
  const turn = -Math.PI / 2;
  for (const m of [inner, metal, tubes, bulbs]) m.at(x, y, z, turn);
  inner.box(0, 0, 0, 5.2, 6, 3, [0.26, 0.1, 0.05]).add(new THREE.CylinderGeometry(2.6, 2.6, 3, 24, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 6, 0), 0.24);
  metal.box(0, 0.6, 1.55, 3.6, 2.6, 0.2, 1.4).box(0, 3.5, 1.7, 4.2, 0.3, 0.8, 1.5);
  bulbs.box(0, 4.1, 1.52, 3.3, 1.7, 0.08, 1);
  for (const [r, c] of [[2.25, [2.2, 0.7, 0.15]], [1.8, [1.6, 0.2, 0.7]]]) {
    const n = 14;
    const p = (/** @type {number} */ i) => { const a = (i / n) * Math.PI; return [Math.cos(a) * Number(r), 6 + Math.sin(a) * Number(r), 1.6]; };
    for (let i = 0; i < n; i++) tubes.beam(p(i), p(i + 1), 0.24, /** @type {any} */ (c));
    for (const s of [-1, 1]) tubes.box(s * Number(r), 0.8, 1.6, 0.24, 5.2, 0.24, /** @type {any} */ (c));
  }
  solids.box({ x, z, w: 3.4, d: 5.4, minY: y, maxY: y + 8.6 });
  for (const m of [inner, metal, tubes, bulbs]) m.at(X, F, Z);
  addInteractable({
    position: { x: x - 3, y, z }, radius: 6, label: 'Play',
    onInteract: () => {
      diner.song = (diner.song + 1) % 3;
      emit('mesa:song', { song: diner.song });
    },
  });
}

function signTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 440;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const tube = (/** @type {string} */ text, /** @type {string} */ font, /** @type {number} */ x, /** @type {number} */ y, /** @type {string} */ color, /** @type {string} */ core) => {
    g.font = font;
    for (const [w, a] of [[26, 0.1], [15, 0.2], [8, 0.9]]) {
      g.lineWidth = w;
      g.globalAlpha = a;
      g.strokeStyle = color;
      g.strokeText(text, x, y);
    }
    g.globalAlpha = 1;
    g.lineWidth = 3;
    g.strokeStyle = core;
    g.strokeText(text, x, y);
  };
  tube('The Late Chip', 'italic 700 142px Georgia, serif', 512, 168, '#ff4a2a', '#ffd9b8');
  tube('OPEN ALL NIGHT', '600 58px Arial, sans-serif', 512, 340, '#2fd0c0', '#d8fff8');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function updateDiner(/** @type {number} */ delta) {
  updateSeat();
  const p = state.player?.position;
  if (!p) return;
  const inside = Math.abs(p.x - X) < W + 0.5 && Math.abs(p.z - Z) < D + 0.5 && p.y > F - 2 && p.y < F + H;
  diner.inside += ((inside ? 1 : 0) - diner.inside) * (1 - Math.exp(-delta * 6));
  // From in here, the camera looks through the walls instead of at them.
  shell.visible = !inside;
  const t = env.shaderTime;
  const dusk = Math.max(env.night, env.golden * 0.7);
  // One letter's worth of bad wiring.
  const flick = Math.sin(t * 2.1) * Math.sin(t * 0.73) > 0.93 ? 0.35 + 0.3 * Math.sin(t * 60) : 1;
  signFace.opacity = (0.5 + dusk * 0.5) * flick;
  neon.color.setScalar(0.55 + dusk * 0.7);
  warm.color.setRGB(1.5, 0.98, 0.52).multiplyScalar(0.85 + dusk * 0.4);
  glows[0].power = glows[1].power = 130 + dusk * 230;
  glows[2].power = dusk * 190 * flick;
}

export const counter = { x: X - 6, y: F, z: Z - 10.4, heading: 0 };
export const booth = { x: X + 14.5 - 4.2, y: F + 2.3, z: Z + 9.4, heading: Math.PI / 2 };
export const porch = { x: X + 13, y: F - 1.2, z: Z + D + 7, heading: 0.3 };
