// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { palette } from '../sky.js';
import { CX, CZ, HALLS, RADIUS, coldHeight, wz } from './cold-storage-plan.js';

/**
 * Regions as the horizon sees them: one flat shape each, the color of the air, with a few lights.
 * They fade out as you come close, by which time the real thing has loaded behind them.
 */

/**
 * @param {string} name @param {THREE.BufferGeometry} shape @param {{ x: number, z: number }} at
 * @param {number[]} lights x, y, z of each far light @param {THREE.Color} tint @param {[number, number]} fade distances where it is gone and where it is whole
 */
export function farShape(name, shape, at, lights, tint, fade) {
  const uniforms = {
    uHaze: { value: palette.horizon }, uSky: { value: palette.mid }, uTint: { value: tint },
    uAlpha: { value: 0 }, uNight: { value: 0 },
  };
  const mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: 'varying float vY; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uHaze, uSky, uTint;
      uniform float uAlpha;
      varying float vY;
      void main() {
        vec3 air = mix(uHaze, uSky, clamp(vY / 420.0, 0.0, 1.0));
        gl_FragColor = vec4(mix(uHaze, air * uTint, smoothstep(0.0, 90.0, vY)), uAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const points = new THREE.BufferGeometry();
  points.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3));
  const lamps = new THREE.Points(points, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float vW; void main() { vW = fract(position.x * 0.137 + position.z * 0.311); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = 1.4 + vW * 1.3; }',
    fragmentShader: 'uniform float uAlpha, uNight; varying float vW; void main() { gl_FragColor = vec4(mix(vec3(0.35, 0.7, 0.9), vec3(1.0, 0.62, 0.3), step(0.8, vW)) * (0.2 + uNight * 1.1) * uAlpha * (0.4 + vW * 0.6), 1.0); }',
  }));
  const group = new THREE.Group();
  group.name = name;
  group.add(mesh, lamps);
  mesh.onBeforeRender = () => { uniforms.uNight.value = Math.max(env.night, env.unloaded * 0.6); };
  // Its own small clock: visible only from far off, and no work for anyone else.
  const centre = new THREE.Vector3(at.x, 0, at.z);
  const watch = () => {
    const p = state.camera?.position;
    if (p) {
      uniforms.uAlpha.value = env.staged ? 0 : THREE.MathUtils.smoothstep(p.distanceTo(centre), fade[0], fade[1]);
      group.visible = uniforms.uAlpha.value > 0;
    }
  };
  state.scene?.add(group);
  return watch;
}

/** Boxes merged into one shape. @param {number[][]} boxes [x, y, z, w, h, d] standing on y */
export function boxShape(boxes) {
  /** @type {number[]} */ const position = [];
  /** @type {number[]} */ const index = [];
  for (const [x, y, z, w, h, d] of boxes) {
    const base = position.length / 3;
    for (const s of [0, 1]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) position.push(x + (a * w) / 2, y + s * h, z + (b * d) / 2);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      index.push(base + i, base + i + 4, base + j, base + j, base + i + 4, base + j + 4);
    }
    index.push(base + 4, base + 6, base + 5, base + 4, base + 7, base + 6);
  }
  return { position, index };
}

/** Any height function as a coarse sheet added to a shape. */
export function sheet(/** @type {{ position: number[], index: number[] }} */ shape, /** @type {(x: number, z: number) => number} */ height, /** @type {number} */ x0, /** @type {number} */ z0, /** @type {number} */ r, /** @type {number} */ cell) {
  const n = Math.ceil((r * 2) / cell);
  const base = shape.position.length / 3;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = x0 - r + i * cell;
    const z = z0 - r + j * cell;
    shape.position.push(x, height(x, z) - 2, z);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = base + j * (n + 1) + i;
    if (Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) * cell > r) continue;
    shape.index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(shape.position, 3));
  geo.setIndex(shape.index);
  return geo;
}

/** @type {(() => void) | null} */
let watch = null;

export function initFar() {
  const shape = boxShape(HALLS.map((h) => [CX + h.x, h.y - 20, wz(h.v), h.w, h.h + 20, h.d]));
  const geo = sheet(shape, (x, z) => coldHeight(x - CX, z - CZ, false), CX, CZ, RADIUS, 40);
  const lights = HALLS.flatMap((h) => Array.from({ length: 6 }, (_, i) => [CX + h.x + ((i * 0.37 + h.seed) % 1 - 0.5) * h.w, h.y + h.h * (0.25 + 0.6 * ((i * 0.61 + h.seed) % 1)), wz(h.v) + h.d / 2 + 2])).flat();
  watch = farShape('cold-far', geo, { x: CX, z: CZ }, lights, new THREE.Color(0.86, 0.9, 0.95), [780, 1150]);
}

export function updateFar() { watch?.(); }
