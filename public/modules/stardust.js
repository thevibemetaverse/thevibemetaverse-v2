// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { env } from './env.js';
import { burst } from './fx.js';
import { playSfx } from './audio.js';
import { isConnected, onNet, sendNet } from './net.js';
import { groundHeightAt } from './physics.js';
import { MOTES, MOTE_RESPAWN_MS } from '../shared/motes.js';
import { STARDUST } from './constants.js';

/**
 * Collectable motes. One instanced draw call; a mote only costs CPU while it is flying into
 * your pocket. The server decides whether a pickup counts.
 */

const COUNT = MOTES.length;
const GOLD = [0xffd977, 0xffb45e, 0xfff2c4];
/** Semitones of a pentatonic climb: a run of pickups plays a tune. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

/** @type {THREE.InstancedBufferAttribute} */
let positions;
/** @type {THREE.InstancedBufferAttribute} */
let sizes;
/** @type {THREE.ShaderMaterial} */
let material;
/** performance.now() at which each mote is back; 0 = it's there now. */
const hiddenUntil = new Float64Array(COUNT);
/** @type {{ index: number, t: number, x: number, y: number, z: number }[]} */
const flying = [];
let combo = 0;
let lastPickup = 0;
let cursor = 0;
let beaconIn = 0;

const chest = new THREE.Vector3();
const spot = new THREE.Vector3();

function buildMesh() {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  positions = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage);
  sizes = new THREE.InstancedBufferAttribute(new Float32Array(COUNT).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aCentre', positions);
  geo.setAttribute('aSize', sizes);
  geo.instanceCount = COUNT;

  material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uColor: { value: new THREE.Color(0xffb52e) } },
    vertexShader: /* glsl */ `
      attribute vec3 aCentre;
      attribute float aSize;
      uniform float uTime;
      varying vec2 vP;
      varying float vTwinkle, vHaze;
      void main() {
        float seed = aCentre.x * 0.37 + aCentre.z * 0.21;
        vec3 centre = aCentre;
        centre.y += sin(uTime * 1.6 + seed) * 0.45;
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        float dist = -mv.z;
        // Never smaller than a few pixels, so a far-off glint still invites you over.
        float size = aSize * max(${STARDUST.SIZE.toFixed(2)}, dist * 0.0075);
        vP = position.xy;
        float spin = 0.45 + 0.55 * abs(cos(uTime * 1.3 + seed * 2.0));
        vec2 corner = position.xy * vec2(spin, 1.0) * size;
        mv.xy += corner;
        gl_Position = projectionMatrix * mv;
        vTwinkle = 0.8 + 0.2 * sin(uTime * 3.1 + seed * 5.0);
        // Fade right in front of the lens too, or one mote can fill the screen.
        vHaze = (1.0 - smoothstep(220.0, 420.0, dist)) * smoothstep(7.0, 18.0, dist);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uNight;
      varying vec2 vP;
      varying float vTwinkle, vHaze;
      void main() {
        vec2 q = pow(abs(vP) + 1e-4, vec2(0.62));
        float arms = q.x + q.y;
        float body = smoothstep(0.93, 0.8, arms);
        float heart = smoothstep(0.75, 0.2, arms);
        float halo = exp(-dot(vP, vP) * 5.0) * (1.0 - smoothstep(0.75, 1.0, length(vP)));
        vec3 c = uColor * (body * 1.15 + halo * (0.55 + uNight * 0.45)) + vec3(1.0, 0.86, 0.55) * heart * 0.9;
        // Premultiplied: the star itself covers the background, its halo only adds light.
        float a = max(body, halo * 0.3) * vHaze;
        if (a < 0.004) discard;
        gl_FragColor = vec4(c * vTwinkle * vHaze, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'stardust';
  mesh.frustumCulled = false; // scattered over the whole world
  mesh.renderOrder = 3;
  state.scene?.add(mesh);
}

/** Terrain and platforms appear over the first seconds, so motes keep re-checking their footing. */
function settle(/** @type {number} */ i) {
  const m = MOTES[i];
  const y = m.ground ? groundHeightAt(m.x, m.z, STARDUST.GROUND_PROBE_Y) + m.y : m.y;
  if (Math.abs(positions.getY(i) - y) < 0.01) return;
  positions.setXYZ(i, m.x, y, m.z);
  positions.needsUpdate = true;
}

function setSize(/** @type {number} */ i, /** @type {number} */ s) {
  sizes.setX(i, s);
  sizes.needsUpdate = true;
}

function hide(/** @type {number} */ i, /** @type {number} */ ms) {
  hiddenUntil[i] = performance.now() + ms;
  setSize(i, 0);
}

/** @param {number} i @returns {boolean} */
const isFlying = (i) => flying.some((f) => f.index === i);

function startPickup(/** @type {number} */ i) {
  // Ask now, while the server still sees us beside it; the flight is only for show.
  if (!sendNet({ type: 'dust', id: i })) return;
  hiddenUntil[i] = performance.now() + MOTE_RESPAWN_MS;
  flying.push({ index: i, t: 0, x: positions.getX(i), y: positions.getY(i), z: positions.getZ(i) });
}

function finishPickup(/** @type {number} */ i) {
  setSize(i, 0);
  positions.setXYZ(i, MOTES[i].x, -Infinity, MOTES[i].z);
  settle(i);
  const now = performance.now();
  combo = now - lastPickup < STARDUST.COMBO_MS ? Math.min(combo + 1, SCALE.length - 1) : 0;
  lastPickup = now;
  playSfx('dust', { pitch: 2 ** ((SCALE[combo] - 5) / 12) });
  burst({ position: chest, count: 14 + combo * 2, color: GOLD, speed: 13, size: 0.55, life: 0.6, gravity: -4, spread: 1.4 });
  emit('stardust', { index: i, combo });
}

function updateFlying(/** @type {number} */ delta) {
  for (let k = flying.length - 1; k >= 0; k--) {
    const f = flying[k];
    f.t += delta / STARDUST.FLIGHT_SECONDS;
    if (f.t >= 1) {
      flying.splice(k, 1);
      finishPickup(f.index);
      continue;
    }
    // Lean away first, then snap in.
    const e = f.t * f.t * (2.4 * f.t - 1.4);
    positions.setXYZ(f.index, f.x + (chest.x - f.x) * e, f.y + (chest.y - f.y) * e + Math.sin(f.t * Math.PI) * 1.5, f.z + (chest.z - f.z) * e);
    positions.needsUpdate = true;
    setSize(f.index, 1 - f.t * 0.55);
  }
}

/** Index of the closest mote you can pick up, or -1. */
function nearest() {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < COUNT; i++) {
    if (hiddenUntil[i]) continue;
    const d = (positions.getX(i) - chest.x) ** 2 + (positions.getY(i) - chest.y) ** 2 + (positions.getZ(i) - chest.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Sends up a shimmer from the closest mote, for people who haven't found one yet. */
export function pointOutNearestMote(/** @type {number} */ delta) {
  beaconIn -= delta;
  if (beaconIn > 0) return;
  beaconIn = 0.22;
  const i = nearest();
  if (i < 0) return;
  spot.set(positions.getX(i), positions.getY(i), positions.getZ(i));
  burst({ position: spot, count: 3, color: GOLD, speed: 1.5, size: 0.8, life: 1.3, gravity: -9, spread: 0.8, velocity: { x: 0, y: 9, z: 0 } });
}

export function initStardust() {
  buildMesh();
  for (let i = 0; i < COUNT; i++) settle(i);
  onNet('welcome', (msg) => {
    const waiting = msg.progress?.motes ?? {};
    for (let i = 0; i < COUNT; i++) {
      if (waiting[i] > 0) hide(i, waiting[i]);
      else if (hiddenUntil[i]) hiddenUntil[i] = 1; // reappears on the next pass
    }
  });
  onNet('dust_missed', ({ id }) => {
    if (Number.isInteger(id) && id >= 0 && id < COUNT) hide(id, STARDUST.RETRY_MS);
  });
}

/** @param {number} delta */
export function updateStardust(delta) {
  if (!state.player) return;
  material.uniforms.uTime.value = env.shaderTime;
  material.uniforms.uNight.value = env.night;
  chest.copy(state.player.position);
  chest.y += STARDUST.CHEST_HEIGHT;

  cursor = (cursor + 1) % COUNT;
  if (!isFlying(cursor)) {
    settle(cursor);
    if (hiddenUntil[cursor] && performance.now() > hiddenUntil[cursor]) hiddenUntil[cursor] = 0;
  }

  if (flying.length) updateFlying(delta);
  const online = isConnected();
  const reach2 = STARDUST.MAGNET_RADIUS ** 2;
  for (let i = 0; i < COUNT; i++) {
    if (hiddenUntil[i]) continue;
    const size = sizes.getX(i);
    if (size < 1) setSize(i, Math.min(1, size + delta * 2)); // grow back in
    const dx = positions.getX(i) - chest.x;
    const dz = positions.getZ(i) - chest.z;
    if (dx * dx + dz * dz > reach2) continue;
    const dy = positions.getY(i) - chest.y;
    if (online && dx * dx + dy * dy + dz * dz < reach2) startPickup(i);
  }
}
