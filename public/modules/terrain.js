// @ts-check
/**
 * The shape of the island, as plain math. Everything that touches the ground
 * (mesh, player physics, grass, water depth, tree placement) reads it from here.
 */
import * as THREE from 'three';
import { ISLAND_RADIUS, ZONES } from './constants.js';
import { DOMES } from '../shared/land.js';
import { FIRST_MAST, HILLTOP, TRAM_STOP } from './green-places.js';
import { seededRandom } from './utils.js';
import { GRASS_TONES } from './sky.js';
import { LOAD_GLSL, loadUniforms } from './load-field.js';

const { smoothstep, clamp } = THREE.MathUtils;

const LAKE_DEPTH = 9;
/** Hills have settled to flat ground this far inside the edge. */
const BEACH_INLAND = 28;

/**
 * Rounded hills: [x, z, radius, height]. The north is lawn, so the landmarks show; the tall one in the
 * south-east is the climb.
 */
const HILLS = [
  [184, -110, 60, 23],
  [226, -60, 42, 12],
  [-214, -70, 56, 23],
  [-234, 4, 42, 11],
  [HILLTOP.x, HILLTOP.z, 74, 34],
  [HILLTOP.x + 5, HILLTOP.z + 3, 40, 11],
  [204, 140, 44, 11],
  [-222, 168, 46, 12],
  [-60, 128, 34, 5],
];

/** Walking routes as quadratic curves: [from, bend, to, half width]. */
const PATHS = [
  [[0, 304], [-22, 190], [-2, 72], 3.6],
  [[-22, 54], [-66, 58], [-113, 94], 3],
  [[-304, 44], [-200, 34], [-66, 62], 2.8],
  [[23, 44], [104, 24], [182, 33], 3],
  [[230, 32], [264, 18], [304, 14], 3],
  [[16, 64], [60, 72], [118, 78], 2.7],
  [[118, 78], [172, 80], [176, 132], 2.6],
  [[176, 132], [180, 180], [138, 183], 2.3],
];
const PATH_STEPS = 10;
const paths = PATHS.map(([a, b, c, w]) => createPath(a, b, c, w));

/** Straight segments plus the box around all of them, so far-away points cost one test. */
function createPath(a, b, c, w) {
  const at = (t, i) => (1 - t) * (1 - t) * a[i] + 2 * t * (1 - t) * b[i] + t * t * c[i];
  const reach = w + 2;
  const segments = Array.from({ length: PATH_STEPS }, (_, i) => {
    const t0 = i / PATH_STEPS;
    const t1 = (i + 1) / PATH_STEPS;
    const x = at(t0, 0);
    const z = at(t0, 1);
    return { x, z, dx: at(t1, 0) - x, dz: at(t1, 1) - z };
  });
  return {
    w,
    segments,
    minX: Math.min(a[0], b[0], c[0]) - reach,
    maxX: Math.max(a[0], b[0], c[0]) + reach,
    minZ: Math.min(a[1], b[1], c[1]) - reach,
    maxZ: Math.max(a[1], b[1], c[1]) + reach,
  };
}

/** How far (x, z) is outside the coastline; negative on land. The coast gently wobbles. */
export function coastDistance(/** @type {number} */ x, /** @type {number} */ z) {
  const a = Math.atan2(z, x);
  const wobble = 5 * Math.sin(3 * a + 0.2) + 3 * Math.sin(7 * a + 4.67);
  return Math.hypot(x, z) - ISLAND_RADIUS - wobble;
}

/** 0 at the lake's rim, 1 at its centre, negative outside. */
function lakeInset(x, z) {
  const dx = x - ZONES.LAKE.x;
  const dz = z - ZONES.LAKE.z;
  const d = Math.hypot(dx, dz);
  if (d > ZONES.LAKE.r) return -1;
  const a = Math.atan2(dz, dx);
  const rim = ZONES.LAKE.r - 2.5 + 2.5 * Math.cos(a) * Math.cos(3 * a);
  return 1 - d / rim;
}

/** Ground height at (x, z). 0 on the flats, negative under the lake and sea. */
export function terrainHeight(/** @type {number} */ x, /** @type {number} */ z, coast = coastDistance(x, z)) {
  // Past the old shoreline the ground runs flat into whatever hasn't loaded yet.
  if (coast > -BEACH_INLAND) return 0;
  const lake = lakeInset(x, z);
  if (lake > 0) {
    const shelf = 1 - Math.min(lake / 0.8, 1);
    return -LAKE_DEPTH * (1 - shelf * shelf);
  }
  let h = 0;
  for (const [hx, hz, r, top] of HILLS) {
    const t = ((x - hx) * (x - hx) + (z - hz) * (z - hz)) / (r * r);
    if (t < 1) h += top * (1 - t) * (1 - t);
  }
  // Nothing in nature is flat: a slow swell everywhere people didn't level the ground.
  const wild = (1 - lawnAmount(x, z)) * clear(x, z, ZONES.PLAZA) * clear(x, z, ZONES.LAKE) * clear(x, z, FIRST_MAST)
    * (1 - smoothstep(z, 130, 160) * (1 - smoothstep(x, 40, 80)));
  if (wild > 0) h += wild * Math.max(0, 1.1 + 1.3 * Math.sin(x * 0.043 + 1) * Math.sin(z * 0.051) + 0.8 * Math.sin(x * 0.083 + z * 0.067));
  // Hills settle down before the streets begin.
  h *= 1 - tramStop(x, z);
  return h && h * (1 - smoothstep(coast, -BEACH_INLAND - 40, -BEACH_INLAND));
}

/** 1 on the levelled ground of the tram stop. */
export function tramStop(/** @type {number} */ x, /** @type {number} */ z, soft = 22) {
  const s = TRAM_STOP;
  return 1 - smoothstep(Math.hypot(Math.max(s.minX - x, 0, x - s.maxX), Math.max(s.minZ - z, 0, z - s.maxZ)), 0, soft);
}

/** 0 inside a round place, 1 well outside it. */
const clear = (/** @type {number} */ x, /** @type {number} */ z, /** @type {{ x: number, z: number, r: number }} */ c) =>
  smoothstep(Math.hypot(x - c.x, z - c.z), c.r + 2, c.r + 34);

/** The open lawn in front of the tower: mown, no path, nothing wild. 1 inside, fading out at the edges. */
export function lawnAmount(/** @type {number} */ x, /** @type {number} */ z) {
  return (1 - smoothstep(Math.abs(x + 4), 120, 170)) * (1 - smoothstep(Math.abs(z + 112), 118, 150));
}

/** 1 on the middle of a walking path, fading to 0 at its edge. */
export function pathAmount(/** @type {number} */ x, /** @type {number} */ z) {
  let best = 0;
  for (const p of paths) {
    if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
    for (const s of p.segments) {
      const t = clamp(((x - s.x) * s.dx + (z - s.z) * s.dz) / (s.dx * s.dx + s.dz * s.dz), 0, 1);
      const d = Math.hypot(x - s.x - s.dx * t, z - s.z - s.dz * t);
      best = Math.max(best, 1 - smoothstep(d, p.w - 1.6, p.w + 1.6));
    }
  }
  return best;
}

const ROUND_ZONES = [ZONES.PLAZA, ZONES.LAKE, ZONES.PULSE, FIRST_MAST];

/** True when (x, z) is within `margin` of any named zone. */
export function inZone(/** @type {number} */ x, /** @type {number} */ z, margin = 0) {
  return ROUND_ZONES.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + margin) ** 2);
}

/** 1 where wild grass grows, 0 in zones, on paths and on sand. */
function grassAmount(x, z) {
  if (Math.hypot(x - ZONES.LAKE.x, z - ZONES.LAKE.z) < ZONES.LAKE.r + 0.8) return 0;
  if (x > 84 && x < 127 && z > 89.5 && z < 102.5) return 0; // under the platform
  // Grass has been winning against the old paving for years: thick at the rim, thin where people stand.
  for (const c of [ZONES.PLAZA, FIRST_MAST]) {
    const d = Math.hypot(x - c.x, z - c.z) / c.r;
    if (d < 1) return 0.62 * smoothstep(d, 0.72, 1);
  }
  return (1 - smoothstep(pathAmount(x, z), 0.05, 0.5));
}

function sandAmount(x, z) {
  const lake = Math.hypot(x - ZONES.LAKE.x, z - ZONES.LAKE.z) - ZONES.LAKE.r;
  return 1 - smoothstep(lake, -3, 1.5);
}

// -- Baked lookups for shaders --

/** World units covered by the baked terrain map (centred on the origin). */
export const TERRAIN_MAP_SPAN = 760;
const MAP_SIZE = 384;

/** @type {THREE.DataTexture | null} */
let terrainMap = null;

/** RGBA half-float map: R height, G path, B grass density, A sand. */
export function getTerrainMap() {
  if (terrainMap) return terrainMap;
  const half = THREE.DataUtils.toHalfFloat;
  const data = new Uint16Array(MAP_SIZE * MAP_SIZE * 4);
  let o = 0;
  for (let j = 0; j < MAP_SIZE; j++) {
    const z = ((j + 0.5) / MAP_SIZE - 0.5) * TERRAIN_MAP_SPAN;
    for (let i = 0; i < MAP_SIZE; i++) {
      const x = ((i + 0.5) / MAP_SIZE - 0.5) * TERRAIN_MAP_SPAN;
      const coast = coastDistance(x, z);
      data[o++] = half(terrainHeight(x, z, coast));
      const wild = 1 - lawnAmount(x, z);
      data[o++] = half(pathAmount(x, z) * wild);
      data[o++] = half(grassAmount(x, z) * wild);
      data[o++] = half(sandAmount(x, z));
    }
  }
  terrainMap = new THREE.DataTexture(data, MAP_SIZE, MAP_SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  terrainMap.minFilter = terrainMap.magFilter = THREE.LinearFilter;
  terrainMap.needsUpdate = true;
  return terrainMap;
}

const SHADE_SIZE = 512;
const shade = new Uint8Array(SHADE_SIZE * SHADE_SIZE).fill(255);
const shadeMap = new THREE.DataTexture(shade, SHADE_SIZE, SHADE_SIZE, THREE.RedFormat);
shadeMap.minFilter = shadeMap.magFilter = THREE.LinearFilter;
shadeMap.needsUpdate = true;

/** Darken the ground under something that stands on it, for good: it still reads where real shadows end. */
export function paintShade(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ r, amount = 0.4) {
  const unit = SHADE_SIZE / TERRAIN_MAP_SPAN;
  const cx = (x / TERRAIN_MAP_SPAN + 0.5) * SHADE_SIZE;
  const cz = (z / TERRAIN_MAP_SPAN + 0.5) * SHADE_SIZE;
  const reach = r * unit;
  for (let j = Math.max(0, Math.floor(cz - reach)); j <= Math.min(SHADE_SIZE - 1, cz + reach); j++) {
    for (let i = Math.max(0, Math.floor(cx - reach)); i <= Math.min(SHADE_SIZE - 1, cx + reach); i++) {
      const k = 1 - Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / reach;
      if (k > 0) shade[j * SHADE_SIZE + i] *= 1 - amount * smoothstep(k, 0, 0.8);
    }
  }
  shadeMap.needsUpdate = true;
}

export const NOISE_SIZE = 256;
/** @type {THREE.DataTexture | null} */
let noiseMap = null;

/** Tileable noise: R broad patches, G medium, B fine grain, A another broad field. */
export function getNoiseMap() {
  if (noiseMap) return noiseMap;
  const channels = [tileNoise(11, 4, 4), tileNoise(23, 8, 4), tileNoise(37, 48, 2), tileNoise(59, 3, 5)];
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) {
    for (let c = 0; c < 4; c++) data[i * 4 + c] = channels[c][i] * 255;
  }
  noiseMap = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE);
  noiseMap.wrapS = noiseMap.wrapT = THREE.RepeatWrapping;
  noiseMap.minFilter = THREE.LinearMipmapLinearFilter;
  noiseMap.magFilter = THREE.LinearFilter;
  noiseMap.generateMipmaps = true;
  noiseMap.needsUpdate = true;
  return noiseMap;
}

/** Periodic fractal value noise, normalised to 0..1. */
export function tileNoise(seed, baseCells, octaves) {
  const rand = seededRandom(seed);
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let o = 0, cells = baseCells, amp = 1; o < octaves; o++, cells *= 2, amp *= 0.5) {
    const lattice = Float32Array.from({ length: cells * cells }, rand);
    for (let y = 0; y < NOISE_SIZE; y++) {
      const v = (y / NOISE_SIZE) * cells;
      const y0 = v | 0;
      const fy = smoothstep(v - y0, 0, 1);
      const row0 = y0 * cells;
      const row1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < NOISE_SIZE; x++) {
        const u = (x / NOISE_SIZE) * cells;
        const x0 = u | 0;
        const x1 = (x0 + 1) % cells;
        const fx = smoothstep(u - x0, 0, 1);
        const top = lattice[row0 + x0] * (1 - fx) + lattice[row0 + x1] * fx;
        const bottom = lattice[row1 + x0] * (1 - fx) + lattice[row1 + x1] * fx;
        out[y * NOISE_SIZE + x] += amp * (top * (1 - fy) + bottom * fy);
      }
    }
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of out) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return out.map((v) => (v - min) / (max - min));
}

/**
 * Shared GLSL: ground colour as a function of world position. Grass blades use
 * the same function, so where they thin out the ground carries on seamlessly.
 */
export const TERRAIN_GLSL = /* glsl */ `
  ${LOAD_GLSL}
  uniform sampler2D uTerrainMap;
  uniform sampler2D uNoiseMap;
  uniform sampler2D uShadeMap;
  uniform vec3 uGrass[3];

  float shadeAt(vec2 xz) { return dot(xz, xz) > 105000.0 ? 1.0 : textureLod(uShadeMap, xz / ${TERRAIN_MAP_SPAN.toFixed(1)} + 0.5, 0.0).r; }

  float lawnAt(vec2 xz);

  // height, path, grass density, sand
  vec4 terrainAt(vec2 xz) {
    // Past the baked map the world is flat: only the biome decides what grows.
    if (dot(xz, xz) > 105000.0) return vec4(0.0, 0.0, biomeAt(xz) == 1 ? 1.0 - lawnAt(xz) : 0.0, 0.0);
    return texture2D(uTerrainMap, xz / ${TERRAIN_MAP_SPAN.toFixed(1)} + 0.5);
  }

  const vec3 DOME_AT[${DOMES.length}] = vec3[](${DOMES.map(([x, z, r]) => `vec3(${x.toFixed(1)}, ${z.toFixed(1)}, ${r.toFixed(1)})`).join(', ')});
  // lawnAmount() in JS, plus the ground the great domes stand on.
  float lawnAt(vec2 xz) {
    float near = (1.0 - smoothstep(120.0, 170.0, abs(xz.x + 4.0))) * (1.0 - smoothstep(118.0, 150.0, abs(xz.y + 112.0)));
    if (xz.y > -160.0 || dot(xz, xz) > 340000.0) return near;
    float domes = 1.0;
    for (int i = 0; i < ${DOMES.length}; i++) domes = min(domes, (distance(xz, DOME_AT[i].xy) - DOME_AT[i].z) / 40.0);
    return max(near, 1.0 - smoothstep(0.05, 0.5, max(domes, 0.0)));
  }

  // Hollows are deep and cool, open ground lighter, and straw drifts across both in long streaks.
  vec3 grassTone(vec2 xz) {
    float broad = texture2D(uNoiseMap, xz / 310.0).r;
    float patches = texture2D(uNoiseMap, xz / 97.0).g;
    float streak = texture2D(uNoiseMap, xz * vec2(1.0, 0.36) / 141.0 + 0.3).a;
    vec3 c = mix(uGrass[0], uGrass[1], smoothstep(0.2, 0.75, broad * 0.6 + patches * 0.4));
    c = mix(c, uGrass[2], smoothstep(0.46, 0.8, streak * 0.7 + broad * 0.35) * 0.75);
    return mix(c, vec3(0.115, 0.27, 0.13) * (0.92 + 0.16 * broad), lawnAt(xz));
  }
`;

/** Uniforms required by {@link TERRAIN_GLSL}. */
export function terrainUniforms() {
  return { uTerrainMap: { value: getTerrainMap() }, uNoiseMap: { value: getNoiseMap() }, uShadeMap: { value: shadeMap }, uGrass: { value: GRASS_TONES }, ...loadUniforms() };
}
