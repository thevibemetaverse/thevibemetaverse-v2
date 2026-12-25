// @ts-check
import * as THREE from 'three';
import { env } from '../env.js';
import { state } from '../state.js';
import { emit, on } from '../bus.js';
import { addBroadcastTarget } from '../broadcast.js';
import { addCarryable, carrying } from '../carry.js';
import { playSfx } from '../audio.js';
import { patchLoad } from '../load-field.js';
import { getNoiseMap } from '../terrain.js';
import { BIOME } from '../../shared/land.js';
import { Mesher } from './cold-storage-mesher.js';
import { addHeat, cold } from './cold-storage-look.js';
import { addGlow } from './cold-storage-lights.js';
import { steamPower } from './cold-storage-air.js';
import { standingFigure } from './cold-storage-figure.js';
import { AISLE, CHIN, CX, CZ, DEAD_END, FLOOR, GATE, STACKS, coldHeight, wz } from './cold-storage-plan.js';
import { valueNoise } from './cold-storage-solid.js';

/**
 * Warmth. Embers are carried; exhaust stacks answer someone standing by them with their arms out.
 * Either melts ice. One stack alone isn't quite enough for the door: it freezes over again while you think.
 */

/** Melted this far, a block lets you through and stays open. */
const OPEN = 0.72;
const REFREEZE = 0.012;
const STACK_SECONDS = 14;
/** Someone who has looked at the ice this long without an idea is offered one. */
const AT_A_LOSS = 7;
let waited = 0;

/** @typedef {{ x: number, z: number, y: number, melt: number, heat: number, open: boolean, uniform: { value: number }, clear: () => void, socket: { x: number, z: number } | null, id: string, mesh: THREE.Object3D }} Ice */
/** @type {Ice[]} */
export const ices = [];
/** @typedef {{ x: number, y: number, z: number, power: number, linked: number, heat: THREE.Vector4, glow: ReturnType<typeof addGlow>, base: number }} Stack */
/** @type {Stack[]} */
export const stacks = [];
/** @typedef {{ object: THREE.Group, heat: THREE.Vector4, glow: ReturnType<typeof addGlow>, coil: THREE.Mesh, seated: boolean }} Ember */
/** @type {Ember[]} */
const embers = [];

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group */
export async function buildHeat(solids, group) {
  buildStacks(solids, group);

  // The door under his chin.
  const gate = iceBlock({ id: 'door', x: CX, y: FLOOR - 1, z: wz(GATE.v - 2), w: GATE.half * 2 + 3, h: GATE.height + 4, d: 7, seed: 3 });
  gate.socket = { x: CX - 6.5, z: wz(GATE.v + 13) };
  solidUntilMelted(solids, gate, GATE.half * 2 + 2, 7, GATE.height + 4);
  addBroadcastTarget({ position: { x: CX, y: FLOOR, z: wz(GATE.v + 8) }, radius: 20, label: 'Hold', enabled: () => waited > AT_A_LOSS && !gate.open && !carrying(), onDone: () => {} });
  const cradle = new Mesher().at(gate.socket.x, FLOOR, gate.socket.z);
  cradle.box(0, 0, 0, 2.6, 0.5, 2.6, 0.5);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) cradle.beam([a * 0.5, 0.4, b * 0.5], [a * 1.15, 2.7, b * 1.15], 0.28, 0.6);
  const iron = new THREE.Mesh(cradle.geometry(), cold('steel', { vertexColors: true, snow: 0.3, tint: 0x7a6a60 }));
  iron.castShadow = true;
  group.add(gate.mesh, iron);

  // At the end of the way that goes nowhere: someone who has been here a while.
  const [ex, ev] = DEAD_END[DEAD_END.length - 1];
  const ey = coldHeight(ex, ev);
  const block = iceBlock({ id: 'statue', x: CX + ex, y: ey - 1.5, z: wz(ev), w: 15, h: 16, d: 8, seed: 11, clear: 0.5 });
  solidUntilMelted(solids, block, 14, 7, 15);
  const figure = new THREE.Mesh(await standingFigure(), cold('plaster', { snow: 0.35, rime: 0.7, tint: 0x8b9096, local: true }));
  figure.position.set(CX + ex, ey, wz(ev));
  figure.rotation.y = 0.35;
  figure.castShadow = true;
  group.add(block.mesh, figure);

  // Two embers: one in the open by the first warm stack, one further up for whoever comes that way first.
  addEmber(group, 'ember-1', STACKS[2][0] - 7, STACKS[2][1] - 3);
  addEmber(group, 'ember-2', STACKS[4][0] + 8, STACKS[4][1] + 9);

  // Things worth carrying off.
  addSeed(group, 'ice-seed-1', CX + ex + 7, ey + 0.4, wz(ev + 7), BIOME.ICE);
  const [ax, av] = AISLE[Math.floor(AISLE.length * 0.42)];
  addSeed(group, 'ice-seed-2', CX + ax + 19, coldHeight(ax + 19, av) + 0.3, wz(av), BIOME.ICE);
  addSeed(group, 'stone-seed', CX + CHIN.x - 22, CHIN.y + 0.7, wz(CHIN.v - 8), BIOME.STONE);

  on('broadcast:done', ({ x, z, linked }) => {
    for (const s of stacks) {
      if (Math.hypot(s.x - x, s.z - z) > 30) continue;
      s.power = 1;
      s.linked = linked;
      playSfx('whale', { position: { x: s.x, y: s.y, z: s.z }, volume: 0.35, pitch: 0.5 });
      emit('cold:stack', { x: s.x, z: s.z, linked });
    }
  });
}

/** @param {any} solids @param {Ice} ice */
function solidUntilMelted(solids, ice, /** @type {number} */ w, /** @type {number} */ d, /** @type {number} */ h) {
  ice.clear = solids.box({ x: ice.x, z: ice.z, w, d, minY: ice.y - 4, maxY: ice.y + h });
}

// --- Stacks -------------------------------------------------------------------------

function buildStacks(/** @type {any} */ solids, /** @type {THREE.Group} */ group) {
  const m = new Mesher();
  const hot = new Mesher();
  STACKS.forEach(([x, v, s]) => {
    const y = coldHeight(x, v);
    m.at(CX + x, y - 6, wz(v));
    m.add(new THREE.CylinderGeometry(4.2 * s, 4.9 * s, 9, 20).translate(0, 4.5, 0), 0.5);
    m.add(new THREE.CylinderGeometry(3.4 * s, 3.6 * s, 12 * s, 20, 1, true).translate(0, 6 + 6 * s, 0), 0.62);
    m.add(new THREE.CylinderGeometry(4.1 * s, 4.1 * s, 0.9, 20).translate(0, 6 + 5 * s, 0), 0.45);
    m.add(new THREE.CylinderGeometry(3.95 * s, 3.95 * s, 1.1, 20, 1, true).translate(0, 5.6 + 12 * s, 0), 0.45);
    // Louvres near the foot, with the heat showing through.
    for (let i = 0; i < 5; i++) {
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.4;
        m.at(CX + x + Math.sin(a) * 3.75 * s, y + 0.7 + i * 0.95 * s, wz(v) + Math.cos(a) * 3.75 * s, a, 0.5).box(0, 0, 0, 3.4 * s, 0.2, 1, 0.35);
        hot.at(CX + x + Math.sin(a) * 3.62 * s, y + 0.6 + i * 0.95 * s, wz(v) + Math.cos(a) * 3.62 * s, a).box(0, 0, 0, 3 * s, 0.5, 0.1, 1);
      }
    }
    solids.box({ x: CX + x, z: wz(v), w: 8 * s, d: 8 * s, minY: y - 6, maxY: y + 6 + 12 * s });
    stacks.push({ x: CX + x, y, z: wz(v), power: 0, linked: 0, base: 17 * s, heat: addHeat(CX + x, wz(v), 17 * s), glow: addGlow(CX + x, y + 5, wz(v) + 7 * s, 0xff9a52, 60, 42) });
  });
  const mesh = new THREE.Mesh(m.geometry(), cold('steel', { tint: 0x8b7f78, vertexColors: true, snow: 0.2, rime: 0.2, side: THREE.DoubleSide }));
  mesh.name = 'cold-stacks';
  mesh.castShadow = mesh.receiveShadow = true;
  const lit = new THREE.Mesh(hot.geometry(), heatMaterial);
  lit.name = 'cold-vents';
  group.add(mesh, lit);
}
const heatMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.52, 0.16) });

// --- Ice -------------------------------------------------------------------------------

/**
 * A block of old ice. It thins from the edges in, and holes open where it was weakest.
 * @param {{ id: string, x: number, y: number, z: number, w: number, h: number, d: number, seed: number, clear?: number }} o clear: how much you can see through it
 * @returns {Ice}
 */
function iceBlock({ id, x, y, z, w, h, d, seed, clear = 0.08 }) {
  const geo = new THREE.BoxGeometry(w, h, d, Math.round(w / 1.1), Math.round(h / 1.1), Math.max(3, Math.round(d / 1.6))).translate(0, h / 2, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    const py = p.getY(i);
    const pz = p.getZ(i);
    const lump = valueNoise(px / 5 + seed, py / 7, seed) - 0.3;
    const crisp = valueNoise(px / 1.7 + seed, py / 4.6, seed + 1) - 0.5;
    const crown = 1 - Math.max(0, py / h - 0.75) * (1 + lump);
    p.setXYZ(i, px * crown + crisp * 0.4, py + (py > h * 0.7 ? lump * 3 : 0), pz * (0.75 + lump * 0.9) + Math.sign(pz) * crisp * 1.2);
  }
  // Faceted, like something that cracked and froze again.
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const uniform = { value: 0 };
  const m = new THREE.MeshStandardMaterial({ color: 0x9cc4d2, roughness: 0.16, metalness: 0, transparent: true, envMapIntensity: 1.1 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uMelt: uniform, uNoiseMap: { value: getNoiseMap() } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vIce;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvIce = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIce;\nuniform float uMelt;\nuniform sampler2D uNoiseMap;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec4 deep = texture2D(uNoiseMap, vIce.xy / 31.0 + vIce.z * 0.02);
        vec4 vein = texture2D(uNoiseMap, vec2(vIce.x / 9.0 + vIce.z * 0.05, vIce.y / 44.0));
        // Melts from the middle of the way out.
        float hold = deep.g * 0.5 + deep.r * 0.25 + 0.42 * length(vec2(vIce.x / ${(w * 0.5).toFixed(2)}, (vIce.y - ${(h * 0.3).toFixed(2)}) / ${(h * 0.62).toFixed(2)}));
        float rest = hold - uMelt * 1.35 + 0.02;
        if (uMelt > 0.001 && rest < 0.0) discard;
        float wet = (1.0 - smoothstep(0.0, 0.16, rest)) * step(0.001, uMelt);
        vec3 look = normalize(vViewPosition);
        diffuseColor.rgb = mix(vec3(0.035, 0.10, 0.15), vec3(0.42, 0.62, 0.70), smoothstep(0.35, 0.85, vein.g * 0.7 + deep.b * 0.4));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.88, 0.94), wet * 0.7);
        diffuseColor.a = mix(${(1 - clear).toFixed(2)}, 1.0, smoothstep(0.55, 0.9, vein.g));`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // Something is lit on the other side.
        totalEmissiveRadiance += vec3(0.5, 0.2, 0.06) * exp(-length(vec2(vIce.x * 0.22, (vIce.y - 7.0) * 0.13))) * ${id === 'door' ? '1.5' : '0.0'} * (1.0 - vein.g * 0.6);
        totalEmissiveRadiance += vec3(0.03, 0.09, 0.12) * (0.4 + deep.g);`);
  };
  m.customProgramCacheKey = () => `cold:ice:${id}`;
  const mesh = new THREE.Mesh(flat, patchLoad(m));
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  mesh.name = `cold-ice-${id}`;
  /** @type {Ice} */
  const ice = { id, x, y, z, melt: 0, heat: 0, open: false, uniform, clear: () => {}, socket: null, mesh };
  ices.push(ice);
  return ice;
}

// --- Embers ---------------------------------------------------------------------------

/** @type {THREE.BufferGeometry} */
let cage;
function addEmber(/** @type {THREE.Group} */ group, /** @type {string} */ id, /** @type {number} */ x, /** @type {number} */ v) {
  if (!cage) {
    const m = new Mesher();
    for (const y of [-1.25, 1.05]) m.at(0, 0, 0).add(new THREE.CylinderGeometry(1.15, 1.25, 0.28, 12).translate(0, y, 0), 0.5);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      m.beam([Math.cos(a) * 1.08, -1.2, Math.sin(a) * 1.08], [Math.cos(a) * 1.02, 1.1, Math.sin(a) * 1.02], 0.17, 0.42);
    }
    m.add(new THREE.TorusGeometry(0.62, 0.09, 6, 14).translate(0, 1.75, 0), 0.6);
    cage = m.geometry();
  }
  const object = new THREE.Group();
  const shell = new THREE.Mesh(cage, cold('steel', { vertexColors: true, snow: 0, rime: 0, tint: 0x6d5d54, local: true }));
  shell.castShadow = true;
  const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.72, 1.9, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.85, 0.24) }));
  object.add(shell, coil);
  object.position.set(CX + x, coldHeight(x, v) + 1.4, wz(v));
  object.name = id;
  group.add(object);
  /** @type {Ember} */
  const ember = { object, coil, heat: addHeat(CX + x, wz(v), 13), glow: addGlow(object.position.x, object.position.y + 2, object.position.z, 0xff8a3c, 130, 46), seated: false };
  embers.push(ember);
  addCarryable({
    id, object, label: 'Pick up',
    socket: () => {
      const door = ices[0];
      if (door.open || embers.some((e) => e.seated) || !door.socket) return null;
      const at = door.socket;
      return { position: { x: at.x, y: FLOOR + 2, z: at.z }, radius: 9, label: 'Set it down', onPlace: () => { ember.seated = true; object.position.set(at.x, FLOOR + 2.7, at.z); object.rotation.y = 0; } };
    },
  });
  on('carry:pick', (e) => { if (e.id === id) ember.seated = false; });
}

function addSeed(/** @type {THREE.Group} */ group, /** @type {string} */ id, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ biome) {
  const m = new Mesher();
  if (biome === BIOME.ICE) {
    for (let i = 0; i < 6; i++) {
      const r = (/** @type {number} */ s) => valueNoise(i * 3.7 + x, s * 5.1, 21);
      m.at((r(1) - 0.5) * 1.3, -0.5, (r(2) - 0.5) * 1.3, r(3) * 6, (r(4) - 0.5) * 1.1, (r(5) - 0.5) * 1.1).add(new THREE.CylinderGeometry(0.05, 0.42 + r(6) * 0.25, 1.6 + r(7) * 1.7, 6).translate(0, 1, 0), 1);
    }
  } else {
    m.at(0, 0, 0).add(new THREE.IcosahedronGeometry(1.15, 0).scale(1.2, 0.7, 0.9), 1).at(0.5, 0.4, 0.1, 0.8, 0.3).add(new THREE.IcosahedronGeometry(0.7, 0), 0.85);
  }
  const material = biome === BIOME.ICE
    ? patchLoad(new THREE.MeshStandardMaterial({ color: 0x8fc3d6, roughness: 0.08, emissive: 0x16394a, emissiveIntensity: 0.9 }))
    : cold('rock', { tint: 0xa9a9a6, snow: 0.3, local: true });
  const mesh = new THREE.Mesh(m.geometry(), material);
  mesh.castShadow = true;
  mesh.position.set(x, y, z);
  mesh.name = id;
  group.add(mesh);
  addCarryable({ id, object: mesh, label: 'Pick up', biome });
}

// --- Every frame -----------------------------------------------------------------------

export function updateHeat(/** @type {number} */ delta) {
  const flicker = 0.9 + 0.1 * Math.sin(env.shaderTime * 9.3) * Math.sin(env.shaderTime * 5.1);
  let warmest = 0;
  stacks.forEach((s, i) => {
    s.power = Math.max(0, s.power - delta / (STACK_SECONDS * (1 + Math.min(1, s.linked))));
    const k = Math.min(1, s.power * 4);
    s.heat.z += (s.base + k * (30 + s.linked * 14) - s.heat.z) * (1 - Math.exp(-delta * 0.8));
    s.glow.power = (38 + k * 420) * flicker;
    steamPower[i] += (k - steamPower[i]) * (1 - Math.exp(-delta * 2));
    warmest = Math.max(warmest, k);
  });
  heatMaterial.color.setRGB(1.35, 0.44, 0.13).multiplyScalar((1 + warmest * 1.6) * flicker);
  const p = state.player?.position;
  waited = p && !doorIsOpen() && Math.hypot(p.x - ices[0].x, p.z - ices[0].z) < 28 ? waited + delta : 0;
  const held = carrying();
  for (const e of embers) {
    const { x, y, z } = e.object.position;
    e.heat.x = x;
    e.heat.y = z;
    e.glow.x = x;
    e.glow.y = y + 1.8;
    e.glow.z = z;
    e.glow.power = (held?.object === e.object ? 105 : 130) * flicker;
  }
  for (const ice of ices) {
    if (ice.open && ice.melt >= 1.2) continue;
    let rate = 0;
    for (const e of embers) {
      const d = Math.hypot(e.object.position.x - ice.x, e.object.position.z - ice.z);
      if (d < 22) rate += e.seated ? 0.12 : 0.055 * (1 - THREE.MathUtils.smoothstep(d, 12, 22));
    }
    // Anything hot will do. There is a place that pours it.
    if (held?.id.startsWith('coffee') && Math.hypot(held.object.position.x - ice.x, held.object.position.z - ice.z) < 16) rate += 0.075;
    for (const s of stacks) if (s.power > 0 && Math.hypot(s.x - ice.x, s.z - ice.z) < s.heat.z) rate += 0.036 * (1 + s.linked * 1.6);
    if (ice.open) rate = Math.max(rate, 0.12);
    ice.melt = Math.max(0, ice.melt + (rate || -REFREEZE) * delta);
    ice.uniform.value = ice.melt;
    if (!ice.open && ice.melt > OPEN) {
      ice.open = true;
      ice.clear();
      playSfx('star', { position: ice, volume: 0.5, pitch: 0.5 });
      emit('cold:melted', { id: ice.id });
    }
    ice.mesh.visible = ice.melt < 1.15;
  }
}

export const doorIsOpen = () => ices[0]?.open ?? false;
export { CZ };
