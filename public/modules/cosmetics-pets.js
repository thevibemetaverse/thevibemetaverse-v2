// @ts-check
import * as THREE from 'three';
import { itemById } from '../shared/catalog.js';
import { burst } from './fx.js';
import { cone, hoop, horn, lathe, merge, part, sphere, toyMesh, tube } from './cosmetics-parts.js';

/**
 * Small companions. Each is one or two merged meshes plus a pair of eyes that blink, driven by a
 * spring that keeps them near their owner. Modelled at the origin, feet at y = 0, facing +Z.
 *
 * @typedef {Object} PetDef
 * @property {(c: number[]) => THREE.BufferGeometry} body
 * @property {(c: number[]) => THREE.BufferGeometry} [moving] - tail, wings or ring: the part that has its own motion
 * @property {[number, number, number]} [movingAt] - pivot of that part
 * @property {(part: THREE.Object3D, t: number, energy: number) => void} [move]
 * @property {{ y: number, z: number, gap: number, size: number, color?: number, glow?: number }} eyes
 * @property {number} hover - rest height above the owner's feet; 0 walks
 * @property {number} hop - hop height while walking
 * @property {number} scale
 * @property {{ every: number, color: number[], speed: number, gravity: number, size: number, at: [number, number, number] }} [breath] - an idle puff of particles
 */

const INK = 0x1c1530;

/** @type {Record<string, PetDef>} */
const PETS = {
  'pet-slime': {
    body: ([green, light]) =>
      merge([
        part(lathe([[0, 0], [1.05, 0], [1.2, 0.18], [1.16, 0.6], [0.94, 1.1], [0.52, 1.48], [0.14, 1.66], [0, 1.68]], 28), green, { glow: 0.16 }),
        part(sphere(0.2, 10, 8), light, { at: [-0.5, 1.12, 0.52], size: [0.7, 1, 0.5], glow: 0.9 }),
        part(sphere(0.09, 8, 6), light, { at: [-0.68, 0.84, 0.72], glow: 0.9 }),
        part(new THREE.TorusGeometry(0.16, 0.035, 6, 12, Math.PI), INK, { at: [0, 0.64, 1.1], turn: [0.1, 0, Math.PI] }),
        ...cheeks(0.62, 0.68, 0.92),
      ]),
    eyes: { y: 0.84, z: 1.0, gap: 0.36, size: 0.15 },
    hover: 0, hop: 1.5, scale: 1.25,
  },

  'pet-fox': {
    body: ([orange, cream]) =>
      merge([
        part(sphere(0.62), orange, { at: [0, 0.86, -0.3], size: [0.95, 0.92, 1.45] }),
        part(sphere(0.46), cream, { at: [0, 0.76, 0.28], size: [0.85, 0.95, 0.75] }),
        part(sphere(0.62), orange, { at: [0, 1.55, 0.62], size: [1.12, 0.94, 0.95] }),
        part(sphere(0.38), cream, { at: [0, 1.38, 0.98], size: [1.2, 0.72, 1] }),
        part(cone(0.24, 0.42, 12), cream, { at: [0, 1.4, 1.36], turn: [Math.PI / 2, 0, 0], size: [1, 1, 0.8] }),
        part(sphere(0.09, 8, 6), INK, { at: [0, 1.45, 1.56] }),
        ...[-1, 1].flatMap((s) => [
          part(cone(0.27, 0.72, 4), orange, { at: [s * 0.42, 2.18, 0.5], turn: [0, Math.PI / 4, s * -0.22], size: [1, 1, 0.6] }),
          part(cone(0.16, 0.46, 4), 0x3a2430, { at: [s * 0.42, 2.12, 0.6], turn: [0, Math.PI / 4, s * -0.22], size: [1, 1, 0.5] }),
          part(tube(0.13, 0.12, 0.55, 10), orange, { at: [s * 0.3, 0.32, 0.2] }),
          part(tube(0.13, 0.12, 0.55, 10), orange, { at: [s * 0.32, 0.32, -0.85] }),
          part(sphere(0.16, 8, 6), 0x3a2430, { at: [s * 0.3, 0.12, 0.24], size: [1, 0.75, 1.2] }),
          part(sphere(0.16, 8, 6), 0x3a2430, { at: [s * 0.32, 0.12, -0.81], size: [1, 0.75, 1.2] }),
        ]),
      ]),
    moving: ([orange, cream]) =>
      merge([
        part(sphere(0.36), orange, { at: [0, 0.32, -0.62], turn: [0.7, 0, 0], size: [1, 1, 2.1] }),
        part(sphere(0.27), cream, { at: [0, 0.84, -1.2], turn: [0.8, 0, 0], size: [1, 1, 1.5], glow: 0.12 }),
      ]),
    movingAt: [0, 0.95, -1.05],
    move: (tail, t, energy) => tail.rotation.set(Math.sin(t * 2.2) * 0.08, Math.sin(t * (3 + energy * 9)) * (0.28 + energy * 0.25), 0),
    eyes: { y: 1.62, z: 1.13, gap: 0.31, size: 0.11 },
    hover: 0, hop: 0.7, scale: 1.2,
  },

  'pet-ghost': {
    body: ([white, violet]) => {
      const sheet = lathe([[0.86, 0], [0.8, 0.5], [0.76, 1.1], [0.66, 1.55], [0.4, 1.88], [0, 2]], 32);
      const pos = sheet.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) > 0.05) continue;
        const a = Math.atan2(pos.getZ(i), pos.getX(i));
        pos.setY(i, Math.sin(a * 6) * 0.17);
      }
      sheet.computeVertexNormals();
      return merge([
        part(sheet, white, { glow: 0.28 }),
        part(sphere(0.2, 10, 8), white, { at: [-0.84, 0.95, 0.22], size: [1.25, 0.8, 0.9], glow: 0.28 }),
        part(sphere(0.2, 10, 8), white, { at: [0.84, 0.95, 0.22], size: [1.25, 0.8, 0.9], glow: 0.28 }),
        part(sphere(0.1, 10, 8), violet, { at: [0, 1.02, 0.77], size: [0.8, 1.1, 0.4] }),
        ...cheeks(0.42, 1.1, 0.62),
      ]);
    },
    eyes: { y: 1.34, z: 0.66, gap: 0.24, size: 0.12 },
    hover: 2.4, hop: 0, scale: 1.3,
    breath: { every: 3.2, color: [0xb79bff, 0xe9e2ff], speed: 1.2, gravity: -1.2, size: 0.4, at: [0, 0, 0] },
  },

  'pet-orb': {
    body: ([shell, cyan]) =>
      merge([
        part(sphere(0.9, 26, 18), shell, { at: [0, 1, 0] }),
        part(sphere(0.74, 24, 14), INK, { at: [0, 1.04, 0.3], size: [1, 0.72, 0.9] }),
        part(tube(0.03, 0.03, 0.5, 6), shell, { at: [0, 2.05, 0] }),
        part(sphere(0.12, 10, 8), cyan, { at: [0, 2.34, 0], glow: 2.4 }),
        part(tube(0.3, 0.18, 0.16, 16), cyan, { at: [0, 0.1, 0], glow: 1.8 }),
        ...[-1, 1].map((s) => part(tube(0.2, 0.2, 0.12, 14), cyan, { at: [s * 0.9, 1, 0], turn: [0, 0, Math.PI / 2], glow: 0.5 })),
      ]),
    moving: ([shell, cyan]) =>
      merge([part(hoop(1.32, 0.05, 40), shell), part(sphere(0.13, 10, 8), cyan, { at: [1.32, 0, 0], glow: 2.4 })]),
    movingAt: [0, 1, 0],
    move: (ring, t, energy) => ring.rotation.set(0.35, t * (1.2 + energy * 4), 0.12),
    eyes: { y: 1.1, z: 0.93, gap: 0.24, size: 0.12, color: 0x6fe8ff, glow: 2.2 },
    hover: 4.6, hop: 0, scale: 1.05,
  },

  'pet-whale': {
    body: ([blue, belly]) =>
      merge([
        part(sphere(1, 26, 18), blue, { at: [0, 1, 0], size: [0.95, 0.88, 1.35] }),
        part(sphere(0.96, 24, 14), belly, { at: [0, 0.8, 0.12], size: [0.88, 0.76, 1.24], glow: 0.08 }),
        part(horn([[0, 1.05, -1], [0, 1.15, -1.5], [0, 1.4, -1.95]], 0.52, 0.17), blue),
        part(sphere(0.09, 8, 6), 0x2e5590, { at: [0, 1.88, 0.1], size: [1, 0.4, 1] }),
        ...[-1, 1].map((s) => part(sphere(0.42, 12, 8), blue, { at: [s * 1.05, 0.62, 0.1], turn: [0.1, s * -0.5, s * -0.5], size: [1.2, 0.18, 0.62] })),
        ...cheeks(0.66, 0.88, 1.06),
      ]),
    moving: ([blue]) =>
      merge([-1, 1].map((s) => part(sphere(0.42, 12, 8), blue, { at: [s * 0.38, 0, -0.22], turn: [0, s * 0.55, 0], size: [1.25, 0.2, 0.66] }))),
    movingAt: [0, 1.4, -1.95],
    move: (fluke, t, energy) => { fluke.rotation.x = Math.sin(t * (2.4 + energy * 5)) * 0.45; },
    eyes: { y: 1.12, z: 1.1, gap: 0.55, size: 0.11 },
    hover: 5, hop: 0, scale: 1.15,
    breath: { every: 4.2, color: [0x9fe0ff, 0xffffff], speed: 3, gravity: 9, size: 0.34, at: [0, 2, 0.1] },
  },

  'pet-dragon': {
    body: ([red, gold]) =>
      merge([
        part(sphere(0.66), red, { at: [0, 0.95, -0.12], size: [0.95, 1.12, 1] }),
        part(sphere(0.52), gold, { at: [0, 0.86, 0.16], size: [0.86, 1.05, 0.85], glow: 0.1 }),
        part(sphere(0.6), red, { at: [0, 1.95, 0.32], size: [1.08, 0.95, 1] }),
        part(sphere(0.38), red, { at: [0, 1.78, 0.82], size: [1.1, 0.72, 0.95] }),
        part(horn([[0, 0.7, -0.55], [0, 0.4, -1.15], [0, 0.5, -1.7], [0, 0.95, -2]], 0.34, 0.04), red),
        part(cone(0.2, 0.36, 4), gold, { at: [0, 1.1, -2.02], glow: 0.7 }),
        ...[0, 1, 2, 3].map((i) => part(cone(0.13 - i * 0.015, 0.3, 4), gold, { at: [0, 2.44 - i * 0.42, -0.12 - i * 0.24], turn: [-0.5 - i * 0.3, 0, 0], glow: 0.35 })),
        ...[-1, 1].flatMap((s) => [
          part(horn([[s * 0.28, 2.35, 0.1], [s * 0.42, 2.7, -0.05], [s * 0.38, 2.95, -0.25]], 0.13, 0.02), gold, { glow: 0.35 }),
          part(sphere(0.05, 6, 5), INK, { at: [s * 0.13, 1.88, 1.16] }),
          part(sphere(0.25, 10, 8), red, { at: [s * 0.38, 0.24, 0.12], size: [1, 0.9, 1.35] }),
          part(sphere(0.17, 10, 8), red, { at: [s * 0.62, 1.08, 0.28], turn: [0.5, 0, s * 0.5], size: [0.8, 1.35, 0.8] }),
        ]),
        ...cheeks(0.5, 1.78, 0.72),
      ]),
    moving: ([red, gold]) =>
      merge([-1, 1].flatMap((s) => [
        part(wing(s), gold, { glow: 0.3 }),
        part(horn([[0, 0, 0], [s * 0.8, 0.62, -0.1], [s * 1.6, 0.5, -0.25]], 0.09, 0.03), red),
      ])),
    movingAt: [0, 1.45, -0.55],
    // Folding the span instead of rotating each wing keeps both wings in one mesh.
    move: (wings, t, energy) => {
      const flap = Math.sin(t * (6 + energy * 9));
      wings.scale.set(0.86 + flap * 0.2, 1 + flap * 0.75, 1);
    },
    eyes: { y: 2.04, z: 0.85, gap: 0.32, size: 0.13 },
    hover: 4.2, hop: 0, scale: 1.2,
    breath: { every: 3.4, color: [0xff7a2f, 0xffd35c], speed: 2.4, gravity: -2, size: 0.42, at: [0, 1.78, 1.3] },
  },
};

/** @param {number} x @param {number} y @param {number} z */
function cheeks(x, y, z) {
  return [-1, 1].map((s) => part(sphere(0.12, 8, 6), 0xff8fa8, { at: [s * x, y, z], size: [1.1, 0.7, 0.5], glow: 0.15 }));
}

/** Bat-like membrane, one side. @param {number} side */
function wing(side) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(side * 0.8, 0.62);
  shape.lineTo(side * 1.6, 0.5);
  shape.quadraticCurveTo(side * 1.25, 0.1, side * 1.2, -0.25);
  shape.quadraticCurveTo(side * 0.85, 0.05, side * 0.65, -0.35);
  shape.quadraticCurveTo(side * 0.4, 0, 0, -0.3);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false }).rotateY(side * 0.16);
}

/** @param {PetDef['eyes']} e */
function eyesGeometry({ z, gap, size, color = INK, glow = 0.1 }) {
  return merge(
    [-1, 1].flatMap((s) => {
      const eye = part(sphere(size, 12, 10), color, { at: [s * gap, 0, z], size: [0.85, 1.2, 0.6], glow });
      if (color !== INK) return [eye];
      return [eye, part(sphere(size * 0.36, 8, 6), 0xffffff, { at: [s * gap - size * 0.25, size * 0.45, z + size * 0.5], glow: 1 })];
    })
  );
}

/** @type {Map<string, { body: THREE.BufferGeometry, eyes: THREE.BufferGeometry, moving?: THREE.BufferGeometry }>} */
const geometries = new Map();

/** Static model, shared with the wardrobe previews. @param {string} id */
export function createPetModel(id) {
  const def = PETS[id];
  const item = itemById(id);
  if (!def || !item) return null;
  let geo = geometries.get(id);
  if (!geo) {
    geo = { body: def.body(item.colors), eyes: eyesGeometry(def.eyes), moving: def.moving?.(item.colors) };
    geometries.set(id, geo);
  }
  const root = new THREE.Group();
  const eyes = toyMesh(geo.eyes);
  eyes.position.y = def.eyes.y;
  eyes.castShadow = false;
  root.add(toyMesh(geo.body), eyes);
  /** @type {THREE.Mesh | null} */
  let moving = null;
  if (geo.moving) {
    moving = toyMesh(geo.moving);
    if (def.movingAt) moving.position.set(...def.movingAt);
    root.add(moving);
  }
  root.scale.setScalar(def.scale);
  return { def, root, eyes, moving };
}

const SPRING = 26;
const DAMPING = 8.5;
/** Further than this and the pet was teleported away from: catch up instantly. */
const LOST_DISTANCE = 70;

const target = new THREE.Vector3();
const puff = new THREE.Vector3();

/** @param {number} a @param {number} b @param {number} k */
function turnToward(a, b, k) {
  const d = THREE.MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;
  return a + d * k;
}

/** One live pet following one owner. */
export class Pet {
  /** @param {string} id @param {THREE.Object3D} owner @param {THREE.Scene} scene */
  constructor(id, owner, scene) {
    const model = createPetModel(id);
    if (!model) throw new Error(`unknown pet ${id}`);
    const { def, root, eyes, moving } = model;
    this.def = def;
    this.root = root;
    this.eyes = eyes;
    this.moving = moving;
    this.owner = owner;
    this.velocity = new THREE.Vector3();
    this.position = owner.position.clone();
    this.position.x += 3;
    this.position.y += def.hover;
    this.stride = Math.random() * 10;
    this.blinkIn = 1 + Math.random() * 3;
    this.breathIn = def.breath ? def.breath.every : Infinity;
    this.idleFor = 0;
    scene.add(root);
  }

  /** @param {number} t @param {number} delta @param {THREE.Vector3} eye - camera position */
  update(t, delta, eye) {
    const { def, owner, position, velocity, root } = this;
    const yaw = owner.rotation.y;
    // Behind the shoulder on the move, out in front to be looked at when resting.
    const ahead = this.idleFor > 1.2 ? 2.6 : -3;
    const side = 4.6;
    target.set(
      owner.position.x - Math.cos(yaw) * side + Math.sin(yaw) * ahead,
      owner.position.y + def.hover + (def.hover ? Math.sin(t * 1.9 + this.stride) * 0.35 : 0),
      owner.position.z + Math.sin(yaw) * side + Math.cos(yaw) * ahead
    );
    if (position.distanceToSquared(target) > LOST_DISTANCE * LOST_DISTANCE) {
      position.copy(target);
      velocity.set(0, 0, 0);
    }
    const damp = Math.exp(-DAMPING * delta);
    velocity.x = (velocity.x + (target.x - position.x) * SPRING * delta) * damp;
    velocity.y = (velocity.y + (target.y - position.y) * SPRING * delta) * damp;
    velocity.z = (velocity.z + (target.z - position.z) * SPRING * delta) * damp;
    position.addScaledVector(velocity, delta * 2.4);

    const speed = Math.hypot(velocity.x, velocity.z);
    const energy = Math.min(1, speed / 14);
    this.idleFor = energy < 0.12 ? this.idleFor + delta : 0;

    const heading = energy > 0.25
      ? Math.atan2(velocity.x, velocity.z)
      : Math.atan2(eye.x - position.x, eye.z - position.z);
    root.rotation.y = turnToward(root.rotation.y, heading, 1 - Math.exp(-7 * delta));

    if (def.hop) this.walk(t, delta, energy);
    else this.float(t, energy);
    this.blink(delta);
    if (this.moving && def.move) def.move(this.moving, t + this.stride, energy);
    this.breathe(delta);
  }

  /** @param {number} t @param {number} delta @param {number} energy */
  walk(t, delta, energy) {
    const { def, root, position } = this;
    // An occasional hop on the spot, so resting never looks frozen.
    const bored = this.idleFor > 2 && (t + this.stride) % 4.5 < 0.5;
    this.stride += delta * (7 + energy * 5) * (energy > 0.12 || bored ? 1 : 0);
    const wave = Math.abs(Math.sin(this.stride));
    const lively = energy > 0.12 ? 0.45 + energy * 0.55 : bored ? 0.5 : 0;
    const lift = wave * def.hop * lively;
    const squash = lively ? (wave - 0.5) * 0.3 * lively : Math.sin(t * 2.6 + this.stride) * 0.03;
    root.position.set(position.x, position.y + lift, position.z);
    root.scale.set(def.scale * (1 - squash * 0.6), def.scale * (1 + squash), def.scale * (1 - squash * 0.6));
    root.rotation.x = 0;
  }

  /** @param {number} t @param {number} energy */
  float(t, energy) {
    const { root, position, velocity } = this;
    root.position.copy(position);
    root.rotation.x = THREE.MathUtils.clamp(-velocity.y * 0.03, -0.5, 0.5) + energy * 0.12;
    root.rotation.z = Math.sin(t * 1.3 + this.stride) * 0.07;
  }

  /** @param {number} delta */
  blink(delta) {
    this.blinkIn -= delta;
    if (this.blinkIn < -0.14) this.blinkIn = Math.random() < 0.2 ? 0.12 : 1.6 + Math.random() * 3.4;
    this.eyes.scale.y = this.blinkIn < 0 ? 0.12 : 1;
  }

  /** @param {number} delta */
  breathe(delta) {
    const { breath, scale } = this.def;
    if (!breath) return;
    this.breathIn -= delta;
    if (this.breathIn > 0) return;
    this.breathIn = breath.every * (0.7 + Math.random() * 0.6);
    puff.set(...breath.at).multiplyScalar(scale).applyEuler(this.root.rotation).add(this.root.position);
    burst({ position: puff, count: 7, color: breath.color, speed: breath.speed, size: breath.size, life: 0.9, gravity: breath.gravity, spread: 0.2 });
  }

  dispose() {
    this.root.removeFromParent();
  }
}
