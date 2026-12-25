// @ts-check
/**
 * The lake: dark, clear at the edges, and a mirror when the wind drops. Depth comes from the terrain map, so shallows
 * and the waterline follow the real shore.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { createLakeside } from './lakeside.js';
import { LAKE_LEVEL, ZONES } from './constants.js';
import { AIR_GLSL } from './air.js';
import { palette } from './sky.js';
import { REFLECT_GLSL, reflection } from './reflect.js';
import { TERRAIN_GLSL, terrainUniforms } from './terrain.js';
import { WIND_GLSL, weatherUniforms } from './weather.js';

const uniforms = { uLight: { value: new THREE.Color() }, uSunny: { value: new THREE.Color() } };

export function initWater() {
  const geo = new THREE.CircleGeometry(ZONES.LAKE.r + 1, 48).rotateX(-Math.PI / 2).translate(ZONES.LAKE.x, LAKE_LEVEL, ZONES.LAKE.z);
  const water = new THREE.Mesh(geo, createWaterMaterial());
  water.name = 'water';
  // Before other transparent things, so glows and particles draw over it.
  water.renderOrder = -1;
  state.scene?.add(water);
  createLakeside();
}

export function updateWater() {
  uniforms.uSunny.value.copy(palette.key).multiplyScalar(palette.keyPower / Math.PI);
  uniforms.uLight.value.copy(palette.hemiSky).multiplyScalar(palette.hemiPower / Math.PI).add(uniforms.uSunny.value);
}

function createWaterMaterial() {
  return new THREE.ShaderMaterial({
    name: 'Lake',
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...terrainUniforms(), ...uniforms, ...reflection, ...weatherUniforms },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${TERRAIN_GLSL}
      ${WIND_GLSL}
      ${REFLECT_GLSL}
      uniform vec4 uAtmos[4];
      ${AIR_GLSL}
      uniform vec3 uLight, uSunny;
      uniform float uRain;
      varying vec3 vWorld;

      vec2 slopeAt(vec2 p) {
        const vec2 e = vec2(0.004, 0.0);
        return vec2(texture2D(uNoiseMap, p + e).g - texture2D(uNoiseMap, p - e).g, texture2D(uNoiseMap, p + e.yx).g - texture2D(uNoiseMap, p - e.yx).g);
      }

      void main() {
        vec2 xz = vWorld.xz;
        if (loadedAt(xz) < 0.0) discard;
        float depth = vWorld.y - terrainAt(xz).r;
        if (depth < -0.15) discard;
        vec3 ray = vWorld - cameraPosition;
        float away = length(ray);
        vec3 eye = ray / away;

        // Glass in the lee, roughened where a gust touches down.
        float gust = gustAt(xz);
        vec2 slope = slopeAt(xz / 71.0 + uWind.xy * uWind.w * 0.011) * 0.55 + slopeAt(xz / 27.0 - uWind.xy * uWind.w * 0.024) * 0.4;
        slope *= (0.1 + gust * 0.75 + uRain * 0.5) / (1.0 + away * 0.012);
        vec3 up = normalize(vec3(slope.x, 1.0, slope.y));

        vec3 out_ = reflect(eye, up);
        out_.y = abs(out_.y) + 0.004;
        float facing = 1.0 - max(dot(-eye, up), 0.0);
        float shine = 0.03 + 0.93 * facing * facing * facing * facing * facing;
        vec3 seen = mirror(vWorld, out_, 0.12 + gust * 0.8);
        float glint = max(dot(out_, uSkyKeyDir), 0.0);
        seen += uSunny * (pow(glint, 1400.0) * 60.0 + pow(glint, 90.0) * (0.25 + gust) * 1.3);

        // Peat-dark deep water, clear and brown over the stones.
        vec3 body = mix(vec3(0.055, 0.062, 0.04), vec3(0.006, 0.02, 0.023), smoothstep(0.2, 6.0, depth)) * uLight;
        float clear = mix(0.18, 0.97, smoothstep(0.0, 3.6, depth));
        vec3 c = mix(body, seen, shine);
        // Water climbs a little way up the shore and slides back.
        float lap = smoothstep(0.32, 0.12, depth + sin(uWind.w * 0.8 + xz.x * 0.2 + xz.y * 0.13) * 0.09) * smoothstep(-0.15, 0.05, depth);
        c += uLight * lap * 0.09;
        float alpha = max(clear, min(1.0, shine * 1.5));
        gl_FragColor = vec4(mix(c, airColor(eye), airAmount(ray)), alpha * smoothstep(-0.15, 0.12, depth));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
