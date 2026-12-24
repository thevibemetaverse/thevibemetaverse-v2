// @ts-check
/**
 * Builds the floating islands: one merged, vertex-coloured geometry each, so an island is a
 * single draw call. Every part carries position, normal, color and `aGlow` (0 lit, 1 self-lit).
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { BRIDGES, ISLANDS, LAUNCH_PADS, LEDGE } from '../shared/sky.js';
import { seededRandom } from './utils.js';

/** @typedef {import('../shared/sky.js').Island} Island */
/** @typedef {number | ((out: THREE.Color, x: number, y: number, z: number, nx: number, ny: number, nz: number) => void)} Paint */
/** @typedef {{ x: number, z: number, r: number, y0: number, y1: number, flat: boolean }} Solid - upright cylinder, world space; `flat` tops can be stood on */

const { smoothstep, lerp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const RIM_SEGMENTS = 48;
const TOP_RINGS = 9;
const ROCK_ROWS = 12;
/** The undersides face away from the sun but are most of what you see from the ground: lift them a little. */
const ROCK_GLOW = 0.16;

const color = new THREE.Color();
const tint = new THREE.Color();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const faceNormal = new THREE.Vector3();
const matrix = new THREE.Matrix4();

// ── Shape of an island, as plain math (mesh and physics both read these) ──

/** The Mirror Pond's bowl, relative to its island. */
export const POND = Object.freeze({ x: -5, z: 0, r: 11, level: -0.6 });

/** Rim distance from the centre in direction `angle`. */
export function rimRadius(/** @type {Island} */ island, /** @type {number} */ angle) {
  const s = island.x * 0.37 + island.z * 0.11;
  return island.r * (1 + 0.075 * Math.sin(3 * angle + s) + 0.05 * Math.sin(5 * angle + s * 2.3) + 0.025 * Math.sin(9 * angle - s));
}

/** Height of the top relative to `island.y`; dx, dz from its centre. */
export function topHeight(/** @type {Island} */ island, /** @type {number} */ dx, /** @type {number} */ dz) {
  if (island.kind === 'observatory') return 0;
  const s = island.x + island.z;
  let h = 0.7 * Math.sin(dx * 0.24 + s) * Math.cos(dz * 0.21 + s * 1.7);
  if (island.kind === 'pond') {
    const d = Math.hypot(dx - POND.x, dz - POND.z);
    h -= 3 * (1 - smoothstep(d, POND.r * 0.45, POND.r * 1.05));
    if (dx < POND.x) h = Math.min(h, lerp(-1.7, 0.5, smoothstep(Math.abs(dz - POND.z), 2.5, 5)));
  }
  return h;
}

/** Bridge deck height at `t` along its span. */
export function bridgeHeight(/** @type {typeof BRIDGES[number]} */ bridge, /** @type {number} */ t) {
  return lerp(bridge.ay, bridge.by, t) - bridge.sag * 4 * t * (1 - t);
}

// ── Building blocks ──

/** Cheap smooth 3D noise in -1..1. */
function noise(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  return (
    (Math.sin(x * 1.7 + 1.3 * Math.sin(y * 1.1 + z)) +
      Math.sin(y * 1.9 + 1.7 * Math.sin(z * 1.3 + x * 0.7)) +
      Math.sin(z * 1.6 + 1.5 * Math.sin(x * 1.2 - y))) / 3
  );
}

/**
 * Give a raw geometry the shared vertex format. `soft` blends facets (0) toward smooth shading (1).
 * @param {THREE.BufferGeometry} source @param {Paint} paint @param {{ soft?: number, glow?: number }} [o]
 */
export function part(source, paint, { soft = 0.5, glow = 0 } = {}) {
  source.deleteAttribute('uv');
  source.deleteAttribute('normal');
  const welded = mergeVertices(source, 1e-3);
  welded.computeVertexNormals();
  const geo = welded.toNonIndexed();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    faceNormal.crossVectors(b.sub(a), c.sub(a)).normalize();
    for (let k = i; k < i + 3; k++) {
      a.fromBufferAttribute(nor, k).lerp(faceNormal, 1 - soft).normalize();
      nor.setXYZ(k, a.x, a.y, a.z);
      if (typeof paint === 'number') color.set(paint);
      else paint(color, pos.getX(k), pos.getY(k), pos.getZ(k), a.x, a.y, a.z);
      color.toArray(colors, k * 3);
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(pos.count).fill(glow), 1));
  return geo;
}

/** Move a part (or raw geometry) into place. */
export function place(/** @type {THREE.BufferGeometry} */ geo, x = 0, y = 0, z = 0, ry = 0, scale = 1, tilt = 0) {
  matrix.makeRotationFromEuler(new THREE.Euler(tilt, ry, 0, 'YXZ')).scale(a.setScalar(scale)).setPosition(x, y, z);
  return geo.applyMatrix4(matrix);
}

/** Push every vertex around by noise so primitives stop looking like primitives. */
export function roughen(/** @type {THREE.BufferGeometry} */ geo, amount = 0.3, frequency = 0.5, seed = 0) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = (o) => amount * noise(x * frequency + seed + o, y * frequency - o, z * frequency + seed);
    pos.setXYZ(i, x + n(0), y + n(3.1), z + n(7.7));
  }
  return geo;
}

/** Vertical two-tone gradient. @returns {Paint} */
export function gradient(/** @type {number} */ low, /** @type {number} */ high, /** @type {number} */ y0, /** @type {number} */ y1) {
  const from = new THREE.Color(low);
  const to = new THREE.Color(high);
  return (out, _x, y) => out.lerpColors(from, to, smoothstep(y, y0, y1));
}

const tube = (/** @type {number[][]} */ points, /** @type {number} */ r, segments = 10, sides = 5) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, r, sides);

const STONE = 0xb9ab9c;
const STONE_DARK = 0x857a86;
const WOOD = 0x7a4f37;
const stonePaint = gradient(STONE_DARK, STONE, -1, 7);

function grassPaint(/** @type {number} */ warmth) {
  const deep = new THREE.Color(0.075, 0.25, 0.06);
  const fresh = new THREE.Color(0.2, 0.46, 0.07);
  const warm = new THREE.Color(0.42, 0.5, 0.1);
  return (/** @type {THREE.Color} */ out, /** @type {number} */ x, /** @type {number} */ _y, /** @type {number} */ z) => {
    const n = noise(x * 0.16, 0, z * 0.16) * 0.5 + 0.5;
    out.lerpColors(deep, fresh, n).lerp(warm, warmth * smoothstep(noise(z * 0.3, 2, x * 0.3), -0.2, 0.8));
  };
}

/** @param {(row: number, k: number) => [number, number, number]} at */
function lattice(/** @type {number} */ rows, at) {
  const position = [];
  const index = [];
  for (let j = 0; j <= rows; j++) for (let k = 0; k < RIM_SEGMENTS; k++) position.push(...at(j, k));
  for (let j = 0; j < rows; j++) {
    for (let k = 0; k < RIM_SEGMENTS; k++) {
      const k1 = (k + 1) % RIM_SEGMENTS;
      const p = j * RIM_SEGMENTS + k;
      const q = j * RIM_SEGMENTS + k1;
      index.push(p, q, p + RIM_SEGMENTS, q, q + RIM_SEGMENTS, p + RIM_SEGMENTS);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  return geo;
}

const rimAngle = (/** @type {number} */ k) => (k / RIM_SEGMENTS) * TAU;

/** Grassy cap with a lip that droops over the edge. */
function cap(/** @type {Island} */ island) {
  const paint = island.kind === 'observatory' || island.kind === 'ruins' ? grassPaint(0.9) : grassPaint(0.45);
  const geo = lattice(TOP_RINGS + 3, (j, k) => {
    const angle = rimAngle(k);
    const rim = rimRadius(island, angle);
    const rho = Math.min(j / TOP_RINGS, 1);
    let x = Math.cos(angle) * rim * rho;
    let z = Math.sin(angle) * rim * rho;
    let y = topHeight(island, x, z);
    const over = j - TOP_RINGS;
    if (over > 0) {
      const push = [0, 1.025, 1.02, 0.9][over];
      const drop = [0, 0.8, 1.6 + 3.2 * Math.max(0, noise(angle * 9, 1, island.x)) + (k % 3 ? 0 : 0.8), 2.4][over];
      x *= push;
      z *= push;
      y -= drop;
    }
    return [x, y, z];
  });
  // The innermost ring has zero radius: drop its collapsed triangles by welding in part().
  return part(geo, (out, x, y, z, nx, ny, nz) => {
    paint(out, x, y, z);
    out.multiplyScalar(lerp(0.85, 1, smoothstep(ny, -0.2, 0.8)));
  }, { soft: 0.8, glow: 0.05 });
}

/** Rock underside: terraced, tapering, with strata from warm sandstone to dusk violet. */
function rock(/** @type {Island} */ island) {
  const seed = island.x * 0.13 + island.z * 0.07;
  const geo = lattice(ROCK_ROWS, (j, k) => {
    const angle = rimAngle(k);
    const t = (j - 1) / (ROCK_ROWS - 1);
    const cx = Math.cos(angle);
    const cz = Math.sin(angle);
    // First row tucks up under the grass lip so there is never a gap to see through.
    if (j === 0) return [cx * rimRadius(island, angle) * 0.88, -0.9, cz * rimRadius(island, angle) * 0.88];
    const lobes = noise(cx * 2.1 + seed, t * 2.6, cz * 2.1 - seed);
    const terrace = 0.075 * Math.sin(t * Math.PI * 7 + lobes * 2.5);
    const reach = 0.97 * (1 - t) ** 0.62 * (1 + 0.3 * lobes * Math.min(1, t * 3) + terrace * (1 - t));
    const r = rimRadius(island, angle) * Math.max(0, reach);
    const y = -2.4 - island.depth * t * (1 + 0.16 * noise(cx * 1.5, seed, cz * 1.5) * (1 - t));
    return [cx * r + t * t * 2.5 * Math.sin(seed * 9), y, cz * r + t * t * 2.5 * Math.cos(seed * 7)];
  });
  return part(geo, rockPaint(island), { soft: 0.35, glow: ROCK_GLOW });
}

/** @returns {Paint} */
function rockPaint(/** @type {Island} */ island) {
  const top = new THREE.Color(0xe8b27c);
  const middle = new THREE.Color(0xc78a8c);
  const bottom = new THREE.Color(0x8f7cc4);
  return (out, x, y, z) => {
    const t = (-y - 2) / island.depth;
    out.lerpColors(top, middle, smoothstep(t, 0, 0.42)).lerp(bottom, smoothstep(t, 0.35, 0.95));
    const band = Math.sin(y * 1.15 + noise(x * 0.12, y * 0.1, z * 0.12) * 3);
    out.multiplyScalar(0.92 + 0.16 * smoothstep(band, 0.2, 0.7));
  };
}

/** Pointed hexagonal crystal standing on y = 0. */
export function crystal(/** @type {number} */ height, /** @type {number} */ r, /** @type {number} */ hue) {
  const body = new THREE.CylinderGeometry(r, r * 0.72, height * 0.72, 6, 1, true).translate(0, height * 0.36, 0);
  const tip = new THREE.ConeGeometry(r, height * 0.28, 6, 1, true).translate(0, height * 0.86, 0);
  const deep = new THREE.Color(hue).offsetHSL(-0.03, 0.2, -0.24);
  const bright = new THREE.Color(hue).offsetHSL(0.01, 0.15, -0.02);
  return part(mergeGeometries([body, tip]), (out, _x, y, _z, nx, ny, nz) => {
    out.lerpColors(deep, bright, smoothstep(y / height, -0.1, 1.05));
    out.multiplyScalar(0.72 + 0.45 * Math.max(0, nx * 0.55 + ny * 0.5 + nz * 0.65) + 0.2 * Math.max(0, -nx));
  }, { soft: 0, glow: 1 });
}

/** Rock spikes and glowing crystals hanging underneath: what you see from the ground. */
function underside(/** @type {Island} */ island, /** @type {() => number} */ rand) {
  const parts = [];
  const spikes = Math.round(island.r / 4);
  for (let i = 0; i < spikes; i++) {
    const angle = ((i + rand() * 0.6) / spikes) * TAU;
    const out = lerp(0.38, 0.68, rand());
    const h = island.depth * lerp(0.35, 0.6, rand());
    const r = lerp(2.2, 4.4, rand()) * (island.r / 22);
    // Where the main rock's surface is at this radius (inverse of the taper in rock()).
    const y = -2.4 - island.depth * (1 - (out / 0.97) ** 1.6);
    const spike = new THREE.ConeGeometry(r, h, 7, 4).rotateX(Math.PI);
    roughen(spike, r * 0.4, 0.35, i * 3);
    const x = Math.cos(angle) * island.r * out;
    const z = Math.sin(angle) * island.r * out;
    parts.push(part(place(spike, x, y - h * 0.12, z), rockPaint(island), { soft: 0.3, glow: ROCK_GLOW }));
    if (i % 2) continue;
    for (let j = 0; j < 4; j++) {
      const shard = crystal(lerp(6, 11, rand()) * (j ? 0.62 : 1), lerp(0.8, 1.5, rand()) * (j ? 0.75 : 1), island.glow);
      const lean = lerp(0.25, 0.95, rand());
      const turn = Math.PI / 2 - angle + (rand() - 0.5) * 1.3;
      parts.push(place(shard, x * 1.18 + (rand() - 0.5) * 3, y + 2.5 + (rand() - 0.5) * 2, z * 1.18 + (rand() - 0.5) * 3, turn, 1, Math.PI - lean));
    }
  }
  return parts;
}

function vine(/** @type {number} */ length, /** @type {() => number} */ rand) {
  const sway = rand() * 2 - 1;
  const parts = [part(tube([[0, 0, 0], [sway, -length * 0.4, 0.5], [-sway * 0.6, -length, 0]], 0.14, 5, 3), gradient(0x6fa046, 0x2f6a2a, -length, 0))];
  const leaves = Math.floor(length / 1.6);
  for (let i = 1; i <= leaves; i++) {
    const t = i / leaves;
    const leaf = new THREE.OctahedronGeometry(0.62 * (1.2 - t * 0.6), 0).scale(1, 0.35, 0.8);
    const x = lerp(0, -sway * 0.6, t) + sway * Math.sin(t * Math.PI) + (i % 2 ? 0.5 : -0.5);
    parts.push(part(place(leaf, x, -length * t, 0.25, rand() * 3, 1, 0.5), i % 3 ? 0x4c8a34 : 0x86b84e));
  }
  return parts;
}

function vines(/** @type {Island} */ island, /** @type {() => number} */ rand) {
  const parts = [];
  const n = Math.round(island.r * 0.55);
  for (let i = 0; i < n; i++) {
    const angle = ((i + rand()) / n) * TAU;
    const rim = rimRadius(island, angle) * 1.0;
    for (const g of vine(lerp(5, 15, rand() ** 2), rand)) {
      parts.push(place(g, Math.cos(angle) * rim, -1.8, Math.sin(angle) * rim, -angle + Math.PI / 2));
    }
  }
  return parts;
}

/** Tufts of grass and small flowers scattered over the top. */
function meadow(/** @type {Island} */ island, /** @type {() => number} */ rand, /** @type {number[]} */ petals, density = 1) {
  const parts = [];
  const n = Math.round(island.r * 4.4 * density);
  for (let i = 0; i < n; i++) {
    const angle = rand() * TAU;
    const rho = Math.sqrt(rand()) * 0.93;
    const x = Math.cos(angle) * rimRadius(island, angle) * rho;
    const z = Math.sin(angle) * rimRadius(island, angle) * rho;
    const y = topHeight(island, x, z);
    if (y < -0.8) continue;
    if (rho < 0.3 && island.kind !== 'ferns') continue;
    if (i % 3 === 0) {
      const h = lerp(0.8, 1.7, rand());
      const petal = petals[i % petals.length];
      parts.push(part(place(new THREE.ConeGeometry(0.09, h, 3).translate(0, h / 2, 0), x, y, z), 0x4f8a35));
      parts.push(part(place(new THREE.OctahedronGeometry(0.48, 0).scale(1, 0.55, 1), x, y + h, z, rand() * 3), petal, { glow: 0.18 }));
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const h = lerp(1, 2.3, rand());
      const blade = new THREE.ConeGeometry(0.27, h, 3).translate(0, h / 2, 0);
      parts.push(part(place(blade, x + (rand() - 0.5) * 1.3, y - 0.1, z + (rand() - 0.5) * 1.3, rand() * TAU, 1, (rand() - 0.5) * 0.9), gradient(0x4d9a2c, 0xc3dd6a, y, y + 1.8), { glow: 0.2 }));
    }
  }
  return parts;
}

/** Leaning trunk with clouds of foliage. `foliage` runs from shade to sunlit. */
function tree(/** @type {number} */ size, /** @type {() => number} */ rand, /** @type {[number, number]} */ foliage, glow = 0) {
  const lean = (rand() - 0.5) * 0.7;
  const h = size;
  const trunk = tube([[0, -0.6, 0], [lean * 2, h * 0.3, 0.3], [lean * 4, h * 0.62, -0.4], [lean * 5, h * 0.8, 0]], size * 0.055, 7, 6);
  const pos = trunk.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const flare = 1.7 - 1.1 * smoothstep(pos.getY(i), 0, h * 0.6);
    pos.setX(i, pos.getX(i) * flare);
    pos.setZ(i, pos.getZ(i) * flare);
  }
  const parts = [part(trunk, gradient(0x4a2f2b, 0x7d5747, 0, h * 0.7))];
  const blobs = 6;
  for (let i = 0; i < blobs; i++) {
    const angle = (i / (blobs - 1)) * TAU + rand();
    const top = i === blobs - 1;
    const spread = top ? 0 : size * 0.3;
    const r = size * (top ? 0.3 : lerp(0.2, 0.28, rand()));
    const blob = roughen(new THREE.IcosahedronGeometry(r, 2).scale(1, 0.72, 1), r * 0.24, 2.6 / r, i * 5 + size);
    const y = h * (top ? 0.98 : lerp(0.68, 0.84, rand()));
    parts.push(part(place(blob, lean * 4 + Math.cos(angle) * spread, y, Math.sin(angle) * spread), gradient(foliage[0], foliage[1], y - r * 0.8, y + r * 0.8), { soft: 0.55, glow }));
  }
  return parts;
}

function boulder(/** @type {number} */ r, /** @type {number} */ seed) {
  return part(roughen(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.75, 1), r * 0.3, 1.4 / r, seed), gradient(0x8a7f8f, 0xc7b8a8, -r * 0.5, r * 0.8), { soft: 0.1 });
}

function lantern(size = 1) {
  const shade = new THREE.SphereGeometry(0.75 * size, 8, 6).scale(1, 1.2, 1);
  return [
    part(shade, (out, _x, y) => out.set(0xff6a1f).lerp(tint.set(0xffc065), 1 - Math.abs(y) / size), { soft: 1, glow: 1 }),
    part(new THREE.CylinderGeometry(0.36 * size, 0.36 * size, 0.22 * size, 6).translate(0, 0.92 * size, 0), WOOD),
  ];
}

/** Rope between two points with lanterns hanging from it. */
function lanternString(/** @type {number[]} */ from, /** @type {number[]} */ to, /** @type {number} */ count, sag = 2.4) {
  const at = (/** @type {number} */ t) => [lerp(from[0], to[0], t), lerp(from[1], to[1], t) - sag * 4 * t * (1 - t), lerp(from[2], to[2], t)];
  const parts = [part(tube([0, 0.25, 0.5, 0.75, 1].map(at), 0.09, 12, 3), 0x5b4034)];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at((i + 0.5) / count);
    for (const g of lantern(i % 2 ? 0.85 : 1.1)) parts.push(place(g, x, y - 1.3, z));
  }
  return parts;
}

function column(/** @type {number} */ height, broken = true) {
  const parts = [
    part(new THREE.CylinderGeometry(1.9, 2.1, 0.9, 10).translate(0, 0.45, 0), STONE_DARK, { soft: 0.2 }),
    part(roughen(new THREE.CylinderGeometry(1.25, 1.45, height, 10, 5).translate(0, height / 2, 0), broken ? 0.22 : 0.06, 0.7, height), stonePaint, { soft: 0.3 }),
  ];
  if (!broken) parts.push(part(new THREE.BoxGeometry(3.6, 0.9, 3.6).translate(0, height + 0.3, 0), STONE));
  return parts;
}

// ── One recipe per island ──

/**
 * @typedef {Object} Kit
 * @property {Island} island
 * @property {() => number} rand
 * @property {THREE.BufferGeometry[]} parts
 * @property {Solid[]} solids
 * @property {(g: THREE.BufferGeometry | THREE.BufferGeometry[], x: number, z: number, ry?: number, scale?: number, lift?: number) => void} put - place on the grass
 * @property {(x: number, z: number, r: number, height: number, flat?: boolean) => void} solid
 */

/** @type {Record<import('../shared/sky.js').IslandKind, (kit: Kit) => void>} */
const RECIPES = {
  blossom({ island, rand, parts, put, solid }) {
    const spots = [[-9, 7, 15], [7, 11, 11], [-13, -7, 12], [3, -15, 13], [15, -9, 8.5], [-2, 17, 7.5]];
    for (const [x, z, size] of spots) {
      put(tree(size, rand, [0xd23c7e, 0xffb0d0], 0.12), x, z, rand() * TAU);
      solid(x, z, size * 0.09, size * 0.55);
    }
    put(boulder(1.8, 3), -4, -3);
    put(boulder(1.1, 8), 11, 2);
    parts.push(...meadow(island, rand, [0xffffff, 0xffb3d1, 0xffe08a]));
  },

  lanterns({ island, rand, parts, put, solid }) {
    const posts = Array.from({ length: 6 }, (_, i) => {
      const angle = (i / 6) * TAU + 0.4;
      return [Math.cos(angle) * 12.5, Math.sin(angle) * 12.5];
    });
    const height = 9.5;
    for (const [x, z] of posts) {
      put(part(tube([[0, -0.5, 0], [0.2, height * 0.5, 0], [0, height + 0.4, 0]], 0.32, 4, 6), WOOD), x, z);
      put(lantern(1.35), x, z, 0, 1, height + 1.4);
      solid(x, z, 0.5, height);
    }
    posts.forEach(([x, z], i) => {
      const [x1, z1] = posts[(i + 1) % posts.length];
      parts.push(...lanternString([x, height, z], [x1, height, z1], 4));
    });
    // A low table and cushions: somewhere to sit and look at the plaza.
    put(part(new THREE.CylinderGeometry(3, 2.6, 0.5, 12).translate(0, 1.5, 0), 0x9a6244, { soft: 0.2 }), 0, 0);
    put(part(new THREE.CylinderGeometry(0.9, 1.3, 1.4, 8).translate(0, 0.7, 0), WOOD), 0, 0);
    put(lantern(0.8), 0, 0, 0, 1, 2.6);
    solid(0, 0, 3, 1.75, true);
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * TAU;
      const cushion = new THREE.SphereGeometry(1.4, 10, 6).scale(1, 0.4, 1);
      put(part(cushion, [0xd8584e, 0xe99a4b, 0x7f5fa8][i % 3], { soft: 1 }), Math.cos(angle) * 5.4, Math.sin(angle) * 5.4, 0, 1, 0.45);
    }
    put(tree(12, rand, [0x9c4a2a, 0xf2a94c]), -13.5, -5);
    solid(-13.5, -5, 1, 6);
    parts.push(...meadow(island, rand, [0xffc46b, 0xff8b5c]));
  },

  ruins({ island, rand, parts, put, solid }) {
    const heights = [13, 13, 6, 9.5, 3, 11, 4.5, 8];
    heights.forEach((h, i) => {
      const angle = (i / heights.length) * TAU + 0.2;
      const x = Math.cos(angle) * 13;
      const z = Math.sin(angle) * 13;
      put(column(h, i > 1), x, z, -angle);
      solid(x, z, 1.9, h, true);
    });
    const mid = (0.5 / heights.length) * TAU + 0.2;
    put(part(roughen(new THREE.BoxGeometry(2.6, 1.8, 13.5, 1, 1, 5), 0.15, 0.5), STONE, { soft: 0.1 }), Math.cos(mid) * 12.2, Math.sin(mid) * 12.2, -mid, 1, 14.6);
    for (let i = 0; i < 26; i++) {
      const angle = rand() * TAU;
      const d = Math.sqrt(rand()) * 11;
      const slab = roughen(new THREE.BoxGeometry(lerp(2, 3.6, rand()), 0.5, lerp(2, 3.6, rand())), 0.2, 0.8, i);
      put(part(slab, i % 3 ? 0xa89c92 : 0xc4b6a2, { soft: 0 }), Math.cos(angle) * d, Math.sin(angle) * d, rand() * 3, 1, 0.05);
    }
    // The dais: a ring of old light nobody has explained.
    put(part(new THREE.CylinderGeometry(4.6, 5.2, 1.1, 14).translate(0, 0.55, 0), STONE, { soft: 0.1 }), 0, 0);
    put(part(new THREE.TorusGeometry(3.4, 0.16, 5, 32).rotateX(Math.PI / 2), 0x7dffc9, { glow: 1 }), 0, 0, 0, 1, 1.15);
    put(crystal(4.4, 0.8, 0x7dffc9), 0, 0, 0, 1, 2.4);
    solid(0, 0, 4.8, 1.1, true);
    put(boulder(2.2, 1), 8, -5);
    put(boulder(1.5, 2), -7, 8);
    put(tree(9, rand, [0x3c7a3a, 0xa8c964]), -16, -4);
    solid(-16, -4, 0.8, 5);
    parts.push(...meadow(island, rand, [0xffffff, 0xc7b2ff], 0.8));
  },

  pond({ island, rand, parts, put, solid }) {
    const rocks = [[-9, 11, 2], [2, 10, 1.6], [6, 3, 1.3], [5, -7, 1.9], [-6, -11.5, 2.3], [-15, 6, 1.9], [-15.5, -6, 2.2]];
    rocks.forEach(([x, z, r], i) => put(boulder(r, i * 2), x, z, i));
    put(tree(14, rand, [0x2e7d56, 0xb5e08a]), 11, 8);
    solid(11, 8, 1.2, 7);
    put(tree(9, rand, [0x2e7d56, 0x9ed77f]), 8, -13);
    solid(8, -13, 0.8, 5);
    for (let i = 0; i < 9; i++) {
      const angle = rand() * TAU;
      const d = rand() * POND.r * 0.7;
      const x = POND.x + Math.cos(angle) * d;
      const z = POND.z + Math.sin(angle) * d;
      const pad = new THREE.CylinderGeometry(1, 1, 0.08, 9, 1, false, 0, 5.6);
      parts.push(part(place(pad, x, POND.level + 0.06, z, rand() * 6, lerp(0.7, 1.3, rand())), 0x3f9455));
      if (i % 2) continue;
      const bloom = new THREE.OctahedronGeometry(0.55, 0).scale(1, 0.8, 1);
      parts.push(part(place(bloom, x, POND.level + 0.5, z), 0xffc4e6, { glow: 0.6 }));
    }
    parts.push(...meadow(island, rand, [0x9fd8ff, 0xffffff]));
  },

  windgate({ island, rand, parts, put, solid }) {
    // A natural arch, square to the climb from the pond, that frames the sky.
    const arch = tube([[-9.5, -2, 0], [-9, 9, 0.6], [-4.5, 18, 0], [2, 20.5, -0.5], [7.5, 15, 0], [9.8, 6, 0.4], [9.5, -2, 0]], 2.7, 22, 8);
    put(part(roughen(arch, 1.1, 0.28, 4), gradient(0x7e6f92, 0xe0b48c, 0, 22), { soft: 0.25 }), 0, 0, 0.55);
    for (const side of [-1, 1]) solid(Math.cos(0.55) * 9.4 * side, -Math.sin(0.55) * 9.4 * side, 3, 12);
    for (let i = 0; i < 5; i++) {
      const x = lerp(-5, 6, i / 4);
      const y = 17.4 - Math.abs(x - 0.8) * 0.75;
      const length = lerp(2.5, 5, rand());
      put(part(new THREE.CylinderGeometry(0.05, 0.05, length, 3).translate(0, -length / 2, 0), 0x6b5a50), Math.cos(0.55) * x, -Math.sin(0.55) * x, 0, 1, y);
      put(part(new THREE.CylinderGeometry(0.34, 0.34, 2.2, 6), 0xffdf9a, { soft: 0, glow: 0.5 }), Math.cos(0.55) * x, -Math.sin(0.55) * x, 0, 1, y - length);
    }
    put(boulder(2, 4), -5, -10);
    put(boulder(1.4, 9), 7, 9);
    parts.push(...meadow(island, rand, [0xffffff, 0x9fe8ff]));
  },

  spire({ island, rand, parts, put, solid }) {
    put(crystal(33, 3.6, 0xa77bff), 0, 0);
    solid(0, 0, 3.6, 31);
    const ring = [[5, 2, 19, 2.3], [-4, 4.5, 23, 2.4], [-3.5, -5, 16, 2.1], [4.5, -4.5, 12, 1.8], [10, 5, 8, 1.3], [-10.5, 1, 9, 1.5], [-9, -8, 6, 1.1], [1, -11.5, 7, 1.2], [6, 11, 5.5, 1.1]];
    ring.forEach(([x, z, h, r], i) => {
      const shard = place(crystal(h, r, i % 2 ? 0x74c8ff : 0xc58bff), 0, 0, 0, Math.atan2(x, z), 1, 0.12 + (h < 12 ? 0.2 : 0.1));
      put(shard, x, z);
      if (h > 10) solid(x, z, r, h * 0.85);
    });
    put(boulder(2.4, 5), 3, 7.5);
    put(boulder(1.8, 6), -8, 9);
    parts.push(...meadow(island, rand, [0xd3b4ff, 0x8fd8ff], 0.7));
  },

  ferns({ island, rand, parts, put }) {
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * TAU + rand() * 0.5;
      const d = lerp(4, 11, rand());
      const size = lerp(0.8, 1.5, rand());
      for (let k = 0; k < 7; k++) {
        const frond = new THREE.ConeGeometry(0.75, 6, 4, 4).scale(1, 1, 0.16).translate(0, 3, 0);
        const pos = frond.attributes.position;
        for (let v = 0; v < pos.count; v++) {
          const y = pos.getY(v);
          pos.setZ(v, pos.getZ(v) + y * y * 0.11);
          pos.setY(v, y * (1 - y * 0.055));
        }
        const leaf = part(frond, gradient(0x1e6b3a, 0xa6e27a, 0, 4), { soft: 0.3 });
        put(place(leaf, 0, 0, 0, (k / 7) * TAU, size, 0.35), Math.cos(angle) * d, Math.sin(angle) * d, rand());
      }
    }
    put(boulder(2, 7), 1, 7.5);
    put(boulder(1.5, 3), -4, 9.5);
    parts.push(...meadow(island, rand, [0xffffff, 0xfff0a0], 1.4));
  },

  castaway({ island, rand, parts, put, solid }) {
    const trunk = tube([[0, -0.6, 0], [1, 5, 0], [3.2, 11, 0], [6, 15.5, 0]], 0.6, 9, 6);
    put(part(roughen(trunk, 0.12, 1.4), gradient(0x7b5238, 0xb98a5e, 0, 15)), -3, 2);
    solid(-3, 2, 0.8, 8);
    for (let k = 0; k < 8; k++) {
      const frond = new THREE.ConeGeometry(1.1, 8, 4, 5).scale(1, 1, 0.14).translate(0, 4, 0);
      const pos = frond.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        pos.setZ(v, pos.getZ(v) + y * 0.75);
        pos.setY(v, y * 0.55 - y * y * 0.09);
      }
      put(place(part(frond, gradient(0x9bd05e, 0x2f8a45, -2, 2), { soft: 0.3 }), 0, 0, 0, (k / 8) * TAU), 3, 2, 0, 1, 15.3);
    }
    // Someone's campfire, still going.
    for (let i = 0; i < 7; i++) put(boulder(0.7, i), 5 + Math.cos((i / 7) * TAU) * 2.1, -5 + Math.sin((i / 7) * TAU) * 2.1);
    put(part(new THREE.ConeGeometry(1.1, 3.4, 6, 2).translate(0, 1.7, 0), gradient(0xff5a1f, 0xffe08a, 0, 3), { glow: 1 }), 5, -5);
    solid(5, -5, 1.6, 1.5);
    const log = new THREE.CylinderGeometry(0.8, 0.9, 6, 7).rotateZ(Math.PI / 2);
    put(part(roughen(log, 0.15, 0.8), WOOD, { soft: 0.3 }), 5, 0.5, 0.35, 1, 0.7);
    parts.push(...meadow(island, rand, [0x5ef0e0, 0xffffff], 0.7));
  },

  observatory({ island, rand, parts, put, solid }) {
    const floor = new THREE.CylinderGeometry(17, 17.6, 1, 36).translate(0, -0.35, 0);
    put(part(floor, (out, x, _y, z) => {
      const d = Math.hypot(x, z);
      out.set(d > 15 ? 0x8c7fa6 : 0xd8cbb8);
    }, { soft: 0 }), 0, 0);
    // Compass rose, inlaid gold.
    for (let i = 0; i < 8; i++) {
      const long = i % 2 === 0;
      const spoke = new THREE.ConeGeometry(long ? 1.5 : 0.9, long ? 14 : 8, 4).rotateX(Math.PI / 2).scale(1, 0.02, 1).translate(0, 0, long ? 8 : 5);
      put(place(part(spoke, long ? 0xffc65c : 0x9a86c9, { soft: 0, glow: 0.35 }), 0, 0, 0, (i / 8) * TAU), 0, 0, 0, 1, 0.2);
    }
    put(part(new THREE.TorusGeometry(15.6, 0.14, 4, 48).rotateX(Math.PI / 2), 0xffc65c, { glow: 0.8 }), 0, 0, 0, 1, 0.2);

    // Telescope on a stepped plinth, aimed over the ledge.
    put(part(new THREE.CylinderGeometry(3.6, 4.2, 1.4, 12).translate(0, 0.7, 0), 0xb7a8c4, { soft: 0.1 }), 10.5, 4);
    put(part(new THREE.CylinderGeometry(0.7, 1.5, 5, 8).translate(0, 3.8, 0), 0x6d5a92, { soft: 0.3 }), 10.5, 4);
    const scope = mergeGeometries([
      new THREE.CylinderGeometry(1.7, 1.45, 9, 12).translate(0, 4, 0),
      new THREE.CylinderGeometry(1.05, 1.05, 5, 12).translate(0, -2.4, 0),
      new THREE.CylinderGeometry(2, 2, 0.8, 12).translate(0, 8.3, 0),
      new THREE.CylinderGeometry(1.35, 1.35, 0.6, 12).translate(0, -4.8, 0),
    ]);
    const brass = (/** @type {THREE.Color} */ out, /** @type {number} */ _x, /** @type {number} */ y) => out.set(y > 7.8 || y < -4.4 ? 0xffcf70 : 0x4b3f7d);
    put(place(part(scope, brass, { soft: 0.6 }), 0, 0, 0, Math.PI, 1, 0.85), 10.5, 4, 0, 1, 7);
    solid(10.5, 4, 3.8, 1.4, true);
    solid(10.5, 4, 1.6, 9);

    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * TAU + 0.95;
      const x = Math.cos(angle) * 21;
      const z = Math.sin(angle) * 21;
      if (z < -14 || Math.hypot(x + 14, z - 16) < 7) continue;
      put(column(9, false), x, z, -angle);
      put(lantern(1.4), x, z, 0, 1, 11);
      solid(x, z, 1.9, 10, true);
    }
    put(tree(10, rand, [0x4f4a9c, 0xbdb2ff], 0.15), -18, -8);
    solid(-18, -8, 0.9, 5);

    parts.push(...ledge(island));
    parts.push(...meadow(island, rand, [0xffe08a, 0xc7b2ff], 0.6).filter((g) => {
      g.computeBoundingSphere();
      const s = /** @type {THREE.Sphere} */ (g.boundingSphere).center;
      return Math.hypot(s.x, s.z) > 18.5;
    }));
  },
};

/** The jump-off: a stone pier with arrows running to the end. */
function ledge(/** @type {Island} */ island) {
  const length = LEDGE.z0 - LEDGE.z1;
  const middle = (LEDGE.z0 + LEDGE.z1) / 2 - island.z;
  const deck = new THREE.BoxGeometry(LEDGE.halfWidth * 2, 1.4, length, 2, 1, 8).translate(0, -0.7, middle);
  const parts = [part(roughen(deck, 0.12, 0.9), 0xcdbfae, { soft: 0 })];
  parts[0].computeBoundingBox();
  parts[0].translate(0, -/** @type {THREE.Box3} */ (parts[0].boundingBox).max.y + 0.06, 0);
  const brace = tube([[0, -14, middle + length * 0.5], [0, -7, middle + 2], [0, -1.4, middle - length * 0.36]], 1.5, 8, 6);
  parts.push(part(roughen(brace, 0.5, 0.4), gradient(0x7a6a8c, 0xbfa48c, -14, 0), { soft: 0.2 }));
  for (let i = 0; i < 5; i++) {
    const chevron = new THREE.TorusGeometry(1.7, 0.2, 4, 2, Math.PI).rotateX(-Math.PI / 2).scale(1, 0.4, 1);
    parts.push(part(place(chevron, 0, 0.12, LEDGE.z0 - island.z - 3 - i * 5), 0xffc65c, { glow: 1 }));
  }
  for (const side of [-1, 1]) {
    for (const g of lantern(1)) parts.push(place(g, side * (LEDGE.halfWidth - 0.7), 0.9, LEDGE.z1 - island.z + 1));
  }
  return parts;
}

/**
 * @param {Island} island
 * @returns {{ geometry: THREE.BufferGeometry, solids: Solid[] }} geometry relative to the island's position
 */
export function buildIsland(island) {
  const rand = seededRandom(Math.abs(Math.round(island.x * 131 + island.z * 17 + island.y)) + 7);
  /** @type {THREE.BufferGeometry[]} */
  const parts = [cap(island), rock(island), ...underside(island, rand), ...vines(island, rand)];
  /** @type {Solid[]} */
  const solids = [];
  RECIPES[island.kind]({
    island,
    rand,
    parts,
    solids,
    put(g, x, z, ry = 0, scale = 1, lift = 0) {
      const y = topHeight(island, x, z) + lift;
      for (const one of Array.isArray(g) ? g : [g]) parts.push(place(one, x, y, z, ry, scale));
    },
    solid(x, z, r, height, flat = false) {
      const y0 = island.y + topHeight(island, x, z);
      solids.push({ x: island.x + x, z: island.z + z, r, y0, y1: y0 + height, flat });
    },
  });
  return { geometry: mergeParts(parts), solids };
}

export function mergeParts(/** @type {THREE.BufferGeometry[]} */ parts) {
  const geometry = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return geometry;
}

/** Both rope bridges and the ground springs, in world space. */
export function buildLinks() {
  const parts = LAUNCH_PADS.flatMap(launchPad);
  for (const bridge of BRIDGES) parts.push(...ropeBridge(bridge));
  return mergeParts(parts);
}

/** @param {{ x: number, y: number, z: number }} pad */
function launchPad(pad) {
  const target = ISLANDS[/** @type {any} */ (pad).to];
  const parts = [
    part(roughen(new THREE.CylinderGeometry(6.4, 7.2, 1.4, 18, 1).translate(0, 0.5, 0), 0.18, 0.5), 0xb3a5a0, { soft: 0.1 }),
    part(new THREE.CylinderGeometry(4.9, 4.9, 0.3, 24).translate(0, 1.2, 0), 0xff8a4c, { soft: 0, glow: 0.7 }),
    part(new THREE.TorusGeometry(5.2, 0.42, 6, 32).rotateX(Math.PI / 2).translate(0, 1.35, 0), 0xffd08a, { glow: 0.9 }),
    part(new THREE.TorusGeometry(2.8, 0.2, 4, 24).rotateX(Math.PI / 2).translate(0, 1.4, 0), 0xffe9c0, { glow: 1 }),
  ];
  // Stubby petals in the destination's colour.
  for (let i = 0; i < 6; i++) {
    const petal = new THREE.OctahedronGeometry(1.5, 1).scale(0.8, 0.35, 1.25).translate(0, 0.9, 7);
    parts.push(place(part(petal, target.glow, { glow: 0.35 }), 0, 0, 0, (i / 6) * TAU));
  }
  return parts.map((g) => place(g, pad.x, pad.y, pad.z));
}

function ropeBridge(/** @type {typeof BRIDGES[number]} */ bridge) {
  const { ax, az, bx, bz, halfWidth } = bridge;
  const length = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az);
  const sideX = Math.cos(yaw);
  const sideZ = -Math.sin(yaw);
  const rand = seededRandom(91);
  const parts = [];
  const at = (/** @type {number} */ t, /** @type {number} */ side, /** @type {number} */ lift) => [
    lerp(ax, bx, t) + sideX * side, bridgeHeight(bridge, t) + lift, lerp(az, bz, t) + sideZ * side,
  ];
  const planks = Math.round(length / 1.9);
  for (let i = 0; i < planks; i++) {
    const t = (i + 0.5) / planks;
    const pitch = Math.atan2(bridgeHeight(bridge, t - 0.5 / planks) - bridgeHeight(bridge, t + 0.5 / planks), length / planks);
    const plank = new THREE.BoxGeometry(halfWidth * 2, 0.36, 1.5).rotateY((rand() - 0.5) * 0.09);
    const [x, y, z] = at(t, 0, -0.18);
    parts.push(part(place(plank, x, y, z, yaw, 1, pitch), [0x9c6b45, 0x85583a, 0xb07d52][i % 3], { soft: 0 }));
  }
  const posts = Math.max(3, Math.round(length / 9));
  for (const side of [-halfWidth, halfWidth]) {
    const line = (/** @type {number} */ lift) => Array.from({ length: 9 }, (_, i) => at(i / 8, side, lift));
    parts.push(part(tube(line(3.6), 0.17, 26, 4), 0xc9a77a), part(tube(line(-0.1), 0.2, 26, 4), 0x9a7650));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      const end = i === 0 || i === posts;
      const post = new THREE.CylinderGeometry(end ? 0.45 : 0.1, end ? 0.55 : 0.1, end ? 5.6 : 3.7, 5).translate(0, end ? 1.8 : 1.8, 0);
      const [x, y, z] = at(t, side, 0);
      parts.push(part(place(post, x, y, z), WOOD));
      if (i % 2 === 0) for (const g of lantern(0.75)) parts.push(place(g, x, y + (end ? 5.4 : 2.7), z));
    }
  }
  return parts;
}

/** The orrery over the Observatory: nested rings and planets. `aSpin` = tilt, spin rate. */
export function buildOrrery() {
  const parts = [];
  const bodies = [
    { r: 15, tilt: 0.35, rate: 0.12, planet: 1.5, hue: 0x7fd4ff },
    { r: 11.4, tilt: -0.75, rate: -0.2, planet: 1.1, hue: 0xff9d6c },
    { r: 8, tilt: 1.15, rate: 0.33, planet: 0.85, hue: 0xb79bff },
  ];
  const add = (/** @type {THREE.BufferGeometry} */ g, tilt = 0, rate = 0) => {
    const spin = new Float32Array(g.attributes.position.count * 2);
    for (let i = 0; i < spin.length; i += 2) {
      spin[i] = tilt;
      spin[i + 1] = rate;
    }
    g.setAttribute('aSpin', new THREE.BufferAttribute(spin, 2));
    parts.push(g);
  };
  add(part(new THREE.IcosahedronGeometry(3.1, 2), 0xffd27a, { soft: 1, glow: 1 }));
  for (const { r, tilt, rate, planet, hue } of bodies) {
    add(part(new THREE.TorusGeometry(r, 0.34, 6, 72).rotateX(Math.PI / 2), 0xf0b45a, { soft: 1, glow: 0.55 }), tilt, rate);
    add(part(new THREE.IcosahedronGeometry(planet, 2).translate(r, 0, 0), hue, { soft: 1, glow: 0.8 }), tilt, rate);
  }
  return mergeParts(parts);
}
