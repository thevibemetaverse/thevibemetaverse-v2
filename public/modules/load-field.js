// @ts-check
/**
 * What has loaded and what hasn't, for physics, shaders and everything between.
 * One texel per land tile; places that are loading right now are revealed by a wave.
 *
 * R loaded · G biome · B number of the wave revealing it (0: settled)
 */
import * as THREE from 'three';
import { emit } from './bus.js';
import { BIOME, REGIONS, TILE, WORLD_LIMIT, inGreen, tileOf } from '../shared/land.js';

const SIDE = Math.ceil(WORLD_LIMIT / TILE) * 2;
const HALF = SIDE / 2;
const MAX_WAVES = 4;
/** World units per second the front travels, easing out. */
const WAVE_SPEED = 150;

const data = new Uint8Array(SIDE * SIDE * 4);
const map = new THREE.DataTexture(data, SIDE, SIDE);
map.minFilter = map.magFilter = THREE.LinearFilter;

/** xy: centre, z: radius now, w: 1 while travelling. */
const waves = Array.from({ length: MAX_WAVES }, () => new THREE.Vector4(0, 0, 0, 0));
/** @type {Array<{ reach: number, t: number, tiles: number[] } | null>} */
const running = Array.from({ length: MAX_WAVES }, () => null);
/** xy: centre, z: radius of the one bit of ground a newcomer starts with. */
const patch = new THREE.Vector3(0, 0, 0);
export const setPatch = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ r) => patch.set(x, z, r);

/** xy: centre, z: how far the world has let go around it. */
const unload = new THREE.Vector3(0, 0, 0);
export const setUnload = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ r) => unload.set(x, z, r);

/**
 * The dark (night.js): ground that is loaded and has let go again for now. xy: centre, z: radius, 0 for none.
 * The last one is only bare: you can stand on it.
 */
export const dark = Array.from({ length: 3 }, () => new THREE.Vector3(0, 0, 0));
/** How far inside a hole (x, z) is; below 0 there's ground. @param {number} x @param {number} z */
export function holeDepth(x, z) {
  let deep = -Infinity;
  for (let i = 0; i < dark.length - 1; i++) if (dark[i].z > 0) deep = Math.max(deep, dark[i].z - Math.hypot(x - dark[i].x, z - dark[i].y));
  return deep;
}

/** xyz: the player's chest, w: 1 while the camera is following them. */
export const sightline = new THREE.Vector4(0, 0, 0, 0);
/** xyz: the face of whoever is talking to the player, w: how much of a lamp the camera holds up to it. */
export const facing = new THREE.Vector4(0, 0, 0, 0);
/** Keep what stands between the camera and here from hiding it. `k` 0 to stop. */
export const setSightline = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ k) => sightline.set(x, y, z, k);

const uniforms = { uSightline: { value: sightline }, uUnload: { value: unload }, uHoles: { value: dark }, uPatch: { value: patch }, uLoadMap: { value: map }, uWaves: { value: waves }, uLoadTime: { value: 0 } };

const texel = (/** @type {number} */ tx, /** @type {number} */ tz) => ((tz + HALF) * SIDE + tx + HALF) * 4;
const inMap = (/** @type {number} */ tx, /** @type {number} */ tz) => tx >= -HALF && tx < HALF && tz >= -HALF && tz < HALF;

for (let tz = -HALF; tz < HALF; tz++) {
  for (let tx = -HALF; tx < HALF; tx++) {
    if (!inGreen((tx + 0.5) * TILE, (tz + 0.5) * TILE)) continue;
    data[texel(tx, tz)] = 255;
    data[texel(tx, tz) + 1] = BIOME.GREEN;
  }
}
map.needsUpdate = true;

export const loadUniforms = () => uniforms;

/** Whether the ground at (x, z) exists yet. @param {number} x @param {number} z */
export function isLoaded(x, z) {
  const tx = tileOf(x);
  const tz = tileOf(z);
  if (!inMap(tx, tz)) return false;
  const o = texel(tx, tz);
  if (!data[o]) return Math.hypot(x - patch.x, z - patch.y) < patch.z;
  const w = data[o + 2];
  return !w || Math.hypot(x - waves[w - 1].x, z - waves[w - 1].y) < waves[w - 1].z;
}

/** @param {number} x @param {number} z @returns {number} BIOME, 0 when unloaded */
export function biomeAt(x, z) {
  return isLoaded(x, z) ? data[texel(tileOf(x), tileOf(z)) + 1] || BIOME.GREEN : 0;
}

/** What the tile at (x, z) is, or is about to be when the wave reaches it; 0 for nothing. @param {number} x @param {number} z */
export function tileBiome(x, z) {
  const tx = tileOf(x);
  const tz = tileOf(z);
  return inMap(tx, tz) && data[texel(tx, tz)] ? data[texel(tx, tz) + 1] : 0;
}

/** Mark tiles loaded without any show. @param {number[]} flat - tx, tz, biome, … */
export function setTiles(flat) {
  for (let i = 0; i < flat.length; i += 3) {
    if (!inMap(flat[i], flat[i + 1])) continue;
    const o = texel(flat[i], flat[i + 1]);
    data[o] = 255;
    data[o + 1] = flat[i + 2];
    data[o + 2] = 0;
  }
  map.needsUpdate = true;
}

/** Load tiles in a wave spreading from (x, z). @param {{ x: number, z: number, tiles: number[] }} o */
export function loadIn({ x, z, tiles }) {
  const w = running.indexOf(null);
  setTiles(tiles);
  if (w < 0) return;
  let reach = 0;
  for (let i = 0; i < tiles.length; i += 3) {
    if (!inMap(tiles[i], tiles[i + 1])) continue;
    data[texel(tiles[i], tiles[i + 1]) + 2] = w + 1;
    reach = Math.max(reach, Math.hypot((tiles[i] + 0.5) * TILE - x, (tiles[i + 1] + 0.5) * TILE - z) + TILE);
  }
  waves[w].set(x, z, 0, 1);
  running[w] = { reach, t: 0, tiles };
  emit('land:wave', { x, z, reach });
}

export function updateLoadField(/** @type {number} */ delta) {
  uniforms.uLoadTime.value = (performance.now() / 1000) % 1000;
  running.forEach((run, w) => {
    if (!run) return;
    run.t += delta;
    // A held breath, then it goes.
    waves[w].z = Math.max(0, run.t - 0.35) ** 1.25 * WAVE_SPEED;
    if (waves[w].z < run.reach + 60) return;
    for (let i = 0; i < run.tiles.length; i += 3) data[texel(run.tiles[i], run.tiles[i + 1]) + 2] = 0;
    map.needsUpdate = true;
    waves[w].w = 0;
    running[w] = null;
  });
}

/** Regions are finished places; they switch on when their story says so. @param {keyof typeof REGIONS} id */
export function regionTiles(id) {
  const { x, z, r, biome } = REGIONS[id];
  const flat = [];
  for (let tx = tileOf(x - r); tx <= tileOf(x + r); tx++) {
    for (let tz = tileOf(z - r); tz <= tileOf(z + r); tz++) {
      if (Math.hypot((tx + 0.5) * TILE - x, (tz + 0.5) * TILE - z) < r) flat.push(tx, tz, biome);
    }
  }
  return flat;
}

/** loadedAt(): above 0 is solid, and it counts distance from the edge in tiles. waveGlow(): 1 at a travelling front. */
export const LOAD_GLSL = /* glsl */ `
  #ifndef LOAD_FIELD
  #define LOAD_FIELD
  uniform sampler2D uLoadMap;
  uniform vec4 uWaves[${MAX_WAVES}];
  uniform float uLoadTime;
  uniform vec3 uPatch;
  uniform vec3 uUnload;
  uniform vec3 uHoles[3];
  ivec2 loadTexel(vec2 xz) { return clamp(ivec2(floor(xz / ${TILE}.0)) + ${HALF}, ivec2(0), ivec2(${SIDE - 1})); }
  int biomeAt(vec2 xz) {
    int b = int(texelFetch(uLoadMap, loadTexel(xz), 0).g * 255.0 + 0.5);
    return b == 0 && uPatch.z > 0.0 ? 1 : b;
  }
  float loadedAt(vec2 xz) {
    float l = textureLod(uLoadMap, xz / ${(SIDE * TILE).toFixed(1)} + 0.5, 0.0).r - 0.5;
    int w = int(texelFetch(uLoadMap, loadTexel(xz), 0).b * 255.0 + 0.5);
    if (w > 0) l = min(l + 0.5, (uWaves[w - 1].z - distance(xz, uWaves[w - 1].xy)) / ${TILE}.0);
    if (uUnload.z > 0.0) l = min(l, (distance(xz, uUnload.xy) - uUnload.z) / ${TILE}.0);
    for (int i = 0; i < 3; i++) if (uHoles[i].z > 0.0) l = min(l, (distance(xz, uHoles[i].xy) - uHoles[i].z) / ${TILE}.0);
    return uPatch.z > 0.0 ? max(l, (uPatch.z - distance(xz, uPatch.xy)) / ${TILE}.0) : l;
  }
  float waveGlow(vec2 xz) {
    if (uUnload.z > 0.0) return exp(-abs(distance(xz, uUnload.xy) - uUnload.z) / 9.0);
    int w = int(texelFetch(uLoadMap, loadTexel(xz), 0).b * 255.0 + 0.5);
    float g = w == 0 ? 0.0 : exp(-abs(uWaves[w - 1].z - distance(xz, uWaves[w - 1].xy)) / 9.0);
    for (int i = 0; i < 3; i++) if (uHoles[i].z > 0.0) g = max(g, exp(-abs(distance(xz, uHoles[i].xy) - uHoles[i].z) / 6.0));
    return g;
  }
  // What hasn't loaded is drawn, not built: pale survey ink. The front that builds it carries the lamp's warmth.
  const vec3 WIRE = vec3(0.30, 0.50, 0.60);
  const vec3 FRONT = vec3(1.0, 0.56, 0.24);
  #endif
`;

/** Thin antialiased lines every `step_` units. Fragment shaders only. */
export const GRID_GLSL = /* glsl */ `
  float gridLine(vec2 p, float step_) {
    vec2 g = abs(fract(p / step_ - 0.5) - 0.5) * step_;
    vec2 w = fwidth(p) * 1.2 + 0.02;
    vec2 l = (1.0 - smoothstep(vec2(0.0), w, g)) * min(vec2(1.0), 0.12 / w + 0.15);
    return max(l.x, l.y);
  }
`;

/**
 * A narrow opening from the camera to the player through whatever is in between: posts, crates, trunks. What runs
 * along the view, like the wall beside you, stays, and so does the floor.
 */
const SIGHTLINE_GLSL = /* glsl */ `
  uniform vec4 uSightline;
  float openToPlayer(vec3 p, vec3 n) {
    if (uSightline.w < 0.01 || p.y < uSightline.y - 5.2) return 0.0;
    vec3 to = uSightline.xyz - cameraPosition;
    float reach = length(to);
    to /= reach;
    vec3 ray = p - cameraPosition;
    float along = dot(ray, to);
    vec3 off = ray - to * along;
    off.y *= 0.6;
    float r = mix(1.1, 2.7, clamp(along / reach, 0.0, 1.0));
    return uSightline.w * (1.0 - smoothstep(r * 0.62, r * 1.25, length(off))) * smoothstep(1.6, 3.4, reach - along) * smoothstep(0.12, 0.4, abs(dot(n, normalize(ray)))) * 0.94;
  }
`;

/**
 * Make a built-in material obey the field: scan lines where its ground hasn't loaded,
 * and up out of the floor as the wave passes.
 * @template {THREE.Material} M @param {M} material @param {boolean} [whole] never opened up to show the player: people
 * @returns {M}
 */
export function patchLoad(material, whole = false) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LOAD_GLSL}\nvarying vec3 vLoad;`)
      .replace('#include <project_vertex>', /* glsl */ `
        vec4 loadWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          loadWorld = instanceMatrix * loadWorld;
        #endif
        loadWorld = modelMatrix * loadWorld;
        vLoad = loadWorld.xyz;
        #include <project_vertex>
        float rise = 1.0 - smoothstep(0.0, 1.3, loadedAt(loadWorld.xz));
        // What already stands on the patch stays put when the wave leaves it.
        bool rooted = uPatch.z > 0.0 && distance(loadWorld.xz, uPatch.xy) < uPatch.z;
        if (!rooted && rise > 0.0 && waveGlow(loadWorld.xz) > 0.002) {
          gl_Position = projectionMatrix * viewMatrix * vec4(loadWorld.x, loadWorld.y * (1.0 - rise * rise * 0.85), loadWorld.z, 1.0);
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LOAD_GLSL}\nvarying vec3 vLoad;\n${whole ? '' : SIGHTLINE_GLSL}`)
      .replace('#include <clipping_planes_fragment>', /* glsl */ `#include <clipping_planes_fragment>
        ${whole ? '' : `float opened = openToPlayer(vLoad, normalize(cross(dFdx(vLoad), dFdy(vLoad)) + 1e-9));
        if (opened > 0.0 && opened > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`}
        float solid = loadedAt(vLoad.xz);
        float front = waveGlow(vLoad.xz);
        if (solid < 0.0) {
          vec3 span = vec3(8.0, 1.6, 8.0);
          vec3 q = abs(fract(vLoad / span - 0.5) - 0.5) * span;
          vec3 qw = fwidth(vLoad) * 1.1 + 0.02;
          vec3 ql = 1.0 - smoothstep(vec3(0.0), qw, q);
          if (max(ql.y * step(qw.y, 0.8), max(ql.x, ql.z)) < 0.5) discard;
        }`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        if (solid < 0.0) outgoingLight = WIRE * 0.5;
        outgoingLight += FRONT * front * front * 1.7;
        #include <opaque_fragment>`);
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `load:${whole ? 'whole:' : ''}${key?.() ?? ''}:${before ?? ''}`;
  return material;
}
