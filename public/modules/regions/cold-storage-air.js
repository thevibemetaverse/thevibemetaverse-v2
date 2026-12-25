// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { palette, skyNoise } from '../sky.js';
import { skyColors } from '../lighting.js';
import { CX, CZ, ROOM, HALL, STACKS, wz, ramp, coldHeight } from './cold-storage-plan.js';

/** Air in the cold: thin and clear up high, dark inside him, snow on the wind, cloud against his cheek. */

const { clamp, lerp } = THREE.MathUtils;
/** 0 outside, 1 in the room under him. Read by sound. */
export const air = { indoors: 0, near: 0, height: 0, still: false };

const COLD = new THREE.Color(0.8, 0.92, 1.06);
const DARK = new THREE.Color(0.012, 0.02, 0.028);
const uniforms = { uTime: { value: 0 }, uNoise: { value: /** @type {THREE.Texture | null} */ (null) }, uLit: { value: palette.cloudLit }, uShade: { value: palette.cloudShade }, uAmbient: { value: skyColors.ambient }, uOut: { value: 1 }, uWarm: { value: new Float32Array(16) } };
export const steamPower = uniforms.uWarm.value;

/** @type {THREE.Points} */
let snow;
const keep = { key: 0, hemi: 0 };

/** Weather is set for the whole world every frame; adjust it here at the last moment, only when someone is standing in the cold. */
export function initAir(/** @type {THREE.Group} */ group) {
  uniforms.uNoise.value = skyNoise();
  const scene = /** @type {THREE.Scene} */ (state.scene);
  const before = scene.onBeforeRender;
  scene.onBeforeRender = function (...args) {
    before.apply(this, args);
    const { near, indoors, height } = air;
    if (near <= 0) return;
    const fog = /** @type {THREE.FogExp2} */ (scene.fog);
    fog.density *= lerp(1, lerp(0.62, 0.31, height), near);
    fog.color.lerp(TINT.copy(fog.color).multiply(COLD), near);
    if (indoors > 0) {
      fog.color.lerp(DARK, indoors);
      for (const o of lights()) o.intensity *= 1 - indoors * (o.type === 'DirectionalLight' ? 1 : 0.86);
    }
    scene.environmentIntensity = lerp(1, 0.12, indoors);
  };
  group.add(snowfall(), cheekClouds(), steam());
}
const TINT = new THREE.Color();
/** @type {THREE.Light[] | null} */
let sky = null;
function lights() {
  return (sky ??= /** @type {THREE.Light[]} */ (state.scene?.children.filter((o) => o.type === 'DirectionalLight' || o.type === 'HemisphereLight') ?? []));
}

export function updateAir(/** @type {number} */ delta, /** @type {number} */ distance) {
  const p = state.player?.position;
  if (!p) return;
  const v = p.z - CZ;
  const x = p.x - CX;
  air.near = 1 - ramp(distance, 560, 900);
  const low = 1 - ramp(p.y, 40, 70);
  const deep = Math.max(ramp(v, HALL.from + 2, HALL.from - 46) * ramp(Math.abs(x), HALL.half + 6, HALL.half + 2) * (v > 80 ? 1 : 0), ramp(Math.hypot(x - ROOM.x, v - ROOM.v), ROOM.r + 10, ROOM.r - 2)) * low;
  air.indoors += (deep - air.indoors) * (1 - Math.exp(-delta * 3));
  air.height = ramp(p.y, 60, 230);
  uniforms.uTime.value = env.shaderTime;
  uniforms.uOut.value = 1 - air.indoors;
  snow.visible = air.near > 0 && air.indoors < 0.95 && !air.still;
}

// --- Snow -------------------------------------------------------------------------

const BOX = 170;
function snowfall() {
  const count = { low: 700, medium: 1700, high: 2600 }[state.quality] ?? 1700;
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  snow = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uScale: { value: 1 } }, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vFade;
      void main() {
        // A block of falling snow that follows the camera, wrapped so it never ends.
        float gust = 1.0 + 0.6 * sin(uTime * 0.23) * sin(uTime * 0.11 + 2.0);
        vec3 p = position * ${BOX.toFixed(1)};
        p += vec3(uTime * 17.0 + sin(uTime * 0.23) * 9.0, -uTime * (6.0 + position.x * 5.0), uTime * 6.0);
        p.x += sin(uTime * 1.3 + position.z * 40.0) * 1.6 * gust;
        p.z += cos(uTime * 1.1 + position.x * 40.0) * 1.4;
        p = mod(p - cameraPosition, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = clamp((0.09 + position.y * 0.12) * projectionMatrix[1][1] * 540.0 / d, 1.0, 4.5);
        vFade = smoothstep(3.0, 12.0, d) * (1.0 - smoothstep(55.0, 84.0, d));
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uAmbient;
      uniform float uOut;
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uAmbient * 1.5 + 0.05, (1.0 - smoothstep(0.2, 1.0, d)) * vFade * 0.75 * uOut);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  snow.frustumCulled = false; // lives around the camera
  snow.name = 'cold-snow';
  return snow;
}

// --- Soft shapes that face you ------------------------------------------------------

/** @param {number} count @param {string} place GLSL that sets `centre`, `size` and `fade` from `aSeed` @param {string} shade GLSL body that sets gl_FragColor */
function puffs(count, place, shade) {
  const plane = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.attributes.position);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? Math.floor(i / 4) : Math.random())), 4));
  geo.instanceCount = count;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uStacks: { value: STACKS.map(([x, v, s]) => new THREE.Vector4(CX + x, coldHeight(x, v) + 14 * s, wz(v), s)) } },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec4 uStacks[${STACKS.length}];
      uniform float uWarm[16];
      varying vec2 vUv;
      varying vec4 vSeed;
      varying float vFade;
      void main() {
        vec3 centre = vec3(0.0);
        vec2 size = vec2(1.0);
        float fade = 1.0;
        ${place}
        vUv = position.xy;
        vSeed = aSeed;
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        vFade = fade * smoothstep(0.0, 1.0, -mv.z / (size.x * 0.9));
        mv.xy += position.xy * size;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uOut;
      uniform vec3 uLit, uShade, uAmbient;
      varying vec2 vUv;
      varying vec4 vSeed;
      varying float vFade;
      void main() {
        ${shade}
        if (gl_FragColor.a < 0.004) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** Cloud that drifts round his face. Nothing says how big he is like weather happening halfway up. */
function cheekClouds() {
  const mesh = puffs(15, /* glsl */ `
      float a = aSeed.x * 6.2832 + uTime * (0.0032 + aSeed.y * 0.0025);
      float r = 372.0 + aSeed.z * 120.0;
      centre = vec3(${CX.toFixed(1)} + sin(a) * r, 395.0 + aSeed.y * 190.0 + sin(uTime * 0.05 + aSeed.x * 9.0) * 6.0, ${CZ.toFixed(1)} + cos(a) * r);
      size = vec2(120.0 + aSeed.z * 110.0, 26.0 + aSeed.y * 22.0);
      fade = 0.75 * smoothstep(60.0, 260.0, distance(centre, cameraPosition));`, /* glsl */ `
      vec2 q = vUv * vec2(0.42, 0.13) + vSeed.xy * 7.0 + vec2(uTime * 0.0016, 0.0);
      float n = texture2D(uNoise, q).r * 0.62 + texture2D(uNoise, q * 2.7 + 0.3).g * 0.38;
      float d = length(vUv * vec2(1.0, 1.0));
      float a = smoothstep(0.34, 0.82, n + (0.62 - d) * 0.62) * (1.0 - smoothstep(0.6, 1.0, d));
      vec3 c = mix(uShade, uLit, clamp(0.55 + vUv.y * 0.5 + (n - 0.5) * 0.7, 0.0, 1.0));
      gl_FragColor = vec4(c, a * vFade * uOut);`);
  mesh.name = 'cold-clouds';
  mesh.renderOrder = 2;
  return mesh;
}

/** Warm breath from the stacks. */
function steam() {
  const each = 7;
  const mesh = puffs(STACKS.length * each, /* glsl */ `
      int s = int(mod(aSeed.w, ${STACKS.length.toFixed(1)}));
      vec4 stack = uStacks[s];
      float power = uWarm[s];
      float t = fract(uTime * 0.085 + floor(aSeed.w / ${STACKS.length.toFixed(1)}) / ${each.toFixed(1)} + float(s) * 0.17);
      centre = stack.xyz + vec3(t * t * 26.0 + sin(uTime * 0.7 + aSeed.x * 20.0) * t * 2.0, t * (30.0 + power * 16.0), t * t * 9.0) * stack.w;
      size = vec2(2.2 + t * 13.0) * stack.w * (0.85 + power * 0.3);
      fade = smoothstep(0.0, 0.08, t) * (1.0 - t) * (1.0 - t) * (0.55 + 0.45 * power);`, /* glsl */ `
      vec2 q = vUv * 0.16 + vSeed.xy * 5.0 - vec2(0.0, uTime * 0.012);
      float n = texture2D(uNoise, q).g * 0.6 + texture2D(uNoise, q * 2.3).r * 0.4;
      float d = length(vUv);
      float a = smoothstep(0.42, 0.95, n + 0.42 - d * 0.7) * (1.0 - smoothstep(0.5, 0.95, d));
      gl_FragColor = vec4(uAmbient * 1.1 + uLit * 0.1, a * vFade * 0.6 * uOut);`);
  mesh.name = 'cold-steam';
  mesh.renderOrder = 3;
  return mesh;
}
