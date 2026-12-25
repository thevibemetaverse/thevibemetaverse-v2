// @ts-check
/**
 * Small life: butterflies by day, fireflies by night, gulls over the island.
 * All motion is computed in vertex shaders from a per-creature seed.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { seededRandom } from './utils.js';
import { weather } from './weather.js';
import { inZone, terrainHeight } from './terrain.js';

const COUNTS = {
  low: { butterflies: 14, fireflies: 90, birds: 7 },
  medium: { butterflies: 26, fireflies: 190, birds: 9 },
  high: { butterflies: 34, fireflies: 280, birds: 11 },
};
/** Butterflies and fireflies stay within this distance of the island's centre. */
const MEADOW_RADIUS = 200;

const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uPixels: { value: 600 },
};
/** @type {THREE.Object3D[]} */
let dayLife = [];
/** @type {THREE.Object3D | null} */
let fireflies = null;

export function initCritters() {
  const counts = COUNTS[state.quality];
  const butterflies = createButterflies(counts.butterflies);
  const birds = createBirds(counts.birds);
  fireflies = createFireflies(counts.fireflies);
  dayLife = [butterflies, birds];
  state.scene?.add(butterflies, birds, fireflies);
}

export function updateCritters() {
  uniforms.uTime.value = env.shaderTime;
  const posing = env.staged > 0;
  uniforms.uNight.value = env.night;
  uniforms.uPixels.value = window.innerHeight * (state.renderer?.getPixelRatio() ?? 1) * 0.87;
  for (const o of dayLife) o.visible = !posing && env.night < 0.95 && weather.rain < 0.3 && env.unloaded < 0.9;
  if (fireflies) fireflies.visible = env.night > 0.05 && weather.rain < 0.3 && env.unloaded < 0.9;
}

/** `count` spots over open meadow, as [x, ground height, z, random] quadruples. */
function meadowSpots(count, seed) {
  const rand = seededRandom(seed);
  const spots = new Float32Array(count * 4);
  for (let i = 0; i < count; ) {
    const a = rand() * Math.PI * 2;
    // Linear in radius: denser near the middle, where people are.
    const d = 14 + rand() * (MEADOW_RADIUS - 14);
    const x = Math.cos(a) * d;
    const z = 40 + Math.sin(a) * d;
    if (inZone(x, z, 1)) continue;
    spots.set([x, terrainHeight(x, z), z, rand()], i * 4);
    i++;
  }
  return spots;
}

/** @param {THREE.BufferGeometry} base @param {Float32Array} seeds */
function instances(base, seeds) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const [name, attribute] of Object.entries(base.attributes)) geo.setAttribute(name, attribute);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = seeds.length / 4;
  return geo;
}

// -- Butterflies --

function createButterflies(count) {
  // Forewing and hindwing per side; x is the distance from the body, which is what flaps.
  const wing = new THREE.BufferGeometry();
  const side = (s) => [
    0, 0, 0.1, s * 0.85, 0, 0.75, s * 0.95, 0, 0.15,
    0, 0, 0.1, s * 0.95, 0, 0.15, 0, 0, -0.2,
    0, 0, 0, s * 0.7, 0, -0.1, s * 0.55, 0, -0.7,
    0, 0, 0, s * 0.55, 0, -0.7, 0, 0, -0.35,
  ];
  wing.setAttribute('position', new THREE.Float32BufferAttribute([...side(1), ...side(-1)], 3));
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uNight;
      varying vec3 vColor;
      varying float vReach;
      void main() {
        float s = aSeed.w * 6.2831;
        float t = uTime * (0.35 + aSeed.w * 0.25) + s * 7.0;
        // Overlapping circles wander without ever leaving home.
        vec3 path = vec3(sin(t) * 5.0 + sin(t * 2.3 + s) * 2.5, 0.0, cos(t * 0.8) * 5.0 + cos(t * 1.9 + s) * 2.5);
        vec2 heading = vec2(
          cos(t) * 5.0 + cos(t * 2.3 + s) * 5.75,
          -sin(t * 0.8) * 4.0 - sin(t * 1.9 + s) * 4.75);
        float yaw = atan(heading.x, heading.y);
        float flap = sin(uTime * (15.0 + aSeed.w * 6.0) + s) * 0.95 + 0.25;
        vec3 p = position * 0.42;
        p.y += abs(p.x) * sin(flap);
        p.x *= cos(flap);
        p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
        p += path + aSeed.xyz;
        p.y += 3.6 + sin(t * 3.1 + s) * 1.1 + sin(uTime * 7.0 + s) * 0.18;
        // They settle into the grass at dusk.
        p.y -= uNight * 6.0;
        vReach = length(position.xz);
        float pick = fract(aSeed.w * 17.0);
        vColor = pick < 0.35 ? vec3(0.62, 0.3, 0.08) : pick < 0.6 ? vec3(0.3, 0.38, 0.55)
          : pick < 0.8 ? vec3(0.7, 0.64, 0.42) : vec3(0.68, 0.64, 0.58);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec3 vColor;
      varying float vReach;
      void main() {
        vec3 c = mix(vColor, vec3(0.05, 0.03, 0.06), smoothstep(0.72, 0.84, vReach));
        gl_FragColor = vec4(c * mix(1.0, 0.2, uNight), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(instances(wing, meadowSpots(count, 51)), material);
  mesh.name = 'butterflies';
  mesh.frustumCulled = false; // spread over the whole island
  return mesh;
}

// -- Fireflies --

function createFireflies(count) {
  const seeds = meadowSpots(count, 87);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seeds.filter((_, i) => i % 4 !== 3), 3));
  geo.setAttribute('aRandom', new THREE.BufferAttribute(seeds.filter((_, i) => i % 4 === 3), 1));
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aRandom;
      uniform float uTime, uNight, uPixels;
      varying float vGlow;
      varying vec3 vColor;
      void main() {
        float s = aRandom * 6.2831;
        float t = uTime * 0.4 + s * 9.0;
        vec3 p = position + vec3(sin(t) * 3.5, 2.6 + sin(t * 1.7 + s) * 1.6 + aRandom * 3.0, cos(t * 1.3) * 3.5);
        // Slow blink with a long dark pause, each on its own beat.
        vGlow = pow(max(sin(uTime * (0.9 + aRandom * 0.7) + s * 5.0), 0.0), 2.0) * uNight;
        vColor = mix(vec3(0.75, 1.0, 0.25), vec3(1.0, 0.75, 0.25), step(0.7, fract(aRandom * 13.0)));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(1.5 * uPixels / -mv.z, 2.0, 60.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlow;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float halo = pow(max(1.0 - d, 0.0), 3.0) * 0.7;
        float core = 1.0 - smoothstep(0.05, 0.22, d);
        gl_FragColor = vec4(vColor * (halo + core * 2.5) * vGlow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const points = new THREE.Points(geo, material);
  points.name = 'fireflies';
  points.frustumCulled = false; // spread over the whole island
  points.renderOrder = 4;
  return points;
}

// -- Gulls --

function createBirds(count) {
  // Two-segment wings and a slim body, nose toward +z.
  const wing = (s) => [
    0, 0, 0.7, s * 1.5, 0, 0.5, 0, 0, -0.5,
    s * 1.5, 0, 0.5, s * 1.4, 0, -0.35, 0, 0, -0.5,
    s * 1.5, 0, 0.5, s * 3.4, 0, -0.5, s * 1.4, 0, -0.35,
  ];
  const body = [0, 0.05, 1.5, 0.28, 0, 0, -0.28, 0, 0, 0.28, 0, 0, 0, 0.05, -1.5, -0.28, 0, 0];
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute([...wing(1), ...wing(-1), ...body], 3));

  const rand = seededRandom(64);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // [flock, offset along the circle, height offset, random]
    seeds.set([i % 3, rand() * 0.55, rand() * 12, rand()], i * 4);
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uNight;
      varying float vTip;
      void main() {
        float flock = aSeed.x;
        float radius = 95.0 + flock * 62.0 + aSeed.w * 16.0;
        float a = uTime * (0.1 - flock * 0.018) * (flock == 1.0 ? -1.0 : 1.0) + aSeed.y + flock * 2.1;
        float turn = flock == 1.0 ? -1.0 : 1.0;
        vec3 home = vec3(
          cos(a) * radius - 30.0 * flock,
          58.0 + flock * 22.0 + aSeed.z + sin(uTime * 0.3 + aSeed.w * 6.0) * 4.0,
          sin(a) * radius + 20.0);
        // Flap in bursts, then glide.
        float beat = smoothstep(-0.2, 0.5, sin(uTime * 0.5 + aSeed.w * 20.0));
        float flap = 0.18 + beat * sin(uTime * 7.0 + aSeed.w * 6.28) * 0.5;
        vec3 p = position * 1.25;
        float reach = abs(p.x);
        p.y += reach * flap - max(reach - 1.9, 0.0) * flap * 0.9;
        float bank = 0.4 * turn;
        p.xy = mat2(cos(bank), sin(bank), -sin(bank), cos(bank)) * p.xy;
        vec2 ahead = vec2(-sin(a), cos(a)) * turn;
        p.xz = p.x * vec2(ahead.y, -ahead.x) + p.z * ahead;
        vTip = abs(position.x) / 3.4;
        gl_Position = projectionMatrix * viewMatrix * vec4(home + p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying float vTip;
      void main() {
        vec3 c = mix(vec3(0.95, 0.96, 1.0), vec3(0.16, 0.17, 0.22), smoothstep(0.72, 0.9, vTip));
        gl_FragColor = vec4(c * mix(0.9, 0.08, uNight), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(instances(base, seeds), material);
  mesh.name = 'gulls';
  mesh.frustumCulled = false; // three flocks on opposite sides of the island
  return mesh;
}
