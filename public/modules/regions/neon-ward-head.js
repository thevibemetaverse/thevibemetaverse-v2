// @ts-check
/** The face over Upper Row: a hundred feet of light in the dark wall above the club, looking at nobody in particular. */
import * as THREE from 'three';
import { state } from '../state.js';
import { gltfLoader } from '../loader.js';
import { WARD } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

const TALL = 118;
const AT = new THREE.Vector3(WARD.x - 100, 146, WARD.z - 171);
/** @type {THREE.Mesh | null} */
let head = null;
const gaze = { yaw: 0, pitch: 0 };
const own = { uWake: { value: 0 } };

export async function createHead(/** @type {THREE.Group} */ root) {
  const gltf = await gltfLoader.loadAsync('assets/models/sol-head.glb');
  /** @type {THREE.Mesh | null} */
  let found = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (/** @type {any} */ (o).isMesh) found ??= /** @type {THREE.Mesh} */ (o); });
  if (!found) return;
  const mesh = /** @type {THREE.Mesh} */ (found);
  const g = mesh.geometry.clone();
  // The file is packed into small integers; unpack before moving anything.
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal') { g.deleteAttribute(name); continue; }
    const a = g.getAttribute(name);
    const f = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
    g.setAttribute(name, new THREE.BufferAttribute(f, 3));
  }
  g.applyMatrix4(mesh.matrixWorld);
  g.computeBoundingBox();
  const box = /** @type {THREE.Box3} */ (g.boundingBox);
  const mid = box.getCenter(new THREE.Vector3());
  const k = TALL / (box.max.y - box.min.y);
  g.translate(-mid.x, -mid.y, -mid.z).scale(k, k, k);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.computeBoundingSphere();
  head = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'WardHead', uniforms: { ...uniforms, ...own },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vN;
      varying float vY;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vP = w.xyz; vY = position.y; vN = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      uniform float uWake;
      varying vec3 vP;
      varying vec3 vN;
      varying float vY;
      void main() {
        if (vP.z < ${(WARD.z - 171.6).toFixed(1)}) discard;
        vec3 n = normalize(vN);
        vec3 sight = normalize(cameraPosition - vP);
        float key = max(dot(n, normalize(vec3(-0.62, 0.35, 0.7))), 0.0);
        float edge = pow(1.0 - clamp(dot(n, sight), 0.0, 1.0), 2.5);
        float w = fwidth(vP.y);
        // Lines of light, until they are too fine to see.
        float scan = mix(0.35 + 0.65 * smoothstep(0.25, 0.45, abs(fract(vP.y * 0.8) - 0.5)), 0.75, smoothstep(0.25, 0.6, w));
        float roll = 1.0 + 0.35 * smoothstep(0.06, 0.0, abs(fract(vP.y / 140.0 + uTime * 0.05) - 0.5));
        vec3 warm = vec3(1.0, 0.42, 0.16), cold = vec3(0.12, 0.6, 0.62);
        vec3 c = (warm * pow(key, 1.3) * 1.25 + cold * (edge * 0.7 + max(n.x, 0.0) * 0.22)) * scan * roll;
        c *= 0.62 + uWake * 0.45;
        gl_FragColor = vec4(mix(c + 0.003, wardAir(vP), wardAirAt(vP) * 0.6), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  head.position.copy(AT);
  head.position.z -= 8;
  head.name = 'ward-head';
  root.add(head);
}

/** It turns, slowly, like weather. Arms out, and it turns to you. */
export function updateHead(/** @type {number} */ delta) {
  if (!head) return;
  let yaw = Math.sin(uniforms.uTime.value * 0.045) * 0.42;
  let pitch = 0.1;
  let wake = 0;
  const look = (/** @type {THREE.Vector3} */ p) => {
    const dx = p.x - AT.x;
    const dz = p.z - AT.z;
    if (dz < 8 || Math.hypot(dx, dz) > 420) return;
    yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(dx, dz)));
    pitch = Math.min(0.75, Math.atan2(AT.y - p.y, Math.hypot(dx, dz)));
    wake = 1;
  };
  for (const r of state.remotePlayers.values()) if (r.avatar?.emote?.id === 'broadcast') look(r.group.position);
  if (state.player && state.avatar?.emote?.id === 'broadcast') look(state.player.position);
  const k = 1 - Math.exp(-delta * 0.9);
  gaze.yaw += (yaw - gaze.yaw) * k;
  gaze.pitch += (pitch - gaze.pitch) * k;
  own.uWake.value += (wake - own.uWake.value) * k;
  head.rotation.set(gaze.pitch, gaze.yaw, 0, 'YXZ');
}
