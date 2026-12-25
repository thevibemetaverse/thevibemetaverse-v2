// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { headGeometry } from '../horizon.js';
import { Mesher } from './cold-storage-mesher.js';
import { cold, surge } from './cold-storage-look.js';
import { addGlow } from './cold-storage-lights.js';
import { standingFigure } from './cold-storage-figure.js';
import { CX, FLOOR, GATE, HALL, ROOM, wz } from './cold-storage-plan.js';
import { valueNoise } from './cold-storage-solid.js';

/**
 * Under him: a door, a long corridor with a slow pulse in it, and the hollow. In the middle of the hollow
 * someone keeps a desk. Round the desk stands a ring of people in grey, arms out, with one place empty.
 */

const FIGURES = 24;
const RING = 38;
const BEAT = 1.32; // seconds between heartbeats
/** Uniforms of the drawers: how far open, how far gone, seconds since they flew. */
export const keep = { uOpen: { value: 0 }, uGone: { value: 0 }, uFlight: { value: -1 } };
export const DESK = { x: CX + ROOM.x, y: FLOOR, z: wz(ROOM.v) };
export const GAP = { x: DESK.x, y: FLOOR, z: DESK.z + RING };

export const SWITCH = { x: DESK.x + 9.5, y: FLOOR, z: DESK.z - 1.5 };
/** The empty chair, across the desk from him. */
export const CHAIR = { x: DESK.x + 1.8, y: FLOOR + 2.5, z: DESK.z - 6.4, heading: 0 };

/** @type {THREE.InstancedMesh} */
let fans;
/** @type {THREE.Object3D} */
let lever;
/** @type {THREE.Mesh | null} */
let paperweight = null;
/** @type {ReturnType<typeof addGlow>} */
let hallGlow;
/** @type {ReturnType<typeof addGlow>} */
let lampGlow;
const ring = { uAsk: { value: 0 }, uRun: { value: 0 }, uFull: { value: 0 }, uTime: { value: 0 } };
let running = -1;
let arrived = () => {};
export const inside = { beat: 0, lampOn: true, complete: false, left: false, pulled: 0 };

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group */
export async function buildInside(solids, group) {
  const wall = new Mesher();
  const door = new Mesher();
  const rack = new Mesher();
  const y = FLOOR;

  // --- The door: a dark slab set into his chest, stepped inward three times. ---
  const front = wz(GATE.v);
  for (const [half, deep, tall, shade] of [[33, 0, 62, 0.86], [25, 3.5, 52, 0.7], [17, 6.5, 42, 0.56]]) {
    const w = half - GATE.half;
    for (const side of [-1, 1]) door.at(CX, y - 3, front).box(side * (GATE.half + w / 2), 0, deep - 11, w, tall + 3, 22, shade);
    door.box(0, GATE.height + 3, deep - 11, half * 2, tall - GATE.height, 22, shade);
  }
  door.box(0, GATE.height + 3, -2, GATE.half * 2, 3, 14, 0.4);
  for (const side of [-1, 1]) {
    solids.box({ x: CX + side * 22, z: front - 4, w: 25, d: 30, minY: y - 10, maxY: y + 62 });
    // Ribs down the face of it, and a ledge where snow gathers.
    for (let i = 0; i < 3; i++) door.at(CX + side * (13.6 + i * 7.6), y - 3, front + [7.4, 4, 0.7][i]).box(0, 0, 0, 1.4, [38, 48, 58][i], 1.8, 0.95 - i * 0.05);
    door.at(CX + side * 21, y + 24, front + 4).box(0, 0, 0, 23.6, 1.2, 5.4, 0.9);
  }

  // --- The corridor ---
  const length = HALL.from - HALL.to;
  const mid = wz((HALL.from + HALL.to) / 2);
  wall.at(CX, y, mid);
  wall.box(0, -2, 0, HALL.half * 2 + 8, 2, length + 24, 0.3);
  wall.box(0, HALL.height, 0, HALL.half * 2 + 12, 4, length + 4, 0.2, { floor: true });
  for (const side of [-1, 1]) {
    wall.box(side * (HALL.half + 3.5), 0, 0, 5, HALL.height + 1, length + 4, 0.26);
    solids.box({ x: CX + side * (HALL.half + 3), z: mid, w: 6, d: length + 8, minY: y - 4, maxY: y + HALL.height });
    for (let i = 0; i < 9; i++) {
      const at = -length / 2 + 6 + i * ((length - 12) / 8);
      wall.box(side * (HALL.half - 0.2), 0, at, 1.6, HALL.height, 1.8, 0.34);
      if (i === 8) continue;
      const seed = 41 + i * 2.3 + side;
      rack.at(CX + side * (HALL.half + 0.5), y, mid + at + (length - 12) / 16).box(0, 0, 0, 1.4, 15.5, (length - 12) / 8 - 2.4, 0.3, { seed, sides: side < 0 ? 'X' : 'x' });
    }
    wall.box(side * 5.5, HALL.height - 1.8, 0, 2.4, 0.7, length, 0.3);
    wall.box(side * 3.4, 0, 0, 0.35, 0.18, length, 0.5);
  }
  // Ribs overhead, closer together as it goes in.
  for (let i = 0; i < 9; i++) wall.box(0, HALL.height - 1.1, -length / 2 + 6 + i * ((length - 12) / 8), HALL.half * 2, 1.2, 1.8, 0.34);

  solids.box({ x: CX, z: mid, w: HALL.half * 2 + 8, d: length + 24, minY: y - 9, maxY: y });
  solids.field({ heightAt: (px, pz, max) => (y <= max && (px - DESK.x) ** 2 + (pz - DESK.z) ** 2 < (ROOM.r + 12) ** 2 ? y : -Infinity) });

  // --- The hollow ---
  wall.at(DESK.x, y, DESK.z);
  const floor = new THREE.CylinderGeometry(ROOM.r + 13, ROOM.r + 13, 2, 72, 1).translate(0, -1, 0);
  wall.add(floor, 0.34);
  // Channels in the floor, all running to the desk.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    wall.at(DESK.x, y, DESK.z, a).box(0, 0.02, 60, 1.1, 0.12, 92, 0.14);
  }
  const racks = 34;
  /** @type {number[][]} */
  const drawers = [];
  for (let i = 0; i < racks; i++) {
    const a = (i / racks) * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.13) continue;
    const r = ROOM.r + 5;
    const h = 20 + valueNoise(i * 1.3, 2.2, 4) * 26;
    const x = DESK.x + Math.sin(a) * r;
    const z = DESK.z + Math.cos(a) * r;
    rack.at(x, y - 1, z, a).box(0, 0, 0, 19.4, h, 7, 0.3, { seed: 80 + i * 1.9, sides: 'z' });
    wall.at(x, y - 1, z, a).box(0, h, 0, 20.4, 1.2, 8, 0.24).box(-10, 0, -3.8, 1.2, h, 1, 0.26);
    solids.box({ x, z, w: 21, d: 8, minY: y - 4, maxY: y + h, yaw: a });
    for (let r = 0; r < Math.floor(h / 3.1) - 1; r++) for (let c = 0; c < 4; c++) drawers.push([x, y - 1 + 3.1 * (r + 1), z, a, (c - 1.5) * 4.7]);
  }

  // The desk: ordinary, old, too small for the room.
  const wood = new Mesher().at(DESK.x, y, DESK.z);
  wood.box(0, 3.9, 0, 9.6, 0.36, 4.8, 0.95).box(-3.5, 0, 0, 2.2, 3.9, 4.2, 0.72).box(3.5, 0, 0, 2.2, 3.9, 4.2, 0.72).box(0, 1.2, 2, 5, 2.4, 0.25, 0.7);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) wood.box(s * 3.5, 0.35 + i * 1.18, -2.16, 1.9, 1.02, 0.14, 0.86).box(s * 3.5, 0.8 + i * 1.18, -2.28, 0.6, 0.12, 0.12, 0.4);
  // A chair pushed back in a hurry.
  wood.at(DESK.x + 1.8, y, DESK.z - 6.4, 0.7).box(0, 2.2, 0, 2.7, 0.3, 2.6, 0.8).box(0, 2.5, -1.25, 2.7, 3.2, 0.26, 0.75);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) wood.box(a * 1.15, 0, b * 1.1, 0.26, 2.2, 0.26, 0.6);
  solids.box({ x: CHAIR.x, z: CHAIR.z, w: 2.7, d: 2.6, minY: y, maxY: CHAIR.y });
  // A post beside it with one switch on it, and the switch has a label.
  wood.at(SWITCH.x, y, SWITCH.z).box(0, 0, 0, 1.7, 4.1, 1.3, 0.62).box(0, 4.1, 0, 2.1, 0.3, 1.7, 0.8);
  solids.box({ x: SWITCH.x, z: SWITCH.z, w: 1.9, d: 1.5, minY: y, maxY: y + 4.4 });
  // Paper, a mug, and a row of sliders someone keeps nudging.
  wood.at(DESK.x - 2.6, y + 4.26, DESK.z - 0.4, 0.22).box(0, 0, 0, 1.6, 0.05, 2.1, [2.4, 2.3, 2.1]).box(0.4, 0.05, 0.3, 1.6, 0.04, 2.1, [2.6, 2.5, 2.3]);
  solids.box({ x: DESK.x, z: DESK.z, w: 9.6, d: 4.8, minY: y, maxY: y + 4.3 });

  const steel = new Mesher().at(DESK.x, y + 4.26, DESK.z);
  steel.box(2.1, 0, -1.2, 3.6, 0.3, 1.5, 0.4);
  for (let i = 0; i < 12; i++) steel.box(0.55 + i * 0.285, 0.3, -1.2 + (i === 7 ? 0.45 : (valueNoise(i, 1.5, 9) - 0.5) * 0.9), 0.16, 0.22, 0.26, 1.6).box(0.55 + i * 0.285, 0.3, -1.2, 0.05, 0.03, 1.2, 0.2);
  // The lamp.
  steel.box(-0.6, 0, 1.4, 1.3, 0.16, 1.3, 0.4).beam([-0.6, 0.1, 1.4], [-1.1, 2.6, 1.5], 0.12, 0.6).beam([-1.1, 2.6, 1.5], [0.2, 3.9, 0.6], 0.12, 0.6);
  steel.at(DESK.x + 0.3, y + 7.75, DESK.z + 0.5, 0, 0.35).add(new THREE.ConeGeometry(0.85, 1.0, 20, 1, true), 0.5);
  // What the desk is wired to: everything, straight up.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 1.1 + (i % 3) * 0.5;
    const from = [DESK.x - 21 + Math.cos(a) * r, y + 60, DESK.z - 7 + Math.sin(a) * r];
    steel.at(0, 0, 0).beam([DESK.x - 21 + Math.cos(a) * 0.8, y, DESK.z - 7 + Math.sin(a) * 0.8], from, 0.32, 0.3);
    steel.beam([DESK.x - 4, y + 0.1 + (i % 2) * 0.1, DESK.z - 0.8 + i * 0.2], [DESK.x - 21, y + 0.1, DESK.z - 7.6 + i * 0.2], 0.22, 0.3);
    steel.beam(from, [DESK.x - 16 + Math.cos(a) * (18 + i * 3), y + 520, DESK.z - 7 + Math.sin(a) * (18 + i * 2)], 0.4, 0.3);
  }

  const indoors = { vertexColors: true, snow: 0, dim: 0.35, rime: 0.55 };
  /** @type {[Mesher, THREE.Material, string, boolean][]} */
  const meshes = [
    [door, cold('concrete', { tint: 0xaab4c0, vertexColors: true, rime: 0.6 }), 'cold-door', false],
    [wall, cold('concrete', { ...indoors, tint: 0x828c98 }), 'cold-inside', false],
    [rack, cold('concrete', { ...indoors, tint: 0x4d545d, leds: true }), 'cold-racks', true],
    [wood, cold('wood', { ...indoors, rime: 0.08, tint: 0xc9b9a4 }), 'cold-desk', false],
    [steel, cold('steel', { ...indoors, rime: 0.1, tint: 0x9aa2aa, side: THREE.DoubleSide }), 'cold-desk-things', false],
  ];
  for (const [m, mat, name, leds] of meshes) {
    const mesh = new THREE.Mesh(m.geometry(leds), mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.1, 1.1), fog: false }));
  bulb.position.set(DESK.x + 0.36, y + 7.5, DESK.z + 0.42);
  group.add(bulb);
  lampGlow = addGlow(DESK.x + 0.4, y + 8.6, DESK.z - 0.6, 0xffb870, 210, 60);
  hallGlow = addGlow(CX, y + 15, mid, 0x8fd0ff, 0, 74);

  buildSwitch(group);
  buildDrawers(group, drawers);
  await buildFans(group, mid, length);
  await buildPaperweight(group);
  await buildRing(solids, group);
}

/** The small one gets up and goes. */
export function clearDesk() {
  inside.left = true;
  if (paperweight) paperweight.visible = false;
}

function buildSwitch(/** @type {THREE.Group} */ group) {
  const m = new Mesher();
  m.box(-0.3, 0, 0, 0.14, 1.7, 0.2, 0.9).box(0.3, 0, 0, 0.14, 1.7, 0.2, 0.9).box(0, 1.6, 0, 1.1, 0.36, 0.36, [0.7, 0.09, 0.06]);
  lever = new THREE.Mesh(m.geometry(), cold('paint', { vertexColors: true, snow: 0, rime: 0, dim: 0.35, local: true }));
  lever.position.set(SWITCH.x, FLOOR + 4.4, SWITCH.z);
  lever.name = 'switch';
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 84;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#d9d2c0';
  g.fillRect(0, 0, 256, 84);
  g.fillStyle = '#2a2622';
  g.font = '600 46px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FINISH', 128, 45);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.MeshBasicMaterial({ map, color: 0x9a9488 });
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.5), label);
    plate.position.set(SWITCH.x, FLOOR + 3.4, SWITCH.z + s * 0.67);
    plate.rotation.y = s < 0 ? Math.PI : 0;
    group.add(plate);
  }
  group.add(lever);
}

/** One drawer for everything anyone lost. They only ever open once. */
function buildDrawers(/** @type {THREE.Group} */ group, /** @type {number[][]} */ list) {
  const m = new Mesher();
  m.box(0, -0.95, -1.5, 4.3, 1.9, 3.2, 0.8, { floor: true }).box(0, -0.12, -3.2, 1.3, 0.24, 0.24, 1.5).box(0.9, 0.35, -3.13, 1.1, 0.42, 0.06, 1.9);
  const material = cold('steel', { vertexColors: true, snow: 0, rime: 0.35, dim: 0.35, tint: 0x6d767f, local: true, metal: 0.15 });
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, keep);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uOpen, uGone;\nvarying float vWarm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float mine = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
        float open = clamp(uOpen * 2.2 - mine * 1.2, 0.0, 1.0);
        transformed.z += 1.9 - open * (2.6 + mine * 1.8) + sin(open * 3.1416) * -1.2 + uGone * 3.0;
        vWarm = open * smoothstep(0.5, 0.9, normal.y) * (0.35 + 0.65 * mine);`);
    // Something warm was kept in every one.
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWarm;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.5, 0.18) * vWarm * 1.6;');
  };
  material.customProgramCacheKey = () => 'cold:drawers';
  const mesh = new THREE.InstancedMesh(m.geometry(), material, list.length);
  const o = new THREE.Object3D();
  list.forEach(([x, y, z, a, across], i) => {
    // The front of a rack faces the middle of the room.
    o.position.set(x + Math.cos(a) * across - Math.sin(a) * 3.5, y, z - Math.sin(a) * across - Math.cos(a) * 3.5);
    o.rotation.y = a;
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.name = 'cold-drawers';
  mesh.computeBoundingSphere();
  group.add(mesh);

  // What was in them, on its way home: up through his crown.
  const n = list.length;
  const from = new Float32Array(n * 3);
  list.forEach(([x, y, z, a], i) => from.set([x - Math.sin(a) * 6, y, z - Math.cos(a) * 6], i * 3));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(from, 3));
  flock = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { ...keep, uMid: { value: new THREE.Vector3(DESK.x, FLOOR, DESK.z) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uFlight; uniform vec3 uMid;
      varying float vA; varying float vTone;
      void main() {
        float r = fract(sin(float(gl_VertexID) * 78.233) * 43758.5453);
        float t = max(0.0, uFlight - r * 4.0);
        vec2 d = position.xz - uMid.xz;
        float a = t * (0.35 + r * 0.25) + sin(t * 0.8 + r * 20.0) * 0.12;
        float s = 1.0 - 0.72 * smoothstep(0.0, 11.0, t);
        vec3 p = vec3(uMid.x + (d.x * cos(a) - d.y * sin(a)) * s, position.y + t * t * (1.7 + r) + sin(t * 2.0 + r * 9.0) * 2.0, uMid.z + (d.x * sin(a) + d.y * cos(a)) * s);
        vA = smoothstep(0.0, 0.5, t) * (1.0 - smoothstep(560.0, 900.0, p.y));
        vTone = r;
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(900.0 / -v.z, 1.5, 16.0);
      }`,
    fragmentShader: `varying float vA; varying float vTone; void main() { float d = length(gl_PointCoord - 0.5) * 2.0;
      vec3 c = mix(vec3(1.0, 0.72, 0.4), vec3(0.75, 0.9, 1.0), step(0.7, vTone)); gl_FragColor = vec4(c * (exp(-d * d * 9.0) * 2.2 + exp(-d * 3.0) * 0.3) * vA * step(d, 1.0), 1.0); }`,
  }));
  flock.frustumCulled = false; // it goes where the bounding box doesn't
  flock.visible = false;
  flock.name = 'cold-flock';
  group.add(flock);
}
/** @type {THREE.Points} */
let flock;

/** Six big slow fans in the corridor's upper wall, all on one beat. */
async function buildFans(/** @type {THREE.Group} */ group, /** @type {number} */ mid, /** @type {number} */ length) {
  const m = new Mesher();
  for (let i = 0; i < 5; i++) m.at(0, 0, 0, 0, 0, (i / 5) * Math.PI * 2).box(0, 0.5, 0, 1.5, 2.7, 0.14, 0.5);
  m.at(0, 0, 0).box(0, -0.6, 0, 1.2, 1.2, 0.5, 0.4);
  fans = new THREE.InstancedMesh(m.geometry(), cold('steel', { vertexColors: true, snow: 0, dim: 0.35, tint: 0x8a9299 }), 8);
  fans.name = 'cold-fans';
  fans.userData = { mid, length };
  group.add(fans);
}

/** The same face, three inches high, on the corner of the desk. */
async function buildPaperweight(/** @type {THREE.Group} */ group) {
  const geo = await headGeometry();
  if (!geo) return;
  const mesh = new THREE.Mesh(geo, cold('plaster', { snow: 0, rime: 0, dim: 0.35, tint: 0xb9bcc0, local: true }));
  mesh.scale.setScalar(1.15);
  mesh.position.set(DESK.x + 3.4, FLOOR + 4.26 + 1.12, DESK.z + 0.9);
  mesh.rotation.y = Math.PI - 0.5;
  mesh.name = 'paperweight';
  mesh.visible = !inside.left;
  paperweight = mesh;
  group.add(mesh);
}

// --- The ring -------------------------------------------------------------------------

async function buildRing(/** @type {any} */ solids, /** @type {THREE.Group} */ group) {
  const geo = (await standingFigure()).clone();
  const count = FIGURES - 1;
  const order = new Float32Array(count);
  const material = cold('plaster', { snow: 0, rime: 0.25, dim: 0.35, tint: 0xa9aeb4, local: true });
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, ring);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aOrder;\nvarying vec3 vRing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRing = vec3(aOrder + position.x * 0.0036, position.y, abs(position.x));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uAsk, uRun, uFull, uTime;\nvarying vec3 vRing;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // Signal goes from hand to hand and stops at the empty place.
        float arms = smoothstep(7.2, 8.0, vRing.y) * (1.0 - smoothstep(8.5, 9.0, vRing.y)) * mix(0.12, 1.0, smoothstep(0.8, 4.4, vRing.z));
        float walk = fract(uTime * 0.11);
        float seek = exp(-abs(vRing.x - walk) * 26.0) * (1.0 - uFull);
        float sweep = exp(-abs(vRing.x - uRun) * 10.0) * step(0.001, uRun) * (1.0 - uFull);
        totalEmissiveRadiance += vec3(0.32, 0.78, 1.0) * arms * (seek * (0.25 + uAsk * 0.7) + sweep * 1.8 + uFull * (0.34 + 0.22 * sin(uTime * 2.4 - vRing.x * 44.0)));`);
  };
  material.customProgramCacheKey = () => 'cold:ring';
  const mesh = new THREE.InstancedMesh(geo, material, count);
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / FIGURES;
    const a = t * Math.PI * 2;
    o.position.set(DESK.x + Math.sin(a) * RING, FLOOR, DESK.z + Math.cos(a) * RING);
    o.rotation.y = a + Math.PI;
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    order[i] = t;
    solids.box({ x: o.position.x, z: o.position.z, w: 2, d: 2, minY: FLOOR, maxY: FLOOR + 10 });
  }
  geo.setAttribute('aOrder', new THREE.InstancedBufferAttribute(order, 1));
  mesh.name = 'cold-ring';
  mesh.computeBoundingSphere();
  group.add(mesh);

}

/** Light starts round the ring from your left hand. Calls back when it has come all the way to the right. */
export function runRing(/** @type {() => void} */ then) {
  if (running >= 0) return;
  running = 0;
  arrived = then;
}
export const ringRunning = () => running >= 0;
/** Whether the ring stays lit, everyone's hands joined up. */
export function lightRing(/** @type {boolean} */ lit) {
  inside.complete = lit;
  ring.uFull.value = lit ? 1 : 0;
}

const matrix = new THREE.Matrix4();
const turn = new THREE.Matrix4();
export function updateInside(/** @type {number} */ delta, /** @type {number} */ indoors) {
  // Two soft knocks, then a rest.
  const t = (env.shaderTime / BEAT) % 1;
  inside.beat = Math.exp(-(((t - 0.08) / 0.05) ** 2)) + 0.6 * Math.exp(-(((t - 0.3) / 0.06) ** 2));
  const z = state.player?.position.z ?? 0;
  if (z < wz(HALL.to + 4)) {
    // In the hollow, what falls through his crown.
    hallGlow.x = DESK.x - 14;
    hallGlow.y = FLOOR + 74;
    hallGlow.z = DESK.z + 10;
    hallGlow.reach = 190;
    hallGlow.power = 2600 + inside.beat * 500;
  } else {
    hallGlow.x = CX;
    hallGlow.y = FLOOR + 15;
    hallGlow.z = THREE.MathUtils.clamp(z - 22, wz(HALL.to), wz(HALL.from - 14));
    hallGlow.reach = 78;
    hallGlow.power = indoors > 0.01 ? 90 + inside.beat * 240 : 0;
  }
  lampGlow.power = indoors > 0.01 ? 210 : 0;
  ring.uTime.value = env.shaderTime;
  const p = state.player?.position;
  const near = p ? 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x - GAP.x, p.z - GAP.z), 6, 30) : 0;
  ring.uAsk.value += (near * 1.4 - ring.uAsk.value) * (1 - Math.exp(-delta * 3));
  surge.value *= Math.exp(-delta * 0.9);
  lever.rotation.x = -0.5 + inside.pulled * 1.35;
  if (keep.uFlight.value >= 0) keep.uFlight.value += delta;
  flock.visible = keep.uFlight.value >= 0 && keep.uFlight.value < 40;
  if (running >= 0) {
    running += delta;
    ring.uRun.value = Math.min(1, running / 3.2);
    if (running > 3.4) {
      running = -1;
      ring.uRun.value = 0;
      surge.value = 1.6;
      arrived();
    }
  }
  if (indoors > 0.01 && fans) {
    const { mid, length } = fans.userData;
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1;
      const at = mid + length / 2 - 12 - Math.floor(i / 2) * ((length - 12) / 4);
      matrix.makeRotationY(Math.PI / 2).setPosition(CX + side * (HALL.half + 0.6), FLOOR + 19.2, at);
      fans.setMatrixAt(i, matrix.multiply(turn.makeRotationZ(env.shaderTime * (0.9 + (i % 3) * 0.12) * side)));
    }
    fans.instanceMatrix.needsUpdate = true;
  }
}
