// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { gltfLoader } from './loader.js';
import { addBox, addCylinder, addSurface } from './physics.js';
import { patchLoad } from './load-field.js';
import { material } from './materials.js';
import { terrainHeight } from './terrain.js';
import { DOMES } from '../shared/land.js';
import { seededRandom } from './utils.js';
import { weather } from './weather.js';

/**
 * The picture everyone remembers: an iron tower, a cathedral, trees like lollipops, and hills
 * nobody finished. The first thing anyone sees here, and the reason the place is called the Green.
 */

const TOWER = { x: 2, z: -100.5, scale: 10 };
const CATHEDRAL = { x: 86, z: -138, turn: -0.42 };
const RUST = 0x9c4524;

/** Lollipop trees: [x, z, size]. */
const TREES = [
  [-70, -150, 1], [-118, -108, 1.25], [-38, -196, 0.9], [-150, -190, 1.1], [150, -196, 1], [-96, -46, 1.15], [168, -110, 1.2],
  [-176, -130, 0.95], [128, -58, 1.1], [186, -160, 0.9],
];

/** @type {Array<() => void>} */
const waiting = [];
let ready = false;
const air = { value: 0.12 };
/** Calls back once the tower is standing (or never arrives). */
export const onVista = (/** @type {() => void} */ cb) => { if (ready) cb(); else waiting.push(cb); };

const paint = (/** @type {THREE.BufferGeometry} */ geo, /** @type {number} */ hex, /** @type {number} */ foot = 0.72) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const { position } = g.attributes;
  g.computeBoundingBox();
  const { min, max } = /** @type {THREE.Box3} */ (g.boundingBox);
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    // Darker toward the ground: a century of weather, or a very simple shader.
    const k = foot + (1 - foot) * ((position.getY(i) - min.y) / Math.max(0.01, max.y - min.y));
    colors.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
};

/** A beaded spire: stacked swells that narrow to a colored tip. */
function spire(/** @type {number} */ r, /** @type {number} */ h, /** @type {number} */ color, /** @type {number | null} */ tip, beads = 7) {
  const profile = [new THREE.Vector2(r, 0), new THREE.Vector2(r * 1.02, h * 0.34)];
  for (let i = 0; i < beads; i++) {
    const a = i / beads;
    const at = (/** @type {number} */ k) => r * 1.06 * Math.cos(k * 1.42) ** 0.8;
    const y = h * (0.36 + a * 0.6);
    const step = (h * 0.6) / beads;
    profile.push(new THREE.Vector2(at(a) * 0.93, y), new THREE.Vector2(at(a) * 1.05, y + step * 0.4), new THREE.Vector2(at(a + 0.6 / beads), y + step * 0.85));
  }
  profile.push(new THREE.Vector2(r * 0.12, h * 0.985), new THREE.Vector2(0, h));
  const parts = [paint(new THREE.LatheGeometry(profile, 20), color)];
  if (tip) {
    parts.push(paint(new THREE.CylinderGeometry(r * 0.09, r * 0.16, h * 0.09, 8).translate(0, h * 1.02, 0), tip, 1));
    parts.push(paint(new THREE.SphereGeometry(r * 0.2, 10, 8).translate(0, h * 1.08, 0), tip, 1));
  }
  return parts;
}

/** Steep gable with an arched face, the kind they lined up in rows. */
function gable(/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ d, /** @type {number} */ color) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, h * 0.62);
  s.lineTo(0, h);
  s.lineTo(w / 2, h * 0.62);
  s.lineTo(w / 2, 0);
  const hole = new THREE.Path();
  hole.moveTo(-w * 0.2, h * 0.1);
  hole.lineTo(-w * 0.2, h * 0.5);
  hole.quadraticCurveTo(-w * 0.18, h * 0.66, 0, h * 0.74);
  hole.quadraticCurveTo(w * 0.18, h * 0.66, w * 0.2, h * 0.5);
  hole.lineTo(w * 0.2, h * 0.1);
  s.holes.push(hole);
  return paint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 1, curveSegments: 6 }), color);
}

/** Warm, weathered, and lighter than the texture alone. */
function sandstone() {
  const stone = material('plaster', { vertexColors: true, scale: 1.7 });
  stone.color.setRGB(2.3, 2.05, 1.72);
  return stone;
}

function buildCathedral() {
  const STONE = 0xb4936a;
  const PALE = 0xcbb08a;
  const DARK = 0x3b3d45;
  const TIP = 0xa63a3f;
  /** @type {THREE.BufferGeometry[]} */
  const parts = [];
  const put = (/** @type {THREE.BufferGeometry | THREE.BufferGeometry[]} */ geo, x = 0, y = 0, z = 0, turn = 0) => {
    for (const g of Array.isArray(geo) ? geo : [geo]) parts.push(g.rotateY(turn).translate(x, y, z));
  };
  // Plinth: a worn slab with a colonnade under its open side.
  const slab = new THREE.CylinderGeometry(47, 49, 4, 8, 1).rotateY(Math.PI / 8).scale(1.25, 1, 0.95);
  put(paint(slab, 0xb4b0a3, 0.8), 0, 0, 0);
  // Nave, transept, and dark glass between the buttresses.
  put(paint(new THREE.BoxGeometry(27, 34, 60), STONE), 0, 19, -2);
  put(paint(new THREE.BoxGeometry(56, 27, 20), STONE), 0, 15.5, -6);
  put(paint(new THREE.CylinderGeometry(0.4, 19.5, 13, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 2.2), DARK, 0.8), 0, 42, -2);
  for (const z of [-26, -17, 5, 14]) {
    for (const side of [-1, 1]) {
      put(paint(new THREE.BoxGeometry(0.6, 21, 5), DARK), side * 13.7, 19, z);
      put(paint(new THREE.BoxGeometry(4, 27, 1.8), PALE), side * 15.4, 15, z + 4.4);
      put(paint(new THREE.ConeGeometry(1.7, 8, 8), PALE), side * 15.6, 32, z + 4.4);
    }
  }
  // The front: three tiers of gables climbing between four beaded towers.
  for (let tier = 0; tier < 3; tier++) {
    const n = 5 - tier;
    for (let i = 0; i < n; i++) put(gable(6.6, 23 - tier * 1.5, 3, tier % 2 ? STONE : PALE), (i - (n - 1) / 2) * 6.8, 2 + tier * 12, 32 - tier * 3.4);
  }
  for (const [x, z, h] of [[-11.5, 25, 70], [-4.2, 22, 82], [4.2, 22, 84], [11.5, 25, 72]]) put(spire(4.5, h, STONE, TIP), x, 2, z);
  // Side fronts, thinner and darker, one of them never finished.
  for (const side of [-1, 1]) {
    for (const [dx, dz, h] of [[0, -11, 52], [3, -7, 60], [3, -3, side > 0 ? 58 : 34], [0, 1, 50]]) put(spire(2.6, h, side > 0 ? 0x8d7f6a : STONE, side > 0 ? DARK : null, 6), side * (28 + dx), 2, dz);
    for (let i = 0; i < 3; i++) put(gable(5.2, 24, 2, PALE), side * 28.6, 2, -9 + i * 5, side * Math.PI / 2);
  }
  // The great spire over the crossing, and its cross.
  put(spire(8.2, 112, 0xa8875f, null, 9), 0, 6, -8);
  for (const [x, z] of [[-9, -17], [9, -17], [-9, 1], [9, 1]]) put(spire(3.9, 74, STONE, TIP, 6), x, 6, z);
  put(paint(new THREE.BoxGeometry(0.9, 13, 0.9), 0x6d6455, 1), 0, 123, -8);
  put(paint(new THREE.BoxGeometry(7, 1, 1), 0x6d6455, 1), 0, 125.5, -8);
  put(paint(new THREE.BoxGeometry(1, 1, 7), 0x6d6455, 1), 0, 125.5, -8);
  // Apse chapels and the low cloister wall with its sawtooth roof.
  for (const [x, z] of [[-21, 33], [21, 33], [-24, -32], [24, -32]]) {
    put(paint(new THREE.CylinderGeometry(6.4, 6.8, 9, 16), PALE), x, 6.5, z);
    put(paint(new THREE.LatheGeometry([[6.9, 0], [6, 4], [4, 7.5], [1.4, 10.5], [0, 12]].map(([a, b]) => new THREE.Vector2(a, b)), 16), PALE), x, 11, z);
    put(paint(new THREE.SphereGeometry(0.8, 8, 6), TIP, 1), x, 23.6, z);
  }
  put(paint(new THREE.BoxGeometry(76, 8, 2), STONE), 0, 6, 40.5);
  for (let i = 0; i < 19; i++) put(paint(new THREE.CylinderGeometry(0.1, 2.7, 3.6, 4, 1).rotateY(Math.PI / 4).scale(0.74, 1, 0.6), DARK, 1), -36 + i * 4, 11.8, 40.5);
  for (const x of [-39, 39]) {
    put(paint(new THREE.CylinderGeometry(3.5, 3.7, 11, 14), STONE), x, 7.5, 40.5);
    put(paint(new THREE.ConeGeometry(4, 7.5, 14), DARK, 0.8), x, 16.6, 40.5);
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), sandstone());
  mesh.name = 'cathedral';
  mesh.castShadow = mesh.receiveShadow = true;
  const y = terrainHeight(CATHEDRAL.x, CATHEDRAL.z);
  mesh.position.set(CATHEDRAL.x, y - 0.6, CATHEDRAL.z);
  mesh.rotation.y = CATHEDRAL.turn;
  state.scene?.add(mesh);
  addCylinder({ x: CATHEDRAL.x, z: CATHEDRAL.z, r: 42, minY: y - 5, maxY: y + 60 });
}

/** Height of the domes at (x, z), or 0. */
function domeHeight(/** @type {number} */ x, /** @type {number} */ z) {
  let top = 0;
  for (const [cx, cz, r, h] of DOMES) {
    const k = 1 - ((x - cx) ** 2 + (z - cz) ** 2) / (r * r);
    if (k > 0) top = Math.max(top, h * Math.sqrt(k) - h * 0.12);
  }
  return top;
}

function buildDomes() {
  const parts = DOMES.map(([x, z, r, h]) => new THREE.SphereGeometry(1, 72, 26, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(r, h, r).translate(x, -h * 0.12, z));
  const material = patchLoad(new THREE.MeshStandardMaterial({ color: 0x92d088, roughness: 1 }));
  const load = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    load(shader, renderer);
    shader.uniforms.uAir = air;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uAir;')
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.rgb = mix(gl_FragColor.rgb, airColor(normalize(vAir)), airAmount(vAir) * uAir);\n#endif');
    // Felt: a fine nap, soft shade where one hill meets the next.
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec3 cell = floor(vLoad * 1.6);
      float nap = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.5);
      float far = clamp(fwidth(vLoad.x) + fwidth(vLoad.y), 0.0, 1.0);
      diffuseColor.rgb *= 1.0 + (nap - 0.5) * 0.09 * (1.0 - far);
      // By evening they are only hills.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))) * vec3(0.72, 0.86, 0.8) * 0.6, smoothstep(0.35, 1.2, uAir) * 0.85);
      diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-6.0, 46.0, vLoad.y));`);
  };
  const mesh = new THREE.Mesh(mergeGeometries(parts), material);
  mesh.name = 'domes';
  mesh.receiveShadow = true;
  state.scene?.add(mesh);
  addSurface({ heightAt: (/** @type {number} */ x, /** @type {number} */ z) => domeHeight(x, z) || -Infinity });
}

function plantLollipops() {
  const crown = paint(new THREE.IcosahedronGeometry(6.4, 4).scale(1, 0.94, 1).translate(0, 19, 0), 0x3f9a35, 0.55);
  const trunk = paint(new THREE.CylinderGeometry(0.42, 0.7, 14, 8).translate(0, 7, 0), 0x5b4a38);
  const twig = paint(new THREE.CylinderGeometry(0.2, 0.34, 5, 6).rotateZ(0.6).translate(-1.3, 11.6, 0), 0x5b4a38);
  const geo = /** @type {THREE.BufferGeometry} */ (mergeGeometries([crown, trunk, twig]));
  const mesh = new THREE.InstancedMesh(geo, patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })), TREES.length);
  const rand = seededRandom(7);
  const m = new THREE.Matrix4();
  TREES.forEach(([x, z, s], i) => {
    const y = terrainHeight(x, z);
    m.makeRotationY(rand() * 6.28).scale(new THREE.Vector3(s, s, s)).setPosition(x, y, z);
    mesh.setMatrixAt(i, m);
    addCylinder({ x, z, r: 0.9 * s, minY: y, maxY: y + 14 * s });
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'lollipops';
  mesh.computeBoundingSphere();
  state.scene?.add(mesh);
}

async function raiseTower() {
  const { scene } = await gltfLoader.loadAsync('assets/models/eiffel_tower.glb');
  const iron = patchLoad(new THREE.MeshStandardMaterial({ color: RUST, roughness: 0.62, metalness: 0.25 }));
  scene.traverse((o) => {
    const mesh = /** @type {any} */ (o);
    if (!mesh.isMesh) return;
    mesh.material = iron;
    mesh.castShadow = mesh.receiveShadow = true;
  });
  scene.name = 'iron-tower';
  scene.position.set(TOWER.x, terrainHeight(TOWER.x, TOWER.z), TOWER.z);
  scene.rotation.y = -Math.PI / 2;
  scene.scale.setScalar(TOWER.scale);
  state.scene?.add(scene);
}

/** The hills stay crisp in the picture and sink into the night like everything else. */
export function updateVista() {
  air.value = env.staged > 0 ? 0.12 : 0.35 + Math.max(env.night, env.unloaded, env.golden * 0.7, weather.rain * 0.8);
}

export function initVista() {
  buildDomes();
  buildCathedral();
  plantLollipops();
  raiseTower().catch((err) => console.warn('[vista]', err)).finally(() => {
    ready = true;
    for (const cb of waiting.splice(0)) cb();
  });
}
