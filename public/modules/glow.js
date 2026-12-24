// @ts-check
/** Camera-facing lamp glows: bright cores and soft halos that come alive at night, one draw call per set. */
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';

const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uPixels: { value: 600 },
};
/** @type {THREE.ShaderMaterial | null} */
let material = null;

/**
 * @typedef {Object} Glow
 * @property {number} x
 * @property {number} y
 * @property {number} z
 * @property {THREE.ColorRepresentation} color
 * @property {number} size - halo diameter in world units
 * @property {boolean} [soft] - halo only, no bright core (big ambient glows)
 */

/** @param {Glow[]} glows */
export function createGlows(glows) {
  const geometry = new THREE.BufferGeometry();
  const attribute = (name, size, pick) =>
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(glows.flatMap(pick), size));
  attribute('position', 3, (g) => [g.x, g.y, g.z]);
  attribute('color', 3, (g) => new THREE.Color(g.color).toArray());
  attribute('aSize', 2, (g) => [g.size, g.soft ? 1 : 0]);
  material ??= createMaterial();
  const points = new THREE.Points(geometry, material);
  points.renderOrder = 4;
  points.onBeforeRender = updateUniforms;
  return points;
}

function updateUniforms() {
  uniforms.uTime.value = env.shaderTime;
  uniforms.uNight.value = env.night;
  uniforms.uPixels.value = window.innerHeight * (state.renderer?.getPixelRatio() ?? 1) * 0.87;
}

function createMaterial() {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aSize;
      uniform float uPixels, uNight, uTime;
      varying vec3 vColor;
      varying float vSoft;
      void main() {
        vSoft = aSize.y;
        vColor = color * (0.94 + 0.06 * sin(uTime * 2.0 + position.x * 3.0));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(aSize.x * mix(0.5, 1.0, uNight) * uPixels / -mv.z, 500.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec3 vColor;
      varying float vSoft;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float halo = pow(max(1.0 - d, 0.0), 2.5);
        float core = (1.0 - smoothstep(0.06, 0.26, d)) * (1.0 - vSoft);
        float power = mix(mix(0.1, 0.32, uNight), mix(0.03, 0.22, uNight), vSoft);
        gl_FragColor = vec4(vColor * (halo * power + core * mix(0.6, 1.5, uNight)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
