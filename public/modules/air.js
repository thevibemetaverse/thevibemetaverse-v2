// @ts-check
import * as THREE from 'three';

/**
 * The air between you and everything: haze that thickens with distance, mist that lies in low ground, and
 * sunlight scattering through both. It replaces three's fog chunks, so every built-in material (and any
 * ShaderMaterial that includes the fog chunks and spreads UniformsLib.fog) gets it with no code of its own.
 *
 * 0: horizon color, on · 1: color toward the sun, sun phase boost · 2: direction to the light, haze per unit
 * 3: mist per unit, how fast it thins with height, seconds, height of the mist's floor
 */
export const air = new Float32Array(16);

const DECLARE = 'uniform vec4 uAtmos[4];';

for (const name of /** @type {const} */ (['basic', 'lambert', 'phong', 'standard', 'toon', 'matcap', 'points', 'dashed', 'sprite', 'physical'])) {
  // A typed array is shared by reference when three clones uniforms, so one write reaches every material.
  const lib = /** @type {any} */ (THREE.ShaderLib)[name];
  if (lib) lib.uniforms.uAtmos = { value: air };
}
/** @type {any} */ (THREE.UniformsLib.fog).uAtmos = { value: air };

THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vAir;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vAir = mvPosition.xyz * mat3(viewMatrix);
#endif`;

/** `airAmount(ray)` 0..1, `airColor(dir)`. For shaders that do their own mixing. */
export const AIR_GLSL = /* glsl */ `
  vec3 airColor(vec3 dir) {
    float around = dot(normalize(dir.xz + 1e-5), normalize(uAtmos[2].xz + 1e-5)) * 0.5 + 0.5;
    float near = max(dot(dir, uAtmos[2].xyz), 0.0);
    float k = around * around * around * 0.9 * exp(-max(dir.y, 0.0) * 4.5) + near * near * near * near * uAtmos[1].w;
    return mix(uAtmos[0].rgb, uAtmos[1].rgb, min(k, 1.0));
  }
  float airAmount(vec3 ray) {
    float d = length(ray);
    float k = uAtmos[3].y;
    float rise = ray.y * k;
    float eye = exp(-max(cameraPosition.y - uAtmos[3].w, -4.0) * k);
    float through = abs(rise) < 0.01 ? 1.0 : (1.0 - exp(-clamp(rise, -12.0, 12.0))) / rise;
    vec2 at = cameraPosition.xz + ray.xz;
    float drift = 0.7 + 0.3 * sin(at.x * 0.021 + uAtmos[3].z * 0.05) * sin(at.y * 0.027 - uAtmos[3].z * 0.037 + at.x * 0.008);
    float mist = min(uAtmos[3].x * d * eye * through * drift, 1.6);
    return 1.0 - exp(-uAtmos[2].w * d - mist);
  }
`;

THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vAir;
  ${DECLARE}
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${AIR_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  if (uAtmos[0].w > 0.5) {
    gl_FragColor.rgb = mix(gl_FragColor.rgb, airColor(normalize(vAir)), airAmount(vAir));
  } else {
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  }
#endif`;
