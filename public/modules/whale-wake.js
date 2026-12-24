// @ts-check
import * as THREE from 'three';
import { TRAIL_POINTS, flapY, swimY } from './whale-model.js';
import { createWhalePose, whalePose } from '../shared/whale-path.js';
import { seededRandom } from './utils.js';
import { env } from './env.js';

/**
 * Everything soft the whale leaves behind: ribbons of light off its fins, mist
 * along its flanks, petals from the tree and motes rising in the updraft. The
 * path is a pure function of time, so ribbons are recomputed, never recorded.
 */

const RIBBON_STEPS = 36;
const RIBBON_STEP_S = 0.3;
const RIBBONS = TRAIL_POINTS.length;

const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uFade: { value: 0 },
};

/**
 * Pale smoke by day, pure added light by night: premultiplied colour whose
 * coverage shrinks as it gets dark.
 */
const SMOKE_TO_LIGHT = 'gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - uNight));';
const smokeToLight = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
};

/** @type {THREE.BufferAttribute} */
let ribbonPosition;
/** @type {THREE.BufferAttribute} */
let ribbonTangent;
const pose = createWhalePose();

export function createRibbons() {
  const count = RIBBONS * RIBBON_STEPS * 2;
  const geo = new THREE.BufferGeometry();
  ribbonPosition = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  ribbonTangent = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const along = new Float32Array(count * 2); // age 0…1, side ±1
  const index = [];
  for (let r = 0; r < RIBBONS; r++) {
    for (let i = 0; i < RIBBON_STEPS; i++) {
      const v = (r * RIBBON_STEPS + i) * 2;
      along.set([i / (RIBBON_STEPS - 1), -1, i / (RIBBON_STEPS - 1), 1], v * 2);
      if (i < RIBBON_STEPS - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  geo.setAttribute('position', ribbonPosition);
  geo.setAttribute('aTangent', ribbonTangent);
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 2));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aTangent;
      attribute vec2 aAlong;
      varying vec2 vAlong;
      void main() {
        vAlong = aAlong;
        vec3 across = normalize(cross(aTangent, cameraPosition - position));
        float width = 0.35 + 2.6 * smoothstep(0.0, 0.5, aAlong.x);
        gl_Position = projectionMatrix * viewMatrix * vec4(position + across * aAlong.y * width, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight, uFade;
      varying vec2 vAlong;
      void main() {
        float body = 1.0 - vAlong.y * vAlong.y;
        float a = body * body * pow(1.0 - vAlong.x, 1.6) * mix(0.32, 0.6, uNight) * (1.0 - uFade);
        vec3 color = mix(vec3(1.0, 1.05, 1.15), mix(vec3(0.25, 1.1, 1.6), vec3(0.5, 0.25, 1.5), vAlong.x), 0.25 + 0.75 * uNight);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${SMOKE_TO_LIGHT}
      }
    `,
    ...smokeToLight,
    side: THREE.DoubleSide,
  }));
  // Rebuilt in world space every frame; its bounds are never worth computing.
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

/**
 * @param {number} s - seconds into the visit
 * @param {number} index - visit index
 * @param {(s: number) => number} phaseAt - swim phase at a moment of the visit
 */
function updateRibbons(s, index, phaseAt) {
  const p = /** @type {Float32Array} */ (ribbonPosition.array);
  for (let i = 0; i < RIBBON_STEPS; i++) {
    const then = Math.max(0, s - i * RIBBON_STEP_S);
    const phase = phaseAt(then);
    const w = whalePose(then, index, pose);
    for (let r = 0; r < RIBBONS; r++) {
      const { p: tip, flap } = TRAIL_POINTS[r];
      const y = tip.y + swimY(tip.z, phase) + flapY(flap, phase);
      const o = (r * RIBBON_STEPS + i) * 6;
      p[o] = p[o + 3] = w.x + w.sx * tip.x + w.ux * y + w.fx * tip.z;
      p[o + 1] = p[o + 4] = w.y + w.sy * tip.x + w.uy * y + w.fy * tip.z;
      p[o + 2] = p[o + 5] = w.z + w.sz * tip.x + w.uz * y + w.fz * tip.z;
    }
  }
  const t = /** @type {Float32Array} */ (ribbonTangent.array);
  for (let r = 0; r < RIBBONS; r++) {
    for (let i = 0; i < RIBBON_STEPS; i++) {
      const a = (r * RIBBON_STEPS + Math.max(0, i - 1)) * 6;
      const b = (r * RIBBON_STEPS + Math.min(RIBBON_STEPS - 1, i + 1)) * 6;
      const o = (r * RIBBON_STEPS + i) * 6;
      for (let k = 0; k < 3; k++) t[o + k] = t[o + 3 + k] = p[a + k] - p[b + k];
    }
  }
  ribbonPosition.needsUpdate = true;
  ribbonTangent.needsUpdate = true;
}

/** Wisps of cloud torn off the body; quads that live in whale space and drift aft. */
export function createMist(count) {
  const rand = seededRandom(9);
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const start = new Float32Array(count * 4); // xyz + birth offset
  const shape = new Float32Array(count * 2); // size, spin
  for (let i = 0; i < count; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    start.set([side * (6 + rand() * 11), -13 + rand() * 9, 34 - rand() * 80, rand()], i * 4);
    shape.set([13 + rand() * 17, rand() * 6.28], i * 2);
  }
  geo.setAttribute('aStart', new THREE.InstancedBufferAttribute(start, 4));
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 2));
  geo.instanceCount = count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -30), 130);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aStart;
      attribute vec2 aShape;
      uniform float uTime;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        float life = fract(uTime / 10.0 + aStart.w);
        vec3 p = aStart.xyz + vec3(sign(aStart.x) * 6.0, -3.0, -72.0) * life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float spin = aShape.y + life * 0.8;
        vec2 q = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy;
        mv.xy += q * vec2(1.5, 1.0) * aShape.x * (0.5 + life);
        vUv = position.xy * 2.0;
        // Fade out up close so nobody flies into a flat card.
        vAlpha = smoothstep(0.0, 0.18, life) * pow(1.0 - life, 1.3) * smoothstep(10.0, 40.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight, uFade;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        float d = max(0.0, 1.0 - length(vUv));
        vec3 color = mix(vec3(0.95, 0.98, 1.05), vec3(0.2, 0.28, 0.85), uNight);
        float a = d * d * vAlpha * 0.26 * (1.0 - uFade);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${SMOKE_TO_LIGHT}
      }
    `,
    ...smokeToLight,
  }));
  mesh.renderOrder = 2;
  return mesh;
}

/**
 * Petals off the tree and motes in the updraft: points in whale space on looping straight paths.
 * @param {THREE.Vector3} treeTop
 */
export function createDrifters(treeTop, count) {
  const rand = seededRandom(31);
  const start = new Float32Array(count * 3);
  const travel = new Float32Array(count * 4); // displacement over a life, birth offset
  const color = new Float32Array(count * 3);
  const petal = new THREE.Color(1.5, 0.62, 0.95);
  const mote = new THREE.Color(0.5, 1.5, 1.7);
  for (let i = 0; i < count; i++) {
    const isPetal = i % 5 < 2;
    if (isPetal) {
      start.set([treeTop.x + (rand() - 0.5) * 15, treeTop.y - rand() * 6, treeTop.z + (rand() - 0.5) * 12], i * 3);
      travel.set([(rand() - 0.5) * 30, -4 - rand() * 14, -50 - rand() * 40, rand()], i * 4);
    } else {
      const a = rand() * Math.PI * 2;
      start.set([Math.cos(a) * (6 + rand() * 20), -74 - rand() * 8, Math.sin(a) * 50], i * 3);
      travel.set([Math.cos(a) * 9, 84, 0, rand()], i * 4);
    }
    (isPetal ? petal : mote).toArray(color, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(start, 3));
  geo.setAttribute('aTravel', new THREE.BufferAttribute(travel, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -20, -20), 130);
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uScale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 aTravel;
      attribute vec3 color;
      uniform float uTime, uScale;
      varying vec4 vColor;
      void main() {
        float life = fract(uTime / 11.0 + aTravel.w);
        vec3 p = position + aTravel.xyz * life;
        p.x += sin(uTime * 1.3 + aTravel.w * 40.0) * 1.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vColor = vec4(color, smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.7, 1.0, life)));
        gl_PointSize = clamp(0.5 * uScale / -mv.z, 1.5, 14.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight, uFade;
      varying vec4 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        gl_FragColor = vec4(vColor.rgb * (0.8 + uNight), (1.0 - d * d) * vColor.a * 0.85 * (1.0 - uFade));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  }));
  points.renderOrder = 3;
  points.onBeforeRender = (renderer, _scene, camera) => {
    const height = renderer.domElement.height;
    points.material.uniforms.uScale.value = height * /** @type {THREE.PerspectiveCamera} */ (camera).projectionMatrix.elements[5] * 0.5;
  };
  return points;
}

/** @param {number} s @param {number} index @param {(s: number) => number} phaseAt @param {number} fade */
export function updateWake(s, index, phaseAt, fade) {
  uniforms.uTime.value = env.shaderTime;
  uniforms.uNight.value = env.night;
  uniforms.uFade.value = fade;
  updateRibbons(s, index, phaseAt);
}
