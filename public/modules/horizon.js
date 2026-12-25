// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { gltfLoader } from './loader.js';
import { home } from './land.js';
import { palette } from './sky.js';
import { REGIONS } from '../shared/land.js';

/**
 * The shape on the horizon: an unfinished giant, drawn in contour lines until people load it.
 * `share` is how much of him is solid, from the chin up.
 */

const HEIGHT = 820;
const uniforms = {
  uTime: { value: 0 },
  uShare: { value: 0 },
  uHaze: { value: palette.horizon },
  uSky: { value: palette.mid },
  uVoid: { value: 1 },
  /** He keeps out of sight by day, until you're close. */
  uSeen: { value: 0 },
};

export function setHeadShare(/** @type {number} */ share) {
  uniforms.uShare.value = share;
}

export async function initHorizon() {
  const gltf = await gltfLoader.loadAsync('assets/models/sol-head.glb');
  const head = gltf.scene;
  const box = new THREE.Box3().setFromObject(head);
  const size = box.getSize(new THREE.Vector3());
  const material = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { ...uniforms, uBase: { value: 0 }, uTop: { value: HEIGHT } },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vN;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vP = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHaze, uSky;
      uniform float uTime, uShare, uTop, uVoid, uSeen;
      varying vec3 vP;
      varying vec3 vN;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vP);
        float rim = pow(1.0 - abs(dot(n, v)), 2.2);
        float up = vP.y / uTop;
        // Contours, like a survey map of a face.
        float c = vP.y / 9.0;
        float w = fwidth(c);
        float line = (1.0 - smoothstep(0.0, w * 1.4, abs(fract(c - 0.5) - 0.5))) * (1.0 - smoothstep(0.35, 0.9, w));
        float key = max(dot(n, normalize(vec3(-0.55, 0.45, 0.7))), 0.0);
        vec3 air = mix(uHaze, uSky, clamp(up * 1.2, 0.0, 1.0));
        float sweep = exp(-abs(fract(uTime * 0.021) * 1.4 - 0.2 - up) * 60.0);
        vec3 wire = air * 0.82 + vec3(0.10, 0.34, 0.44) * (line * (0.18 + key * 0.75) + rim * 0.25 + sweep * 0.5) * mix(0.35, 1.0, uVoid);
        vec3 stone = mix(vec3(0.34) * (0.18 + key * 0.95) + air * 0.18, air, 0.42);
        vec3 color = mix(wire, stone, step(up, uShare));
        color = mix(uHaze, color, smoothstep(0.0, 0.22, up)); // stands in the haze, not on it
        gl_FragColor = vec4(color, uSeen);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  head.traverse((o) => {
    const mesh = /** @type {THREE.Mesh} */ (o);
    if (!mesh.isMesh) return;
    if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
    mesh.material = material;
  });
  const centre = box.getCenter(new THREE.Vector3());
  const root = new THREE.Group();
  head.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
  root.add(head);
  root.scale.setScalar(HEIGHT / size.y);
  root.position.set(REGIONS.COLD_STORAGE.x, -40, REGIONS.COLD_STORAGE.z);
  root.name = 'horizon-head';
  state.scene?.add(root);
}

export function updateHorizon() {
  uniforms.uTime.value = env.shaderTime;
  const p = state.player?.position;
  const near = p ? 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x - REGIONS.COLD_STORAGE.x, p.z - REGIONS.COLD_STORAGE.z), 1100, 1700) : 0;
  uniforms.uSeen.value = home.lit && !env.staged ? Math.max(near, env.night, env.golden * 0.4) : 0;
  uniforms.uVoid.value = Math.max(env.unloaded, env.night);
}
