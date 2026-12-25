// @ts-check
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { state } from './state.js';
import { env } from './env.js';
import { on } from './bus.js';
import { keyDir, palette } from './sky.js';
import { reflection } from './reflect.js';
import { isPostFxActive } from './quality.js';

/**
 * From light to picture. The scene is drawn in HDR; a half-size copy with distance in its alpha feeds the
 * bloom, the sun shafts and next frame's reflections; one last pass adds it up, tone-maps and grades.
 * Low quality and VR skip all of it: three then tone-maps inside each material.
 */

const LEVELS = 5;
const BLOOM = 0.11;
/** Scene-linear brightness where glow begins. */
const THRESHOLD = 1.25;
/** Alpha past this in the half-size copy is sky; the rest above it says how much that bit of sky may glow. */
const SKY = 9000;

/** @type {THREE.WebGLRenderTarget | null} */
let target = null;
/** @type {THREE.WebGLRenderTarget} */
let half;
/** @type {THREE.WebGLRenderTarget[]} */
let chain = [];
/** @type {THREE.WebGLRenderTarget} */
let shafts;
/** @type {FullScreenQuad} */
let quad;
/** @type {Record<'copy' | 'bright' | 'down' | 'up' | 'shaft' | 'grade', THREE.ShaderMaterial>} */
let passes;

/** Written by whoever stages a moment: extra exposure, in stops. Falls back to 0 on its own. */
export const moment = { stops: 0 };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Ground loading in: the light catches its breath, then swells as the front leaves. */
on('lamp:lit', () => {
  if (calm.matches) return;
  moment.stops = -1.1;
  setTimeout(() => { moment.stops = 0.85; }, 380);
});

const size = new THREE.Vector2();
const sun = new THREE.Vector3();
const eye = new THREE.Vector3();

export { isPostFxActive };

export function initPostFx() {
  // Count a whole frame, not just the last full-screen pass.
  state.renderer.info.autoReset = false;
  if (state.quality === 'low') return;
  quad = new FullScreenQuad();
  passes = createPasses();
  allocate();
  on('resized', allocate);
}

function allocate() {
  state.renderer.getDrawingBufferSize(size);
  target?.depthTexture?.dispose();
  for (const t of [target, half, shafts, ...chain]) t?.dispose();
  const make = (/** @type {number} */ by, /** @type {THREE.RenderTargetOptions} */ more = {}) => new THREE.WebGLRenderTarget(
    Math.max(2, Math.round(size.x / by)), Math.max(2, Math.round(size.y / by)),
    { type: THREE.HalfFloatType, depthBuffer: false, ...more },
  );
  target = make(1, { depthBuffer: true, samples: state.quality === 'high' ? 4 : 2, depthTexture: new THREE.DepthTexture(size.x, size.y) });
  half = make(2);
  shafts = make(4);
  chain = Array.from({ length: LEVELS }, (_, i) => make(4 << i));
  reflection.uMirror.value = half.texture;
  reflection.uMirrorOn.value = 0;
}

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

function createPasses() {
  const pass = (/** @type {string} */ name, /** @type {Record<string, THREE.IUniform>} */ uniforms, /** @type {string} */ fragmentShader, more = {}) =>
    new THREE.ShaderMaterial({ name, uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...more });
  const from = () => ({ tFrom: { value: null }, uTexel: { value: new THREE.Vector2() } });
  return {
    copy: pass('Half', { ...from(), tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 6000 } }, /* glsl */ `
      uniform sampler2D tFrom, tDepth;
      uniform vec2 uTexel;
      uniform float uNear, uFar;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tFrom, vUv);
        // One NaN or runaway highlight must not spread across the screen.
        vec3 light = c.r + c.g + c.b < 3000.0 ? min(c.rgb, vec3(24.0)) : vec3(0.0);
        float z = texture2D(tDepth, vUv).r;
        float away = uNear * uFar / (uFar - z * (uFar - uNear));
        gl_FragColor = vec4(light, z > 0.99998 ? ${SKY.toFixed(1)} + 1000.0 * clamp(c.a, 0.0, 1.0) : min(away, 8000.0));
      }`),
    bright: pass('Bright', from(), /* glsl */ `
      uniform sampler2D tFrom;
      uniform vec2 uTexel;
      varying vec2 vUv;
      vec3 glow(vec2 uv) {
        vec4 c = texture2D(tFrom, uv);
        float peak = max(c.r, max(c.g, c.b));
        // The brightest channel, not luminance, so deep neon glows as readily as white.
        float k = smoothstep(${THRESHOLD.toFixed(2)}, ${(THRESHOLD * 2.2).toFixed(2)}, peak);
        return c.rgb * k / (1.0 + peak * 0.08) * (c.a >= ${SKY.toFixed(1)} ? (c.a - ${SKY.toFixed(1)}) / 1000.0 : 1.0);
      }
      void main() {
        vec2 o = uTexel * 0.5;
        gl_FragColor = vec4((glow(vUv + o) + glow(vUv - o) + glow(vUv + vec2(o.x, -o.y)) + glow(vUv - vec2(o.x, -o.y))) * 0.25, 1.0);
      }`),
    down: pass('Down', from(), /* glsl */ `
      uniform sampler2D tFrom;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tFrom, vUv).rgb * 4.0;
        for (int i = 0; i < 4; i++) c += texture2D(tFrom, vUv + uTexel * vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`),
    up: pass('Up', from(), /* glsl */ `
      uniform sampler2D tFrom;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec3 c = vec3(0.0);
        for (int i = 0; i < 4; i++) c += texture2D(tFrom, vUv + uTexel * vec2(i < 2 ? -0.5 : 0.5, i == 0 || i == 2 ? -0.5 : 0.5)).rgb * 2.0;
        for (int i = 0; i < 4; i++) c += texture2D(tFrom, vUv + uTexel * (i < 2 ? vec2(i == 0 ? -1.2 : 1.2, 0.0) : vec2(0.0, i == 2 ? -1.2 : 1.2))).rgb;
        gl_FragColor = vec4(c / 12.0, 1.0);
      }`, { blending: THREE.AdditiveBlending, transparent: true }),
    shaft: pass('Shafts', { ...from(), uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } }, /* glsl */ `
      uniform sampler2D tFrom;
      uniform vec2 uSun;
      uniform float uAspect;
      varying vec2 vUv;
      void main() {
        vec2 toSun = uSun - vUv;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float open = 0.0, total = 0.0;
        for (int i = 0; i < 14; i++) {
          float t = (float(i) + jitter) / 14.0;
          vec2 uv = vUv + toSun * t * 0.94;
          float off = length((uSun - uv) * vec2(uAspect, 1.0));
          float w = exp(-off * 2.6);
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) open += (textureLod(tFrom, uv, 0.0).a >= ${SKY.toFixed(1)} ? 1.0 : 0.0) * w;
          total += w;
        }
        float reach = exp(-length(toSun * vec2(uAspect, 1.0)) * 1.9);
        gl_FragColor = vec4(vec3(open / max(total, 0.001) * reach), 1.0);
      }`),
    grade: pass('Grade', {
      ...from(), tBloom: { value: null }, tShafts: { value: null },
      uExposure: { value: 1 }, uShaft: { value: new THREE.Color() },
      uShadows: { value: palette.shadows }, uLights: { value: palette.lights },
      uFade: { value: new THREE.Vector3() }, uSeed: { value: 0 },
    }, /* glsl */ `
      uniform sampler2D tFrom, tBloom, tShafts;
      uniform vec2 uTexel;
      uniform vec3 uShaft, uShadows, uLights;
      uniform vec3 uFade;      // saturation, contrast, vignette
      uniform float uExposure, uSeed;
      varying vec2 vUv;
      void main() {
        vec2 c0 = vUv - 0.5;
        float r2 = dot(c0, c0);
        vec3 c = texture2D(tFrom, vUv).rgb;
        c += texture2D(tBloom, vUv).rgb * ${BLOOM.toFixed(3)};
        float s = texture2D(tShafts, vUv + uTexel * 3.0).r + texture2D(tShafts, vUv - uTexel * 3.0).r
          + texture2D(tShafts, vUv + uTexel * vec2(3.0, -3.0)).r + texture2D(tShafts, vUv - uTexel * vec2(3.0, -3.0)).r;
        c += uShaft * s * 0.25;
        gl_FragColor = vec4(c * uExposure, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 p = clamp(gl_FragColor.rgb, 0.0, 1.0);
        float l = dot(p, vec3(0.299, 0.587, 0.114));
        p = mix(vec3(l), p, uFade.x);
        p = mix(p, p * p * (3.0 - 2.0 * p), uFade.y);
        // Shadows lean one way and lights the other, as film stock does.
        p += uShadows * (1.0 - l) * (1.0 - l) + uLights * l * l;
        p *= 1.0 - uFade.z * smoothstep(0.08, 0.62, r2 * 1.15);
        float grain = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor.rgb = p + (grain - 0.5) * (0.022 * (1.0 - l) + 0.004);
      }`, { toneMapped: true }),
  };
}

/** @param {THREE.ShaderMaterial} pass @param {THREE.Texture} from @param {THREE.WebGLRenderTarget | null} to */
function draw(pass, from, to) {
  const { renderer } = state;
  pass.uniforms.tFrom.value = from;
  const image = /** @type {{ width: number, height: number }} */ (from.image);
  pass.uniforms.uTexel.value.set(1 / image.width, 1 / image.height);
  renderer.setRenderTarget(to);
  quad.material = pass;
  quad.render(renderer);
}

/** Render the frame. @param {number} delta */
export function renderFrame(delta) {
  const { renderer, scene, camera } = state;
  renderer.info.reset();
  moment.stops *= Math.exp(-delta * 1.4);
  if (!target || !isPostFxActive()) {
    renderer.render(scene, camera);
    return;
  }
  const { autoClear } = renderer;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.autoClear = false;

  const { copy, bright, down, up, shaft, grade } = passes;
  copy.uniforms.tDepth.value = target.depthTexture;
  copy.uniforms.uNear.value = camera.near;
  copy.uniforms.uFar.value = camera.far;
  draw(copy, target.texture, half);
  reflection.uMirrorView.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  reflection.uMirrorOn.value = 1;

  draw(bright, half.texture, chain[0]);
  for (let i = 1; i < LEVELS; i++) draw(down, chain[i - 1].texture, chain[i]);
  for (let i = LEVELS - 1; i > 0; i--) draw(up, chain[i].texture, chain[i - 1]);

  sun.copy(keyDir).multiplyScalar(1000).add(eye.setFromMatrixPosition(camera.matrixWorld)).project(camera);
  const off = Math.max(Math.abs(sun.x), Math.abs(sun.y));
  const power = sun.z < 1 ? palette.shafts * (1 - env.unloaded) * THREE.MathUtils.smoothstep(1.8 - off, 0, 0.8) : 0;
  if (power > 0.002) {
    shaft.uniforms.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5);
    shaft.uniforms.uAspect.value = camera.aspect;
    draw(shaft, half.texture, shafts);
  }

  const g = grade.uniforms;
  g.tBloom.value = chain[0].texture;
  g.tShafts.value = shafts.texture;
  g.uShaft.value.copy(palette.glow).multiplyScalar(power);
  g.uExposure.value = palette.exposure * 2 ** moment.stops;
  g.uFade.value.set(palette.saturation, palette.contrast, palette.vignette);
  g.uSeed.value = (g.uSeed.value + 17.13) % 97;
  draw(grade, target.texture, null);
  renderer.autoClear = autoClear;
}
