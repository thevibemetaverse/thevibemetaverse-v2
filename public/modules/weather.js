// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { serverNow } from './net.js';
import { emit } from './bus.js';
import { cloudWeather } from './clouds.js';
import { palette, skyWeather } from './sky.js';

/**
 * Weather, worked out from the server's clock, so everyone stands in the same rain and nothing is sent.
 * Mostly fair. About one ten-minute stretch in seven brings rain, half of those with thunder far to the north;
 * some dry nights have silent lightning behind the horizon. `?weather=rain|clear` pins it.
 *
 * Bus: `weather:thunder { delay, power }`: seconds until the sound of the flash you just saw arrives.
 */

export const weather = {
  /** 0 dry air, 1 steady rain. */
  rain: 0,
  /** 0 dry ground, 1 soaked; dries slowly after the rain. */
  wet: 0,
  /** Lightning right now, 0..1. */
  flash: 0,
  /** 0 still, 1 a stiff breeze. */
  wind: 0.4,
};

/** Shared by grass, trees, cloth, ground and water. uWind: direction xz, strength, seconds. */
export const weatherUniforms = {
  uWet: { value: 0 },
  uRain: { value: 0 },
  uWind: { value: new THREE.Vector4(0.85, -0.53, 0.4, 0) },
};

/** `gustAt(xz)`: 0..1, bands of wind crossing the land. Needs `uNoiseMap` (terrain.js). */
export const WIND_GLSL = /* glsl */ `
  uniform vec4 uWind;
  float gustAt(vec2 xz) {
    vec2 along = vec2(dot(xz, uWind.xy), dot(xz, vec2(-uWind.y, uWind.x)));
    float front = textureLod(uNoiseMap, (along - vec2(uWind.w * 26.0, 0.0)) / vec2(150.0, 330.0), 1.0).g;
    float inner = textureLod(uNoiseMap, (along - vec2(uWind.w * 34.0, 0.0)) / vec2(47.0, 120.0) + 0.37, 1.0).g;
    return smoothstep(0.42, 0.78, front * 0.72 + inner * 0.3) * (0.35 + uWind.z);
  }
`;

const SLOT = 600;
const query = new URLSearchParams(location.search);
const pinned = query.get('weather') ?? (query.has('bench') ? 'clear' : null);

/** How fast rain falls, and how far behind the clock it has got. */
export const rainfall = { rate: 1, lag: 0 };

/** 0..1, the same for everyone. */
function chance(/** @type {number} */ n) {
  let h = Math.imul(n | 0, 374761393) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ramp = THREE.MathUtils.smoothstep;

/** Rain and ground wetness `t` seconds after the epoch. */
function at(/** @type {number} */ t) {
  const slot = Math.floor(t / SLOT);
  let rain = 0;
  let wet = 0;
  for (const i of [slot - 1, slot]) {
    if (chance(i) > 0.15) continue;
    const start = i * SLOT + 90 + chance(i * 3 + 1) * 120;
    const end = start + 170 + chance(i * 3 + 2) * 170;
    rain = Math.max(rain, ramp(t, start, start + 45) * (1 - ramp(t, end - 50, end)));
    wet = Math.max(wet, ramp(t, start + 10, start + 70) * (1 - ramp(t, end, end + 260)));
  }
  const storm = chance(slot) <= 0.15 ? chance(slot * 7 + 5) < 0.55 : env.clockNight > 0.6 && chance(slot) > 0.78;
  return { rain, wet, storm };
}

/** Two soft pulses, never faster than the eye finds comfortable. */
const flicker = (/** @type {number} */ s) => (s < 0 ? 0 : Math.exp(-s * 5) * 0.8 + (s > 0.42 ? Math.exp(-(s - 0.42) * 3.2) : 0));

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let lastBolt = -1;

/** @type {THREE.Mesh | null} */
let rainMesh = null;
const rainUniforms = {
  uAmount: { value: 0 }, uTime: { value: 0 }, uTint: { value: new THREE.Color() }, uWind: { value: new THREE.Vector4() }, uRate: { value: 1 },
};

export function initWeather() {
  const count = { low: 900, medium: 2200, high: 4200 }[state.quality];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = count;
  rainMesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    name: 'Rain', uniforms: rainUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uAmount, uRate;
      uniform vec4 uWind;
      varying float vFade;
      const vec3 BOX = vec3(90.0, 60.0, 90.0);
      void main() {
        float speed = 88.0 + aSeed.w * 34.0;
        vec3 fall = vec3(uWind.x * uWind.z * 0.22, -1.0, uWind.y * uWind.z * 0.22);
        vec3 p = aSeed.xyz * BOX + fall * speed * uTime;
        // A box of rain that travels with the camera, each drop wrapping inside it.
        p = cameraPosition + mod(p - cameraPosition, BOX) - BOX * 0.5;
        vec3 tip = p - fall * (2.2 + aSeed.w * 2.6) * max(uRate, 0.04) * position.y;
        vec3 view = normalize(cameraPosition - p);
        vec3 side = normalize(cross(fall, view));
        float away = distance(cameraPosition, p);
        vFade = (1.0 - position.y * 0.8) * step(aSeed.w, uAmount) * smoothstep(2.0, 9.0, away) * (1.0 - smoothstep(26.0, 45.0, away)) * step(0.0, p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(tip + side * position.x * (0.014 + away * 0.0009), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      uniform float uRate;
      varying float vFade;
      void main() {
        gl_FragColor = vec4(uTint, vFade * 0.2 * uRate);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  rainMesh.name = 'rain';
  rainMesh.frustumCulled = false; // it lives around the camera
  rainMesh.renderOrder = 6;
  state.scene?.add(rainMesh);
}

export function updateWeather() {
  const t = serverNow() / 1000;
  const now = at(t);
  if (pinned === 'rain') Object.assign(now, { rain: 1, wet: 1, storm: true });
  if (pinned === 'clear' || env.staged > 0) Object.assign(now, { rain: 0, wet: 0, storm: false });
  // It can't rain where there is no sky yet.
  weather.rain = now.rain * (1 - env.unloaded);
  weather.wet = now.wet;
  weather.wind = 0.42 + 0.22 * Math.sin(t / 37) * Math.sin(t / 91 + 2) + 0.4 * now.rain;

  const turn = Math.sin(t / 460) * 0.5;
  weatherUniforms.uWind.value.set(Math.cos(-0.56 + turn), Math.sin(-0.56 + turn), weather.wind, env.shaderTime);
  weatherUniforms.uWet.value = weather.wet;
  weatherUniforms.uRain.value = weather.rain * rainfall.rate;

  weather.flash = 0;
  if (now.storm) {
    const beat = Math.floor(t / 13);
    const since = t - beat * 13 - chance(beat * 11 + 3) * 9;
    if (chance(beat * 5 + 1) < 0.6 && since >= 0) {
      weather.flash = flicker(since) * (calm.matches ? 0.25 : 1);
      if (since < 1 && lastBolt !== beat) {
        lastBolt = beat;
        emit('weather:thunder', { delay: 2.5 + chance(beat) * 4, power: now.rain > 0.2 ? 0.8 : 0.3 });
      }
    }
  }
  skyWeather.gloom = weather.rain * 0.9;
  cloudWeather.cover = 0.14 + 0.09 * Math.sin(t / 211) + weather.rain * 0.7;
  cloudWeather.flash = weather.flash;

  if (!rainMesh) return;
  rainMesh.visible = weather.rain > 0.01;
  rainUniforms.uAmount.value = weather.rain;
  rainUniforms.uTime.value = env.shaderTime - rainfall.lag;
  rainUniforms.uRate.value = rainfall.rate;
  if (rainfall.rate === 1) rainUniforms.uWind.value.copy(weatherUniforms.uWind.value);
  rainUniforms.uTint.value.copy(palette.horizon).multiplyScalar(1.3).addScalar(0.03);
}
