// @ts-check
/**
 * Grass and wildflowers. Every blade lives in a square tile that wraps around
 * the camera, so a small fixed set of blades covers the whole island: the
 * vertex shader snaps each one to its nearest repeat, reads the terrain map for
 * height and density, and paints it with the same colour as the ground below.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { TERRAIN_GLSL, terrainUniforms } from './terrain.js';
import { seededRandom } from './utils.js';
import { COVER_GLSL, coverUniforms } from './build-cover.js';

/** Rings of [tile size, blade width, share of blades]: dense and fine up close, sparse and broad far out. */
const RINGS = [
  [58, 0.34, 0.42],
  [120, 0.62, 0.36],
  [230, 1.25, 0.22],
];
const BLADES = { low: 8000, medium: 26000, high: 52000 };
const FLOWERS = { low: 500, medium: 1700, high: 2800 };
const FLOWER_TILE = 150;
/** The tiles sit ahead of the camera by this share of their size; blades behind it are wasted. */
const FORWARD_SHIFT = 0.34;

const uniforms = {
  uTime: { value: 0 },
  uCamera: { value: new THREE.Vector2() },
  uForward: { value: new THREE.Vector2(0, -1) },
  uPlayer: { value: new THREE.Vector3() },
};
const forward = new THREE.Vector3();

export function initGrass() {
  const grass = new THREE.Mesh(createBladeGeometry(BLADES[state.quality]), createMeadowMaterial(BLADE_GLSL));
  const flowers = new THREE.Mesh(createFlowerGeometry(FLOWERS[state.quality]), createMeadowMaterial(FLOWER_GLSL));
  for (const mesh of [grass, flowers]) {
    // Placement happens on the GPU around the camera; there is no CPU-side bound to cull by.
    mesh.frustumCulled = false;
    mesh.receiveShadow = state.quality !== 'low';
    state.scene?.add(mesh);
  }
  grass.name = 'grass';
  flowers.name = 'flowers';
}

export function updateGrass() {
  if (!state.camera || !state.player) return;
  uniforms.uTime.value = env.shaderTime;
  uniforms.uPlayer.value.copy(state.player.position);
  state.camera.getWorldDirection(forward);
  const flat = Math.hypot(forward.x, forward.z) || 1;
  uniforms.uForward.value.set(forward.x / flat, forward.z / flat);
  // World matrix, not .position: in VR the camera hangs off a moving rig.
  const { elements } = state.camera.matrixWorld;
  uniforms.uCamera.value.set(elements[12], elements[14]);
}

/** Three stacked triangles: a quad tapering into a point. `position.x` is the side, `position.y` the height. */
function createBladeGeometry(count) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.4, 0.5, 0, 0.4, 0.5, 0, 0, 1, 0], 3)
  );
  geo.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const tile = new Float32Array(count * 2);
  let i = 0;
  RINGS.forEach(([size, width, share], r) => {
    const end = r === RINGS.length - 1 ? count : i + Math.floor(count * share);
    for (; i < end; i++) tile.set([size, width], i * 2);
  });
  geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(tile, 2));
  return scatter(geo, count, 7);
}

/** A stem plus five petals. `aPart`: 0 stem, 1 petal, 2 petal root. */
function createFlowerGeometry(count) {
  const position = [-0.07, 0, 0, 0.07, 0, 0, 0, 1, 0];
  const part = [0, 0, 0];
  const index = [0, 1, 2];
  const petals = 5;
  for (let p = 0; p < petals; p++) {
    const a = (p / petals) * Math.PI * 2;
    const at = (angle, r, y) => [Math.cos(angle) * r, y, Math.sin(angle) * r];
    const o = position.length / 3;
    position.push(...at(a, 0.05, 1), ...at(a - 0.52, 0.3, 1.06), ...at(a, 0.52, 1.16), ...at(a + 0.52, 0.3, 1.06));
    part.push(2, 1, 1, 1);
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  geo.setIndex(index);
  return scatter(geo, count, 19);
}

/** Random (u, v) inside the tile plus two spare randoms per instance. */
function scatter(geo, count, seed) {
  const rand = seededRandom(seed);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rand), 4));
  geo.instanceCount = count;
  return geo;
}

/** Lambert, so blades take exactly the same sun, sky, shadow and fog as the ground they grow from. */
function createMeadowMaterial(plantGlsl) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, terrainUniforms(), uniforms, coverUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TERRAIN_GLSL}\n${COVER_GLSL}\n${PLACEMENT_GLSL}\n${plantGlsl}`)
      .replace('#include <beginnormal_vertex>', 'Plant plant = grow();\nvec3 objectNormal = plant.normal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = plant.position;\nvTone = plant.color;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nif (!plant.alive) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTone;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTone;')
      // Both faces of a blade share the ground's normal; flipping it would turn half the lawn black.
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;'
      );
  };
  material.customProgramCacheKey = () => plantGlsl;
  return material;
}

const PLACEMENT_GLSL = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform vec2 uCamera, uForward;
  uniform vec3 uPlayer;
  varying vec3 vTone;

  struct Plant { vec3 position; vec3 normal; vec3 color; bool alive; };

  /** Repeat of this instance nearest to the view, and how much it should shrink at the tile's edge. */
  vec3 wrapToView(float tile) {
    vec2 centre = uCamera + uForward * tile * ${FORWARD_SHIFT};
    vec2 base = aSeed.xy * tile;
    vec2 xz = base + tile * floor((centre - base) / tile + 0.5);
    float edge = length(xz - centre) / (tile * 0.5) + aSeed.z * 0.25;
    return vec3(xz, 1.0 - smoothstep(0.85, 1.12, edge));
  }

  float gustAt(vec2 xz) {
    return smoothstep(0.38, 0.8, texture2D(uNoiseMap, xz / 170.0 + vec2(-0.05, 0.031) * uTime).g);
  }

  /** Horizontal lean at the tip: rolling gusts, a little flutter, and making way for the player. */
  vec2 leanAt(vec2 xz, float ground, float gust) {
    vec2 wind = vec2(0.85, -0.53);
    vec2 lean = wind * (0.12 + gust * 0.75);
    lean += wind.yx * sin(uTime * 3.1 + xz.x * 0.35 + aSeed.w * 6.28) * (0.06 + gust * 0.1);
    vec2 away = xz - uPlayer.xz;
    float d = length(away);
    float push = (1.0 - smoothstep(0.8, 4.5, d)) * (1.0 - smoothstep(1.0, 4.0, abs(uPlayer.y - ground)));
    return lean + away / max(d, 0.05) * push * 1.5;
  }

  vec3 terrainNormal(vec2 xz) {
    vec2 e = vec2(1.5, 0.0);
    return normalize(vec3(
      terrainAt(xz - e.xy).r - terrainAt(xz + e.xy).r, 3.0,
      terrainAt(xz - e.yx).r - terrainAt(xz + e.yx).r));
  }
`;

const BLADE_GLSL = /* glsl */ `
  attribute vec2 aTile;

  Plant grow() {
    vec3 spot = wrapToView(aTile.x);
    vec4 land = terrainAt(spot.xy);
    land.b *= uncovered(spot.xy);
    float clump = texture2D(uNoiseMap, spot.xy / 31.0).r;
    float size = spot.z * smoothstep(aSeed.z * 0.8, aSeed.z * 0.8 + 0.2, land.b);
    float height = size * mix(0.9, 2.1, aSeed.w) * mix(0.65, 1.35, clump);

    Plant plant;
    plant.alive = height > 0.08;
    plant.normal = terrainNormal(spot.xy);
    float gust = gustAt(spot.xy);
    vec2 lean = leanAt(spot.xy, land.r, gust);
    float up = position.y;
    float yaw = aSeed.z * 31.4;
    plant.position = vec3(spot.x, land.r - 0.05, spot.y);
    plant.position.xz += vec2(cos(yaw), sin(yaw)) * position.x * aTile.y * (0.5 + 0.5 * size);
    plant.position.xz += lean * up * up * height;
    plant.position.y += up * height / (1.0 + dot(lean, lean) * 0.35 * up);

    vec3 tone = grassTone(spot.xy) * mix(0.86, 1.14, aSeed.w);
    vec3 tip = tone * 1.25 + vec3(0.03, 0.045, 0.0);
    tip = mix(tip, tip * 1.22 + vec3(0.02, 0.045, 0.01), gust);
    plant.color = mix(tone * 0.7, tip, up);
    return plant;
  }
`;

const FLOWER_GLSL = /* glsl */ `
  attribute float aPart;

  vec3 petalColor(vec2 xz) {
    float pick = texture2D(uNoiseMap, xz / 210.0).a + (aSeed.w - 0.5) * 0.22;
    vec3 c = mix(vec3(0.95, 0.93, 0.86), vec3(1.0, 0.62, 0.06), step(0.36, pick));
    c = mix(c, vec3(0.95, 0.24, 0.42), step(0.5, pick));
    return mix(c, vec3(0.42, 0.3, 0.95), step(0.64, pick));
  }

  Plant grow() {
    vec3 spot = wrapToView(${FLOWER_TILE.toFixed(1)});
    vec4 land = terrainAt(spot.xy);
    land.b *= uncovered(spot.xy);
    // Flowers gather in drifts instead of an even sprinkle.
    float drift = smoothstep(0.48, 0.64, texture2D(uNoiseMap, spot.xy / 75.0 + 0.4).g);
    float size = spot.z * step(0.9, land.b) * step(aSeed.z, 0.08 + drift);
    float height = mix(1.5, 2.7, aSeed.w);

    Plant plant;
    plant.alive = size > 0.05;
    plant.normal = vec3(0.0, 1.0, 0.0);
    vec2 lean = leanAt(spot.xy, land.r, gustAt(spot.xy)) * 0.8;
    float up = min(position.y, 1.0);
    vec3 head = vec3(position.x, position.y - up, position.z) * mix(1.0, 1.7, aSeed.w);
    plant.position = vec3(spot.x, land.r, spot.y) + size * (head + vec3(0.0, up * height, 0.0));
    plant.position.xz += lean * up * up * height * size;
    vec3 petal = petalColor(spot.xy);
    plant.color = aPart < 0.5 ? grassTone(spot.xy) : aPart < 1.5 ? petal : mix(petal, vec3(0.9, 0.55, 0.05), 0.7);
    return plant;
  }
`;
