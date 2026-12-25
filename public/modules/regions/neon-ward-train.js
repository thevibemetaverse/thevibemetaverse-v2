// @ts-check
/** The last train, all night. Three lit cars over the plaza, on everyone's screen at the same moment. */
import * as THREE from 'three';
import { serverNow } from '../net.js';
import { RAIL, WARD } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

const EVERY_S = 47;
const SPEED = 118;
const REACH = 520;
const LONG = 56;
const CARS = 3;

/** Local z of the middle of the train, or null while the line is empty. */
export function trainZ() {
  const t = (serverNow() / 1000) % (EVERY_S * 2);
  const back = t > EVERY_S;
  const z = (t % EVERY_S) * SPEED - REACH;
  return z > REACH ? null : back ? -z : z;
}

export function createTrain() {
  const parts = [];
  for (let i = 0; i < CARS; i++) parts.push((i - 1) * (LONG + 2));
  const g = new THREE.InstancedBufferGeometry().copy(/** @type {any} */ (new THREE.BoxGeometry(10.5, 12, LONG)));
  g.setAttribute('aCar', new THREE.InstancedBufferAttribute(new Float32Array(parts), 1));
  g.instanceCount = CARS;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'WardTrain', uniforms,
    vertexShader: /* glsl */ `
      attribute float aCar;
      varying vec3 vP;
      varying vec3 vL;
      varying vec3 vN;
      void main() {
        vL = position; vN = normal;
        vP = (modelMatrix * vec4(position + vec3(0.0, 0.0, aCar), 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      varying vec3 vP;
      varying vec3 vL;
      varying vec3 vN;
      void main() {
        vec3 color = vec3(0.05, 0.055, 0.06) * (uAmbient + glowAt(vP + vN * 3.0) * 3.0);
        if (abs(vN.x) > 0.5) {
          float n = (vL.z + ${(LONG / 2).toFixed(1)}) / 7.0;
          float w = step(0.1, fract(n)) * step(fract(n), 0.9) * step(-0.6, vL.y) * step(vL.y, 3.8);
          float door = step(0.5, mod(floor(n), 3.0)) * step(mod(floor(n), 3.0), 1.5);
          w = max(w, door * step(0.22, fract(n)) * step(fract(n), 0.78) * step(-4.4, vL.y) * step(vL.y, 3.8));
          // Somebody asleep against the glass, here and there.
          float who = hash1(floor(n) + 3.0 + floor(vP.y));
          vec2 h = vec2((fract(n) - 0.5) * 7.0, vL.y - 0.7);
          float head = step(0.6, hash1(floor(n) + 7.0)) * step(min(length(h * vec2(1.0, 0.85)) - 0.8, max(abs(h.x) - 1.5, h.y + 1.0)), 0.0);
          color = mix(color, vec3(1.0, 0.82, 0.56) * (1.5 + 0.5 * vL.y / 4.0) * (1.0 - head * 0.94), w);
          color += vec3(0.6, 0.06, 0.03) * step(abs(vL.y + 2.6), 0.25) * (1.0 - w) * 0.4;
        } else if (abs(vN.z) > 0.5) {
          vec2 q = vec2(abs(vL.x) - 3.4, vL.y + 3.6);
          color += vec3(1.0, 0.86, 0.66) * smoothstep(0.8, 0.4, length(q)) * 6.0;
          color = mix(color, vec3(0.4, 0.3, 0.2), step(abs(vL.x), 3.8) * step(0.0, vL.y) * step(vL.y, 4.0));
        }
        gl_FragColor = vec4(mix(color, wardAir(vP), wardAirAt(vP)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.position.set(WARD.x + RAIL.x, RAIL.y + 7.2, WARD.z);
  mesh.frustumCulled = false;
  mesh.name = 'ward-train';
  return mesh;
}

export function updateTrain(/** @type {THREE.Object3D} */ mesh) {
  const z = trainZ();
  mesh.visible = z !== null;
  if (z !== null) mesh.position.z = WARD.z + z;
}
