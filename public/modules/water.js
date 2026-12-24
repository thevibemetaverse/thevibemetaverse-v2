// @ts-check
/**
 * The sea and the lake: one mesh, one draw call. Depth comes from the terrain
 * map, so foam, shallows and transparency follow the real shoreline.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { skyColors } from './lighting.js';
import { createLakeside } from './lakeside.js';
import { ISLAND_RADIUS, LAKE_LEVEL, SEA_LEVEL, ZONES } from './constants.js';
import { NOISE_SIZE, TERRAIN_GLSL, terrainUniforms, tileNoise } from './terrain.js';

const HORIZON_RADIUS = 1700;
const uniforms = {
  uTime: { value: 0 },
  uHorizon: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uSunColor: { value: new THREE.Color() },
  uLightDir: { value: new THREE.Vector3(0, 1, 0) },
  uDaylight: { value: 1 },
};

export function initWater() {
  const water = new THREE.Mesh(createWaterGeometry(), createWaterMaterial());
  water.name = 'water';
  // Before other transparent things, so glows and particles draw over it.
  water.renderOrder = -1;
  state.scene?.add(water);
  createLakeside();
}

export function updateWater() {
  uniforms.uTime.value = env.shaderTime;
  const day = 1 - env.night;
  uniforms.uDaylight.value = 0.1 + 0.9 * day;
  uniforms.uLightDir.value.copy(env.night > 0.5 ? env.moonDir : env.sunDir);
  uniforms.uHorizon.value.copy(skyColors.horizon);
  uniforms.uZenith.value.copy(skyColors.zenith);
  uniforms.uSunColor.value.copy(skyColors.sun);
}

function createWaterGeometry() {
  const sea = createSeaRing();
  const lake = new THREE.RingGeometry(0.01, ZONES.LAKE.r + 1, 48, 6).rotateX(-Math.PI / 2);
  lake.translate(ZONES.LAKE.x, LAKE_LEVEL, ZONES.LAKE.z);
  for (const g of [sea, lake]) {
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
  }
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries([sea, lake]));
}

/** Rings spaced tightly at the shore, where waves are seen up close, and widely toward the horizon. */
function createSeaRing() {
  const rings = 26;
  const inner = ISLAND_RADIUS - 24;
  const geo = new THREE.RingGeometry(0, 1, 120, rings);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.hypot(p.getX(i), p.getY(i));
    const r = inner + (HORIZON_RADIUS - inner) * t ** 3.2;
    const a = Math.atan2(p.getY(i), p.getX(i));
    p.setXYZ(i, Math.cos(a) * r, SEA_LEVEL, Math.sin(a) * r);
  }
  // Swapping y and z flipped the winding.
  const index = /** @type {THREE.BufferAttribute} */ (geo.index);
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  // t = 0 collapses the centre ring onto atan2(0, 0); rebuild its angles from the column.
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    p.setXYZ(i, Math.cos(a) * inner, SEA_LEVEL, Math.sin(a) * inner);
  }
  return geo;
}

/** RG: surface slope, B: height, from tileable noise. */
function createRippleMap() {
  const n = NOISE_SIZE;
  const h = tileNoise(71, 8, 4);
  const at = (x, y) => h[((y + n) % n) * n + ((x + n) % n)];
  const data = new Uint8Array(n * n * 4);
  for (let y = 0, o = 0; y < n; y++) {
    for (let x = 0; x < n; x++, o += 4) {
      data[o] = 127.5 + THREE.MathUtils.clamp((at(x + 1, y) - at(x - 1, y)) * 12, -1, 1) * 127.5;
      data[o + 1] = 127.5 + THREE.MathUtils.clamp((at(x, y + 1) - at(x, y - 1)) * 12, -1, 1) * 127.5;
      data[o + 2] = at(x, y) * 255;
      data[o + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function createWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...terrainUniforms(),
      ...uniforms,
      uRipples: { value: createRippleMap() },
    },
    vertexShader: /* glsl */ `
      ${TERRAIN_GLSL}
      #include <fog_pars_vertex>
      uniform float uTime;
      varying vec3 vWorld;
      varying float vLevel;
      void main() {
        vec3 p = position;
        vLevel = p.y;
        float swell = p.y < ${((LAKE_LEVEL + SEA_LEVEL) / 2).toFixed(1)}
          ? smoothstep(0.5, 9.0, p.y - terrainAt(p.xz).r) * 0.9 : 0.12;
        p.y += swell * (sin(p.x * 0.045 + uTime * 0.9) + sin(p.z * 0.06 - uTime * 0.7 + p.x * 0.02)) * 0.5;
        vWorld = p;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${TERRAIN_GLSL}
      #include <fog_pars_fragment>
      uniform sampler2D uRipples;
      uniform vec3 uHorizon, uZenith, uSunColor, uLightDir;
      uniform float uTime, uDaylight;
      varying vec3 vWorld;
      varying float vLevel;

      void main() {
        vec2 xz = vWorld.xz;
        float depth = vLevel - terrainAt(xz).r;
        if (depth < -0.4) discard;
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye);
        vec3 V = toEye / dist;

        vec3 r1 = texture2D(uRipples, xz / 46.0 + vec2(0.021, 0.013) * uTime).rgb;
        vec3 r2 = texture2D(uRipples, xz / 19.0 - vec2(0.017, 0.034) * uTime).rgb;
        vec2 slope = (r1.rg + r2.rg - 1.0) * 0.42;
        slope *= mix(1.0, 0.35, smoothstep(60.0, 500.0, dist));
        vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

        vec3 shallow = vec3(0.10, 0.62, 0.60);
        vec3 deep = vec3(0.012, 0.13, 0.27);
        vec3 body = mix(shallow, deep, smoothstep(0.3, 8.5, depth));
        body *= 0.85 + 0.5 * r1.b;
        body *= uDaylight * mix(vec3(1.0), uHorizon / max(max(uHorizon.r, uHorizon.g), max(uHorizon.b, 0.001)), 0.35);

        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHorizon, uZenith, smoothstep(0.02, 0.65, abs(R.y)));
        float fresnel = 0.04 + 0.86 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
        vec3 color = mix(body, sky, fresnel);

        // Broad sheen plus hard sparkles that flicker as the two ripple layers cross.
        float glint = max(dot(R, uLightDir), 0.0);
        float sparkle = smoothstep(0.62, 0.72, r1.b * 0.5 + r2.b * 0.62);
        float lightUp = smoothstep(-0.05, 0.12, uLightDir.y);
        color += uSunColor * lightUp * (pow(glint, 60.0) * 0.35 + pow(glint, 24.0) * sparkle * 1.6);

        // Lapping foam: a lacy edge at the waterline and lines rolling in toward it.
        float lace = r2.b * 0.7 + r1.b * 0.5;
        float edge = 1.0 - smoothstep(0.1, 0.75, depth + (lace - 0.6) * 1.1 - 0.18 * sin(uTime * 1.1));
        float roll = sin(depth * 2.4 + uTime * 1.3 + lace * 4.0);
        float lines = smoothstep(0.72, 0.95, roll) * (1.0 - smoothstep(0.4, 3.2, depth)) * step(0.45, lace);
        float foam = max(edge, lines * 0.7);
        color = mix(color, (uHorizon * 0.35 + 0.65) * mix(0.16, 1.0, uDaylight), foam);

        float alpha = mix(0.5, 0.94, smoothstep(0.0, 4.5, depth));
        alpha = max(max(alpha, foam), fresnel);
        gl_FragColor = vec4(color, alpha * smoothstep(-0.4, 0.0, depth));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}
