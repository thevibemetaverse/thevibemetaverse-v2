// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { burst } from './fx.js';
import { toast } from './ui.js';
import { playSfx } from './audio.js';
import { addBox } from './physics.js';
import { addInteractable } from './interact.js';
import { onNet, sendNet } from './net.js';
import { seededRandom } from './utils.js';
import { FIREWORK_BOX, FIREWORK_COST } from '../shared/events.js';

/** Fireworks drawn entirely with the shared particle pool, and the plaza box that sells them. */

/** Deep on purpose: fx.js more than doubles particle cores and bloom does the rest. */
const PALETTES = [
  [0xd0560a, 0xd88a1c, 0xb82a0a],
  [0x0a4fd0, 0x1c8fd8, 0x1a22c8],
  [0xc80a48, 0xd83a7a, 0xb80a18],
  [0x4a12c8, 0x7a3ad0, 0x2c14c0],
  [0x0a9a3a, 0x5ab81c, 0x0a9070],
];
const KINDS = ['peony', 'ring', 'willow', 'heart', 'star', 'whale'];
/** fx.js particles slow down as v·e^(-2.2t), so they stop this fraction of their speed away. */
const REACH_PER_SPEED = 1 / 2.2;
const SPOKE_SPARKS = 7;
const CRATE_COOLDOWN_MS = 2_600;

/**
 * @typedef {Object} FireworkOptions
 * @property {string} [kind] - one of KINDS; random when omitted
 * @property {number} [height] - how far it climbs before bursting
 * @property {number} [size] - burst radius
 * @property {number} [delay] - seconds before liftoff
 * @property {number} [seed] - same seed, same firework on every screen
 */

/**
 * @typedef {{ from: THREE.Vector3, to: THREE.Vector3, t: number, climb: number, puff: number, kind: string, size: number, palette: number[] }} Rocket
 * @type {Rocket[]}
 */
const rockets = [];
/** @type {{ t: number, position: THREE.Vector3, palette: number[], size: number }[]} */
const embers = [];

/**
 * @param {{ x: number, y: number, z: number }} position - where it launches from
 * @param {FireworkOptions} [options]
 */
export function launchFireworks({ x, y, z }, { kind, height = 100, size = 34, delay = 0, seed } = {}) {
  const rand = seededRandom(1 + Math.floor(seed ?? Math.random() * 1e6) * 7);
  rand();
  const climb = 0.95 + rand() * 0.3;
  rockets.push({
    from: new THREE.Vector3(x, y, z),
    to: new THREE.Vector3(x + (rand() - 0.5) * 26, y + height * (0.9 + rand() * 0.2), z + (rand() - 0.5) * 26),
    t: -delay,
    climb,
    puff: 0,
    kind: kind ?? KINDS[Math.floor(rand() * KINDS.length)],
    size,
    palette: PALETTES[Math.floor(rand() * PALETTES.length)],
  });
}

/** Half a minute of sky for a shower the whole island finished. @param {{ x: number, z: number }} centre @param {number} seed */
export function launchFinale(centre, seed) {
  const rand = seededRandom(1 + seed);
  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const r = 14 + rand() * 40;
    launchFireworks({ x: centre.x + Math.cos(a) * r, y: 2, z: centre.z + Math.sin(a) * r }, {
      delay: i * 0.62 + rand() * 0.3, height: 90 + rand() * 50, size: 28 + rand() * 16, seed: seed * 31 + i,
    });
  }
  // Everything at once, then a whale on its own over the middle.
  const last = 24 * 0.62 + 1.2;
  launchFireworks({ x: centre.x, y: 2, z: centre.z }, { kind: 'whale', delay: last + 2.4, height: 124, size: 52, seed });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    launchFireworks({ x: centre.x + Math.cos(a) * 46, y: 2, z: centre.z + Math.sin(a) * 46 }, {
      kind: i % 2 ? 'willow' : 'peony', delay: last + 0.15 * i, height: 92, size: 40, seed: seed * 17 + i,
    });
  }
}

// ── Shapes ────────────────────────────────────────────────────

/** Outlines in a unit-ish plane, sampled evenly along their length. */
const SHAPES = {
  heart: outline(Array.from({ length: 41 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    return [Math.sin(a) ** 3, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16];
  }), 58),
  star: outline(Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 ? 0.42 : 1;
    return [Math.sin(a) * r, Math.cos(a) * r];
  }), 60),
  whale: outline([
    [1.1, -0.02], [1, 0.16], [0.7, 0.32], [0.3, 0.4], [-0.1, 0.36], [-0.45, 0.2], [-0.74, 0.1], [-0.95, 0.42], [-1.2, 0.56],
    [-1.06, 0.2], [-0.96, 0.04], [-1.16, -0.2], [-0.9, -0.14], [-0.7, -0.04], [-0.3, -0.18], [0.1, -0.3], [0, -0.62], [0.36, -0.34], [0.75, -0.28], [1.02, -0.16], [1.1, -0.02],
  ], 84),
};

/** @param {number[][]} corners @param {number} count @returns {number[][]} */
function outline(corners, count) {
  const lengths = corners.slice(1).map(([x, y], i) => Math.hypot(x - corners[i][0], y - corners[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const points = [];
  let k = 0;
  let passed = 0;
  for (let i = 0; i < count; i++) {
    const d = (i / count) * total;
    while (passed + lengths[k] < d) passed += lengths[k++];
    const f = (d - passed) / lengths[k];
    points.push([0, 1].map((c) => corners[k][c] + (corners[k + 1][c] - corners[k][c]) * f));
  }
  return points;
}

const right = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const toCamera = new THREE.Vector3();
const velocity = new THREE.Vector3();

/** Draw an outline facing whoever is watching, so it always reads. */
function shapeShell(/** @type {THREE.Vector3} */ position, /** @type {number[][]} */ points, /** @type {number} */ size, /** @type {number[]} */ palette) {
  toCamera.copy(state.camera?.position ?? position).sub(position).setY(0).normalize();
  right.crossVectors(up, toCamera);
  const speed = size / REACH_PER_SPEED;
  for (const [px, py] of points) {
    velocity.copy(right).multiplyScalar(px * speed);
    velocity.y = py * speed;
    burst({ position, count: 1, color: palette, speed: 1.5, size: 3.4, life: 3.2, gravity: 2.5, velocity });
  }
}

/** Rays of sparks: bright tips, tails thinning toward the middle. */
function spokes(/** @type {THREE.Vector3} */ position, /** @type {number} */ rays, /** @type {number} */ size, /** @type {{ color: number[], life: number, gravity: number }} */ { color, life, gravity }) {
  const speed = size / REACH_PER_SPEED;
  for (let i = 0; i < rays; i++) {
    // Golden-angle sphere, so rays are even without looking like a grid.
    const y = 1 - ((i + 0.5) / rays) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    for (let k = 0; k < SPOKE_SPARKS; k++) {
      const along = 1 - k * 0.075;
      velocity.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(speed * along);
      burst({ position, count: 1, color: k < 2 ? color[1] : color[0], speed: 0.8, size: 3 * (1 - k * 0.1), life: life * (1 - k * 0.07), gravity, velocity });
    }
  }
}

function explode(/** @type {Rocket} */ r) {
  const { to: position, palette, size } = r;
  const speed = size / REACH_PER_SPEED;
  playSfx('firework', { position, pitch: 0.9 + Math.random() * 0.2 });
  burst({ position, count: 6, color: 0xffffff, speed: 8, size: 16, life: 0.28 });
  if (r.kind === 'heart' || r.kind === 'star' || r.kind === 'whale') {
    shapeShell(position, SHAPES[r.kind], size * (r.kind === 'whale' ? 1 : 0.85), palette);
  } else if (r.kind === 'willow') {
    spokes(position, 34, size * 0.95, { color: [0xc85a0c, 0xd8901c], life: 4.4, gravity: 12 });
  } else if (r.kind === 'ring') {
    burst({ position, count: 90, color: palette[2], speed: speed * 0.45, size: 2.6, life: 1.9, gravity: 4, shell: true });
    shapeShell(position, RING, size * 1.1, palette);
  } else {
    spokes(position, 40, size, { color: palette, life: 2.7, gravity: 6 });
    burst({ position, count: 80, color: palette[2], speed: speed * 0.42, size: 2.4, life: 2.1, gravity: 5, shell: true });
  }
  embers.push({ t: 1.1, position, palette, size });
}

const RING = Array.from({ length: 54 }, (_, i) => [Math.sin((i / 54) * Math.PI * 2), Math.cos((i / 54) * Math.PI * 2) * 0.45]);

const at = new THREE.Vector3();

/** @param {number} delta */
export function updateFireworks(delta) {
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    const wasWaiting = r.t < 0;
    r.t += delta;
    if (r.t < 0) continue;
    if (wasWaiting || r.puff === 0) playSfx('glide', { position: r.from, pitch: 1.6, volume: 0.6 });
    const u = Math.min(1, r.t / r.climb);
    r.puff += delta;
    if (r.puff > 0.028) {
      r.puff = 0.001;
      at.lerpVectors(r.from, r.to, 1 - (1 - u) ** 1.8);
      burst({ position: at, count: 3, color: [0xffe2a8, 0xffb45e], speed: 3, size: 1.1, life: 0.7, gravity: 12 });
    }
    if (u < 1) continue;
    explode(r);
    rockets.splice(i, 1);
  }
  for (let i = embers.length - 1; i >= 0; i--) {
    const e = embers[i];
    e.t -= delta;
    if (e.t > 0) continue;
    burst({ position: e.position, count: 40, color: [0xffffff, e.palette[1]], speed: 5, spread: e.size * 1.1, size: 1.1, life: 0.9, gravity: 8 });
    embers.splice(i, 1);
  }
}

// ── The box in the plaza ──────────────────────────────────────

function tinted(/** @type {THREE.BufferGeometry} */ geo, /** @type {number} */ color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function buildCrate() {
  const parts = [tinted(new THREE.BoxGeometry(6, 2.4, 3.6).translate(0, 1.4, 0), 0x35538f)];
  for (const y of [0.45, 2.45]) parts.push(tinted(new THREE.BoxGeometry(6.4, 0.45, 4).translate(0, y, 0), 0xffc466));
  for (const x of [-3, 3]) for (const z of [-1.8, 1.8]) parts.push(tinted(new THREE.BoxGeometry(0.5, 2.9, 0.5).translate(x, 1.45, z), 0xffc466));
  const colors = [0xff6f8f, 0x7fe9ff, 0xffd977, 0xb79bff, 0x8ef0b0];
  colors.forEach((color, i) => {
    const x = (i - 2) * 1.12;
    const z = i % 2 ? 0.7 : -0.5;
    const lean = (i - 2) * -0.07;
    const rocket = [
      tinted(new THREE.CylinderGeometry(0.42, 0.42, 2, 8).translate(0, 1, 0), color),
      tinted(new THREE.CylinderGeometry(0.44, 0.44, 0.3, 8).translate(0, 0.9, 0), 0xfff6ee),
      tinted(new THREE.ConeGeometry(0.56, 0.95, 8).translate(0, 2.45, 0), 0xfff6ee),
    ];
    for (const g of rocket) parts.push(g.rotateZ(lean).translate(x, 2.2 + (i % 2) * 0.35, z));
  });
  // A big star on the front so it reads from across the plaza.
  const shape = new THREE.Shape(Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 ? 0.42 : 0.95;
    return new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r);
  }));
  for (const side of [0, Math.PI]) {
    parts.push(tinted(new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false }).translate(0, 1.45, 1.8).rotateY(side), 0xfff0b8));
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'firework-box';
  mesh.position.set(FIREWORK_BOX.x, FIREWORK_BOX.y, FIREWORK_BOX.z);
  mesh.rotation.y = -0.35;
  mesh.castShadow = true;
  return mesh;
}

let readyAt = 0;

function buyFirework() {
  if (performance.now() < readyAt) return;
  if (state.wallet.dust < FIREWORK_COST) return tooPoor();
  if (!sendNet({ type: 'firework' })) return;
  readyAt = performance.now() + CRATE_COOLDOWN_MS;
}

function tooPoor() {
  toast(`A firework costs ${FIREWORK_COST} stardust. Golden motes are all over the island.`, { kind: 'bad' });
}

export function initFireworks() {
  const { x, y, z } = FIREWORK_BOX;
  state.scene?.add(buildCrate());
  addBox({ minX: x - 3, maxX: x + 3, minZ: z - 2.4, maxZ: z + 2.4, minY: y, maxY: y + 2.7 });
  addInteractable({ position: { x, y, z }, radius: 8, label: `Launch a firework for ${FIREWORK_COST} stardust`, onInteract: buyFirework });
  onNet('firework', (msg) => launchFireworks({ x, y: y + 4, z }, { seed: Number(msg.seed) || 0, height: 105 }));
  onNet('firework_denied', tooPoor);
}
