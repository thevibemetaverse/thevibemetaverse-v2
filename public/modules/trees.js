// @ts-check
/**
 * Every tree, bush and boulder, in the Green and along the streets. Each species is one instanced mesh up close and
 * one light one far away, filled with whatever stands nearest the player. Where things grow is worked out from
 * coordinates, so everyone sees the same tree in the same place.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { addCylinder } from './physics.js';
import { seededRandom } from './utils.js';
import { ZONES } from './constants.js';
import { patchLoad, tileBiome } from './load-field.js';
import { coastDistance, inZone, lawnAmount, paintShade, pathAmount, terrainHeight, terrainUniforms, tramStop } from './terrain.js';
import { FIRST_MAST, HILLTOP, OLD_TREE } from './green-places.js';
import { growTree, leafAtlas } from './tree-shapes.js';
import { material } from './materials.js';
import { WIND_GLSL, weatherUniforms } from './weather.js';
import { keyDir, palette } from './sky.js';
import { BIOME, GREEN_RADIUS, LOTS, TILE, lotAt, regionAt, segmentAt } from '../shared/land.js';

/**
 * @typedef {import('./tree-shapes.js').Species | 'rock'} Kind
 * @typedef {{ kind: Kind, x: number, y: number, z: number, scale: number, yaw: number, tint: THREE.Color, d: number }} Plant
 */

/** Room per species, near and far, by quality. */
const ROOM = { low: [10, 40], medium: [22, 110], high: [44, 190] };
/** Full detail within this distance. */
const NEAR = { low: 60, medium: 105, high: 170 };
const FAR = { low: 420, medium: 720, high: 1000 };
const FOREST = { low: 74, medium: 122, high: 160 };
/** Trunk radius at scale 1, for walking into. */
const TRUNK = { oak: 1.5, ash: 1.1, birch: 0.65, pine: 1.1, ancient: 4, shrub: 0, rock: 0 };
/** How wide a shade each one throws on the ground. */
const SHADE = { oak: 17, ash: 13, birch: 8, pine: 11, ancient: 30, shrub: 5, rock: 2.4 };
/** @type {Record<Exclude<Kind, 'rock'>, string[]>} */
const FOLIAGE = {
  oak: ['#46602a', '#53692d', '#3c5628', '#66702f'],
  ash: ['#5d7634', '#6d7e39', '#54703a', '#84813c'],
  birch: ['#7f8f42', '#97934a', '#6f8444', '#ab9648'],
  pine: ['#2b4530', '#304b36', '#26402f', '#3a4f34'],
  shrub: ['#4c6431', '#5f6f39', '#6c7040', '#435c34'],
  ancient: ['#5f6f31'],
};

const uniforms = { uToSun: { value: keyDir }, uThrough: { value: new THREE.Color() } };

/** @type {Map<string, THREE.InstancedMesh>} */
const meshes = new Map();
/** Stands in the Green for good. @type {Plant[]} */
const rooted = [];
/** Along streets and on ground people loaded; replaced as the player moves. @type {Plant[]} */
let wild = [];
/** @type {Array<() => void>} */
let wildWalls = [];
const scatterAt = new THREE.Vector3(1e9, 0, 0);
const sortAt = new THREE.Vector3(1e9, 0, 0);
let stale = true;

export function createTrees() {
  plantGreen();
  on('land:ready', () => { stale = true; });
  on('land:loaded', () => { stale = true; });
  // Shapes take a moment to grow; the ground shows first.
  setTimeout(growAll, 0);
}

export function updateTrees() {
  uniforms.uThrough.value.copy(palette.key).multiplyScalar(palette.keyPower / Math.PI);
  const p = state.player?.position;
  if (!p || !meshes.size) return;
  if (stale || Math.hypot(p.x - scatterAt.x, p.z - scatterAt.z) > 90) {
    stale = false;
    scatterAt.copy(p);
    scatter(p.x, p.z);
    sortAt.x = 1e9;
  }
  if (Math.hypot(p.x - sortAt.x, p.z - sortAt.z) > 8) {
    sortAt.copy(p);
    arrange(p);
  }
}

// -- Where things grow --

const pick = (/** @type {string[]} */ list, /** @type {number} */ r) => new THREE.Color(list[Math.floor(r * list.length)]);

/** @param {Kind} kind @param {() => number} rand @returns {Plant} */
function plant(kind, /** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ scale, rand) {
  const tint = kind === 'rock' ? new THREE.Color('#ffffff') : pick(FOLIAGE[kind], rand());
  tint.multiplyScalar(0.88 + rand() * 0.26);
  return { kind, x, z, y: terrainHeight(x, z) - (kind === 'rock' ? scale * 0.35 : 0.2), scale, yaw: rand() * Math.PI * 2, tint, d: 0 };
}

/** Kept open: the lawn, the portals' field, the walk up from the south, the hilltop and what it looks out on. */
function open(/** @type {number} */ x, /** @type {number} */ z) {
  if (lawnAmount(x, z) > 0 || z < 6) return true;
  if (z > 148 && z < 262 && x > -165 && x < 74) return true;
  if (Math.abs(x) < 46 && z > 30) return true;
  if (tramStop(x, z, 9) > 0 || Math.hypot(x - 43, z - 93) < 13) return true;
  const up = Math.hypot(x - HILLTOP.x, z - HILLTOP.z);
  if (up < 34) return true;
  // From the top you see the tower, the plaza and the lake.
  const bearing = Math.atan2(z - HILLTOP.z, x - HILLTOP.x);
  if (up < 104 && bearing < -0.85) return true;
  if (Math.hypot(x - FIRST_MAST.x, z - FIRST_MAST.z) < FIRST_MAST.r + 14) return true;
  return z < 50 && x > 60 && x < 215 && z > -20;
}

function plantGreen() {
  const rand = seededRandom(2027);
  const old = plant('ancient', OLD_TREE.x, OLD_TREE.z, 1, rand);
  old.yaw = 2.2;
  rooted.push(old);
  const lake = ZONES.LAKE;
  const goal = FOREST[state.quality];
  for (let tries = 0; rooted.length < goal && tries < 9000; tries++) {
    const a = rand() * Math.PI * 2;
    const d = 40 + Math.sqrt(rand()) * 258;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const roll = rand();
    if (open(x, z) || coastDistance(x, z) > -9 || inZone(x, z, 7) || pathAmount(x, z) > 0 || pathAmount(x + 4, z) > 0 || pathAmount(x - 4, z) > 0) continue;
    // Woods with clearings between them, not an even sprinkle.
    const wood = Math.sin(x * 0.027 + 1.7) * Math.sin(z * 0.031 + 0.6) + 0.5 * Math.sin(x * 0.061 - z * 0.048);
    if (wood < 0.05 && roll > 0.08) continue;
    const near = rooted.reduce((m, s) => Math.min(m, Math.hypot(s.x - x, s.z - z)), Infinity);
    const byWater = Math.hypot(x - lake.x, z - lake.z) < lake.r + 34;
    /** @type {Kind} */
    const kind = byWater ? (rand() < 0.75 ? 'birch' : 'shrub') : x < -190 || (x > 150 && z < 100) ? (rand() < 0.75 ? 'pine' : 'birch') : roll < 0.45 ? 'oak' : roll < 0.8 ? 'ash' : 'shrub';
    if (near < { oak: 13, ash: 10, birch: 6, pine: 8, shrub: 5, ancient: 0, rock: 0 }[kind]) continue;
    rooted.push(plant(kind, x, z, 0.72 + rand() * 0.5, rand));
  }
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2;
    const d = 50 + rand() * 250;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const scale = 0.7 + rand() ** 3 * 4.2;
    if (lawnAmount(x, z) > 0 || z < -150 || inZone(x, z, 4) || pathAmount(x, z) > 0 || tramStop(x, z, 9) > 0 || Math.hypot(x - OLD_TREE.x, z - OLD_TREE.z) < 9) continue;
    rooted.push(plant('rock', x, z, scale, rand));
  }
  for (const s of rooted) {
    wall(s);
    paintShade(s.x, s.z, SHADE[s.kind] * s.scale, s.kind === 'rock' ? 0.5 : 0.42);
  }
}

function wall(/** @type {Plant} */ s) {
  if (s.kind === 'rock') return s.scale > 1.3 ? addCylinder({ x: s.x, z: s.z, r: s.scale * 0.95, minY: s.y - 5, maxY: s.y + s.scale * 0.9 }) : null;
  const r = TRUNK[s.kind] * s.scale;
  return r ? addCylinder({ x: s.x, z: s.z, r, minY: s.y - 8, maxY: s.y + 22 * s.scale }) : null;
}

/** 0..1 from whole numbers, the same on every machine. */
function hash(/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c) {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** What each kind of ground grows: [kind, chance, smallest, largest]. @type {Record<number, Array<[Kind, number, number, number]>>} */
const GROWS = {
  [BIOME.GREEN]: [['oak', 0.1, 0.6, 1], ['birch', 0.24, 0.6, 1], ['shrub', 0.62, 0.7, 1.4], ['rock', 0.78, 0.5, 1.4]],
  [BIOME.STONE]: [['rock', 0.5, 0.6, 3.4], ['shrub', 0.56, 0.5, 0.8]],
  [BIOME.ICE]: [['pine', 0.2, 0.5, 1.05], ['rock', 0.4, 0.6, 2.4]],
  [BIOME.SAND]: [['rock', 0.28, 0.6, 3], ['shrub', 0.36, 0.4, 0.7]],
  [BIOME.WATER]: [['rock', 0.12, 0.8, 2]],
};

function scatter(/** @type {number} */ px, /** @type {number} */ pz) {
  for (const remove of wildWalls) remove();
  wildWalls = [];
  wild = [];
  const reach = FAR[state.quality] * 0.8;
  const from = (/** @type {number} */ v) => Math.floor((v - reach) / TILE);
  const to = (/** @type {number} */ v) => Math.floor((v + reach) / TILE);
  for (let tx = from(px); tx <= to(px); tx++) {
    for (let tz = from(pz); tz <= to(pz); tz++) {
      const cx = (tx + 0.5) * TILE;
      const cz = (tz + 0.5) * TILE;
      if (Math.hypot(cx, cz) < GREEN_RADIUS + 26 || Math.hypot(cx - px, cz - pz) > reach) continue;
      const grows = GROWS[tileBiome(cx, cz)];
      if (!grows || lotAt(cx, cz) >= 0 || regionAt(cx, cz) || cz < -230) continue;
      for (let i = 0; i < 2; i++) {
        const roll = hash(tx, tz, i * 7 + 1);
        const grown = grows.find(([, chance]) => roll < chance);
        if (!grown) continue;
        const x = tx * TILE + 3 + hash(tx, tz, i * 7 + 2) * (TILE - 6);
        const z = tz * TILE + 3 + hash(tx, tz, i * 7 + 3) * (TILE - 6);
        const home = segmentAt(x, z);
        // Neighbors' houses stand in the middle of their plots; only the hedge line is ours.
        if (home >= 0 && tileBiome(cx, cz) === BIOME.GREEN && x - LOTS[home].minX < 276 && z - LOTS[home].minZ > 11) continue;
        const rand = seededRandom(Math.floor(hash(tx, tz, i * 7 + 4) * 1e9));
        wild.push(plant(grown[0], x, z, grown[2] + (grown[3] - grown[2]) * rand(), rand));
      }
    }
  }
  for (const lot of LOTS) {
    if (Math.abs(lot.x - px) > reach || Math.abs(lot.z - pz) > reach) continue;
    // Street trees in the pavement, a few missing.
    for (const [dx, dz] of [[2.3, 20], [2.3, 52], [2.3, 84], [2.3, 116], [56, 157.6], [88, 157.6], [200, 157.6], [232, 157.6], [264, 157.6]]) {
      const x = lot.minX + dx;
      const z = lot.minZ + dz;
      const seed = hash(Math.round(x), Math.round(z), 5);
      if (seed < 0.22 || tileBiome(x, z) !== BIOME.STREET) continue;
      wild.push(plant(seed < 0.62 ? 'birch' : 'ash', x, z, 0.58 + seed * 0.24, seededRandom(Math.floor(seed * 1e9))));
    }
  }
  for (const s of wild) {
    const remove = wall(s);
    if (remove) wildWalls.push(remove);
  }
}

// -- Drawing them --

const SPECIES = /** @type {const} */ (['oak', 'ash', 'birch', 'pine', 'shrub']);

function growAll() {
  const [near, far] = ROOM[state.quality];
  const foliage = foliageMaterial();
  SPECIES.forEach((kind, i) => {
    add(`${kind}`, growTree(kind, 11 + i * 17), foliage, near, true);
    add(`${kind}-far`, growTree(kind, 11 + i * 17, true), foliage, far, false);
  });
  add('ancient', growTree('ancient', 8), foliage, 1, true);
  add('rock', rockShape(), material('rock', { tint: 0xd8d4c8 }), near * 2, true);
  add('rock-far', rockShape(), material('rock', { tint: 0xd8d4c8 }), far, false);
}

function add(/** @type {string} */ name, /** @type {THREE.BufferGeometry} */ geo, /** @type {THREE.Material} */ mat, /** @type {number} */ room, /** @type {boolean} */ shadow) {
  const mesh = new THREE.InstancedMesh(geo, mat, room);
  mesh.name = name;
  mesh.count = 0;
  mesh.setColorAt(0, new THREE.Color());
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  state.scene?.add(mesh);
  meshes.set(name, mesh);
}

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const at = new THREE.Vector3();
const size = new THREE.Vector3();

/** Nearest first into the detailed meshes, the rest into the light ones. */
function arrange(/** @type {THREE.Vector3} */ p) {
  const all = rooted.concat(wild);
  for (const s of all) s.d = Math.hypot(s.x - p.x, s.z - p.z);
  all.sort((a, b) => a.d - b.d);
  for (const mesh of meshes.values()) mesh.count = 0;
  const near = NEAR[state.quality];
  const far = FAR[state.quality];
  for (const s of all) {
    if (s.d > far) break;
    let mesh = meshes.get(s.d < near || s.kind === 'ancient' ? s.kind : `${s.kind}-far`);
    if (mesh && mesh.count >= mesh.instanceMatrix.count) mesh = meshes.get(`${s.kind}-far`);
    if (!mesh || mesh.count >= mesh.instanceMatrix.count) continue;
    m.compose(at.set(s.x, s.y, s.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw), size.setScalar(s.scale));
    mesh.setMatrixAt(mesh.count, m);
    mesh.setColorAt(mesh.count, s.tint);
    mesh.count++;
  }
  for (const mesh of meshes.values()) {
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (mesh.count) mesh.computeBoundingSphere();
  }
}

/** Bark and leaves in one material, so a tree is one draw. */
function foliageMaterial() {
  const smooth = state.quality !== 'low';
  const mat = new THREE.MeshLambertMaterial({ map: leafAtlas(), alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: smooth });
  mat.onBeforeCompile = (shader) => {
    const { uNoiseMap } = terrainUniforms();
    Object.assign(shader.uniforms, uniforms, { uNoiseMap, uWind: weatherUniforms.uWind });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aPart;\nvarying vec3 vPart;\nuniform sampler2D uNoiseMap;\n${WIND_GLSL}`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vPart = aPart;
        #ifdef USE_INSTANCING
          vec3 root = instanceMatrix[3].xyz;
          float gust = gustAt(root.xz + position.xz);
          float when = uWind.w + root.x * 0.13 + root.z * 0.07;
          float high = position.y * 0.02;
          vec2 sway = uWind.xy * high * high * (gust * 2.6 + sin(when * 1.1) * 0.35 * uWind.z);
          float flutter = sin(when * 5.2 + position.x * 1.7 + position.y * 1.3) * aPart.x * aPart.y * (0.05 + gust * 0.3);
          // Instances are turned; the wind isn't.
          mat3 turn = mat3(instanceMatrix);
          transformed += (vec3(sway.x, 0.0, sway.y) + vec3(flutter, flutter * 0.6, -flutter)) * turn / dot(turn[0], turn[0]);
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;\nuniform vec3 uToSun, uThrough;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 leaf = texture2D(map, vMapUv);
        // Small mip levels average the holes away or eat the leaves; hold the crown's density instead.
        leaf.a *= 1.0 + 0.55 * clamp(log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 512.0) * 0.3, 0.0, 2.6);
        diffuseColor.a = leaf.a;
        float isLeaf = step(0.5, vPart.x);
        // Leaves right in front of the camera part to let you see.
        float close = distance(vLoad, cameraPosition);
        leaf.a *= mix(smoothstep(4.0, 13.0, close), smoothstep(9.0, 24.0, close), isLeaf);
        diffuseColor.a = leaf.a;`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec3 bark = vec3(0.105, 0.088, 0.072) * vPart.z * (0.72 + 0.4 * sin(vLoad.y * 1.9 + sin(vLoad.x * 5.0) * 1.4) * sin(vLoad.x * 6.1 + vLoad.z * 5.3 + vLoad.y * 0.3));
        vec3 green = vec3(1.0);
        #ifdef USE_COLOR
          green = vColor;
        #endif
        #ifdef USE_INSTANCING_COLOR
          green = vColor;
        #endif
        diffuseColor.rgb = mix(bark, green * (0.45 + leaf.r * 1.15) * vPart.z, isLeaf);`)
      // Cards face every way; the crown's own roundness does the shading, whichever side you see.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <opaque_fragment>', /* glsl */ `
        #ifdef USE_FOG
          float against = max(dot(normalize(vAir), uToSun), 0.0);
          outgoingLight += diffuseColor.rgb * vec3(1.3, 1.15, 0.5) * uThrough * isLeaf * (against * against * against * 1.3 + 0.1);
        #endif
        #include <opaque_fragment>`);
  };
  return patchLoad(mat);
}

function rockShape() {
  const geo = new THREE.IcosahedronGeometry(1.2, 3);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Weathered planes: push points in to the nearest of a few cuts, so faces are flat and edges worn.
    let k = 1;
    for (const [x, y, z, d] of [[0.7, 0.3, 0.2, 0.9], [-0.6, 0.5, 0.3, 0.86], [0.1, 0.95, -0.1, 0.72], [-0.2, 0.2, -0.95, 0.92], [0.3, -0.1, 0.95, 0.88], [-0.95, -0.1, -0.2, 0.95]]) {
      const reachOut = (v.x * x + v.y * y + v.z * z) / Math.hypot(x, y, z);
      if (reachOut > d) k = Math.min(k, d / reachOut);
    }
    const rough = 1 + 0.05 * Math.sin(v.x * 7.1 + v.y * 5.3) * Math.cos(v.z * 6.7 - v.y * 3.1);
    p.setXYZ(i, v.x * k * rough * 1.15, v.y * k * rough * 0.85, v.z * k * rough);
  }
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
}
