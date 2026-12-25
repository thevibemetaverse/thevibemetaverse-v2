// @ts-check
import * as THREE from 'three';
import { patchLoad } from './load-field.js';
import { seededRandom } from './utils.js';

/**
 * Shared real-world surfaces, drawn in code: `material('brick')`.
 *
 * They need no UVs. Texture is projected from world space, so any box, beam or wall merged or instanced
 * at any size gets the right scale. Vertex and instance colors tint them. Every one loads in with the wave,
 * gets wet in the rain and collects dirt near the ground. All of them share one shader program.
 *
 *   material('concrete')                       // the shared one: never dispose or edit it
 *   material('paint', { tint: 0x7a2f28 })      // cached per option set
 *   material('steel', { local: true })         // for things that move: texture sticks to the object
 */

/**
 * @typedef {'concrete' | 'asphalt' | 'plaster' | 'brick' | 'wood' | 'steel' | 'paint' | 'glass' | 'snow' | 'sand' | 'rock' | 'bark'} MaterialName
 * @typedef {{ tint?: number | string, local?: boolean, vertexColors?: boolean, side?: THREE.Side, rough?: number, scale?: number }} MaterialOptions
 */

/** Seen by every material at once. weather.js writes `uWet`. */
export const surfaceUniforms = { uWet: { value: 0 } };

const SIZE = 512;
const MASK = SIZE - 1;

/**
 * low, mid, high: albedo across the texture's tone. span: world units per repeat. rough: at tone 0 and 1.
 * bump: normal strength. dirt: how much of it gathers near the ground.
 * @type {Record<MaterialName, { colors: [string, string, string], span: number, rough: [number, number], metal: number, bump: number, dirt: number, draw: string }>}
 */
const RECIPES = {
  concrete: { colors: ['#4f4e4b', '#807e78', '#9b9890'], span: 22, rough: [0.92, 0.7], metal: 0, bump: 0.7, dirt: 0.5, draw: 'concrete' },
  asphalt: { colors: ['#1c1d20', '#33353a', '#55575b'], span: 12, rough: [0.95, 0.74], metal: 0, bump: 0.8, dirt: 0, draw: 'asphalt' },
  plaster: { colors: ['#96897a', '#c2b7a6', '#d6cdbd'], span: 26, rough: [0.96, 0.84], metal: 0, bump: 0.45, dirt: 0.6, draw: 'plaster' },
  brick: { colors: ['#6f675d', '#6d3d30', '#9a5e48'], span: 9.6, rough: [0.96, 0.78], metal: 0, bump: 1.4, dirt: 0.45, draw: 'brick' },
  wood: { colors: ['#2f2219', '#6b4d36', '#94704f'], span: 9, rough: [0.86, 0.58], metal: 0, bump: 0.8, dirt: 0.35, draw: 'wood' },
  steel: { colors: ['#3b332e', '#5d6268', '#7d838a'], span: 18, rough: [0.72, 0.3], metal: 0.85, bump: 0.3, dirt: 0.4, draw: 'steel' },
  paint: { colors: ['#8d8478', '#cfcac0', '#dcd8cf'], span: 20, rough: [0.8, 0.42], metal: 0, bump: 0.35, dirt: 0.5, draw: 'paint' },
  glass: { colors: ['#10181c', '#1b2a30', '#24363c'], span: 40, rough: [0.16, 0.05], metal: 0.1, bump: 0.05, dirt: 0.15, draw: 'plaster' },
  snow: { colors: ['#a9bccb', '#d5dee6', '#eef2f4'], span: 24, rough: [0.9, 0.55], metal: 0, bump: 0.7, dirt: 0, draw: 'drift' },
  sand: { colors: ['#8a6547', '#b98d64', '#d1ab80'], span: 20, rough: [0.98, 0.88], metal: 0, bump: 0.9, dirt: 0, draw: 'ripple' },
  rock: { colors: ['#3a3a38', '#6c6a64', '#918d82'], span: 26, rough: [0.97, 0.76], metal: 0, bump: 1.7, dirt: 0.3, draw: 'rock' },
  bark: { colors: ['#1d1814', '#4a3f35', '#75695b'], span: 9, rough: [0.98, 0.88], metal: 0, bump: 1.8, dirt: 0.4, draw: 'bark' },
};
export const MATERIAL_NAMES = /** @type {MaterialName[]} */ (Object.keys(RECIPES));

/** @type {Map<string, THREE.MeshStandardMaterial>} */
const cache = new Map();

/** @param {MaterialName} name @param {MaterialOptions} [options] */
export function material(name, options = {}) {
  const key = `${name}|${options.tint ?? ''}|${options.local ? 1 : 0}|${options.vertexColors ? 1 : 0}|${options.side ?? ''}|${options.rough ?? ''}|${options.scale ?? ''}`;
  let made = cache.get(key);
  if (!made) cache.set(key, made = create(name, options));
  return made;
}

/** @param {MaterialName} name @param {MaterialOptions} options */
function create(name, { tint, local = false, vertexColors = false, side = THREE.FrontSide, rough = 1, scale = 1 }) {
  const recipe = RECIPES[name] ?? RECIPES.concrete;
  const m = new THREE.MeshStandardMaterial({ color: tint ?? 0xffffff, metalness: recipe.metal, roughness: 1, vertexColors, side });
  m.name = name;
  if (name === 'glass') Object.assign(m, { transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.6 });
  const own = {
    uSurface: { value: surfaceMap(recipe.draw) },
    uLow: { value: new THREE.Color(recipe.colors[0]) },
    uMid: { value: new THREE.Color(recipe.colors[1]) },
    uHigh: { value: new THREE.Color(recipe.colors[2]) },
    /** x: repeats per unit, y: normal strength, z: dirt, w: 1 when the pattern sticks to the object. */
    uShape: { value: new THREE.Vector4(1 / (recipe.span * scale), recipe.bump, recipe.dirt, local ? 1 : 0) },
    uRough: { value: new THREE.Vector2(recipe.rough[0] * rough, recipe.rough[1] * rough) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own, surfaceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStuck;\nvarying vec3 vStuckNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStuck = position;\nvStuckNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SURFACE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ALBEDO_GLSL}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(uRough.x, uRough.y, surface.tone), 0.14, wetness * 0.85);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 bumped = surface.lean * uShape.y * (1.0 - wetness * 0.6);
        normal = normalize(normal + (uShape.w > 0.5 ? normalMatrixOf(bumped) : (viewMatrix * vec4(bumped, 0.0)).xyz));`);
  };
  m.customProgramCacheKey = () => 'surface';
  return patchLoad(m);
}

/** Expects `vLoad`, the world position, from patchLoad. */
const SURFACE_GLSL = /* glsl */ `
  varying vec3 vStuck;
  varying vec3 vStuckNormal;
  uniform sampler2D uSurface;
  uniform vec3 uLow, uMid, uHigh;
  uniform vec4 uShape;
  uniform vec2 uRough;
  uniform float uWet;
  uniform mat3 normalMatrix;
  vec3 normalMatrixOf(vec3 v) { return normalMatrix * v; }

  /** tone: 0..1 across the three colors · lean: how far the normal tips, world axes. */
  struct Surface { float tone; vec3 lean; };

  Surface surfaceAt(vec3 p, vec3 n) {
    vec3 w = pow(abs(n), vec3(8.0));
    w /= w.x + w.y + w.z;
    vec3 dx = dFdx(p), dy = dFdy(p);
    Surface s = Surface(0.0, vec3(0.0));
    // Nearly every face points along one axis, so this is one read, not three.
    if (w.x > 0.02) { vec4 t = textureGrad(uSurface, p.zy, dx.zy, dy.zy); s.tone += t.b * w.x; s.lean += vec3(0.0, t.g - 0.5, t.r - 0.5) * w.x; }
    if (w.y > 0.02) { vec4 t = textureGrad(uSurface, p.xz, dx.xz, dy.xz); s.tone += t.b * w.y; s.lean += vec3(t.r - 0.5, 0.0, t.g - 0.5) * w.y; }
    if (w.z > 0.02) { vec4 t = textureGrad(uSurface, p.xy, dx.xy, dy.xy); s.tone += t.b * w.z; s.lean += vec3(t.r - 0.5, t.g - 0.5, 0.0) * w.z; }
    s.lean *= -2.0;
    return s;
  }
`;

const ALBEDO_GLSL = /* glsl */ `
  vec3 facing = uShape.w > 0.5 ? normalize(vStuckNormal) : inverseTransformDirection(normalize(vNormal), viewMatrix);
  vec3 stuck = uShape.w > 0.5 ? vStuck : vLoad;
  Surface surface = surfaceAt(stuck * uShape.x, facing);
  float weathered = texture2D(uSurface, (abs(facing.y) > 0.6 ? stuck.xz : vec2(stuck.x + stuck.z, stuck.y * 0.45)) * uShape.x * 0.13).a;
  diffuseColor.rgb *= surface.tone < 0.5 ? mix(uLow, uMid, surface.tone * 2.0) : mix(uMid, uHigh, surface.tone * 2.0 - 1.0);
  diffuseColor.rgb *= 0.8 + 0.4 * weathered;
  // Splash and dust gather on the lowest stretch of anything standing on the ground.
  float grime = uShape.z * (1.0 - smoothstep(0.0, 5.0, vLoad.y + weathered * 4.0 - 1.5)) * (1.0 - abs(facing.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.38, 0.34), grime);
  float wetness = uWet * smoothstep(-0.2, 0.7, facing.y + 0.25 + (weathered - 0.5) * 0.5);
  diffuseColor.rgb *= 1.0 - wetness * 0.38;
`;

// -- Drawing the surfaces --

/** Tiling value noise, 0..1. @param {number} seed @param {number} cellsX @param {number} octaves @param {number} [cellsY] */
function noise(seed, cellsX, octaves, cellsY = cellsX) {
  const rand = seededRandom(seed);
  const out = new Float32Array(SIZE * SIZE);
  let total = 0;
  for (let o = 0, amp = 1; o < octaves && cellsX << o <= SIZE; o++, amp *= 0.5) {
    const cx = cellsX << o;
    const cy = cellsY << o;
    const lattice = Float32Array.from({ length: cx * cy }, rand);
    total += amp;
    for (let y = 0; y < SIZE; y++) {
      const v = (y / SIZE) * cy;
      const y0 = v | 0;
      const fy = (v - y0) * (v - y0) * (3 - 2 * (v - y0));
      const a = y0 * cx;
      const b = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < SIZE; x++) {
        const u = (x / SIZE) * cx;
        const x0 = u | 0;
        const x1 = (x0 + 1) % cx;
        const fx = (u - x0) * (u - x0) * (3 - 2 * (u - x0));
        const top = lattice[a + x0] + (lattice[a + x1] - lattice[a + x0]) * fx;
        const low = lattice[b + x0] + (lattice[b + x1] - lattice[b + x0]) * fx;
        out[y * SIZE + x] += (top + (low - top) * fy) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** @type {{ soft: Float32Array, grit: Float32Array, long: Float32Array, broad: Float32Array } | null} */
let field = null;
const fields = () => (field ??= { soft: noise(3, 5, 5), grit: noise(17, 128, 2), long: noise(29, 3, 4, 32), broad: noise(41, 3, 3) });

const step = THREE.MathUtils.smoothstep;
const ridge = (/** @type {number} */ v) => 1 - Math.abs(v * 2 - 1);

/**
 * Each returns [height, tone] at a texel, both 0..1.
 * @type {Record<string, (x: number, y: number, i: number, f: NonNullable<typeof field>, r: Float32Array) => [number, number]>}
 */
const DRAW = {
  concrete(x, y, i, { soft, grit }) {
    // Board seams, tie holes and the odd air bubble.
    const seam = Math.min(y % 128, 128 - (y % 128));
    const hx = (x % 256) - 128;
    const hy = (y % 256) - 64;
    const hole = 1 - step(Math.hypot(hx, hy), 5, 7);
    const pit = step(grit[i], 0.8, 0.86) * step(soft[i], 0.5, 0.62);
    const line = 1 - step(seam, 0.6, 2.2);
    return [0.6 + soft[i] * 0.25 - pit * 0.35 - hole * 0.6 - line * 0.3, 0.3 + soft[i] * 0.55 + (grit[i] - 0.5) * 0.16 - pit * 0.2 - hole * 0.4 - line * 0.16];
  },
  asphalt(x, y, i, { soft, grit }) {
    const crack = step(ridge(soft[i]), 0.985, 0.998);
    return [grit[i] * 0.7 - crack * 0.5, grit[i] ** 2 * 0.95 + soft[i] * 0.2 - 0.06 - crack * 0.4];
  },
  plaster(x, y, i, { soft, grit, broad }) {
    const crack = step(ridge(broad[i] * 0.6 + soft[i] * 0.4), 0.992, 0.999);
    return [soft[i] * 0.7 + grit[i] * 0.16 - crack * 0.3, 0.3 + broad[i] * 0.4 + soft[i] * 0.25 + (grit[i] - 0.5) * 0.08 - crack * 0.35];
  },
  brick(x, y, i, { soft, grit }, r) {
    // 8 by 16 bricks a tile, half-bond.
    const row = y >> 5;
    const bx = (x + (row & 1) * 32) & MASK;
    const col = bx >> 6;
    const wear = (soft[i] - 0.5) * 3;
    const d = Math.min(bx & 63, 63 - (bx & 63), (y & 31) , 31 - (y & 31)) + wear;
    const body = step(d, 1, 3.4);
    const own = r[(row * 8 + col) & 255];
    return [body * (0.75 + own * 0.2) + grit[i] * 0.12, body < 0.5 ? 0.02 + grit[i] * 0.12 : 0.36 + own * 0.5 + (grit[i] - 0.5) * 0.2 + (soft[i] - 0.5) * 0.3];
  },
  wood(x, y, i, { soft, long, grit }, r) {
    const board = y >> 6;
    const edge = Math.min(y & 63, 63 - (y & 63));
    const gap = 1 - step(edge, 0.8, 2.4);
    const grain = long[(((y * 3 + board * 131) & MASK) * SIZE + ((x + board * 197) & MASK))];
    const rings = ridge((grain * 5 + soft[i] * 0.6) % 1);
    return [0.7 + rings * 0.14 + grain * 0.1 - gap * 0.7, 0.24 + rings * 0.26 + r[board] * 0.34 + (grit[i] - 0.5) * 0.12 - gap * 0.5];
  },
  steel(x, y, i, { soft, long, broad }) {
    const rust = step(soft[i] * 0.7 + broad[i] * 0.5, 0.72, 0.86);
    return [0.5 + long[i] * 0.2 + rust * soft[i] * 0.5, 0.56 + (long[i] - 0.5) * 0.4 + (broad[i] - 0.5) * 0.25 - rust * 0.55];
  },
  paint(x, y, i, { soft, grit, broad }) {
    const chip = step(soft[i] * 0.75 + grit[i] * 0.25 + broad[i] * 0.2, 0.83, 0.85);
    return [0.7 + soft[i] * 0.12 - chip * 0.35, 0.6 + (broad[i] - 0.5) * 0.25 + (soft[i] - 0.5) * 0.12 - chip * 0.55];
  },
  drift(x, y, i, { soft, grit, broad }) {
    return [broad[i] * 0.8 + soft[i] * 0.3 + grit[i] * 0.06, 0.35 + broad[i] * 0.4 + step(grit[i], 0.7, 0.95) * 0.3];
  },
  ripple(x, y, i, { soft, grit, broad }) {
    const wave = Math.sin((y / SIZE) * Math.PI * 2 * 14 + broad[i] * 9 + soft[i] * 3) * 0.5 + 0.5;
    return [wave * 0.45 + soft[i] * 0.4 + grit[i] * 0.1, 0.25 + wave * 0.2 + soft[i] * 0.4 + (grit[i] - 0.5) * 0.25];
  },
  rock(x, y, i, { soft, grit, broad, long }) {
    const strata = long[(((y + ((broad[i] * 120) | 0)) & MASK) * SIZE) + x];
    const crack = step(ridge(soft[i] * 0.7 + broad[i] * 0.3), 0.95, 0.995);
    return [strata * 0.55 + soft[i] * 0.6 + grit[i] * 0.08 - crack * 0.35, 0.12 + strata * 0.45 + soft[i] * 0.4 + (grit[i] - 0.5) * 0.2 - crack * 0.3];
  },
  bark(x, y, i, { long, soft, grit }) {
    // Plates stretched along the trunk (v).
    const turned = long[((x & MASK) * SIZE) + ((y + ((soft[i] * 60) | 0)) & MASK)];
    const groove = step(ridge(turned), 0.72, 0.96);
    return [0.75 - groove * 0.7 + soft[i] * 0.2, 0.55 - groove * 0.5 + (soft[i] - 0.5) * 0.5 + (grit[i] - 0.5) * 0.15];
  },
};

/** @type {Map<string, THREE.DataTexture>} */
const maps = new Map();

/** RG: slope · B: tone · A: broad weathering, read at a much larger scale. @param {string} draw */
function surfaceMap(draw) {
  const known = maps.get(draw);
  if (known) return known;
  const f = fields();
  const random = Float32Array.from({ length: 256 }, seededRandom(97));
  const n = SIZE * SIZE;
  const height = new Float32Array(n);
  const data = new Uint8Array(n * 4);
  const byte = (/** @type {number} */ v) => Math.max(0, Math.min(255, v * 255));
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i++) {
      const [h, tone] = DRAW[draw](x, y, i, f, random);
      height[i] = h;
      data[i * 4 + 2] = byte(tone);
      data[i * 4 + 3] = byte(f.broad[i] * 0.65 + f.soft[i] * 0.35);
    }
  }
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i++) {
      data[i * 4] = byte(0.5 + (height[y * SIZE + ((x + 1) & MASK)] - height[y * SIZE + ((x - 1) & MASK)]) * 1.1);
      data[i * 4 + 1] = byte(0.5 + (height[((y + 1) & MASK) * SIZE + x] - height[((y - 1) & MASK) * SIZE + x]) * 1.1);
    }
  }
  const map = new THREE.DataTexture(data, SIZE, SIZE);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  maps.set(draw, map);
  return map;
}
