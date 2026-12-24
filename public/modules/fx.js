// @ts-check
import * as THREE from 'three';
import { state } from './state.js';

/**
 * One pooled, GPU-simulated particle system for every burst in the game: a
 * single draw call, no per-frame CPU work per particle. `burst()` writes into a
 * ring buffer; the vertex shader does the rest.
 */
const CAPACITY = 6000;
const STRIDE = 12; // start.xyz birth | velocity.xyz life | color.rgb size

/** @type {THREE.InterleavedBuffer | null} */
let buffer = null;
/** @type {THREE.BufferAttribute | null} */
let gravityAttr = null;
/** @type {THREE.ShaderMaterial | null} */
let material = null;
let head = 0;
let dirtyFrom = -1;
let dirtyCount = 0;
let clock = 0;
const color = new THREE.Color();

export function initFx() {
  const geo = new THREE.BufferGeometry();
  const data = new Float32Array(CAPACITY * STRIDE);
  for (let i = 0; i < CAPACITY; i++) data[i * STRIDE + 3] = -1e3; // born long ago → dead
  buffer = new THREE.InterleavedBuffer(data, STRIDE).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geo.setAttribute('aBirth', new THREE.InterleavedBufferAttribute(buffer, 1, 3));
  geo.setAttribute('aVelocity', new THREE.InterleavedBufferAttribute(buffer, 3, 4));
  geo.setAttribute('aLife', new THREE.InterleavedBufferAttribute(buffer, 1, 7));
  geo.setAttribute('aColor', new THREE.InterleavedBufferAttribute(buffer, 3, 8));
  geo.setAttribute('aSize', new THREE.InterleavedBufferAttribute(buffer, 1, 11));
  gravityAttr = new THREE.BufferAttribute(new Float32Array(CAPACITY), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aGravity', gravityAttr);

  material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 600 } },
    vertexShader: /* glsl */ `
      attribute float aBirth, aLife, aSize, aGravity;
      attribute vec3 aVelocity, aColor;
      uniform float uTime, uScale;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float age = uTime - aBirth;
        float t = age / max(aLife, 0.001);
        if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        // Drag: fast start, floaty finish.
        vec3 p = position + aVelocity * (1.0 - exp(-2.2 * age)) / 2.2;
        p.y -= 0.5 * aGravity * age * age;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * (1.0 - t * 0.6) * uScale / -mv.z, 1.0, 64.0);
        vColor = aColor;
        vAlpha = 1.0 - t * t;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = 1.0 - smoothstep(0.0, 1.0, d);
        gl_FragColor = vec4(vColor * (0.7 + core * 1.6), core * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, material);
  // Particles spawn anywhere in the world; there is no useful bounding volume.
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.name = 'fx-particles';
  state.scene?.add(points);
}

/**
 * Emit particles.
 * @param {Object} o
 * @param {{ x: number, y: number, z: number }} o.position
 * @param {number} [o.count]
 * @param {THREE.ColorRepresentation | THREE.ColorRepresentation[]} [o.color] - one, or a palette to pick from
 * @param {number} [o.speed] - max initial speed, units/s
 * @param {number} [o.size] - world units
 * @param {number} [o.life] - seconds
 * @param {number} [o.gravity] - units/s² downward (negative floats up)
 * @param {number} [o.spread] - spawn jitter radius
 * @param {{ x: number, y: number, z: number }} [o.velocity] - added to every particle
 * @param {boolean} [o.shell] - all particles at full speed (firework shell look)
 */
export function burst({
  position, count = 24, color: c = 0xffffff, speed = 12, size = 0.6, life = 0.9,
  gravity = 0, spread = 0, velocity, shell = false,
}) {
  if (!buffer || !gravityAttr) return;
  if (state.quality === 'low') count = Math.ceil(count * 0.5);
  count = Math.min(count, CAPACITY);
  const a = /** @type {Float32Array} */ (buffer.array);
  const palette = Array.isArray(c) ? c : [c];
  if (dirtyFrom < 0) dirtyFrom = head;
  dirtyCount += count;
  for (let i = 0; i < count; i++) {
    const o = head * STRIDE;
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const s = speed * (shell ? 0.92 + Math.random() * 0.08 : Math.random());
    const dx = r * Math.cos(th);
    const dz = r * Math.sin(th);
    a[o] = position.x + dx * spread * Math.random();
    a[o + 1] = position.y + u * spread * Math.random();
    a[o + 2] = position.z + dz * spread * Math.random();
    a[o + 3] = clock;
    a[o + 4] = dx * s + (velocity?.x ?? 0);
    a[o + 5] = u * s + (velocity?.y ?? 0);
    a[o + 6] = dz * s + (velocity?.z ?? 0);
    a[o + 7] = life * (0.6 + Math.random() * 0.4);
    color.set(palette[(Math.random() * palette.length) | 0]);
    a[o + 8] = color.r;
    a[o + 9] = color.g;
    a[o + 10] = color.b;
    a[o + 11] = size * (0.6 + Math.random() * 0.8);
    gravityAttr.array[head] = gravity;
    head = (head + 1) % CAPACITY;
  }
}

/** @param {number} delta */
export function updateFx(delta) {
  if (!material || !buffer || !gravityAttr) return;
  // Wrapping keeps float precision; live particles at the seam simply die early.
  clock += delta;
  if (clock > 1000) {
    clock = 0;
    const a = /** @type {Float32Array} */ (buffer.array);
    for (let i = 0; i < CAPACITY; i++) a[i * STRIDE + 3] = -1e3;
    dirtyFrom = 0;
    dirtyCount = CAPACITY;
  }
  material.uniforms.uTime.value = clock;
  material.uniforms.uScale.value =
    window.innerHeight * (state.renderer?.getPixelRatio() ?? 1) * 0.9;
  if (dirtyFrom < 0) return;

  buffer.clearUpdateRanges();
  gravityAttr.clearUpdateRanges();
  const first = Math.min(dirtyCount, CAPACITY - dirtyFrom);
  const wrapped = Math.min(dirtyCount - first, dirtyFrom);
  buffer.addUpdateRange(dirtyFrom * STRIDE, first * STRIDE);
  gravityAttr.addUpdateRange(dirtyFrom, first);
  if (wrapped > 0) {
    buffer.addUpdateRange(0, wrapped * STRIDE);
    gravityAttr.addUpdateRange(0, wrapped);
  }
  buffer.needsUpdate = true;
  gravityAttr.needsUpdate = true;
  dirtyFrom = -1;
  dirtyCount = 0;
}
