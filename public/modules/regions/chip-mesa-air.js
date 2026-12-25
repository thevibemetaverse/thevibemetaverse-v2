// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { CX, CZ, RADIUS } from './chip-mesa-plan.js';

/** Low gold light at every hour, dust in the distance, and grains running along the ground. */

const { lerp, smoothstep } = THREE.MathUtils;
const GRAINS = 420;
const SPAN = 110;
const WARM_KEY = new THREE.Color(1.1, 0.93, 0.7);
const WARM_FOG = new THREE.Color(1.3, 0.92, 0.66);
const tint = new THREE.Color();
export const air = { near: 0, roof: 0 };

const uniforms = { uTime: { value: 0 }, uAt: { value: new THREE.Vector3() }, uGold: { value: new THREE.Color() }, uShow: { value: 0 } };

export function initAir(/** @type {THREE.Group} */ group) {
  const scene = /** @type {THREE.Scene} */ (state.scene);
  const before = scene.onBeforeRender;
  /** @type {THREE.Light[]} */
  const sky = /** @type {any} */ (scene.children.filter((o) => o.type === 'DirectionalLight' || o.type === 'HemisphereLight'));
  scene.onBeforeRender = function (...args) {
    before.apply(this, args);
    const { near } = air;
    if (near <= 0) return;
    const fog = /** @type {THREE.FogExp2} */ (scene.fog);
    const day = near * (1 - env.night * 0.85);
    fog.density *= lerp(1, 0.52, near);
    // Same brightness, other color: haze here is dust.
    const l = fog.color.r * 0.25 + fog.color.g * 0.6 + fog.color.b * 0.15;
    fog.color.lerp(tint.copy(WARM_FOG).multiplyScalar(l), day * 0.72);
    for (const o of sky) o.color.lerp(tint.copy(o.color).multiply(WARM_KEY), day);
    uniforms.uGold.value.copy(fog.color);
  };

  const spots = new Float32Array(GRAINS * 3);
  for (let i = 0; i < spots.length; i++) spots[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(spots, 3));
  const grains = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uAt;
      varying float vA;
      void main() {
        vec3 p = position * vec3(${SPAN}.0, 1.0, ${SPAN}.0);
        float speed = 14.0 + position.y * 26.0;
        p.x += uTime * speed;
        p.z += sin(uTime * 0.7 + position.x * 30.0) * 3.0;
        vec2 o = uAt.xz - ${SPAN / 2}.0;
        p.xz = o + mod(p.xz - o, ${SPAN}.0);
        p.y = uAt.y + 0.2 + position.y * position.y * 9.0;
        vec4 v = viewMatrix * vec4(p, 1.0);
        vA = (0.35 + 0.65 * sin(uTime * 0.31 + p.z * 0.05)) * smoothstep(${SPAN / 2}.0, 20.0, distance(p.xz, uAt.xz)) * smoothstep(3.0, 9.0, -v.z);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(90.0 / -v.z, 1.0, 2.5);
      }`,
    fragmentShader: 'uniform vec3 uGold; uniform float uShow; varying float vA; void main() { gl_FragColor = vec4(uGold * 1.5, max(0.0, vA) * 0.5 * uShow); }',
  }));
  grains.frustumCulled = false; // it follows the player
  grains.name = 'mesa-grains';
  group.add(grains);
  return grains;
}

export function updateAir(/** @type {number} */ distance) {
  const p = state.player?.position;
  if (!p) return;
  air.near = 1 - smoothstep(distance, RADIUS, RADIUS + 260);
  uniforms.uTime.value = env.shaderTime;
  uniforms.uAt.value.copy(p);
  uniforms.uShow.value = air.near * (1 - air.roof) * (1 - env.night * 0.5);
}
export { CX, CZ };
