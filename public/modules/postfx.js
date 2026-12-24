// @ts-check
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { state } from './state.js';
import { env } from './env.js';
import { on } from './bus.js';
import { BLOOM_RADIUS, BLOOM_STRENGTH, BLOOM_THRESHOLD } from './constants.js';

/**
 * Bloom and colour grade. Low quality and VR skip all of it and draw straight to
 * the screen; three then tone-maps inside each material instead of in the grade.
 */

/** @type {EffectComposer | null} */
let composer = null;

const gradeUniforms = {
  tDiffuse: { value: null },
  uTint: { value: new THREE.Color(1, 1, 1) },
  uVignette: { value: 0 },
};

const WARM = new THREE.Color(1.05, 1.0, 0.93);
const COOL = new THREE.Color(0.92, 0.97, 1.1);
const NEUTRAL = new THREE.Color(1, 1, 1);

/** Whether the scene is currently drawn into the HDR composer. */
export const isPostFxActive = () => state.quality !== 'low' && !state.renderer.xr.isPresenting;

export function initPostFx() {
  // Count a whole frame, not just the last full-screen pass.
  state.renderer.info.autoReset = false;
  if (state.quality === 'low') return;

  const size = state.renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: state.quality === 'high' ? 4 : 2,
  });
  composer = new EffectComposer(state.renderer, target);
  composer.setPixelRatio(1); // Sizes here are already in device pixels.
  composer.addPass(new RenderPass(state.scene, state.camera));
  composer.addPass(createBloom(size));
  composer.addPass(createGrade());

  on('resized', () => {
    state.renderer.getDrawingBufferSize(size);
    composer?.setSize(size.x, size.y);
  });
}

/** @param {THREE.Vector2} size */
function createBloom(size) {
  const bloom = new UnrealBloomPass(size, BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD);
  // The stock high-pass spreads one NaN or runaway highlight across the screen.
  bloom.materialHighPassFilter.fragmentShader = /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float luminosityThreshold;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      // Brightest channel rather than luminance, so saturated neon glows as readily as white.
      float peak = max(texel.r, max(texel.g, texel.b));
      vec3 color = peak < 1000.0 ? min(texel.rgb, vec3(12.0)) : vec3(0.0);
      // The sky writes alpha 0 where it must not glow (see sky.js).
      gl_FragColor = vec4(color * smoothstep(luminosityThreshold, luminosityThreshold * 1.7, peak) * min(texel.a, 1.0), 1.0);
    }
  `;
  return bloom;
}

/** Last pass: tint, tone map, encode, then vignette and dither, all in one draw. */
function createGrade() {
  return new ShaderPass(new THREE.ShaderMaterial({
    name: 'Grade',
    uniforms: gradeUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec3 uTint;
      uniform float uVignette;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb * uTint, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 color = gl_FragColor.rgb;
        color = mix(vec3(dot(color, vec3(0.299, 0.587, 0.114))), color, 1.1);
        vec2 fromCenter = vUv - 0.5;
        color *= 1.0 - uVignette * smoothstep(0.1, 0.5, dot(fromCenter, fromCenter));
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        gl_FragColor.rgb = color + (grain - 0.5) / 255.0;
      }
    `,
    depthTest: false,
    depthWrite: false,
  }));
}

/** Render the frame. @param {number} delta */
export function renderFrame(delta) {
  const { renderer, scene, camera } = state;
  renderer.info.reset();
  if (!composer || !isPostFxActive()) {
    renderer.render(scene, camera);
    return;
  }
  gradeUniforms.uTint.value.lerpColors(NEUTRAL, WARM, env.golden * (1 - env.night)).lerp(COOL, env.night);
  gradeUniforms.uVignette.value = 0.2 + 0.12 * env.night;
  composer.render(delta);
}
