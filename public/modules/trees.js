// @ts-check
/**
 * Trees and rocks. ez-tree is a 4 MB module, so it loads after the world is on
 * screen and only grows a few variants; every tree is an instance of one.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { addCylinder } from './physics.js';
import { seededRandom } from './utils.js';
import { coastDistance, inZone, pathAmount, terrainHeight } from './terrain.js';
import { TREE_COUNT_BY_QUALITY, TREE_CLEARANCE, SEA_LEVEL } from './constants.js';

/**
 * @typedef {{ x: number, z: number, scale: number, yaw: number, tint: THREE.Color }} Spot
 */

const VARIANTS = 4;
/** Hand-placed to frame the first view and the plaza: [x, z, scale, blossom]. */
const FRAMING_TREES = [
  [-33, 66, 0.5, true],
  [40, 72, 0.52, false],
  [-38, 26, 0.46, false],
  [36, 20, 0.5, true],
  [-86, 78, 0.55, false],
  [-22, 128, 0.5, false],
  [30, 134, 0.54, true],
  [-104, 62, 0.5, true],
  [-218, 112, 0.6, true],
];
const GREENS = [0x5d9a2e, 0x76ad36, 0x4b8a34, 0x8fb53a];
const BLOSSOMS = [0xff9ec4, 0xffb7d2, 0xffc46b];
/** Places without wild trees: [minX, maxX, minZ, maxZ] for the portal field, and the tower with its launch pad. */
const CLEARINGS = [
  [-145, 84, -48, 64],
  [-58, 62, -140, -40],
];

const wind = {
  uTime: { value: 0 },
  uWindStrength: { value: new THREE.Vector3(0.9, 0, 0.7) },
};

export function updateTrees() {
  wind.uTime.value = env.shaderTime;
}

export function createTrees() {
  createRocks();
  createPalms();
  growForest().catch((err) => console.error('[trees] could not grow the forest:', err));
}

/** Resolves when the main thread has a gap, or after 1.5 s on machines too slow to ever go idle. */
const idle = () =>
  new Promise((resolve) => {
    if ('requestIdleCallback' in window) requestIdleCallback(resolve, { timeout: 1500 });
    else setTimeout(resolve, 200);
  });

async function growForest() {
  const spots = placeTrees();
  for (const s of spots) {
    addCylinder({ x: s.x, z: s.z, r: 2.2 * s.scale + 0.3, minY: -20, maxY: terrainHeight(s.x, s.z) + 40 * s.scale });
  }
  await idle();
  const { Tree } = await import('@dgreenheck/ez-tree');
  for (let v = 0; v < VARIANTS; v++) {
    await idle();
    plantVariant(Tree, v, spots.filter((_, i) => i % VARIANTS === v));
  }
}

// -- Placement --

function placeTrees() {
  const rand = seededRandom(123);
  /** @type {Spot[]} */
  const spots = FRAMING_TREES.map(([x, z, scale, blossom]) => spot(rand, x, z, scale, Boolean(blossom)));
  const count = TREE_COUNT_BY_QUALITY[state.quality];
  for (let tries = 0; spots.length < count && tries < 6000; tries++) {
    const a = rand() * Math.PI * 2;
    const d = 40 + Math.sqrt(rand()) * 235;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (!canPlant(x, z)) continue;
    // Mostly groves, with the odd loner: far from every other tree is usually rejected.
    const nearest = Math.min(...spots.map((s) => Math.hypot(s.x - x, s.z - z)));
    if (nearest < TREE_CLEARANCE || (nearest > 30 && rand() > 0.12)) continue;
    spots.push(spot(rand, x, z, 0.4 + rand() * 0.28, rand() < 0.16));
  }
  return spots;
}

function canPlant(x, z) {
  if (coastDistance(x, z) > -34 || inZone(x, z, 9)) return false;
  if (CLEARINGS.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1)) return false;
  // Spawn and the camera behind it need open sky.
  if (Math.abs(x) < 24 && z > 60 && z < 150) return false;
  return pathAmount(x, z) === 0 && pathAmount(x + 5, z) === 0 && pathAmount(x - 5, z) === 0;
}

function spot(rand, x, z, scale, blossom) {
  const palette = blossom ? BLOSSOMS : GREENS;
  const tint = new THREE.Color(palette[Math.floor(rand() * palette.length)]);
  return { x, z, scale, yaw: rand() * Math.PI * 2, tint };
}

// -- Growing --

function treeOptions(variant) {
  const rand = seededRandom(900 + variant * 77);
  return {
    seed: 31055 + variant * 1213,
    type: 'deciduous',
    bark: { type: 'oak', tint: 0xffffff, flatShading: false, textured: true, textureScale: { x: 0.5, y: 5 } },
    branch: {
      levels: 2,
      angle: { 1: 46 + rand() * 14, 2: 50 + rand() * 15, 3: 0 },
      children: { 0: 9 + Math.floor(rand() * 2), 1: 5, 2: 0 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: -0.01 },
      gnarliness: { 0: -0.05, 1: 0.15 + rand() * 0.15, 2: 0.18, 3: 0 },
      length: { 0: 33 + rand() * 8, 1: 22 + rand() * 6, 2: 13, 3: 0 },
      radius: { 0: 2.6, 1: 0.55, 2: 0.6, 3: 0 },
      sections: { 0: 7, 1: 4, 2: 2, 3: 1 },
      segments: { 0: 7, 1: 4, 2: 3, 3: 3 },
      start: { 1: 0.4, 2: 0.25, 3: 0 },
      taper: { 0: 0.7, 1: 0.62, 2: 0.76, 3: 0 },
      twist: { 0: 0.09, 1: -0.07, 2: 0, 3: 0 },
    },
    leaves: {
      type: 'ash',
      billboard: 'double',
      angle: 45,
      count: 10,
      start: 0.05,
      size: 6.9,
      sizeVariance: 0.5,
      tint: 0xffffff,
      alphaTest: 0.5,
    },
  };
}

/** @param {any} Tree @param {number} variant @param {Spot[]} spots */
function plantVariant(Tree, variant, spots) {
  const tree = new Tree();
  tree.options.copy(treeOptions(variant));
  tree.generate();

  const bark = instanced(tree.branchesMesh.geometry, barkMaterial(tree.branchesMesh.material), spots);
  const leaves = instanced(
    puffNormals(tree.leavesMesh.geometry),
    leafMaterial(tree.leavesMesh.material),
    spots
  );
  spots.forEach((s, i) => leaves.setColorAt(i, s.tint));
  leaves.castShadow = true;
  bark.castShadow = true;
  leaves.name = `leaves-${variant}`;
  bark.name = `bark-${variant}`;
  state.scene?.add(bark, leaves);
}

function instanced(geometry, material, spots) {
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  spots.forEach((s, i) => {
    q.setFromAxisAngle(up, s.yaw);
    m.compose(new THREE.Vector3(s.x, terrainHeight(s.x, s.z) - 0.4, s.z), q, new THREE.Vector3().setScalar(s.scale));
    mesh.setMatrixAt(i, m);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Leaf cards facing every which way shade as noise. Pointing their normals out
 * from the middle of the crown makes the whole canopy shade like one soft ball.
 */
function puffNormals(geometry) {
  geometry.computeBoundingBox();
  const box = /** @type {THREE.Box3} */ (geometry.boundingBox);
  const centre = box.getCenter(new THREE.Vector3());
  centre.y = THREE.MathUtils.lerp(box.min.y, box.max.y, 0.35);
  const size = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const p = geometry.attributes.position;
  const depth = new Float32Array(p.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(centre).divide(size);
    depth[i] = Math.min(1, v.length());
    v.normalize();
    geometry.attributes.normal.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
  return geometry;
}

/** One material for all variants; each generated tree brings an identical set of textures. */
let sharedBark = null;
function barkMaterial(source) {
  sharedBark ??= new THREE.MeshLambertMaterial({ map: source.map, color: 0xc9a27c });
  return sharedBark;
}

let sharedLeaves = null;
function leafMaterial(source) {
  if (sharedLeaves) return sharedLeaves;
  sharedLeaves = new THREE.MeshLambertMaterial({ map: source.map, alphaTest: 0.45, side: THREE.DoubleSide });
  sharedLeaves.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aDepth;
        varying float vDepth;
        uniform float uTime;
        uniform vec3 uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDepth = aDepth;
        vec3 root = instanceMatrix[3].xyz + position * 0.4;
        float gust = sin(uTime * 0.9 - dot(root.xz, vec2(0.035, -0.02))) * 0.5 + 0.5;
        float flutter = sin(uTime * 3.4 + dot(root, vec3(0.7, 0.4, 0.9))) * 0.35;
        transformed += uWindStrength * aDepth * aDepth * (gust * 1.4 + flutter);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      // Keep the leaf's alpha and light/dark detail but let the instance tint pick the hue.
      .replace(
        '#include <map_fragment>',
        `vec4 leaf = texture2D(map, vMapUv);
        float detail = dot(leaf.rgb, vec3(0.35, 0.5, 0.15));
        diffuseColor = vec4(vec3((0.62 + detail * 1.5) * mix(0.42, 1.12, vDepth)), leaf.a);`
      )
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;'
      );
  };
  return sharedLeaves;
}

// -- Beach palms --

const PALMS = 34;

function createPalms() {
  const rand = seededRandom(77);
  /** @type {Spot[]} */
  const spots = [];
  for (let tries = 0; spots.length < PALMS && tries < 900; tries++) {
    const a = rand() * Math.PI * 2;
    const d = 285 + rand() * 16;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (terrainHeight(x, z) < SEA_LEVEL + 2 || coastDistance(x, z) < -27) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 7)) continue;
    spots.push({ x, z, scale: 0.8 + rand() * 0.55, yaw: rand() * Math.PI * 2, tint: new THREE.Color(0xffffff) });
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const palms = instanced(createPalmGeometry(), material, spots);
  palms.name = 'palms';
  state.scene?.add(palms);
  for (const s of spots) {
    addCylinder({ x: s.x, z: s.z, r: 1, minY: -20, maxY: terrainHeight(s.x, s.z) + 20 * s.scale });
  }
}

/** A leaning trunk under a crown of folded, drooping fronds. */
function createPalmGeometry() {
  const height = 22;
  const lean = (t) => t * t * 5;
  const trunk = new THREE.CylinderGeometry(0.5, 0.95, height, 6, 7, true).toNonIndexed().translate(0, height / 2, 0);
  trunk.deleteAttribute('uv');
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + lean(p.getY(i) / height));
  paint(trunk, (y) => new THREE.Color(0x7a5a3c).lerp(new THREE.Color(0xb08d62), y / height));
  trunk.computeVertexNormals();

  const parts = [trunk];
  for (let i = 0; i < 11; i++) {
    parts.push(createFrond(10 + (i % 3) * 1.4, 0.5 - (i % 3) * 0.32)
      .rotateY((i / 11) * Math.PI * 2 + (i % 2) * 0.2)
      .translate(lean(1), height, 0));
  }
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts));
}

/** Leaflets are zigzag notches along both edges of an arcing spine. */
function createFrond(length, rise) {
  const steps = 9;
  const position = [];
  const spine = (t) => [length * t, Math.sin(t * 1.9 + rise) * 3.2 - Math.sin(rise) * 3.2 - t * t * 5.5];
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const [x0, y0] = spine(t0);
    const [x1, y1] = spine(t1);
    const w = 2.9 * Math.sin(Math.PI * Math.min(1, t0 * 0.85 + 0.12));
    for (const side of [-1, 1]) {
      position.push(x0, y0, 0, x1, y1, 0, x1 + 1.3, (y0 + y1) / 2 - w * 0.42, side * w);
      position.push(x0 - 0.6, y0, 0, x1, y1, 0, x0 + 1.5, y0 - w * 0.3, side * w * 0.8);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  // Up-facing normals keep the crown sunny instead of half of it going black.
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  paint(geo, (_, i) => new THREE.Color(i % 3 === 2 ? 0x86b83c : 0x3f7d2c));
  return geo;
}

function paint(geometry, colorAt) {
  const p = geometry.attributes.position;
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) colorAt(p.getY(i), i).toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// -- Rocks --

const ROCKS = 64;

function createRocks() {
  const rand = seededRandom(31);
  const spots = [];
  for (let tries = 0; spots.length < ROCKS && tries < 2000; tries++) {
    const a = rand() * Math.PI * 2;
    const seaside = rand() < 0.55;
    const d = seaside ? 296 + rand() * 24 : 60 + rand() * 210;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (inZone(x, z, 4) || pathAmount(x, z) > 0) continue;
    const scale = seaside ? 1 + rand() ** 3 * 5 : 0.6 + rand() ** 2 * 2.2;
    const tint = new THREE.Color(0xa39a8c).offsetHSL(0, 0, (rand() - 0.5) * 0.12);
    spots.push({ x, z, scale, yaw: rand() * Math.PI * 2, tint });
  }
  const rocks = instanced(createRockGeometry(), new THREE.MeshLambertMaterial({ flatShading: true }), spots);
  spots.forEach((s, i) => rocks.setColorAt(i, s.tint));
  rocks.name = 'rocks';
  state.scene?.add(rocks);
  for (const s of spots) {
    if (s.scale < 1.6) continue;
    const base = terrainHeight(s.x, s.z);
    addCylinder({ x: s.x, z: s.z, r: s.scale * 0.95, minY: base - 5, maxY: base + s.scale * 0.7 });
  }
}

function createRockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1.15, 1);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Same bump for coincident corners, so the faceted shell stays closed.
    const bump = 0.86 + 0.24 * Math.sin(v.x * 5.1 + v.y * 3.7) * Math.cos(v.z * 4.3 - v.y * 2.1);
    p.setXYZ(i, v.x * bump, v.y * bump * 0.78, v.z * bump);
  }
  geo.computeVertexNormals();
  return geo;
}
