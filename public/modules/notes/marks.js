// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { groundHeightAt } from '../physics.js';
import { NOTE_SEEN } from '../../shared/notes.js';

/**
 * The marks themselves: a few lines of light written on the ground, and a low glow over them that carries further than
 * writing does. All of them are one draw call.
 *
 * @typedef {{ id: number, x: number, y: number | null, z: number, ry: number, pid: string, ground: number, read: boolean }} Mark
 */

const MAX = 80;
const SIZE = 6.4;
const LIFT = 0.12;
/** How far the ground is felt for on each side, to lie flat on a slope. */
const FEEL = 1.6;

/** Light on dark, but still a mark on bright grass: rgb adds, alpha takes away what's behind. */
export const INK = /** @type {const} */ ({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
});
/** Depth as if it were this much nearer, so grass doesn't grow over it. */
export const NEARER = /* glsl */ `
  vec4 nearer(vec4 view, float by) {
    vec4 clip = projectionMatrix * view;
    vec4 close = projectionMatrix * vec4(view.xyz * (1.0 - min(0.5, by / max(length(view.xyz), 0.001))), 1.0);
    clip.z = close.z / close.w * clip.w;
    return clip;
  }`;

const uniforms = { uTime: { value: 0 }, uNight: { value: 0 }, uFog: { value: 0 } };
/** @type {THREE.InstancedMesh} */
let mesh;
/** x: seed, y: 1 unread, 0 read. @type {THREE.InstancedBufferAttribute} */
let info;

function geometry() {
  const geo = new THREE.BufferGeometry();
  const quad = [-1, -1, 1, -1, 1, 1, -1, 1];
  // Two squares: one lies on the ground, one stands and faces you.
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 1].flatMap((up) => [0, 1, 2, 3].flatMap((i) => [quad[i * 2], quad[i * 2 + 1], up])), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return geo;
}

export function initMarks() {
  const geo = geometry();
  info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  geo.setAttribute('aInfo', info);
  mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
    ...INK, uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 aInfo;
      uniform float uFog;
      varying vec2 vAt; varying float vUp; varying vec2 vInfo; varying float vFade;
      ${NEARER}
      void main() {
        vAt = position.xy; vUp = position.z; vInfo = aInfo;
        vec4 centre = viewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float far = length(centre.xyz);
        vFade = exp(-pow(uFog * far, 2.0)) * (1.0 - smoothstep(${(NOTE_SEEN * 0.8).toFixed(1)}, ${NOTE_SEEN.toFixed(1)}, far));
        if (position.z < 0.5) {
          gl_Position = nearer(viewMatrix * instanceMatrix * vec4(position.x * ${(SIZE / 2).toFixed(2)}, ${LIFT}, -position.y * ${(SIZE / 2).toFixed(2)}, 1.0), 2.2);
        } else {
          // Grows a little with distance, or it would be gone long before you could wonder what it is.
          float size = 1.0 + far / 130.0;
          vFade *= smoothstep(8.0, 26.0, far); // not in your face
          vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          vec3 view = centre.xyz + vec3(position.x * 3.2 * size, 0.0, 0.0) + up * (position.y * 0.5 + 0.42) * 6.0 * size;
          gl_Position = nearer(vec4(view, 1.0), 2.2);
        }
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec2 vAt; varying float vUp; varying vec2 vInfo; varying float vFade;
      // One line of handwriting: a loop that wanders, lifted now and then between words.
      float line(vec2 p, float row, float seed, float from, float to) {
        float x = p.x * 15.0 + seed * 7.0 + row * 3.7;
        float y = sin(x) * 0.055 + sin(x * 2.3 + seed) * 0.035 + sin(x * 0.43) * 0.02;
        float w = fwidth(p.y) + 0.004;
        float ink = 1.0 - smoothstep(0.018, 0.026 + w, abs(p.y - row - y) / (1.0 + 1.6 * abs(cos(x))));
        float gap = smoothstep(-0.86, -0.72, sin(p.x * 6.3 + seed * 5.0 + row * 11.0));
        return ink * gap * smoothstep(from, from + 0.04, p.x) * (1.0 - smoothstep(to - 0.04, to, p.x));
      }
      void main() {
        float breath = 0.88 + 0.12 * sin(uTime * 0.9 + vInfo.x * 6.28);
        vec3 warm = mix(vec3(0.62, 0.66, 0.72), vec3(1.0, 0.66, 0.32), vInfo.y);
        float bright = mix(0.5, 1.0, vInfo.y) * breath;
        vec3 light; float cover = 0.0;
        if (vUp < 0.5) {
          float s = vInfo.x;
          float ink = line(vAt, 0.36, s, -0.78, 0.74) + line(vAt, 0.02, s + 1.3, -0.78, 0.8) + line(vAt, -0.32, s + 2.6, -0.78, 0.1 + 0.5 * fract(s * 3.1));
          float pool = pow(max(0.0, 1.0 - length(vAt)), 2.0);
          light = warm * (ink * mix(1.5, 1.9, uNight) + pool * mix(0.28, 0.34, uNight)) * bright;
          cover = clamp(ink * 0.85 + pool * 0.45 * (1.0 - uNight), 0.0, 0.9) * mix(0.7, 1.0, vInfo.y);
        } else {
          float d = length(vec2(vAt.x, (vAt.y + 0.55) * (vAt.y > -0.55 ? 0.66 : 2.2)));
          float glow = pow(max(0.0, 1.0 - d), 2.4);
          light = warm * glow * 0.5 * bright;
        }
        gl_FragColor = vec4(light * vFade, cover * vFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), MAX);
  mesh.name = 'notes';
  mesh.count = 0;
  mesh.frustumCulled = false; // all round the player, and already chosen by distance
  mesh.renderOrder = 3;
  state.scene?.add(mesh);
}

const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _up = new THREE.Vector3();
const _z = new THREE.Vector3();
const _turn = new THREE.Vector3();

/** What it lies on. The floor it was left on may be gone, and then it lies on whatever is under that. */
export function feelGround(/** @type {Mark} */ mark) {
  mark.ground = groundHeightAt(mark.x, mark.z, mark.y ?? 60);
}

/** @param {Mark} mark @param {number} i */
function place(mark, i) {
  const { x, z, ground } = mark;
  const at = (/** @type {number} */ dx, /** @type {number} */ dz) => {
    const h = groundHeightAt(x + dx, z + dz, ground);
    return Math.abs(h - ground) < FEEL ? h : ground; // over an edge isn't a slope
  };
  _up.set(at(-FEEL, 0) - at(FEEL, 0), FEEL * 2, at(0, -FEEL) - at(0, FEEL)).normalize();
  // Written the way they stood: you read it from where they did.
  _turn.set(Math.sin(mark.ry), 0, Math.cos(mark.ry));
  _x.crossVectors(_turn, _up).normalize();
  _z.crossVectors(_x, _up).normalize();
  mesh.setMatrixAt(i, _m.makeBasis(_x, _up, _z).setPosition(x, ground, z));
  info.setXY(i, (mark.id * 0.618) % 1, mark.read ? 0 : 1);
}

/** @param {Mark[]} marks */
export function drawMarks(marks) {
  mesh.count = Math.min(MAX, marks.length);
  marks.slice(0, MAX).forEach(place);
  mesh.instanceMatrix.needsUpdate = true;
  info.needsUpdate = true;
}

export function updateMarks() {
  mesh.visible = !env.staged && mesh.count > 0; // not in the opening picture
  uniforms.uTime.value = env.shaderTime;
  uniforms.uNight.value = env.night;
  uniforms.uFog.value = /** @type {THREE.FogExp2} */ (state.scene?.fog)?.density ?? 0;
}
