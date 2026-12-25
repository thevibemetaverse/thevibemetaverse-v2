// @ts-check
/** Marks on the water: rings that spread, and lights that move underneath. One draw call for all of it. */
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { palette } from '../sky.js';
import { WATER_Y } from '../../shared/lake.js';

const COUNT = 72;
/** The last few are moved by hand every frame: whatever is swimming. */
export const LIVE = 10;
const RINGS = COUNT - LIVE;

/** @type {THREE.InstancedBufferAttribute} */ let where;
/** @type {THREE.InstancedBufferAttribute} */ let how;
/** @type {THREE.Mesh} */ let mesh;
const uniforms = { uNow: { value: 0 }, uBright: { value: new THREE.Color() }, uNight: { value: 0 } };
let head = 0;
let clock = 0;

export function createSurface() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  where = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage);
  how = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < COUNT; i++) where.setZ(i, -1e3);
  g.setAttribute('aWhere', where); // x, z, born, life
  g.setAttribute('aHow', how); // radius, strength, kind (0 ring, 1 light, 2 shadow, 3 lamp on the water), heading
  g.instanceCount = COUNT;
  mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'LakeMarks', uniforms, transparent: true, depthWrite: false, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aWhere, aHow;
      uniform float uNow;
      varying vec2 vP;
      varying float vAge;
      flat varying vec4 vHow;
      void main() {
        vAge = (uNow - aWhere.z) / max(aWhere.w, 0.01);
        vHow = aHow;
        vP = position.xz;
        float c = cos(aHow.w), s = sin(aHow.w);
        vec2 p = position.xz * aHow.x;
        if (aHow.z > 0.5 && aHow.z < 2.5) p.x *= 0.42;
        p = vec2(p.x * c + p.y * s, p.y * c - p.x * s);
        vec4 at = vec4(aWhere.x + p.x, ${(WATER_Y + 0.07).toFixed(2)}, aWhere.y + p.y, 1.0);
        gl_Position = vAge < 0.0 || vAge > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNow, uNight;
      uniform vec3 uBright;
      varying vec2 vP;
      varying float vAge;
      flat varying vec4 vHow;
      void main() {
        float d = length(vP);
        if (d > 1.0) discard;
        vec4 c = vec4(0.0);
        if (vHow.z < 0.5) {
          // A few crests travelling out: the near side catches the sky, the far side loses it.
          float front = pow(vAge, 0.7);
          float packet = exp(-pow((d - front * 0.86) / 0.13, 2.0)) * (1.0 - vAge) * (1.0 - vAge);
          float a = atan(vP.y, vP.x);
          float broken = 0.62 + 0.38 * sin(a * 3.0 + vHow.w * 9.0 + d * 4.0) * sin(a * 5.0 - vHow.w * 5.0);
          float wave = sin((d - front * 0.86) * 34.0);
          float lit = wave * packet * vHow.y * broken * smoothstep(0.0, 0.12, vAge);
          c = lit > 0.0 ? vec4(uBright * lit * 0.5, lit * 0.2) : vec4(0.0, 0.0, 0.0, -lit * 0.36);
        } else if (vHow.z < 1.5) {
          // Something unfinished, a little way down.
          float weave = 0.5 + 0.5 * sin(vP.y * 17.0 - uNow * 5.0) * sin(vP.x * 11.0);
          float body = exp(-d * d * 5.0) * (0.5 + 0.5 * weave) + exp(-d * d * 18.0) * 0.6;
          c = vec4(vec3(0.16, 0.42, 0.52) * body * vHow.y * (1.0 - smoothstep(0.7, 1.0, d)), 0.0);
        } else if (vHow.z < 2.5) {
          c = vec4(0.0, 0.0, 0.0, exp(-d * d * 4.5) * vHow.y * 0.55 * (1.0 - smoothstep(0.7, 1.0, d)));
        } else {
          c = vec4(vec3(1.0, 0.42, 0.15) * exp(-d * d * 9.0) * vHow.y * uNight, 0.0);
        }
        gl_FragColor = c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.name = 'lake-marks';
  mesh.frustumCulled = false; // instances are placed in the shader, all of them on one lake
  mesh.renderOrder = 1;
  state.scene?.add(mesh);
}

/** Rings from a point. @param {{ x: number, z: number }} at */
export function ripple(at, radius = 4, strength = 0.6, life = 1.8) {
  if (!where) return;
  where.setXYZW(head, at.x, at.z, clock, life);
  how.setXYZW(head, radius, strength, 0, Math.random() * 6);
  head = (head + 1) % RINGS;
  where.needsUpdate = how.needsUpdate = true;
}

/** Something under the surface, this frame. @param {number} slot @param {'light' | 'shadow' | 'lamp' | ''} kind */
export function under(slot, kind, x = 0, z = 0, radius = 3, strength = 0, heading = 0) {
  const i = RINGS + slot;
  if (!kind) {
    if (where.getZ(i) !== -1e3) { where.setZ(i, -1e3); where.needsUpdate = true; }
    return;
  }
  where.setXYZW(i, x, z, clock - 0.5, 1);
  how.setXYZW(i, radius, strength, kind === 'light' ? 1 : kind === 'shadow' ? 2 : 3, heading);
  where.needsUpdate = how.needsUpdate = true;
}

export function updateSurface(/** @type {number} */ delta) {
  clock += delta;
  uniforms.uNow.value = clock;
  uniforms.uNight.value = env.night;
  uniforms.uBright.value.copy(palette.horizon).multiplyScalar(1 + env.night * 1.2).addScalar(0.03);
}
