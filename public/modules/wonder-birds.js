// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { serverNow } from './net.js';
import { weather } from './weather.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing } from './audio-synth.js';
import { seededRandom } from './utils.js';
import { seen } from './wonder.js';

export const name = 'birds';
const MAX = 20;
/** Seconds between one and the next. */
const EVERY = 14;
/** Where they like to sit, arms out: across, up. */
const SPOTS = [[4.15, 8.36], [-4.05, 8.36], [2.95, 8.42], [0.05, 10.12], [-2.9, 8.42]];
const ARRIVE = 3.4;
const LEAVE = 4.5;

SFX.peep = {
  seconds: 0.7, gain: 0.12, send: 0.35, jitter: 0.12,
  make(o) {
    for (const [at, f, to] of [[0, 3900, 4700], [0.11, 4600, 3700], [0.25, 4100, 5000]]) sing(o, { f, to, glide: 0.05, at, gain: 0.5, attack: 0.008, hold: 0.02, decay: 0.022 });
  },
};
SFX.wings = {
  seconds: 0.9, gain: 0.2, send: 0.15, jitter: 0.1,
  make(o) { for (let i = 0; i < 9; i++) hiss(o, { f: 1100 - i * 40, q: 0.9, at: i * 0.052, gain: 0.7 - i * 0.06, attack: 0.008, decay: 0.012 }); },
};

/** @typedef {{ who: string, spot: number, since: number, seed: number, landed: boolean, gone: number, from: THREE.Vector3, at: THREE.Vector3 }} Bird */
/** @type {Bird[]} */
let birds = [];
/** @type {THREE.InstancedMesh} */
let mesh;
/** @type {THREE.InstancedBufferAttribute} */
let flap;

/** Nose along +z, feet at the origin, about as long as a hand. */
function birdGeometry() {
  const paint = (/** @type {THREE.BufferGeometry} */ g, /** @type {(p: THREE.Vector3) => string} */ pick, wing = 0) => {
    const c = new THREE.Color();
    const p = new THREE.Vector3();
    const n = g.attributes.position.count;
    const color = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(pick(p.fromBufferAttribute(g.attributes.position, i))).toArray(color, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('aWing', new THREE.BufferAttribute(new Float32Array(n).fill(wing), 1));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  const parts = [
    paint(new THREE.SphereGeometry(0.3, 12, 9).scale(0.88, 0.88, 1.35).rotateX(-0.42).translate(0, 0.42, 0), (p) => (p.z > 0.12 && p.y > 0.34 && p.y < 0.7 ? '#b4562f' : p.y < 0.36 ? '#cfc6b4' : '#5f5446')),
    paint(new THREE.SphereGeometry(0.2, 11, 8).translate(0, 0.79, 0.27), (p) => (p.z > 0.34 && p.y < 0.84 ? '#b4562f' : '#5f5446')),
    paint(new THREE.ConeGeometry(0.045, 0.17, 6).rotateX(Math.PI / 2).translate(0, 0.78, 0.52), () => '#2b2622'),
    paint(new THREE.BoxGeometry(0.15, 0.03, 0.5).rotateX(0.5).translate(0, 0.34, -0.52), () => '#4a4137'),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      paint(new THREE.SphereGeometry(0.03, 6, 5).translate(s * 0.165, 0.83, 0.36), () => '#0c0a09'),
      paint(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 4).translate(s * 0.09, 0.1, 0.03), () => '#3a2c22'),
    );
    const w = new THREE.Shape();
    w.moveTo(0, 0.2);
    w.quadraticCurveTo(0.45, 0.32, 0.82, 0.02);
    w.quadraticCurveTo(0.6, -0.12, 0.4, -0.2);
    w.quadraticCurveTo(0.2, -0.3, 0, -0.26);
    parts.push(paint(new THREE.ShapeGeometry(w, 5).rotateX(Math.PI / 2).scale(s, 1, 1), (p) => (Math.abs(p.x) > 0.45 ? '#3d352d' : '#5a5043'), s));
  }
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts));
}

export function init() {
  const g = birdGeometry();
  // How open the wings are, and where they are in the beat.
  g.setAttribute('aFlap', flap = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2));
  flap.setUsage(THREE.DynamicDrawUsage);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWing;\nattribute vec2 aFlap;')
      .replace('#include <begin_vertex>', /* glsl */ `
        vec3 transformed = position;
        if (aWing != 0.0) {
          // Folded along the back, or spread and beating.
          float x = abs(position.x);
          float a = sin(aFlap.y) * 1.05 + 0.2;
          vec3 spread = vec3(aWing * (0.16 + x * cos(a)), 0.58 + x * sin(a), position.z + 0.08);
          vec3 folded = vec3(aWing * (0.255 - x * 0.16 + position.z * 0.12), 0.52 - x * 0.24 + position.z * 0.5, 0.1 - x * 0.86);
          transformed = mix(folded, spread, aFlap.x);
        }`);
  };
  mesh = new THREE.InstancedMesh(g, material, MAX);
  mesh.name = 'birds';
  mesh.frustumCulled = false; // a handful, wherever people are
  mesh.castShadow = true;
  mesh.count = 0;
  mesh.visible = false;
  state.scene?.add(mesh);
  return mesh;
}

const hash = (/** @type {string} */ s) => { let h = 7; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const groupOf = (/** @type {string} */ id) => (id === state.localPlayerId ? state.player : state.remotePlayers.get(id)?.group);

const here = new THREE.Vector3();
const ahead = new THREE.Vector3();
const bend = new THREE.Vector3();
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const tilt = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const SIZE = new THREE.Vector3(0.84, 0.84, 0.84);

function spotOf(/** @type {Bird} */ b, /** @type {THREE.Vector3} */ out) {
  const g = groupOf(b.who);
  if (g) b.at.set(SPOTS[b.spot][0], SPOTS[b.spot][1], 0.1).applyAxisAngle(Y, g.rotation.y).add(g.position);
  return out.copy(b.at);
}

/** Along the way in, 0 far off to 1 sitting. */
function wayIn(/** @type {Bird} */ b, /** @type {number} */ k, /** @type {THREE.Vector3} */ out) {
  const e = 1 - (1 - k) ** 2;
  spotOf(b, out);
  bend.copy(b.from).lerp(out, 0.62);
  bend.y = out.y - 1.2;
  const a = 1 - e;
  return out.multiplyScalar(e * e).addScaledVector(bend, 2 * a * e).addScaledVector(b.from, a * a);
}

function wayOut(/** @type {Bird} */ b, /** @type {number} */ t, /** @type {THREE.Vector3} */ out) {
  const a = (b.seed % 628) / 100;
  const d = t * (5 + t * 4.2);
  return out.copy(b.at).add(bend.set(Math.cos(a) * d, t * 3.2 + t * t * 1.3, Math.sin(a) * d));
}

export function update() {
  const watched = Object.keys(seen.perch);
  if (!watched.length && !birds.length) {
    mesh.visible = false;
    return;
  }
  const t = serverNow();
  const dry = weather.rain < 0.12;
  for (const who of watched) {
    if (!dry || !groupOf(who)) continue;
    const since = seen.perch[who];
    const due = Math.min(SPOTS.length, 1 + Math.floor((t - since) / 1000 / EVERY));
    for (let spot = 0; spot < due && birds.length < MAX; spot++) {
      if (birds.some((b) => b.who === who && b.spot === spot && b.since === since)) continue;
      const seed = hash(who) + spot * 7919;
      const rand = seededRandom(seed);
      const a = rand() * Math.PI * 2;
      const b = { who, spot, since, seed, landed: false, gone: 0, from: new THREE.Vector3(Math.cos(a) * 58, 24 + rand() * 9, Math.sin(a) * 58), at: new THREE.Vector3() };
      b.from.add(spotOf(b, here));
      birds.push(b);
    }
  }

  let n = 0;
  birds = birds.filter((b) => {
    if (!b.gone && (seen.perch[b.who] !== b.since || !dry)) {
      b.gone = t;
      if (b.landed) playSfx('wings', { position: b.at });
      // Never got here: it has other plans.
      else wayIn(b, THREE.MathUtils.clamp((t - b.since) / 1000 - b.spot * EVERY, 0, ARRIVE) / ARRIVE, b.at);
    }
    const age = (t - b.since) / 1000 - b.spot * EVERY;
    let open = 1;
    let beat = age * 46 + b.seed;
    if (b.gone) {
      const s = (t - b.gone) / 1000;
      if (s > LEAVE) return false;
      // One startles, then the rest.
      const w = Math.max(0, s - b.spot * 0.07);
      wayOut(b, w, here);
      wayOut(b, w + 0.08, ahead);
      if (!w) open = 0;
    } else if (age < ARRIVE) {
      wayIn(b, age / ARRIVE, here);
      wayIn(b, Math.min(1, age / ARRIVE + 0.03), ahead);
      if (age > ARRIVE - 0.5) beat = age * 62;
    } else {
      if (!b.landed) {
        b.landed = true;
        if (age < ARRIVE + 1) playSfx('peep', { position: b.at, volume: 0.8 });
      }
      spotOf(b, here);
      open = Math.max(0, 1 - (age - ARRIVE) * 4);
      // Looks one way, then another, all at once, the way they do. Now and then a hop.
      const slot = Math.floor(age * 0.9 + (b.seed % 10) / 10);
      const look = seededRandom(b.seed + slot * 131);
      const g = groupOf(b.who);
      const turn = (g?.rotation.y ?? 0) + (look() - 0.5) * 2.6;
      const hop = look() < 0.22 ? Math.max(0, Math.sin(((age * 0.9 + (b.seed % 10) / 10) % 1) * Math.PI * 5)) * 0.12 * Number((age * 0.9 + (b.seed % 10) / 10) % 1 < 0.2) : 0;
      ahead.copy(here).add(bend.set(Math.sin(turn), 0, Math.cos(turn)));
      here.y += hop;
      ahead.y += hop;
    }
    bend.copy(ahead).sub(here);
    const flat = Math.hypot(bend.x, bend.z);
    q.setFromAxisAngle(Y, Math.atan2(bend.x, bend.z));
    if (open > 0.5) q.multiply(tilt.setFromAxisAngle(X, -Math.atan2(bend.y, flat || 1) * 0.6 + 0.25));
    mesh.setMatrixAt(n, m.compose(here, q, SIZE));
    flap.setXY(n++, open, beat % (Math.PI * 200));
    return true;
  });
  mesh.count = n;
  mesh.visible = n > 0;
  mesh.instanceMatrix.needsUpdate = true;
  flap.needsUpdate = true;
}
