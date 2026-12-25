// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { emit } from '../bus.js';
import { addBroadcastTarget } from '../broadcast.js';
import { HEAD, headGeometry, setHeadShare, setHeadWake } from '../horizon.js';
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
export const DESK = { x: CX + ROOM.x, y: FLOOR, z: wz(ROOM.v) };
const GAP = { x: DESK.x, y: FLOOR, z: DESK.z + RING };

/** @type {THREE.InstancedMesh} */
let fans;
/** @type {ReturnType<typeof addGlow>} */
let hallGlow;
/** @type {ReturnType<typeof addGlow>} */
let lampGlow;
const ring = { uAsk: { value: 0 }, uRun: { value: 0 }, uFull: { value: 0 }, uTime: { value: 0 } };
let running = -1;
export const inside = { beat: 0, lampOn: true, complete: false };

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
  }

  // The desk: ordinary, old, too small for the room.
  const wood = new Mesher().at(DESK.x, y, DESK.z);
  wood.box(0, 3.9, 0, 9.6, 0.36, 4.8, 0.95).box(-3.5, 0, 0, 2.2, 3.9, 4.2, 0.72).box(3.5, 0, 0, 2.2, 3.9, 4.2, 0.72).box(0, 1.2, 2, 5, 2.4, 0.25, 0.7);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) wood.box(s * 3.5, 0.35 + i * 1.18, -2.16, 1.9, 1.02, 0.14, 0.86).box(s * 3.5, 0.8 + i * 1.18, -2.28, 0.6, 0.12, 0.12, 0.4);
  // A chair pushed back in a hurry.
  wood.at(DESK.x + 1.8, y, DESK.z - 6.4, 0.7).box(0, 2.2, 0, 2.7, 0.3, 2.6, 0.8).box(0, 2.5, -1.25, 2.7, 3.2, 0.26, 0.75);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) wood.box(a * 1.15, 0, b * 1.1, 0.26, 2.2, 0.26, 0.6);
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
    const from = [DESK.x + Math.cos(a) * r, y + 60, DESK.z - 15 + Math.sin(a) * r];
    steel.at(0, 0, 0).beam([DESK.x + Math.cos(a) * 0.8, y, DESK.z - 15 + Math.sin(a) * 0.8], from, 0.32, 0.3);
    steel.beam(from, [DESK.x + Math.cos(a) * (18 + i * 3), y + 520, DESK.z - 15 + Math.sin(a) * (18 + i * 2)], 0.4, 0.3);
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

  await buildFans(group, mid, length);
  await buildPaperweight(group);
  await buildRing(solids, group);
}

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

  addBroadcastTarget({
    position: GAP, radius: 5.5, label: 'Hold',
    enabled: () => !inside.complete && running < 0,
    onDone: () => {
      running = 0;
      emit('cold:ring');
    },
  });
  if (remembered()) finish(true);
}

const KEY = 'vibe:cold-ring';
const remembered = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** The circle closes: light goes up the cable, his eyes fill, and most of his crown arrives. */
function finish(/** @type {boolean} */ quietly) {
  inside.complete = true;
  ring.uFull.value = 1;
  setHeadWake(1);
  setHeadShare(0.8);
  if (quietly) return;
  try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked */ }
  emit('cold:woken');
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
  if (running >= 0) {
    running += delta;
    ring.uRun.value = Math.min(1, running / 3.2);
    if (running > 3.4) {
      running = -1;
      surge.value = 1.6;
      finish(false);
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

export const HEAD_ROOM = HEAD;
