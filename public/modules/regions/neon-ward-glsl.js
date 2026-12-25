// @ts-check
/** Shader pieces every surface in the Ward shares: haze, neon light falling on things, and how wet the ground is. */
import * as THREE from 'three';
import { env } from '../env.js';
import { palette, skyNoise } from '../sky.js';
import { skyColors } from '../lighting.js';
import { WARD } from './neon-ward-plan.js';

/** The light volume covers the middle of the Ward. */
export const VOLUME = Object.freeze({ nx: 224, nz: 224, ny: 16, half: 448, top: 128 });

const blank = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
blank.needsUpdate = true;

const dry = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
dry.needsUpdate = true;

export const uniforms = {
  uTime: { value: 0 },
  uHaze: { value: palette.horizon },
  uMidSky: { value: palette.mid },
  uAmbient: { value: skyColors.ambient },
  uSun: { value: skyColors.sun },
  /** 0 out in the world, 1 inside the Ward. */
  uGloom: { value: 0 },
  uNoise: { value: /** @type {THREE.Texture | null} */ (null) },
  uGlow: { value: /** @type {THREE.Data3DTexture} */ (blank) },
  uRain: { value: 0 },
  /** Height of whatever keeps the rain off, over 140. */
  uCoverMap: { value: /** @type {THREE.DataTexture} */ (dry) },
  /** The club's kick drum, for anything that rattles. */
  uKick: { value: 0 },
  /** Whoever stands on wet ground: xz, feet, 1 when used. */
  uFeet: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
};

export function updateShared() {
  uniforms.uNoise.value ??= skyNoise();
  uniforms.uTime.value = env.shaderTime;
  uniforms.uGloom.value = env.gloom;
}

export const COMMON_GLSL = /* glsl */ `
  precision highp sampler3D;
  uniform float uTime, uGloom, uRain, uKick;
  uniform vec3 uHaze, uMidSky, uAmbient, uSun;
  uniform sampler2D uNoise, uCoverMap;
  uniform sampler3D uGlow;
  uniform vec4 uFeet[8];

  float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

  /** Neon light arriving at a point in the air. Sample a little in front of a surface. */
  vec3 glowAt(vec3 p) {
    vec3 q = vec3((p.x - ${WARD.x.toFixed(1)}) / ${(VOLUME.half * 2).toFixed(1)} + 0.5, (p.z - ${WARD.z.toFixed(1)}) / ${(VOLUME.half * 2).toFixed(1)} + 0.5, p.y / ${VOLUME.top.toFixed(1)});
    vec3 g = texture(uGlow, vec3(q.xy, clamp(q.z, 0.03, 0.97))).rgb;
    return g * g * 6.0 * (1.0 - smoothstep(0.9, 1.4, q.z));
  }

  /** City air: thick and lit from below when you're in it, layered like hills from far off. */
  vec3 airColor(vec3 p) {
    vec3 far_ = mix(uHaze, uMidSky, clamp(p.y / 800.0, 0.0, 1.0)) * 0.2 + vec3(0.018, 0.026, 0.036) + vec3(0.1, 0.052, 0.028) * exp(-p.y / 90.0) + vec3(0.0, 0.02, 0.022) * exp(-p.y / 380.0);
    vec3 near_ = mix(uHaze * vec3(1.35, 1.1, 0.95) + vec3(0.03, 0.017, 0.009) * exp(-max(p.y, 0.0) / 120.0), uMidSky, clamp(p.y / 500.0, 0.0, 1.0));
    return mix(far_, near_, uGloom);
  }
  float airAt(vec3 p) {
    float d = distance(p, cameraPosition);
    float thick = 1.0 / (1.0 + max(p.y, 0.0) / 260.0);
    float inside = 1.0 - exp(-d * 0.0033 * (0.35 + 0.65 * thick));
    // From outside, count from the city's near edge, so its rows separate.
    float edge = max(distance(cameraPosition.xz, vec2(${WARD.x.toFixed(1)}, ${WARD.z.toFixed(1)})) - 452.0, 0.0);
    float outside = 1.0 - exp(-max(d - edge, 0.0) * 0.0017 * (0.5 + 0.5 * thick)) * exp(-edge * 0.00016);
    outside = max(outside, 0.85 * exp(-p.y / 46.0) * smoothstep(100.0, 500.0, edge));
    return clamp(mix(outside, inside, uGloom), 0.0, 1.0);
  }

  float coverAt(vec2 xz) { return textureLod(uCoverMap, (xz - vec2(${WARD.x.toFixed(1)}, ${WARD.z.toFixed(1)})) / ${(VOLUME.half * 2).toFixed(1)} + 0.5, 0.0).r * 140.0; }
  /** Whether rain reaches this point. */
  float rainAt(vec3 p) { return uRain * step(coverAt(p.xz), p.y + 0.5); }

  /** The storm channel: an inch of black water over concrete. */
  float channelAt(vec2 xz) { return step(abs(xz.y - ${WARD.z.toFixed(1)}), 11.0) * step(xz.x, ${WARD.x.toFixed(1)} - 72.0); }

  /** 1 in a puddle, about 0.35 on plain wet asphalt. */
  float wetAt(vec2 xz) {
    if (channelAt(xz) > 0.5) return 1.0;
    float n = textureLod(uNoise, xz / 83.0, 0.0).r * 0.65 + textureLod(uNoise, xz / 29.0, 0.0).b * 0.35;
    return mix(0.35, 1.0, smoothstep(0.47, 0.6, n));
  }
  vec2 rippleAt(vec2 xz, float puddle) {
    vec2 grain = textureLod(uNoise, xz / 5.3, 0.0).rg + textureLod(uNoise, xz.yx / 1.9, 0.0).rb - 1.0;
    vec2 slow = textureLod(uNoise, xz / 21.0 + vec2(uTime * 0.011, -uTime * 0.008), 0.0).rb - 0.5;
    vec2 r = mix(grain * 0.16, slow * 0.035, smoothstep(0.4, 0.95, puddle));
    float open_ = uRain * step(coverAt(xz), 0.5);
    r += channelAt(xz) * (textureLod(uNoise, xz / vec2(37.0, 9.0) + vec2(uTime * 0.03, 0.0), 0.0).rb - 0.5) * 0.09;
    // Drops landing: one ring per cell, twice over.
    for (int i = 0; i < 2; i++) {
      vec2 g = xz / 3.1 + float(i) * 7.7;
      vec2 cell = floor(g);
      float born = hash2(cell + float(i) * 31.0);
      float beat = uTime * (0.9 + born * 0.5) + born * 9.0;
      vec2 c = 0.25 + 0.5 * vec2(hash2(cell + floor(beat) + 3.1), hash2(cell + floor(beat) + 8.4));
      vec2 d = g - cell - c;
      float len = length(d);
      float age = fract(beat);
      float ring = open_ * sin((len - age * 0.55) * 42.0) * exp(-abs(len - age * 0.55) * 22.0) * (1.0 - age);
      r += d / max(len, 0.02) * ring * 0.09 * step(born, 0.75);
    }
    return r;
  }
`;
