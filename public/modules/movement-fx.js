// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { burst } from './fx.js';
import { itemById } from '../shared/catalog.js';

/**
 * Everything the ground, water and air do in reply to someone moving: expanding
 * rings, dust, splashes and light trails. Used for the local player and remotes.
 */

const RING_COUNT = 48;
const RING_LIFE = 1.15;
const TRAIL_POINTS = 26;
const TRAIL_STEP = 0.028; // seconds between trail samples
const TRAIL_FADE = 2.6; // 1/s

// -- Rings (ripples and landing puffs): one instanced draw call --

/** @type {THREE.InstancedMesh | null} */
let rings = null;
/** @type {THREE.InstancedBufferAttribute} */
let ringInfo; // birth, radius, strength
/** @type {THREE.InstancedBufferAttribute} */
let ringColor;
let ringHead = 0;
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

function createRings() {
  const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  ringInfo = new THREE.InstancedBufferAttribute(new Float32Array(RING_COUNT * 3).fill(-1e3), 3);
  ringColor = new THREE.InstancedBufferAttribute(new Float32Array(RING_COUNT * 3), 3);
  geo.setAttribute('aInfo', ringInfo);
  geo.setAttribute('aColor', ringColor);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aInfo, aColor;
      uniform float uTime;
      varying vec2 vUv2;
      varying vec4 vTint;
      varying float vAge;
      void main() {
        float t = (uTime - aInfo.x) / ${RING_LIFE.toFixed(2)};
        vAge = t;
        vUv2 = position.xz;
        vTint = vec4(aColor, aInfo.z);
        if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float r = aInfo.y * (0.25 + 0.75 * (1.0 - pow(1.0 - t, 2.4)));
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position.x * r, 0.0, position.z * r, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv2;
      varying vec4 vTint;
      varying float vAge;
      void main() {
        float d = length(vUv2);
        float w = mix(0.24, 0.07, vAge);
        float ring = smoothstep(w, 0.0, abs(d - 0.9 + w)) + 0.35 * smoothstep(w, 0.0, abs(d - 0.62 + w));
        float a = ring * (1.0 - vAge) * (1.0 - vAge) * vTint.a;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vTint.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    // Lies on the ground: pull it toward the camera so slopes don't swallow it.
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
  rings = new THREE.InstancedMesh(geo, mat, RING_COUNT);
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rings.frustumCulled = false; // instances are scattered wherever players are
  rings.renderOrder = 3;
  rings.name = 'movement-rings';
  state.scene?.add(rings);
}

let clock = 0;

/**
 * Expanding ring on a surface.
 * @param {{ x: number, y: number, z: number }} at
 * @param {{ radius?: number, strength?: number, color?: THREE.ColorRepresentation }} [o]
 */
export function ring(at, { radius = 5, strength = 0.5, color = 0xdff6ff } = {}) {
  if (!rings) return;
  const i = ringHead;
  ringHead = (ringHead + 1) % RING_COUNT;
  rings.setMatrixAt(i, _m.makeTranslation(at.x, at.y + 0.14, at.z));
  rings.instanceMatrix.needsUpdate = true;
  ringInfo.setXYZ(i, clock, radius, strength * (1 - env.night * 0.55));
  _c.set(color).toArray(ringColor.array, i * 3);
  ringInfo.needsUpdate = true;
  ringColor.needsUpdate = true;
}

const DUST = [0xcbb68c, 0xb7c98a, 0xe8dcc0];
const SPRAY = [0xdff6ff, 0x9fdcf5, 0xffffff];

/** @param {{ x: number, y: number, z: number }} at @param {number} impact - downward speed at touchdown */
export function landingPuff(at, impact) {
  const k = Math.min(1, (impact - 18) / 80);
  if (k <= 0) return;
  const dim = 1 - env.night * 0.7;
  ring(at, { radius: 4 + k * 8, strength: (0.18 + k * 0.4) * dim, color: 0xe8dcc0 });
  burst({
    position: { x: at.x, y: at.y + 0.5, z: at.z }, count: Math.round(8 + k * 26), color: DUST,
    speed: 9 + k * 16, size: (0.8 + k * 0.7) * dim, life: 0.55 + k * 0.3, spread: 1.6, gravity: -3,
  });
}

/** @param {{ x: number, y: number, z: number }} at @param {number} water @param {number} impact */
export function splash(at, water, impact) {
  const k = Math.min(1, impact / 90);
  const surface = { x: at.x, y: water, z: at.z };
  ring(surface, { radius: 6 + k * 10, strength: 0.55 + k * 0.4 });
  burst({
    position: surface, count: Math.round(14 + k * 46), color: SPRAY, speed: 9 + k * 12, size: 0.55 + k * 0.35,
    life: 0.75 + k * 0.3, spread: 1.8, gravity: 46, velocity: { x: 0, y: 13 + k * 18, z: 0 },
  });
}

export function jumpPuff(/** @type {{ x: number, y: number, z: number }} */ at) {
  ring(at, { radius: 3.4, strength: 0.2, color: 0xe8dcc0 });
  burst({ position: { x: at.x, y: at.y + 0.4, z: at.z }, count: 7, color: DUST, speed: 8, size: 0.7, life: 0.4, spread: 1 });
}

/** Mid-air kick: a bright ring under the feet. */
export function airJumpPuff(/** @type {{ x: number, y: number, z: number }} */ at) {
  ring(at, { radius: 5, strength: 0.9, color: 0xffd9b8 });
  burst({
    position: at, count: 16, color: [0xffd977, 0xff9d6c, 0xfff6ee], speed: 13, size: 0.55, life: 0.5, spread: 0.8,
    velocity: { x: 0, y: -9, z: 0 },
  });
}

// -- Light trails: glider wingtips and the board's wake, one draw call --

/** Local player's ribbons: two thin wingtips and one wide wake. */
const WINGTIP_COLOR = 0xffe2c4;
const WAKE_COLOR = 0x4b5cff;
const TRAILS = [
  { width: 0.1, color: new THREE.Color(WINGTIP_COLOR) },
  { width: 0.1, color: new THREE.Color(WINGTIP_COLOR) },
  { width: 0.8, color: new THREE.Color(WAKE_COLOR) },
];

/** Match the glider and board the player is wearing. @param {{ glider?: string, board?: string }} look */
export function tintTrails(look) {
  const wing = itemById(look.glider)?.colors?.[0] ?? WINGTIP_COLOR;
  TRAILS[0].color.set(wing);
  TRAILS[1].color.set(wing);
  TRAILS[2].color.set(itemById(look.board)?.colors?.[0] ?? WAKE_COLOR);
}

/** @type {THREE.Mesh | null} */
let trailMesh = null;
/** @type {{ points: THREE.Vector3[], strength: Float32Array }[]} */
let trails = [];
let sinceSample = 0;
const _side = new THREE.Vector3();

function createTrails() {
  trails = TRAILS.map(() => ({
    points: Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3()),
    strength: new Float32Array(TRAIL_POINTS),
  }));
  const verts = TRAILS.length * TRAIL_POINTS * 2;
  const geo = new THREE.BufferGeometry();
  for (const name of ['position', 'color']) {
    geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
  }
  const index = [];
  for (let t = 0; t < TRAILS.length; t++) {
    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = (t * TRAIL_POINTS + i) * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  geo.setIndex(index);
  trailMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, fog: false,
  }));
  trailMesh.frustumCulled = false; // rebuilt around the player every frame
  trailMesh.visible = false;
  trailMesh.renderOrder = 4;
  trailMesh.name = 'movement-trails';
  state.scene?.add(trailMesh);
}

/**
 * Advance the local player's ribbons. Heads follow the emitters; strengths fade as they age.
 * @param {number} delta
 * @param {THREE.Vector3[]} emitters - world positions, same order as TRAILS
 * @param {number[]} strengths - 0..1 each
 */
export function updateTrails(delta, emitters, strengths) {
  if (!trailMesh) return;
  sinceSample += delta;
  const shift = sinceSample >= TRAIL_STEP;
  if (shift) sinceSample = 0;
  const fade = Math.exp(-TRAIL_FADE * delta);
  let alive = false;
  const pos = /** @type {THREE.BufferAttribute} */ (trailMesh.geometry.attributes.position);
  const col = /** @type {THREE.BufferAttribute} */ (trailMesh.geometry.attributes.color);
  for (let t = 0; t < trails.length; t++) {
    const { points, strength } = trails[t];
    if (shift) {
      const last = /** @type {THREE.Vector3} */ (points.pop());
      points.unshift(last);
      strength.copyWithin(1, 0);
    }
    points[0].copy(emitters[t]);
    // A trail that just lit up must not streak in from its old position.
    if (strength[1] < 1e-3) points[1].copy(emitters[t]);
    for (let i = 1; i < TRAIL_POINTS; i++) strength[i] *= fade;
    strength[0] = strengths[t];
    const { width, color } = TRAILS[t];
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const p = points[i];
      const next = points[Math.min(i + 1, TRAIL_POINTS - 1)];
      const age = i / (TRAIL_POINTS - 1);
      const glow = strength[i] * strength[Math.min(i + 1, TRAIL_POINTS - 1)] * (1 - age) ** 1.6;
      if (glow > 0.002) alive = true;
      _side.set(next.z - p.z, 0, p.x - next.x);
      const len = _side.length();
      _side.multiplyScalar(len > 1e-4 ? (width * (1 - age * 0.55)) / len : 0);
      const v = (t * TRAIL_POINTS + i) * 2;
      pos.setXYZ(v, p.x + _side.x, p.y, p.z + _side.z);
      pos.setXYZ(v + 1, p.x - _side.x, p.y, p.z - _side.z);
      col.setXYZ(v, color.r * glow, color.g * glow, color.b * glow);
      col.setXYZ(v + 1, color.r * glow, color.g * glow, color.b * glow);
    }
  }
  trailMesh.visible = alive;
  if (!alive) return;
  pos.needsUpdate = true;
  col.needsUpdate = true;
}

export function initMovementFx() {
  createRings();
  createTrails();
}

/** @param {number} delta */
export function updateMovementFx(delta) {
  if (!rings) return;
  clock += delta;
  if (clock > 900) {
    clock = 0;
    ringInfo.array.fill(-1e3);
    ringInfo.needsUpdate = true;
  }
  /** @type {THREE.ShaderMaterial} */ (rings.material).uniforms.uTime.value = clock;
}
