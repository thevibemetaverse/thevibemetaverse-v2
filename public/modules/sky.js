// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { serverNow } from './net.js';
import { isPostFxActive } from './quality.js';
import {
  AURORA_STEPS,
  AURORA_STEPS_LOW,
  METEOR_DURATION,
  METEOR_MAX_GAP,
  METEOR_MIN_GAP,
  SKY_NOISE_SIZE,
  STAR_TURN_SECONDS,
  TONE_MAPPING_EXPOSURE,
} from './constants.js';

/**
 * The sky, and the palette everything outdoors is lit with.
 *
 * Colours are art-directed as keyframes over the day and authored as the hex you
 * see on screen: `displayToScene` runs the renderer's ACES curve backwards so the
 * tone-mapped result lands on that hex, with or without post-processing.
 */

// --- Tone mapping, both directions -----------------------------------------

const ACES_IN = new THREE.Matrix3().set(
  0.59719, 0.35458, 0.04823,
  0.076, 0.90834, 0.01566,
  0.0284, 0.13383, 0.83777,
);
const ACES_OUT = new THREE.Matrix3().set(
  1.60475, -0.53108, -0.07367,
  -0.10208, 1.10813, -0.00605,
  -0.00327, -0.07276, 1.07602,
);
const ACES_IN_INVERSE = ACES_IN.clone().invert();
const ACES_OUT_INVERSE = ACES_OUT.clone().invert();
const ACES_GAIN = TONE_MAPPING_EXPOSURE / 0.6;

/** @param {number} x */
const acesCurve = (x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);

/** @param {number} y */
function acesCurveInverse(y) {
  const v = THREE.MathUtils.clamp(y, 0, 0.92); // The curve never reaches 1; its inverse explodes near it.
  const a = 1 - v * 0.983729;
  const b = 0.0245786 - v * 0.432951;
  return (-b + Math.sqrt(b * b + 4 * a * (0.000090537 + v * 0.238081))) / (2 * a);
}

/**
 * What a scene-linear colour looks like after tone mapping (still linear).
 * @param {THREE.Color} color - modified in place
 */
export function sceneToDisplay(color) {
  color.multiplyScalar(ACES_GAIN).applyMatrix3(ACES_IN);
  color.setRGB(acesCurve(color.r), acesCurve(color.g), acesCurve(color.b)).applyMatrix3(ACES_OUT);
  return clampPositive(color);
}

/**
 * The scene-linear colour that tone-maps to the given on-screen colour.
 * @param {THREE.Color} color - modified in place
 */
export function displayToScene(color) {
  color.applyMatrix3(ACES_OUT_INVERSE);
  color.setRGB(acesCurveInverse(color.r), acesCurveInverse(color.g), acesCurveInverse(color.b));
  return clampPositive(color.applyMatrix3(ACES_IN_INVERSE).multiplyScalar(1 / ACES_GAIN));
}

/** @param {THREE.Color} c */
const clampPositive = (c) => c.setRGB(Math.max(c.r, 0), Math.max(c.g, 0), Math.max(c.b, 0));

// --- Palette ----------------------------------------------------------------

const SKY_TINTS = /** @type {const} */ (['zenith', 'mid', 'horizon', 'glow', 'cloudLit', 'cloudShade']);
const LIGHT_TINTS = /** @type {const} */ (['key', 'hemiSky', 'hemiGround']);
const LEVELS = /** @type {const} */ (['keyPower', 'hemiPower', 'haze', 'mist', 'shafts', 'exposure']);

/**
 * One mood per line: six sky colors as seen on screen, light colors, then
 * [key power, sky power, haze, mist, sun shafts, exposure].
 * @param {string} sky @param {string} light @param {number[]} levels
 */
function mood(sky, light, levels) {
  const s = sky.split(' ');
  const l = light.split(' ');
  return {
    colors: Object.fromEntries([
      ...SKY_TINTS.map((name, i) => [name, displayToScene(new THREE.Color(`#${s[i]}`))]),
      ...LIGHT_TINTS.map((name, i) => [name, new THREE.Color(`#${l[i]}`)]),
    ]),
    levels,
  };
}

const LOOKS = {
  // Silver: high overcast, no hard edges, everything a breath away from grey.
  silver: {
    grade: { saturation: 0.8, contrast: 0.1, vignette: 0.25, shadows: '#0a1014', lights: '#050403' },
    grass: ['#39463a', '#6c7862', '#a3a187'],
    dawn: mood('8b98a6 bbb9b9 dfd0c4 f0d9c2 f0e2d6 a3a4ac', 'ffe0c4 b9bfc8 77756d', [1.4, 2.4, 0.0022, 0.02, 0.25, 1.05]),
    day: mood('8da0ab b4c0c4 d8dbd7 ece9dd eef0ee a9b3b9', 'fff6e6 bccad2 7f8076', [1.7, 2.5, 0.0016, 0.008, 0.2, 1]),
    golden: mood('7f8c9a b3adae dcc3b2 f0ceae ecd6c6 9797a2', 'ffd2a4 b2b8c4 746e68', [1.9, 2.2, 0.002, 0.014, 0.4, 1.05]),
    dusk: mood('4d5a6c 7f8190 b59f9d d3a792 ab9ea2 646a7c', 'e6ab94 97a1b6 5e5c62', [0.8, 1.9, 0.0022, 0.02, 0.2, 1.05]),
    blue: mood('27323f 48535f 75777f 8f8584 6c727c 38424e', '9aa4b8 7e8da2 474c56', [0, 1.6, 0.0022, 0.02, 0, 1.1]),
    night: mood('10171e 1c262f 36434d 495863 46525c 1b242c', 'a9bbcc 6d8093 333c45', [0.6, 1.1, 0.0018, 0.014, 0.1, 1.15]),
  },
  // Late light: a clear blue noon, then a sun that is always on its way somewhere. Straw and slate.
  late: {
    grade: { saturation: 0.96, contrast: 0.2, vignette: 0.28, shadows: '#060d12', lights: '#0a0602' },
    grass: ['#36401f', '#737a3c', '#b79c5a'],
    dawn: mood('5a7186 a3a59f e6bf98 ffd59c ffdcb4 878792', 'ffb878 9fb0c2 6a5d4e', [4.2, 1.2, 0.0016, 0.026, 0.9, 1]),
    day: mood('3b80c6 7fb3de c9dfe4 eaefdf f5f6f1 a4b7c6', 'fff2dc b2cee2 7b8468', [3.9, 1.5, 0.0007, 0.002, 0.22, 0.95]),
    golden: mood('45607b 97a09b e2ba86 ffcd82 ffd6a2 787a86', 'ffa95c 8ea2b8 6a5945', [5.2, 1.15, 0.0014, 0.012, 1, 0.98]),
    dusk: mood('22344d 586274 c78a6a f5954f d59274 454c60', 'ff8648 7f90ac 4f464a', [1.7, 1.15, 0.0016, 0.018, 0.6, 1.05]),
    blue: mood('131f33 2f3f56 77666d ab7466 5f5a68 222c3e', 'a08aa0 64789a 383a48', [0, 1.05, 0.0016, 0.018, 0, 1.1]),
    night: mood('060b15 0d1828 213346 334d66 384a5e 0f1826', '9dbadf 56749c 222c3b', [0.95, 0.75, 0.0012, 0.01, 0.12, 1.12]),
  },
  // Ink: a storm just gone or just coming. Deep teal, copper, very little fill.
  ink: {
    grade: { saturation: 0.9, contrast: 0.45, vignette: 0.42, shadows: '#02090b', lights: '#0b0500' },
    grass: ['#15251c', '#34492f', '#7d7240'],
    dawn: mood('28404f 6f8385 cfa582 f7bf83 e6bd97 4d5c66', 'ffab6a 7f99a8 4d463d', [4.4, 0.8, 0.002, 0.03, 1, 1]),
    day: mood('1f4157 4f7a88 a7b7ab e2d8b0 dfe0d4 566b76', 'ffe9c0 7fa0ae 4c4f40', [5.2, 0.8, 0.0013, 0.008, 0.6, 0.95]),
    golden: mood('1b3445 5c7476 d29b62 ffb45c f0b67c 435059', 'ff9846 6c8c9c 4e4132', [5.6, 0.72, 0.0018, 0.016, 1.2, 0.98]),
    dusk: mood('0c1c2a 2c4350 a45f42 e87a36 a3624a 23313c', 'ff7434 567385 382f30', [1.8, 0.75, 0.002, 0.022, 0.7, 1.05]),
    blue: mood('07121c 17303c 4f4a4c 85564a 3b444c 111d27', '80909c 41606f 23292f', [0, 0.75, 0.002, 0.02, 0, 1.1]),
    night: mood('02060b 07131b 16282f 24414a 22343c 070f16', '8fb7c9 34535f 141d22', [0.9, 0.5, 0.0014, 0.012, 0.1, 1.15]),
  },
};
const look = LOOKS[/** @type {keyof typeof LOOKS} */ (new URLSearchParams(location.search).get('look') ?? 'late')] ?? LOOKS.late;

/** Key light is off at 0.525 and 0.975: that is where it swaps between sun and moon. */
const DAY_KEYS = [
  { at: 0.0, ...look.dawn },
  { at: 0.09, ...look.day },
  { at: 0.38, ...look.day },
  { at: 0.465, ...look.golden },
  { at: 0.505, ...look.dusk },
  { at: 0.525, ...look.blue },
  { at: 0.57, ...look.night },
  { at: 0.93, ...look.night },
  { at: 0.975, ...look.blue },
];

/**
 * Live, scene-linear palette for this moment of the day. The Color objects are
 * shared by reference with every sky, cloud, water and ground uniform.
 */
export const palette = {
  zenith: new THREE.Color(),
  mid: new THREE.Color(),
  horizon: new THREE.Color(),
  /** Horizon colour right below the sun. */
  glow: new THREE.Color(),
  cloudLit: new THREE.Color(),
  cloudShade: new THREE.Color(),
  /** Sun or moon light, whichever is up. */
  key: new THREE.Color(),
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  keyPower: 0,
  hemiPower: 0,
  /** Share of light the air swallows per unit, everywhere and near the ground. */
  haze: 0.001,
  mist: 0,
  shafts: 0,
  exposure: 1,
  saturation: look.grade.saturation,
  contrast: look.grade.contrast,
  vignette: look.grade.vignette,
  shadows: new THREE.Color(look.grade.shadows).convertLinearToSRGB(),
  lights: new THREE.Color(look.grade.lights).convertLinearToSRGB(),
};
/** Grass albedo: in hollows, in the open, and where it has gone to straw. */
export const GRASS_TONES = look.grass.map((hex) => new THREE.Color(hex));

/** Direction toward whichever of sun and moon lights the scene. */
export const keyDir = new THREE.Vector3(0, 1, 0);

/** The sky before anyone gave it a color. */
const VOID = mood('05070b 0a0f16 18222c 1f2c37 1a232c 090d13', 'b8c8d8 7487a0 23282f', [1.0, 0.8, 0.0011, 0.004, 0, 1.1]);

function updatePalette() {
  const { phase } = env;
  let next = DAY_KEYS.findIndex((key) => key.at > phase);
  if (next === -1) next = 0;
  const from = DAY_KEYS[(next || DAY_KEYS.length) - 1];
  const to = DAY_KEYS[next];
  const span = (to.at || 1) - from.at;
  const t = THREE.MathUtils.smoothstep((phase - from.at) / span, 0, 1);
  for (const name of SKY_TINTS) palette[name].lerpColors(from.colors[name], to.colors[name], t);
  for (const name of LIGHT_TINTS) palette[name].lerpColors(from.colors[name], to.colors[name], t);
  LEVELS.forEach((name, i) => { palette[name] = THREE.MathUtils.lerp(from.levels[i], to.levels[i], t); });
  keyDir.copy(phase > 0.525 && phase < 0.975 ? env.moonDir : env.sunDir);
  // Where the world hasn't loaded, neither has the sky.
  const gone = env.unloaded;
  if (gone < 0.001) return;
  for (const name of [...SKY_TINTS, ...LIGHT_TINTS]) palette[name].lerp(VOID.colors[name], gone);
  LEVELS.forEach((name, i) => { palette[name] = THREE.MathUtils.lerp(palette[name], VOID.levels[i], gone); });
}

/**
 * How strongly the sun's glow tints the horizon at an azimuth. Mirrors
 * `sunScatter` in the sky shader so fog matches the sky behind it.
 * @param {number} cosAzimuth - cosine of the horizontal angle to the sun
 */
export function horizonGlow(cosAzimuth) {
  return (cosAzimuth * 0.5 + 0.5) ** 3 * 0.9;
}

// --- Shared noise -------------------------------------------------------------

/** @type {THREE.DataTexture | null} */
let noise = null;

/**
 * Tiling noise shared by every sky shader, so none of them hashes per pixel.
 * R: soft fbm · G: round billows · B: broad, smooth lumps.
 */
export function skyNoise() {
  if (noise) return noise;
  const size = SKY_NOISE_SIZE;
  const soft = valueFbm(size, 4, 5, 11);
  const broad = valueFbm(size, 3, 2, 57);
  const billow = billowFbm(size, 7, 3, 91);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = soft[i] * 255;
    data[i * 4 + 1] = billow[i] * 255;
    data[i * 4 + 2] = broad[i] * 255;
    data[i * 4 + 3] = 255;
  }
  noise = new THREE.DataTexture(data, size, size);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

/** @param {number} x @param {number} y @param {number} seed */
function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** @param {number} size @param {number} period @param {number} octaves @param {number} seed */
function valueFbm(size, period, octaves, seed) {
  return fillOctaves(size, octaves, (u, v, octave) => {
    const cells = period << octave;
    const x = u * cells;
    const y = v * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = (x - x0) ** 2 * (3 - 2 * (x - x0));
    const fy = (y - y0) ** 2 * (3 - 2 * (y - y0));
    const x1 = (x0 + 1) % cells;
    const y1 = (y0 + 1) % cells;
    const s = seed + octave;
    const top = hash(x0, y0, s) * (1 - fx) + hash(x1, y0, s) * fx;
    const bottom = hash(x0, y1, s) * (1 - fx) + hash(x1, y1, s) * fx;
    return top * (1 - fy) + bottom * fy;
  });
}

/** Inverted cellular noise: overlapping round puffs. */
function billowFbm(size, period, octaves, seed) {
  return fillOctaves(size, octaves, (u, v, octave) => {
    const cells = period << octave;
    const x = u * cells;
    const y = v * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let nearest = 1;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cx = (x0 + i + cells) % cells;
        const cy = (y0 + j + cells) % cells;
        const dx = x0 + i + hash(cx, cy, seed + octave) - x;
        const dy = y0 + j + hash(cx, cy, seed + octave + 31) - y;
        nearest = Math.min(nearest, dx * dx + dy * dy);
      }
    }
    return 1 - nearest;
  });
}

/**
 * Sum octaves of a tiling function and stretch the result to 0..1.
 * @param {number} size
 * @param {number} octaves
 * @param {(u: number, v: number, octave: number) => number} sample
 */
function fillOctaves(size, octaves, sample) {
  const out = new Float32Array(size * size);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < out.length; i++) {
    const u = (i % size) / size;
    const v = Math.floor(i / size) / size;
    for (let octave = 0; octave < octaves; octave++) out[i] += sample(u, v, octave) * 0.5 ** octave;
    min = Math.min(min, out[i]);
    max = Math.max(max, out[i]);
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - min) / (max - min);
  return out;
}

// --- Dome ---------------------------------------------------------------------

/**
 * Pinned to the far plane and stripped of camera translation, so the sky is
 * always infinitely far away. The mesh only has to surround the camera: a cube
 * is enough because the fragment shader works from the direction.
 */
export const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = vec4(clip.xy, clip.w * 0.99999, clip.w);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform float uNight;
  uniform float uGolden;
  uniform float uTime;
  uniform float uAurora;
  uniform mat3 uStarTurn;
  uniform vec3 uMeteorHead;
  uniform vec3 uMeteorTail;
  uniform float uMeteorGlow;
  uniform bool uGlowMask;
  varying vec3 vDir;

  const float MOON_RADIUS = 0.042;
  const vec3 GALAXY_POLE = vec3(0.48, 0.36, 0.8);

  vec3 hash3(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yxz + 33.33);
    return fract((q.xxy + q.yzz) * q.zyx);
  }

  float ditherNoise() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  }

  /** Warm band hugging the horizon, strongest below the sun (see horizonGlow() in JS). */
  float sunScatter(vec3 dir) {
    vec2 flatDir = normalize(dir.xz + 1e-5);
    float azimuth = dot(flatDir, normalize(uSunDir.xz)) * 0.5 + 0.5;
    return azimuth * azimuth * azimuth * 0.9 * exp(-max(dir.y, 0.0) * 4.5);
  }

  vec3 gradient(vec3 dir) {
    float h = max(dir.y, 0.0);
    vec3 color = mix(uHorizon, uMid, 1.0 - exp(-h * 5.5));
    color = mix(color, uZenith, smoothstep(0.08, 0.8, h));
    return mix(color, uGlow, sunScatter(dir));
  }

  vec3 sun(vec3 dir) {
    float facing = max(dot(dir, uSunDir), 0.0);
    float haze = pow(facing, 8.0) * (0.06 + 0.16 * uGolden) + pow(facing, 60.0) * 0.22 + pow(facing, 700.0) * 0.7;
    float disc = smoothstep(0.99955, 0.99968, facing);
    vec3 discColor = mix(vec3(16.0, 14.8, 12.4), vec3(14.0, 8.4, 3.6), uGolden);
    float above = smoothstep(-0.03, 0.01, dir.y);
    return uGlow * haze * (1.0 - uNight) + discColor * disc * above;
  }

  /** One star at most per cell of a grid laid over the faces of a cube. */
  vec3 starLayer(vec3 dir, float cells, float chance, float size, float pixel) {
    vec3 a = abs(dir);
    vec2 face = a.x > a.y && a.x > a.z ? dir.yz / dir.x : a.y > a.z ? dir.xz / dir.y : dir.xy / dir.z;
    float side = a.x > a.y && a.x > a.z ? sign(dir.x) : a.y > a.z ? 3.0 * sign(dir.y) : 5.0 * sign(dir.z);
    vec2 grid = face * cells;
    vec2 cell = floor(grid);
    vec3 rnd = hash3(cell + side * 71.0);
    vec3 look = hash3(cell + side * 71.0 + 17.0);
    if (look.x > chance) return vec3(0.0);
    vec2 offset = (grid - cell - 0.25 - rnd.xy * 0.5) / cells;
    float radius = size * (0.45 + rnd.z * rnd.z);
    float drawn = max(radius, pixel);
    float core = 1.0 - smoothstep(drawn * 0.5, drawn * 1.3, length(offset));
    core *= min(1.0, (radius * radius) / (drawn * drawn));
    float twinkle = 0.7 + 0.3 * sin(uTime * (1.5 + look.y * 3.0) + look.z * 40.0);
    vec3 tint = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.82, 0.66), look.y * look.y);
    return tint * core * twinkle;
  }

  vec3 stars(vec3 dir) {
    vec3 d = uStarTurn * dir;
    float pixel = length(fwidth(dir)) * 0.75;
    float across = dot(d, normalize(GALAXY_POLE));
    float band = exp(-across * across * 13.0);
    vec2 along = vec2(atan(d.x, d.y) * 0.4775, across * 0.9);
    float dust = textureLod(uNoise, along, 0.0).r;
    float fine = textureLod(uNoise, along * 3.0 + 0.37, 0.0).r;
    float rift = smoothstep(0.28, 0.62, dust + abs(across) * 1.3);
    vec3 haze = mix(vec3(0.035, 0.05, 0.075), vec3(0.12, 0.1, 0.095), dust) * band * rift * (0.4 + fine);
    vec3 points = starLayer(d, 15.0, 0.3, 0.0021, pixel) * 2.0;
    points += starLayer(d, 44.0, 0.34 + band * 0.45, 0.0012, pixel) * 0.9;
    return haze + points;
  }

  /** Returns colour, and how much of the sky behind it hides (alpha). */
  vec4 moon(vec3 dir) {
    float facing = dot(dir, uMoonDir);
    vec3 halo = vec3(0.42, 0.52, 0.66) * (pow(max(facing, 0.0), 20.0) * 0.06 + pow(max(facing, 0.0), 400.0) * 0.3);
    if (facing < 0.99) return vec4(halo, 0.0);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
    vec2 p = vec2(dot(dir, right), dot(dir, cross(uMoonDir, right))) / MOON_RADIUS;
    float r = length(p);
    float edge = fwidth(r);
    float disc = 1.0 - smoothstep(1.0 - edge * 1.5, 1.0, r);
    float maria = smoothstep(0.42, 0.7, textureLod(uNoise, p * 0.13 + 0.2, 0.0).b);
    vec3 surface = mix(vec3(1.5, 1.45, 1.34), vec3(0.72, 0.74, 0.78), maria * 0.8);
    surface *= 1.0 - 0.32 * r * r * r;
    return vec4(mix(halo, surface, disc), disc);
  }

  /** Marches up through a few heights of one folded curtain; each step is one texture read. */
  vec3 aurora(vec3 dir) {
    float lift = smoothstep(0.015, 0.14, dir.y) * (1.0 - smoothstep(0.55, 0.95, dir.y));
    if (lift <= 0.0) return vec3(0.0);
    vec2 ground = dir.xz / (dir.y + 0.16);
    float drift = uTime * 0.004;
    vec2 fold = vec2(texture2D(uNoise, ground * 0.045 + vec2(drift, 0.0)).b, texture2D(uNoise, ground * 0.045 + vec2(0.4, -drift)).b) * 0.16;
    float rays = texture2D(uNoise, ground * 0.33 + fold * 2.0 + vec2(drift * 1.5, 0.0)).r;
    float start = ditherNoise();
    vec3 sum = vec3(0.0);
    for (int i = 0; i < AURORA_STEPS; i++) {
      float k = (float(i) + start) / float(AURORA_STEPS);
      vec2 p = ground * (1.0 + k * 0.42) * 0.05 + fold;
      float ridge = 1.0 - abs(textureLod(uNoise, p + vec2(drift * 0.5, drift), 1.0).b * 2.0 - 1.0);
      ridge *= ridge * ridge;
      ridge *= ridge * ridge;
      float body = smoothstep(0.0, 0.1, k) * exp(-k * 2.2);
      vec3 tint = mix(vec3(0.16, 0.6, 0.42), vec3(0.1, 0.32, 0.5), smoothstep(0.1, 0.6, k));
      sum += tint * ridge * body;
    }
    return sum / float(AURORA_STEPS) * (0.15 + 2.2 * rays * rays) * lift * 4.2;
  }

  vec3 meteor(vec3 dir) {
    vec3 trail = uMeteorTail - uMeteorHead;
    float along = dot(dir - uMeteorHead, trail) / dot(trail, trail);
    if (along < 0.0 || along > 1.0 || dot(dir, uMeteorHead) < 0.0) return vec3(0.0);
    // Distance to the great circle, not to the chord, which cuts inside the sky sphere.
    float away = abs(dot(dir, normalize(cross(uMeteorHead, trail))));
    float width = mix(0.0045, 0.0012, along);
    float fade = (1.0 - along) * (1.0 - along);
    return vec3(0.8, 0.92, 1.0) * (1.0 - smoothstep(0.0, width, away)) * fade * 4.0;
  }

  void main() {
    vec3 dir = normalize(vDir);
    vec3 color = gradient(dir);
    vec3 light = sun(dir);

    if (uNight > 0.01) {
      vec4 moonlight = moon(dir);
      float clearAir = smoothstep(0.0, 0.16, dir.y) * uNight * uNight * uNight;
      vec3 deep = stars(dir) * clearAir;
      if (uAurora > 0.01) deep += aurora(dir) * uAurora;
      if (uMeteorGlow > 0.0) deep += meteor(dir) * uMeteorGlow * clearAir;
      float moonUp = uNight * smoothstep(-0.03, 0.05, dir.y);
      color *= 1.0 - moonlight.a * moonUp;
      light += deep * (1.0 - moonlight.a) + moonlight.rgb * moonUp;
    }

    gl_FragColor = vec4(color + light, 1.0);
    // For the bloom pass: lights in the sky may glow, a bright gradient may not.
    if (uGlowMask) gl_FragColor.a = min(max(light.r, max(light.g, light.b)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb += (ditherNoise() - 0.5) / 255.0;
  }
`;

const uniforms = {
  uNoise: { value: /** @type {THREE.Texture | null} */ (null) },
  uZenith: { value: palette.zenith },
  uMid: { value: palette.mid },
  uHorizon: { value: palette.horizon },
  uGlow: { value: palette.glow },
  uSunDir: { value: env.sunDir },
  uMoonDir: { value: env.moonDir },
  uNight: { value: 0 },
  uGolden: { value: 0 },
  uTime: { value: 0 },
  uAurora: { value: 0 },
  uStarTurn: { value: new THREE.Matrix3() },
  uMeteorHead: { value: new THREE.Vector3(0, 1, 0) },
  uMeteorTail: { value: new THREE.Vector3(0, 1, 0.1) },
  uMeteorGlow: { value: 0 },
  /** Alpha carries the bloom mask only off-screen; the page would show through a transparent canvas. */
  uGlowMask: { value: false },
};

/** A camera-surrounding cube for sky-like shaders. */
export function createDome(/** @type {THREE.ShaderMaterial} */ material) {
  const dome = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  dome.frustumCulled = false; // Its real position is "around the camera", which only the shader knows.
  dome.matrixAutoUpdate = false;
  return dome;
}

export function createSky() {
  uniforms.uNoise.value = skyNoise();
  updatePalette();
  const dome = createDome(new THREE.ShaderMaterial({
    name: 'Sky',
    uniforms,
    defines: { AURORA_STEPS: state.quality === 'low' ? AURORA_STEPS_LOW : AURORA_STEPS },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  }));
  dome.name = 'sky';
  dome.renderOrder = 1000; // After every other opaque mesh, so hidden sky is never shaded.
  state.scene.add(dome);
}

// --- Per frame ------------------------------------------------------------------

const POLE = new THREE.Vector3(0.25, 0.8, -0.55).normalize();
const starTurn = new THREE.Matrix4();

/** Advance the palette, stars, aurora and shooting stars. Called by updateLighting(). */
export function updateSky() {
  updatePalette();
  uniforms.uNight.value = Math.max(env.night, env.unloaded * 0.85);
  uniforms.uGolden.value = env.golden;
  uniforms.uTime.value = env.shaderTime;
  uniforms.uGlowMask.value = isPostFxActive();
  const seconds = serverNow() / 1000;
  uniforms.uAurora.value = env.night ** 3 * 0.35 * Math.max(0, Math.sin(seconds * 0.004));
  starTurn.makeRotationAxis(POLE, ((seconds % STAR_TURN_SECONDS) / STAR_TURN_SECONDS) * Math.PI * 2);
  uniforms.uStarTurn.value.setFromMatrix4(starTurn);
  updateMeteor(seconds);
}

const meteor = { startsAt: 0, from: new THREE.Vector3(), to: new THREE.Vector3() };

/** @param {number} seconds */
function updateMeteor(seconds) {
  const t = (seconds - meteor.startsAt) / METEOR_DURATION;
  if (t > 1 || meteor.startsAt === 0) {
    uniforms.uMeteorGlow.value = 0;
    scheduleMeteor(seconds);
    return;
  }
  if (t < 0) return;
  uniforms.uMeteorHead.value.lerpVectors(meteor.from, meteor.to, t).normalize();
  uniforms.uMeteorTail.value.lerpVectors(meteor.from, meteor.to, Math.max(0, t - 0.45)).normalize();
  uniforms.uMeteorGlow.value = Math.sin(t * Math.PI);
}

/** Aim the next one at whatever part of the sky this player is looking at. */
function scheduleMeteor(/** @type {number} */ seconds) {
  meteor.startsAt = seconds + THREE.MathUtils.randFloat(METEOR_MIN_GAP, METEOR_MAX_GAP);
  const heading = state.orbitAngle + Math.PI + THREE.MathUtils.randFloatSpread(1.2);
  const sweep = Math.random() < 0.5 ? -0.45 : 0.45;
  const height = THREE.MathUtils.randFloat(0.22, 0.5);
  meteor.from.set(Math.sin(heading), height, Math.cos(heading)).normalize();
  meteor.to.set(Math.sin(heading + sweep), height - 0.16, Math.cos(heading + sweep)).normalize();
}
