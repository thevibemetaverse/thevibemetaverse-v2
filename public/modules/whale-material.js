// @ts-check
import * as THREE from 'three';
import { env } from './env.js';
import { state } from './state.js';
import { SWIM_GLSL } from './whale-model.js';

/** Shaders for the whale and what grows on it. Lit by hand from env.js so it glows at night without lights. */

/** Shared by both materials: one update moves everything together. */
const shared = {
  uPhase: { value: 0 },
  uTime: { value: 0 },
  uNight: { value: 0 },
  /** 0 solid … 1 gone; it dissolves into sparks in between. */
  uFade: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uSkyColor: { value: new THREE.Color() },
  uGroundColor: { value: new THREE.Color() },
  uFogColor: { value: new THREE.Color() },
  uFogDensity: { value: 0 },
};

const LIGHT_GLSL = /* glsl */ `
  uniform float uTime, uNight, uFade, uFogDensity;
  uniform vec3 uSunDir, uSunColor, uSkyColor, uGroundColor, uFogColor;

  vec3 lit(vec3 albedo, vec3 n) {
    float sun = max(0.0, (dot(n, uSunDir) + 0.25) / 1.25);
    return albedo * (uSunColor * sun * sun + mix(uGroundColor, uSkyColor, n.y * 0.5 + 0.5));
  }
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  // Drop pixels as uFade rises; the ones about to go burn bright.
  vec3 dissolve(vec3 color, float grain) {
    float left = grain - uFade * 1.15;
    if (left < 0.0) discard;
    return color + vec3(0.7, 1.1, 2.4) * (1.0 - smoothstep(0.0, 0.12, left)) * step(0.001, uFade);
  }
  vec3 haze(vec3 color, float dist) {
    float f = dist * uFogDensity;
    return mix(color, uFogColor, min(0.8, 1.0 - exp(-f * f)));
  }
`;

const BODY_VERTEX = /* glsl */ `
  attribute vec3 aSkin;
  varying vec2 vUv;
  varying vec3 vSkin, vNormalW, vAcrossW, vWorld, vRest;
  ${SWIM_GLSL}
  void main() {
    vec3 p = position;
    vec3 n = normal;
    swim(p, n);
    vUv = uv;
    vSkin = aSkin;
    vRest = position;
    vNormalW = mat3(modelMatrix) * n;
    vAcrossW = mat3(modelMatrix) * cross(n, vec3(0.0, 0.0, 1.0));
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const BODY_FRAGMENT = /* glsl */ `
  uniform sampler2D uSkinMap;
  varying vec2 vUv;
  varying vec3 vSkin, vNormalW, vAcrossW, vWorld, vRest;
  ${LIGHT_GLSL}

  void main() {
    vec3 n = normalize(vNormalW);
    vec3 view = normalize(cameraPosition - vWorld);
    vec3 map = texture2D(uSkinMap, vUv).rgb;
    float onBody = 1.0 - step(0.5, vSkin.y);
    float onBump = step(1.5, vSkin.y);
    float onEye = step(2.5, vSkin.y);
    vec2 skinUv = vec2(vRest.z * 0.011, vRest.y * 0.018 + vRest.x * 0.015);
    float mottle = texture2D(uSkinMap, skinUv + 0.37).b;
    float grain = texture2D(uSkinMap, skinUv * vec2(3.1, 5.3)).b;

    // Countershading: dark back, pale belly, a ragged edge between.
    float belly = abs(vUv.y * 2.0 - 1.0);
    float bellyEdge = belly + (mottle - 0.45) * 0.16 + (grain - 0.45) * 0.2 - 0.1 * smoothstep(0.55, 1.0, vUv.x);
    float pale = mix(vSkin.x + (grain - 0.45) * 0.5 * (1.0 - onBump), bellyEdge, onBody);
    pale = smoothstep(mix(0.42, 0.56, onBody), mix(0.85, 0.72, onBody), pale);

    // Throat grooves run from chin to navel on the underside.
    float groove = (vUv.y - 0.5) * 6.28318 * 9.0;
    float grooved = onBody * smoothstep(0.62, 0.68, belly) * smoothstep(0.02, 0.07, vUv.x) * (1.0 - smoothstep(0.46, 0.56, vUv.x));
    grooved *= 1.0 - smoothstep(0.35, 0.9, fwidth(groove));
    n = normalize(n + vAcrossW * sin(groove * 2.0) * 0.38 * grooved);

    vec3 back = mix(vec3(0.016, 0.017, 0.085), vec3(0.036, 0.052, 0.2), smoothstep(0.15, 0.7, belly * onBody + mottle * 0.4));
    vec3 albedo = mix(back, vec3(0.62, 0.68, 0.92), pale);
    albedo *= 1.0 - grooved * 0.45 * smoothstep(0.2, 1.0, cos(groove * 2.0));

    // Lips and eye.
    float lip = vUv.x * -1.1 + 0.12 - 9.0 * pow(max(0.0, vUv.x - 0.13), 1.5);
    float fromLip = abs(abs(vUv.y - 0.5) - 0.25 + lip / 6.28318);
    albedo *= 1.0 - 0.75 * onBody * (1.0 - smoothstep(0.003, 0.009, fromLip)) * (1.0 - smoothstep(0.21, 0.235, vUv.x));

    // Moss where the garden grows.
    vec2 plot = vec2((vUv.x - 0.445) / 0.155, (vUv.y - 0.5) / 0.098);
    float moss = onBody * smoothstep(0.25, -0.12, dot(plot, plot) - 1.0 + (mottle - 0.4) * 1.1);
    vec3 mossColor = mix(vec3(0.05, 0.16, 0.05), vec3(0.17, 0.36, 0.09), mottle * 1.3);
    albedo = mix(albedo, mossColor, moss);

    vec3 color = lit(albedo, n);

    // Sunlight rippling over its back, as if the sky were shallow water.
    vec2 drift = vWorld.xz * 0.012;
    float ripple = texture2D(uSkinMap, drift + uTime * 0.006).b - texture2D(uSkinMap, drift.yx * 1.13 - uTime * 0.005).b;
    ripple = pow(1.0 - min(1.0, abs(ripple) * 4.0), 5.0);
    color += uSunColor * (0.012 + albedo * 0.3) * ripple * smoothstep(0.0, 0.7, n.y) * (1.0 - uNight) * (1.0 - moss);

    vec3 h = normalize(uSunDir + view);
    color += uSunColor * pow(max(0.0, dot(n, h)), 60.0) * 0.12 * (1.0 - moss);

    float rim = pow(1.0 - max(0.0, dot(n, view)), 3.0);
    color += rim * mix(vec3(0.2, 0.3, 0.5), vec3(0.22, 0.5, 1.5), uNight) * (1.0 - moss * 0.8);

    // Night sky under the skin.
    float glow = 0.55 + 1.9 * uNight;
    float twinkle = 0.7 + 0.3 * sin(uTime * 2.1 + hash(floor(vUv * vec2(90.0, 46.0))) * 40.0);
    vec3 starColor = mix(vec3(0.65, 0.88, 1.3), vec3(1.3, 0.95, 0.75), step(0.72, hash(floor(vUv * vec2(61.0, 37.0)))));
    float stars = map.r * twinkle * (1.0 - pale * 0.75) * (1.0 - moss) * (1.0 - onBump);
    color += starColor * stars * glow;

    // A slow wave of light runs from head to tail.
    float wave = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(vUv.x * 15.0 - uTime * 1.25), 3.0);
    color += vec3(0.16, 1.0, 0.92) * (map.g * onBody + vSkin.z * 0.09) * wave * (0.35 + 1.9 * uNight);
    float veil = smoothstep(0.1, 1.0, mottle) * smoothstep(0.75, 0.35, belly) * onBody * (1.0 - moss);
    color += vec3(0.08, 0.05, 0.36) * veil * (0.1 + 0.6 * uNight);

    // Eye: near-black and wet, with a thin lit iris.
    vec3 iris = vec3(0.03, 0.13, 0.17) * smoothstep(0.38, 0.5, vUv.x) * (1.0 - smoothstep(0.62, 0.78, vUv.x));
    vec3 glint = vec3(1.6) * pow(max(0.0, dot(reflect(-view, n), normalize(uSunDir + vec3(0.0, 0.6, 0.0)))), 30.0);
    color = mix(color, vec3(0.006, 0.008, 0.02) + iris * 0.7 + glint + rim * 0.1, onEye);

    color = dissolve(color, mix(hash(floor(vRest.zx * 3.0 + vRest.y)), mottle, 0.35));
    gl_FragColor = vec4(haze(color, distance(cameraPosition, vWorld)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** @param {THREE.Texture} skinMap */
export function createBodyMaterial(skinMap) {
  return new THREE.ShaderMaterial({
    defines: { HAS_FINS: '' },
    uniforms: { ...shared, uSkinMap: { value: skinMap } },
    vertexShader: BODY_VERTEX,
    fragmentShader: BODY_FRAGMENT,
  });
}

/** Vertex-coloured, two-sided. aGlow: 0 matte … 1 lantern paper. */
export function createGardenMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aGlow;
      varying vec3 vColor, vNormalW, vWorld;
      varying float vGlow;
      ${SWIM_GLSL}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        swim(p, n);
        vColor = color;
        vGlow = aGlow;
        vNormalW = mat3(modelMatrix) * n;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor, vNormalW, vWorld;
      varying float vGlow;
      ${LIGHT_GLSL}
      void main() {
        vec3 color = lit(vColor, normalize(vNormalW));
        float flicker = 0.92 + 0.08 * sin(uTime * 5.0 + vWorld.y * 2.0);
        color += vColor * vGlow * (0.4 + 1.5 * uNight) * flicker;
        color = dissolve(color, hash(floor(vWorld.xz * 3.0 + vWorld.y)));
        gl_FragColor = vec4(haze(color, distance(cameraPosition, vWorld)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

const DAY = { sun: new THREE.Color(2.5, 2.3, 1.95), sky: new THREE.Color(0.75, 0.95, 1.35), ground: new THREE.Color(0.55, 0.66, 0.68) };
const DUSK = { sun: new THREE.Color(2.9, 1.25, 0.62), sky: new THREE.Color(0.62, 0.5, 0.85), ground: new THREE.Color(0.62, 0.4, 0.42) };
const NIGHT = { sun: new THREE.Color(0.42, 0.55, 1.1), sky: new THREE.Color(0.16, 0.2, 0.5), ground: new THREE.Color(0.1, 0.12, 0.27) };
/** The whale should read from across the island, so it ignores most of the haze. */
const FOG_SHARE = 0.27;

/** @param {number} phase - swim phase @param {number} fade */
export function updateWhaleLook(phase, fade) {
  shared.uPhase.value = phase;
  shared.uTime.value = env.shaderTime;
  shared.uNight.value = env.night;
  shared.uFade.value = fade;
  shared.uSunDir.value.copy(env.night > 0.6 ? env.moonDir : env.sunDir);
  shared.uSunColor.value.copy(DAY.sun).lerp(DUSK.sun, env.golden).lerp(NIGHT.sun, env.night);
  shared.uSkyColor.value.copy(DAY.sky).lerp(DUSK.sky, env.golden).lerp(NIGHT.sky, env.night);
  shared.uGroundColor.value.copy(DAY.ground).lerp(DUSK.ground, env.golden).lerp(NIGHT.ground, env.night);
  const fog = state.scene?.fog;
  if (fog instanceof THREE.FogExp2) {
    shared.uFogColor.value.copy(fog.color);
    shared.uFogDensity.value = fog.density * FOG_SHARE;
  }
}
