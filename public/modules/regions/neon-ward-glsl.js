// @ts-check
/** Shader pieces every surface in the Ward shares: haze, neon light falling on things, and how wet the ground is. */
import * as THREE from 'three';
import { env } from '../env.js';
import { palette, skyNoise } from '../sky.js';
import { skyColors } from '../lighting.js';
import { CLUB } from '../../shared/ward.js';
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
  /** Daylight falling on the city as seen from the open world; 0 at night, in the Ward and on unloaded ground. */
  uDay: { value: 0 },
  uNoise: { value: /** @type {THREE.Texture | null} */ (null) },
  uGlow: { value: /** @type {THREE.Data3DTexture} */ (blank) },
  uRain: { value: 0 },
  /** Height of whatever keeps the rain off, over 140. */
  uCoverMap: { value: /** @type {THREE.DataTexture} */ (dry) },
  /** The club's kick drum, for anything that rattles. */
  uKick: { value: 0 },
  /** Club: beats on the shared clock (wrapped), energy, build 0..1, drop 1 fading to 0. */
  uBeat: { value: 0 },
  uClub: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** A ring leaving each of uFeet, 1 when it starts. */
  uPulse: { value: new Float32Array(8) },
  /** Height of the ceiling of tubes; how much moving light may swing (reduced motion lowers it). */
  uTubes: { value: new THREE.Vector2(21, 1) },
  /** Whoever stands on wet ground: xz, feet, 1 when used. */
  uFeet: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
};

export function updateShared() {
  uniforms.uNoise.value ??= skyNoise();
  uniforms.uTime.value = env.shaderTime;
  uniforms.uGloom.value = env.gloom;
  uniforms.uDay.value = (1 - env.night) * (1 - env.gloom) * (1 - env.unloaded);
}

/** The club's ceiling: COLS × ROWS tubes over the floor, world units. */
export const TUBES = Object.freeze({ cols: 14, rows: 9, x0: CLUB.floor.x - 32.5, z0: CLUB.floor.z - 26, dx: 5, dz: 6.5, long: 3.9 });
const f1 = (/** @type {number} */ n) => n.toFixed(2);

export const COMMON_GLSL = /* glsl */ `
  precision highp sampler3D;
  uniform float uTime, uGloom, uDay, uRain, uKick;
  uniform vec3 uHaze, uMidSky, uAmbient, uSun;
  uniform sampler2D uNoise, uCoverMap;
  uniform sampler3D uGlow;
  uniform vec4 uFeet[8];
  uniform float uBeat;
  uniform vec4 uClub;
  uniform vec2 uTubes;

  float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  bool inClub(vec3 p) { return p.x > ${f1(CLUB.minX)} && p.x < ${f1(CLUB.maxX)} && p.z > ${f1(CLUB.minZ)} && p.z < ${f1(CLUB.maxZ)} && p.y < 36.0; }

  /** Light in one tube of the club's ceiling. Everything in the room that is lit, is lit by this. */
  vec3 clubTube(vec2 ij) {
    vec2 c = (ij - vec2(${f1((TUBES.cols - 1) / 2)}, ${f1((TUBES.rows - 1) / 2)})) / vec2(${f1(TUBES.cols / 2)}, ${f1(TUBES.rows / 2)});
    float r = length(c);
    float e = uClub.x;
    vec3 ember = vec3(1.0, 0.24, 0.05), cool = vec3(0.1, 0.75, 0.72);
    // Quiet: one row of embers walks toward the booth, a row a beat.
    float walk = exp(-mod(uBeat + ij.y, ${f1(TUBES.rows)}) * 1.25);
    float drift = 0.5 + 0.5 * sin(ij.x * 0.62 - uBeat * 1.5708 + ij.y * 0.4);
    vec3 light = ember * walk * (0.35 + 0.65 * drift);
    // Warmer: a second wave crosses it, and rows stay lit behind the first.
    float cross_ = pow(0.5 + 0.5 * sin(uBeat * 0.7854 - ij.x * 0.45 - ij.y * 0.22), 10.0);
    light += (cool * cross_ * 0.9 + ember * exp(-mod(uBeat + ij.y + 4.5, ${f1(TUBES.rows)}) * 1.25) * 0.8) * smoothstep(0.1, 0.8, e);
    // The build: light is pulled into the middle, whiter and tighter.
    float b = uClub.y;
    float pull = pow(fract(r * 0.9 + uBeat * 0.5), 5.0) * smoothstep(1.5 - b * 1.1, 0.0, r);
    vec3 build = mix(ember, vec3(1.0, 0.86, 0.72), b) * (pull * 1.6 + smoothstep(0.35, 0.0, r) * b * b * 2.0);
    // One breath of dark before it lands.
    build *= 1.0 - smoothstep(0.94, 0.965, b);
    light = mix(light, build, step(0.001, b));
    // The drop: rings thrown out from the middle on every beat.
    float ring = pow(1.0 - fract(uBeat - r * 0.62), 2.6);
    vec3 drop = mix(ember, cool, smoothstep(0.25, 0.75, 0.5 + 0.5 * sin(floor(uBeat / 8.0) * 2.4 + c.y * 1.4 + c.x * 1.1))) * (0.05 + ring * 2.1);
    drop += vec3(1.0, 0.85, 0.7) * ring * exp(-r * 3.2) * 0.6;
    light = mix(light, drop, smoothstep(0.0, 0.12, uClub.z));
    return mix(light, vec3(0.45, 0.14, 0.05) * (0.5 + e + uClub.z), (1.0 - uTubes.y) * 0.75);
  }

  /** The ceiling's light on something in the room. */
  vec3 clubLight(vec3 p, vec3 n) {
    vec2 ij = (p.xz - vec2(${f1(TUBES.x0)}, ${f1(TUBES.z0)})) / vec2(${f1(TUBES.dx)}, ${f1(TUBES.dz)});
    vec2 near_ = clamp(ij, vec2(1.0), vec2(${f1(TUBES.cols - 2)}, ${f1(TUBES.rows - 2)}));
    vec3 sum = clubTube(near_ + vec2(-1.6, 0.4)) + clubTube(near_ + vec2(1.6, -0.4)) + clubTube(near_ + vec2(0.3, 1.8)) + clubTube(near_ - vec2(0.3, 1.8));
    vec2 out_ = (ij - near_) * vec2(${f1(TUBES.dx)}, ${f1(TUBES.dz)});
    float d = length(vec3(out_, uTubes.x - p.y));
    vec3 to = normalize(vec3(-out_.x, uTubes.x - p.y, -out_.y) + 0.001);
    return (sum * 0.25 + vec3(0.17, 0.05, 0.02)) * (0.3 + 0.7 * max(dot(n, to), 0.0)) * 5.5 / (1.0 + d * d * 0.009);
  }
  float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

  /** Neon light arriving at a point in the air. Sample a little in front of a surface. */
  vec3 glowAt(vec3 p) {
    vec3 q = vec3((p.x - ${WARD.x.toFixed(1)}) / ${(VOLUME.half * 2).toFixed(1)} + 0.5, (p.z - ${WARD.z.toFixed(1)}) / ${(VOLUME.half * 2).toFixed(1)} + 0.5, p.y / ${VOLUME.top.toFixed(1)});
    vec3 g = texture(uGlow, vec3(q.xy, clamp(q.z, 0.03, 0.97))).rgb;
    return g * g * 6.0 * (1.0 - smoothstep(0.9, 1.4, q.z));
  }

  /** City air: thick and lit from below when you're in it, layered like hills from far off. */
  vec3 wardAir(vec3 p) {
    vec3 far_ = mix(uHaze, uMidSky, clamp(p.y / 800.0, 0.0, 1.0)) * 0.2 + vec3(0.018, 0.026, 0.036) + vec3(0.1, 0.052, 0.028) * exp(-p.y / 90.0) + vec3(0.0, 0.02, 0.022) * exp(-p.y / 380.0);
    vec3 near_ = mix(uHaze * vec3(1.35, 1.1, 0.95) + vec3(0.052, 0.029, 0.015) * exp(-max(p.y, 0.0) / 110.0) + vec3(0.002, 0.015, 0.018) * exp(-max(p.y, 0.0) / 320.0), uMidSky, clamp(p.y / 500.0, 0.0, 1.0));
    // By day it is a town under rain: the sky's own color, a little heavier.
    far_ = mix(far_, mix(uHaze * vec3(0.66, 0.72, 0.78), uMidSky * 0.8, clamp(p.y / 900.0, 0.0, 1.0)), uDay);
    return mix(far_, near_, uGloom);
  }
  float wardAirAt(vec3 p) {
    if (inClub(cameraPosition)) return 0.0;
    float d = distance(p, cameraPosition);
    float thick = 1.0 / (1.0 + max(p.y, 0.0) / 260.0);
    float inside = 1.0 - exp(-d * 0.0040 * (0.35 + 0.65 * thick));
    // From outside, count from the city's near edge, so its rows separate.
    float edge = max(distance(cameraPosition.xz, vec2(${WARD.x.toFixed(1)}, ${WARD.z.toFixed(1)})) - 452.0, 0.0);
    float outside = 1.0 - exp(-max(d - edge, 0.0) * 0.0017 * (0.5 + 0.5 * thick)) * exp(-edge * 0.00016);
    outside = max(outside, 0.85 * exp(-p.y / 46.0) * smoothstep(100.0, 500.0, edge));
    outside = max(outside, uDay * 0.72 * smoothstep(100.0, 700.0, edge));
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
