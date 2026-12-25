// @ts-check
import * as THREE from 'three';
import { material } from '../materials.js';
import { env } from '../env.js';
import { HEAD_SHADOW_GLSL, headShadowUniforms } from '../horizon.js';

/**
 * How surfaces look in the cold: snow lies on whatever faces up, warmth takes it away again,
 * and everything in the valley stands in one enormous shadow.
 */

const HEATS = 14;
/** x, z, radius, strength 0..1 */
export const heat = Array.from({ length: HEATS }, () => new THREE.Vector4(0, 0, 1, 0));
let used = 0;
/** A place that melts snow. Change its fields whenever you like. */
export function addHeat(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ r, strength = 1) {
  const h = heat[Math.min(used++, HEATS - 1)];
  return h.set(x, z, r, strength);
}

const uniforms = {
  uHeat: { value: heat },
  uColdTime: { value: 0 },
  uLamps: { value: 1 },
  /** 0..1, brightens every light in the valley for a moment: he stirred. */
  uSurge: { value: 0 },
  /** 0..1, every light steady and the same: finished. */
  uTidy: { value: 0 },
};
export const surge = uniforms.uSurge;
export const tidy = uniforms.uTidy;

export function updateLook() {
  uniforms.uColdTime.value = env.shaderTime;
  uniforms.uLamps.value = 0.75 + env.night * 1.0 + env.golden * 0.3;
}

const COMMON = /* glsl */ `
  uniform vec4 uHeat[${HEATS}];
  uniform float uColdTime, uLamps, uSurge, uTidy;
  float heatAt(vec3 p, float rough) {
    float m = 0.0;
    for (int i = 0; i < ${HEATS}; i++) {
      float d = distance(p.xz, uHeat[i].xy) / uHeat[i].z + (rough - 0.5) * 0.55;
      m = max(m, (1.0 - smoothstep(0.55, 1.0, d)) * uHeat[i].w);
    }
    return m;
  }
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

/** Rows of status lights. s runs along the wall, t up it, both in world units. */
const LEDS = /* glsl */ `
  varying vec3 vLed;
  vec3 leds() {
    if (vLed.z < 0.5) return vec3(0.0);
    vec2 g = vLed.xy / vec2(0.8, 3.1);
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    vec2 fw = fwidth(g);
    float far = smoothstep(0.3, 0.9, fw.x);
    // Long rows, most of them dark: a city where nearly everyone has gone to bed.
    float bay = floor(vLed.x / 9.5);
    float line = hash21(vec2(id.y, vLed.z));
    float lit = step(0.52, line) * step(0.3, hash21(vec2(bay, id.y) + vLed.z * 7.1)) * (0.3 + line * 0.7);
    float r = hash21(id + vLed.z);
    float r2 = hash21(id.yx + vLed.z * 3.7);
    float on = step(0.4, r);
    on *= r2 < 0.3 ? step(0.45, fract(uColdTime * (0.25 + r2 * 4.0) + r * 9.0)) : 1.0;
    on = mix(on, 1.0, uTidy);
    lit = mix(lit, 0.8, uTidy);
    float shape = (1.0 - smoothstep(0.22, 0.22 + fw.x, abs(f.x))) * (1.0 - smoothstep(0.06, 0.06 + fw.y, abs(f.y)));
    float row = 1.0 - smoothstep(0.06, 0.08 + fw.y, abs(f.y));
    float amount = mix(on * shape, row * 0.3, far);
    amount = mix(amount, 0.05, smoothstep(0.5, 1.2, fw.y));
    vec3 tone = mix(vec3(0.34, 0.74, 0.9), vec3(1.0, 0.56, 0.2), step(0.955, mix(r2, hash21(vec2(id.y, bay) + vLed.z), far)));
    return tone * amount * lit * uLamps * (2.1 + uSurge * 5.0);
  }
`;

let serial = 0;

/**
 * One of the shared surfaces, dressed for the cold. Each call makes its own material.
 * @param {import('../materials.js').MaterialName} name
 * @param {{ tint?: number, vertexColors?: boolean, snow?: number, ground?: boolean, leds?: boolean, rime?: number, dim?: number, side?: THREE.Side, local?: boolean, metal?: number }} o
 *   dim: how much daylight reaches it (indoors: 0.1)
 */
export function cold(name, { tint, vertexColors, snow = 1, ground = false, leds = false, rime = 0.3, dim = 1, side, local, metal } = {}) {
  const m = material(name, { tint, vertexColors, side, local, scale: 1 + ++serial * 1e-5 });
  // Bare metal goes black when there is no sky to mirror; this is painted, pitted and frosted.
  if (name === 'steel') m.metalness = metal ?? 0.3;
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    Object.assign(shader.uniforms, uniforms, headShadowUniforms());
    let v = shader.vertexShader;
    let f = shader.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}\n${HEAD_SHADOW_GLSL}${leds ? LEDS : ''}${ground ? 'varying vec4 vGround;' : ''}`);
    if (leds) v = v.replace('#include <common>', '#include <common>\nattribute vec3 aLed;\nvarying vec3 vLed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLed = aLed;');
    if (ground) v = v.replace('#include <common>', '#include <common>\nattribute vec4 aGround;\nvarying vec4 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = aGround;');
    f = f.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>\n${ground ? GROUND : DRESS(snow, rime)}`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.2, damp * 0.8); metalnessFactor *= 1.0 - lying;')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        `getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= headShadow(vLoad, 0.003) * ${dim.toFixed(3)};`))
      .replace('#include <opaque_fragment>', `${dim < 1 ? `outgoingLight = mix(outgoingLight, outgoingLight - reflectedLight.indirectDiffuse * ${(1 - dim).toFixed(3)} - reflectedLight.indirectSpecular * ${(1 - dim).toFixed(3)}, 1.0);` : ''}\n#include <opaque_fragment>`);
    if (leds) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += leds() * (1.0 - lying);');
    shader.vertexShader = v;
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `cold:${ground}:${leds}:${snow}:${rime}:${dim}`;
  return m;
}

/** Snow over the ground, trodden to dark stone along the way and wherever something warm stands. */
const GROUND = /* glsl */ `
  float grain = texture2D(uSurface, vLoad.xz / 9.0).b;
  float patchy = texture2D(uSurface, vLoad.xz / 47.0).b;
  float melt = heatAt(vLoad, patchy);
  float bare = smoothstep(0.42, 0.62, vGround.x + (patchy - 0.5) * 0.75 + (grain - 0.5) * 0.3);
  float cliff = smoothstep(0.42, 0.62, (1.0 - facing.y) * 1.25 + (patchy - 0.5) * 0.35);
  float strata = texture2D(uSurface, vec2((vLoad.x + vLoad.z) / 120.0, vLoad.y / 11.0)).b;
  vec3 stone = mix(vec3(0.05, 0.055, 0.066), vec3(0.17, 0.175, 0.19), grain * 0.6 + patchy * 0.35);
  // Old ice shows on the steep parts, blue where it is thick.
  vec3 ice = mix(vec3(0.10, 0.24, 0.33), vec3(0.42, 0.58, 0.66), strata * 0.7 + patchy * 0.3);
  vec3 snowy = diffuseColor.rgb * vec3(0.74, 0.79, 0.86) * mix(0.62, 1.0, vGround.y);
  diffuseColor.rgb = mix(snowy, ice, cliff * 0.85);
  float open = max(bare * (1.0 - cliff), melt);
  float slush = smoothstep(0.0, 0.5, open) * (1.0 - smoothstep(0.5, 1.0, open));
  diffuseColor.rgb = mix(diffuseColor.rgb, stone * mix(0.5, 1.0, vGround.y), open);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.37, 0.42), slush * 0.45);
  float damp = max(max(open * 0.45, melt * smoothstep(0.35, 0.65, patchy + melt * 0.25)), cliff * 0.7);
  float lying = 0.0;
`;

const DRESS = (/** @type {number} */ snow, /** @type {number} */ rime) => /* glsl */ `
  float patchy = texture2D(uSurface, vLoad.xz / 31.0).a;
  float melt = heatAt(vLoad, patchy);
  float lying = ${snow.toFixed(2)} * smoothstep(0.45, 0.7, facing.y + (patchy - 0.5) * 0.6) * (1.0 - melt);
  float frost = ${rime.toFixed(2)} * smoothstep(0.5, 0.85, weathered * 0.7 + surface.tone * 0.5) * (1.0 - melt);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.58, 0.64), frost * (1.0 - lying));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.75), lying);
  float damp = melt * 0.6;
`;
