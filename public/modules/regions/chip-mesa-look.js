// @ts-check
import * as THREE from 'three';
import { material } from '../materials.js';
import { env } from '../env.js';

/** How the desert is colored: beds of rock that were layers once, sand with wires asleep under it. */

const uniforms = {
  uDryTime: { value: 0 },
  uDark: { value: 0 },
  /** A signal running out from where someone stood: x, z, radius, strength. */
  uSignal: { value: new THREE.Vector4(0, 0, 0, 0) },
};
export const signal = uniforms.uSignal;

export function updateLook(/** @type {number} */ delta) {
  uniforms.uDryTime.value = env.shaderTime;
  uniforms.uDark.value = Math.max(env.night, env.golden * 0.25);
  if (signal.value.w > 0) {
    signal.value.z += delta * 130;
    signal.value.w = Math.max(0, 1 - signal.value.z / 900);
  }
}

const COMMON = /* glsl */ `
  uniform float uDryTime, uDark;
  uniform vec4 uSignal;
  float hash11(float n) { return fract(sin(n * 91.17) * 4375.85); }
  float signalAt(vec3 p) {
    float d = distance(p.xz, uSignal.xy);
    return uSignal.w * (exp(-abs(d - uSignal.z) / 26.0) + 0.35 * exp(-max(0.0, uSignal.z - d) / 170.0) * step(d, uSignal.z));
  }
  /** Beds of rock by height: rust, bone, a green that was solder mask once, thin copper. */
  vec3 bed(float y, float wave, out float copper) {
    float h = y + wave;
    float k = floor(h / 7.0);
    float f = fract(h / 7.0);
    float split = 0.25 + hash11(k) * 0.5;
    float id = k * 2.0 + step(split, f);
    float r = hash11(id + 3.0);
    vec3 c = r < 0.34 ? vec3(0.62, 0.30, 0.17) : r < 0.58 ? vec3(0.70, 0.43, 0.26) : r < 0.76 ? vec3(0.42, 0.19, 0.125) : r < 0.88 ? vec3(0.72, 0.57, 0.40) : vec3(0.33, 0.34, 0.22);
    float line = abs(f - split) * 7.0;
    float w = fwidth(h) * 0.8;
    copper = (1.0 - smoothstep(0.22, 0.34 + w, line)) * step(0.45, hash11(k + 17.0)) / (1.0 + w * 1.5);
    return c * (0.88 + 0.24 * hash11(id * 1.7));
  }`;

const ROCK = /* glsl */ `
  float wave = (texture2D(uSurface, vLoad.xz / 190.0).a - 0.5) * 5.0 + (vLoad.x + vLoad.z) * 0.012;
  float copper;
  vec3 beds = bed(vLoad.y, wave, copper);
  float cliffy = 1.0 - smoothstep(0.55, 0.85, facing.y);
  float stain = texture2D(uSurface, vec2((vLoad.x + vLoad.z) / 23.0, vLoad.y / 260.0)).a;
  vec3 dust = vec3(0.70, 0.46, 0.29);
  diffuseColor.rgb = mix(dust, beds * mix(0.72, 1.08, stain), cliffy) * (0.62 + 0.62 * surface.tone);
  // Vias: plated holes straight down through the layers, where the cliff has cut them open.
  vec2 cell = vec2((abs(facing.x) > abs(facing.z) ? vLoad.z : vLoad.x) / 17.0, 0.0);
  float id = floor(cell.x);
  float via = (1.0 - smoothstep(0.03, 0.045 + fwidth(cell.x), abs(fract(cell.x) - 0.3 - 0.4 * hash11(id)))) * step(0.72, hash11(id + 5.0)) * step(0.35, fract(vLoad.y / 61.0 + hash11(id + 9.0)));
  float metal = max(copper, via * 0.8) * cliffy;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.34, 0.17), metal * 0.75);
`;
const ROCK_GLOW = /* glsl */ `
  float run = fract((vLoad.x + vLoad.z) / 210.0 - uDryTime * 0.05 + hash11(floor(vLoad.y / 7.0)) * 3.0);
  float pulse = exp(-run * 9.0);
  totalEmissiveRadiance += vec3(1.0, 0.45, 0.16) * metal * (uDark * (0.05 + 0.5 * pulse) + signalAt(vLoad) * 1.6);
`;

/** vGround: distance to the nearest trace, along it, distance to the track, distance to the road. */
const SAND = /* glsl */ `
  float grain = texture2D(uSurface, vLoad.xz / 7.0).b;
  float broad = texture2D(uSurface, vLoad.xz / 71.0).a;
  float wobble = (broad - 0.5) * 2.2 + (grain - 0.5) * 0.9;
  diffuseColor.rgb *= mix(vec3(0.92, 0.80, 0.70), vec3(1.08, 0.98, 0.88), broad);
  // Washes: pale cracked mud between darker banks.
  float bank = 1.0 - smoothstep(3.4, 6.6, vGround.x + wobble);
  float mud = 1.0 - smoothstep(2.2, 3.4, vGround.x + wobble * 0.5);
  vec4 cr = texture2D(uSurface, vLoad.xz / 13.0);
  float crack = smoothstep(0.44, 0.5, cr.b) * (1.0 - smoothstep(0.5, 0.56, cr.b));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.56, 0.50), bank);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.285, 0.20) * (0.75 + 0.5 * grain), mud * 0.8);
  diffuseColor.rgb *= 1.0 - crack * mud * 0.4;
  // The track: two worn ruts, sand packed dark, blown over in places.
  float t = vGround.z + wobble * 0.4;
  float worn = (1.0 - smoothstep(6.0, 9.0, t)) * smoothstep(0.2, 0.55, broad + 0.2);
  float rut = exp(-pow((abs(t) - 3.3) / 0.9, 2.0));
  diffuseColor.rgb *= 1.0 - worn * (0.2 + rut * 0.24);
  // The road, with sand drifting over its edges.
  float r = vGround.w + wobble * 0.55;
  float paved = 1.0 - smoothstep(8.2, 9.4, r + smoothstep(0.55, 0.8, broad) * 3.0);
  vec3 tar = mix(vec3(0.050, 0.048, 0.050), vec3(0.115, 0.107, 0.10), grain) * (0.85 + 0.4 * broad);
  float seam = 1.0 - smoothstep(0.35, 0.5, abs(vGround.w - 7.4));
  tar = mix(tar, vec3(0.42, 0.37, 0.28), seam * smoothstep(0.35, 0.6, grain) * 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, tar, paved * (1.0 - smoothstep(0.62, 0.82, grain * 0.4 + broad * 0.62) * 0.7));
`;
const SAND_GLOW = /* glsl */ `
  // Something still runs under there. You see it when the sun is gone.
  float wire = exp(-pow(vGround.x / 0.75, 2.0)) + 0.22 * exp(-vGround.x / 2.4);
  float beat = fract(vGround.y / 170.0 - uDryTime * 0.12);
  wire *= (1.0 - paved) * (0.55 + 0.6 * broad);
  totalEmissiveRadiance += vec3(1.0, 0.52, 0.20) * wire * (uDark * (0.10 + 0.75 * exp(-beat * 11.0)) + signalAt(vLoad) * 1.5);
`;

let serial = 0;
/**
 * @param {import('../materials.js').MaterialName} name
 * @param {{ kind: 'rock' | 'sand', tint?: number }} o
 */
export function dry(name, { kind, tint }) {
  const m = material(name, { tint, scale: 1 + (++serial + 50) * 1e-5 });
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const sand = kind === 'sand';
    if (sand) shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aGround;\nvarying vec4 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = aGround;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}${sand ? '\nvarying vec4 vGround;' : ''}`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>\n${sand ? SAND : ROCK}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${sand ? SAND_GLOW : ROCK_GLOW}`);
  };
  m.customProgramCacheKey = () => `dry:${kind}`;
  return m;
}
