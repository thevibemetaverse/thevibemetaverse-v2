// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { SKY_VERTEX, createDome, keyDir, palette, skyNoise } from './sky.js';

/** Turns of the sky per second for each cumulus bank (far to near) and the high wisps. */
const DRIFT = [0.00006, 0.0001, 0.00016, 0.0011];

const uniforms = {
  uNoise: { value: /** @type {THREE.Texture | null} */ (null) },
  uLit: { value: palette.cloudLit },
  uShade: { value: palette.cloudShade },
  uHorizon: { value: palette.horizon },
  uGlow: { value: palette.glow },
  uKeyDir: { value: keyDir },
  /** How much of each cloud falls into shade; more when the light is low. */
  uGloom: { value: 0 },
  /** Always 0..1; every noise lookup uses whole multiples, so the wrap is seamless. */
  /** 1 empties the sky, for the opening picture. */
  uClear: { value: 0 },
  uDrift: { value: new THREE.Vector4(0.13, 0.52, 0.81, 0) },
};

const FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uLit;
  uniform vec3 uShade;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uKeyDir;
  uniform float uGloom;
  uniform float uClear;
  uniform vec4 uDrift;
  varying vec3 vDir;

  const float TURN = 6.2831853;

  // Explicit LOD: the azimuth jumps at the seam, which would otherwise pick a blurry mip there.
  float puffs(vec2 uv) {
    return textureLod(uNoise, uv, 0.0).g * 0.68 + textureLod(uNoise, uv * 3.0, 0.0).g * 0.32;
  }

  /**
   * A row of cumulus standing on the horizon. Coordinates are turns of the sky,
   * scaled by a whole number so the row closes on itself.
   */
  vec4 bank(vec2 sky, float scale, float base, float height, float seed, float haze, float facing) {
    float rise = sky.y - base;
    if (rise > height * 1.25 || rise < -0.004) return vec4(0.0);

    vec2 uv = sky * scale + seed;
    float puff = puffs(uv);
    // The puffs push the sides out as well as the top, so no cloud ends in a cliff.
    float mass = textureLod(uNoise, vec2((sky.x + (puff - 0.5) * 0.02) * 2.0, seed + rise * 2.5), 0.0).r;
    // Steep shoulders, then a taller core: cumulus, not mountains.
    float tower = height * (smoothstep(0.56, 0.68, mass) * 0.45 + smoothstep(0.62, 0.95, mass) * 0.55);
    if (tower < 0.002) return vec4(0.0);
    float depth = tower * (0.25 + puff) - rise;
    float alpha = smoothstep(0.0, 0.0022, depth) * smoothstep(-0.004, 0.006, rise + (puff - 0.5) * 0.006);
    if (alpha < 0.01) return vec4(0.0);

    // Slope of the puffs toward the light: broad shapes first, then their detail.
    vec2 side = normalize(vec2(uKeyDir.x * vDir.z - uKeyDir.z * vDir.x, 0.9));
    float broad = textureLod(uNoise, uv, 1.0).g - textureLod(uNoise, uv + side * 0.05, 1.0).g;
    float fine = puff - puffs(uv + side * 0.018);
    float light = 0.34 + broad * 1.1 + fine * 1.3 + rise / tower * 0.42 - uGloom;
    vec3 color = mix(uShade, uLit, smoothstep(0.05, 0.75, light));
    float rim = 1.0 - smoothstep(0.0, 0.006, depth);
    color += mix(uLit, uGlow, 0.5) * rim * facing * 0.6;
    return vec4(mix(color, uHorizon, haze), alpha);
  }

  vec4 wisps(vec3 dir) {
    float fade = smoothstep(0.07, 0.3, dir.y);
    if (fade <= 0.0) return vec4(0.0);
    vec2 uv = dir.xz / (dir.y + 0.2) * vec2(0.11, 0.17) + vec2(uDrift.w, 0.0);
    float broad = texture2D(uNoise, uv).r;
    float fine = texture2D(uNoise, uv * vec2(2.0, 4.0) + broad * 0.18).r;
    float density = broad * 0.6 + fine * 0.4;
    float alpha = smoothstep(0.54, 0.92, density) * fade * (0.62 - uGloom * 1.3);
    return vec4(mix(uShade, uLit, smoothstep(0.45, 0.75, density)), alpha);
  }

  void over(inout vec4 back, vec4 front) {
    back.rgb = mix(back.rgb, front.rgb, front.a / max(front.a + back.a * (1.0 - front.a), 1e-4));
    back.a = front.a + back.a * (1.0 - front.a);
  }

  void main() {
    vec3 dir = normalize(vDir);
    if (dir.y < -0.03) discard;
    vec2 sky = vec2(atan(dir.x, dir.z), asin(clamp(dir.y, -1.0, 1.0))) / TURN;
    float facing = pow(max(dot(dir, uKeyDir), 0.0), 6.0);

    vec4 cloud = wisps(dir);
    over(cloud, bank(sky + vec2(uDrift.x, 0.0), 9.0, 0.003, 0.020, 0.21, 0.5, facing));
    over(cloud, bank(sky + vec2(uDrift.y, 0.0), 6.0, 0.005, 0.034, 0.58, 0.28, facing));
    over(cloud, bank(sky + vec2(uDrift.z, 0.0), 4.0, 0.010, 0.050, 0.87, 0.08, facing));
    cloud.a *= 1.0 - uClear;
    if (cloud.a < 0.01) discard;

    gl_FragColor = cloud;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function initClouds() {
  uniforms.uNoise.value = skyNoise();
  const dome = createDome(new THREE.ShaderMaterial({
    name: 'Clouds',
    uniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    // Leave the sky's alpha alone: it tells the bloom pass what may glow.
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  }));
  dome.name = 'clouds';
  dome.renderOrder = -1000; // Behind every other transparent mesh.
  state.scene.add(dome);
}

/** @param {number} delta */
export function updateClouds(delta) {
  const drift = uniforms.uDrift.value;
  uniforms.uClear.value = env.staged > 0 ? 1 : 0;
  uniforms.uGloom.value = env.golden * 0.06 + env.night * 0.26;
  DRIFT.forEach((speed, i) => drift.setComponent(i, (drift.getComponent(i) + delta * speed) % 1));
}
