// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { SKY_VERTEX, createDome, keyDir, palette, skyNoise } from './sky.js';

/**
 * Two sheets of cloud seen in true perspective: broken cumulus below, long combed cirrus above. Light comes
 * from comparing how thick the cloud is here and a little toward the sun, which gives bright edges, shaded
 * bellies and a silver lining for a few texture reads.
 */

const uniforms = {
  uNoise: { value: /** @type {THREE.Texture | null} */ (null) },
  uLit: { value: palette.cloudLit },
  uShade: { value: palette.cloudShade },
  uHorizon: { value: palette.horizon },
  uGlow: { value: palette.glow },
  uKeyDir: { value: keyDir },
  /** 0 clear, 1 overcast. */
  uCover: { value: 0.3 },
  /** Lightning behind the clouds, far off toward -Z. */
  uFlash: { value: 0 },
  /** 1 empties the sky, for the opening picture. */
  uClear: { value: 0 },
  uDrift: { value: new THREE.Vector4() },
};
/** weather.js writes both. */
export const cloudWeather = { cover: 0.3, flash: 0 };

const FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uLit, uShade, uHorizon, uGlow, uKeyDir;
  uniform float uCover, uFlash, uClear;
  uniform vec4 uDrift;
  varying vec3 vDir;

  float cumulus(vec2 p) {
    float shape = texture2D(uNoise, p * 0.09 + uDrift.xy).r * 0.62 + texture2D(uNoise, p * 0.31 + uDrift.xy * 2.0).g * 0.26;
    return shape + texture2D(uNoise, p * 1.13 + uDrift.xy * 3.0).r * 0.12;
  }

  void main() {
    vec3 dir = normalize(vDir);
    if (dir.y < 0.004) discard;
    float near = max(dot(dir, uKeyDir), 0.0);

    // A curved sheet: overhead it is flat, toward the horizon it bends down and out of sight.
    vec2 p = dir.xz / (dir.y + 0.07);
    float here = cumulus(p);
    float edge = mix(0.78, 0.34, uCover);
    float thick = smoothstep(edge, edge + 0.3, here);
    vec2 toSun = normalize(uKeyDir.xz + 1e-4) * 0.42;
    float light = clamp(0.62 + (here - cumulus(p + toSun)) * 3.4 - thick * 0.42, 0.0, 1.0);
    vec3 color = mix(uShade, uLit, light);
    color += uGlow * pow(near, 12.0) * (1.0 - thick) * 0.7;
    float alpha = smoothstep(edge, edge + 0.085, here);

    // Cirrus.
    vec2 q = dir.xz / (dir.y + 0.16);
    float comb = texture2D(uNoise, q * vec2(0.05, 0.16) + uDrift.zw).r;
    float hair = texture2D(uNoise, q * vec2(0.14, 0.62) + comb * 0.22 + uDrift.zw * 2.0).r;
    float wisp = smoothstep(0.56, 1.0, comb * 0.62 + hair * 0.42) * (0.18 + uCover * 0.6);
    vec3 high = mix(uLit, uGlow, pow(near, 5.0) * 0.6);
    color = mix(high, color, alpha / max(alpha + wisp * (1.0 - alpha), 1e-3));
    alpha = alpha + wisp * (1.0 - alpha);

    // Air in front of them: they pale into the horizon.
    float haze = exp(-dir.y * 7.5);
    color = mix(color, mix(uHorizon, uGlow, near * near * near * 0.6), haze * 0.85);
    alpha *= smoothstep(0.004, 0.09, dir.y);

    float north = pow(max(dot(normalize(dir.xz), vec2(0.0, -1.0)), 0.0), 6.0) * exp(-dir.y * 4.0);
    color += vec3(0.62, 0.72, 0.9) * uFlash * north * (0.25 + here);
    alpha *= 1.0 - uClear;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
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
    // The sky's alpha tells the bloom pass what may glow; clouds only ever cover it.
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
  const d = uniforms.uDrift.value;
  d.x = (d.x + delta * 0.00042) % 1;
  d.y = (d.y + delta * 0.00019) % 1;
  d.z = (d.z + delta * 0.00025) % 1;
  // Nothing has loaded out there, clouds included.
  uniforms.uCover.value = cloudWeather.cover * (1 - env.unloaded * 0.75);
  uniforms.uFlash.value = cloudWeather.flash;
  uniforms.uClear.value = Math.min(1, Math.max(0, env.staged));
}
