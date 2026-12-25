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
import { WIND_GLSL, weatherUniforms } from './weather.js';
import { keyDir, palette } from './sky.js';

/** Rings of [tile size, blade width, share of blades]: dense and fine up close, sparse and broad far out. */
const RINGS = [
  [64, 0.2, 0.44],
  [136, 0.4, 0.34],
  [290, 0.95, 0.22],
];
const BLADES = { low: 11000, medium: 46000, high: 96000 };
const FLOWERS = { low: 300, medium: 1100, high: 2000 };
const FLOWER_TILE = 150;
/** The tiles sit ahead of the camera by this share of their size; blades behind it are wasted. */
const FORWARD_SHIFT = 0.34;

const uniforms = {
  uTime: { value: 0 },
  uCamera: { value: new THREE.Vector2() },
  uForward: { value: new THREE.Vector2(0, -1) },
  uPlayer: { value: new THREE.Vector3() },
  uToSun: { value: keyDir },
  uThrough: { value: new THREE.Color() },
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
  uniforms.uThrough.value.copy(palette.key).multiplyScalar(palette.keyPower / Math.PI);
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
    Object.assign(shader.uniforms, terrainUniforms(), uniforms, coverUniforms, { uWind: weatherUniforms.uWind });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TERRAIN_GLSL}\n${COVER_GLSL}\n${WIND_GLSL}\n${PLACEMENT_GLSL}\n${plantGlsl}`)
      .replace('#include <beginnormal_vertex>', 'Plant plant = grow();\nvec3 objectNormal = plant.normal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = plant.position;\nvTone = plant.color;\nvThin = plant.thin;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nif (!plant.alive) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTone;\nvarying float vThin;\nuniform vec3 uToSun, uThrough;')
      // Low sun behind a blade lights it from within.
      .replace('#include <opaque_fragment>', /* glsl */ `
        #ifdef USE_FOG
          float against = max(dot(normalize(vAir), uToSun), 0.0);
          outgoingLight += vTone * vec3(1.25, 1.1, 0.55) * uThrough * vThin * against * against * against * 1.5;
        #endif
        #include <opaque_fragment>`)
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
  varying float vThin;

  struct Plant { vec3 position; vec3 normal; vec3 color; bool alive; float thin; };

  /** Repeat of this instance nearest to the view, and how much it should shrink at the tile's edge. */
  vec3 wrapToView(float tile) {
    vec2 centre = uCamera + uForward * tile * ${FORWARD_SHIFT};
    vec2 base = aSeed.xy * tile;
    vec2 xz = base + tile * floor((centre - base) / tile + 0.5);
    float edge = length(xz - centre) / (tile * 0.5) + aSeed.z * 0.25;
    // Where the ground lets go, everything growing on it goes too.
    return vec3(xz, (1.0 - smoothstep(0.85, 1.12, edge)) * smoothstep(-0.05, 0.25, loadedAt(xz)));
  }

  /** Horizontal lean at the tip: rolling gusts, a little flutter, and making way for the player. */
  vec2 leanAt(vec2 xz, float ground, float gust) {
    vec2 wind = uWind.xy;
    vec2 lean = wind * (0.1 + uWind.z * 0.12 + gust * 0.85);
    lean += wind.yx * sin(uTime * 3.1 + xz.x * 0.35 + aSeed.w * 6.28) * (0.04 + gust * 0.12);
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
    // Two scales of clump: whole swathes grow tall, and within them single tufts.
    float swathe = textureLod(uNoiseMap, spot.xy / 83.0, 1.0).a;
    float clump = textureLod(uNoiseMap, spot.xy / 19.0, 0.0).g;
    float size = spot.z * smoothstep(aSeed.z * 0.8, aSeed.z * 0.8 + 0.2, land.b);
    float height = size * mix(0.8, 2.0, aSeed.w) * mix(0.45, 1.5, swathe) * mix(0.55, 1.4, clump);
    bool stalk = aSeed.z > 0.965 && swathe > 0.45;
    if (stalk) height *= 1.75;
    // Out of the way of the lens.
    height *= smoothstep(5.0, 17.0, distance(cameraPosition, vec3(spot.x, land.r + 1.0, spot.y)));

    Plant plant;
    plant.alive = height > 0.08;
    plant.normal = terrainNormal(spot.xy);
    float gust = gustAt(spot.xy);
    vec2 lean = leanAt(spot.xy, land.r, gust);
    float up = position.y;
    float yaw = aSeed.z * 31.4;
    plant.position = vec3(spot.x, land.r - 0.05, spot.y);
    float wide = aTile.y * (0.5 + 0.5 * size) * (stalk ? 0.5 : 1.0);
    plant.position.xz += vec2(cos(yaw), sin(yaw)) * position.x * wide;
    lean += vec2(cos(yaw * 1.7), sin(yaw * 1.7)) * 0.22;
    plant.position.xz += lean * up * up * height;
    plant.position.y += up * height / (1.0 + dot(lean, lean) * 0.4 * up);

    vec3 tone = grassTone(spot.xy) * mix(0.8, 1.16, aSeed.w);
    if (stalk) tone = mix(tone, uGrass[2] * 1.1, 0.85);
    vec3 tip = mix(tone * 1.22 + vec3(0.012, 0.014, 0.0), uGrass[2], 0.22 * aSeed.w);
    // The pale undersides turn up as a gust rolls over them: that is the wave you see cross a field.
    tip = mix(tip, tip * 1.28 + vec3(0.03, 0.036, 0.022), gust);
    plant.color = mix(tone * 0.42, tip, up) * shadeAt(spot.xy);
    plant.thin = up;
    return plant;
  }
`;

const FLOWER_GLSL = /* glsl */ `
  attribute float aPart;

  vec3 petalColor(vec2 xz) {
    float pick = textureLod(uNoiseMap, xz / 210.0, 1.0).a + (aSeed.w - 0.5) * 0.12;
    vec3 c = mix(vec3(0.72, 0.7, 0.62), vec3(0.62, 0.46, 0.14), step(0.45, pick));
    return mix(c, vec3(0.3, 0.26, 0.44), step(0.6, pick));
  }

  Plant grow() {
    vec3 spot = wrapToView(${FLOWER_TILE.toFixed(1)});
    vec4 land = terrainAt(spot.xy);
    land.b *= uncovered(spot.xy);
    // Flowers gather in drifts instead of an even sprinkle.
    float drift = smoothstep(0.5, 0.66, textureLod(uNoiseMap, spot.xy / 75.0 + 0.4, 1.0).g);
    float size = spot.z * step(0.9, land.b) * step(aSeed.z, 0.02 + drift);
    float height = mix(1.3, 2.5, aSeed.w);

    Plant plant;
    plant.alive = size > 0.05;
    plant.normal = vec3(0.0, 1.0, 0.0);
    vec2 lean = leanAt(spot.xy, land.r, gustAt(spot.xy)) * 0.8;
    float up = min(position.y, 1.0);
    vec3 head = vec3(position.x, position.y - up, position.z) * mix(0.45, 0.75, aSeed.w);
    plant.position = vec3(spot.x, land.r, spot.y) + size * (head + vec3(0.0, up * height, 0.0));
    plant.position.xz += lean * up * up * height * size;
    vec3 petal = petalColor(spot.xy);
    plant.color = aPart < 0.5 ? grassTone(spot.xy) : aPart < 1.5 ? petal : petal * vec3(0.9, 0.7, 0.3);
    plant.thin = up * 0.5;
    return plant;
  }
`;
