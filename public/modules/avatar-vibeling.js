// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLAYER_TARGET_HEIGHT } from './constants.js';
import { ball, createRig, limb } from './avatar-parts.js';

/**
 * The Vibeling: a small round character built entirely in code, one of the avatars in
 * the picker. It needs no download, so it also steps in if a model file can't be loaded.
 * Each person has their own two-tone suit.
 *
 * Bone names match the Mixamo convention so rigs and hats find the same joints.
 */

/** What a part is painted with. */
const SLOT = { BODY: 0, ACCENT: 1, TRIM: 2, VISOR: 3, LIGHT: 4, EYES: 5 };
const TRIM = 0xeef0ff;
const VISOR = 0x1b1430;
const EYES = 0xbdf4ff;
const GLOW = 1.6;

/** Suit colours: [body, accent, light]. Nothing near a skin tone, or it stops reading as a suit. */
const SUITS = [
  [0x0fa89c, 0xffc21f, 0xffe27a], // teal, sunflower
  [0x7440ee, 0x62efc0, 0x9dffdc], // violet, mint
  [0x2a55ea, 0xff5545, 0xff9a7a], // cobalt, coral red
  [0x3fd99b, 0x5a35d0, 0xc3a8ff], // mint, violet
  [0xffbe14, 0x2c4bd6, 0x8fd0ff], // sunflower, cobalt
  [0xee3a34, 0x4fe3e6, 0xa6fbff], // coral red, aqua
  [0x2fa8ff, 0xffd01f, 0xffe98a], // sky, yellow
  [0xa57bff, 0x33207a, 0xffb0f4], // lilac, indigo
  [0x37334d, 0xb4f22f, 0xd9ff7a], // charcoal, lime
  [0x37334d, 0xff3f98, 0xff9ccb], // charcoal, magenta
  [0x24307c, 0x43d6ff, 0xa4f0ff], // navy, sky
  [0x0c7f8f, 0xff6a3a, 0xffc07a], // deep teal, orange
];

/** [name, parent, x, y, z] — y is absolute height, the rest relative to the body axis. */
const BONES = /** @type {const} */ ([
  ['Hips', '', 0, 2.75, 0],
  ['Spine', 'Hips', 0, 3.2, 0],
  ['Spine2', 'Spine', 0, 4.1, 0],
  ['Neck', 'Spine2', 0, 5.0, 0],
  ['Head', 'Neck', 0, 5.3, 0],
  ['LeftArm', 'Spine2', 1.3, 4.75, 0],
  ['LeftForeArm', 'LeftArm', 1.5, 3.75, 0],
  ['LeftHand', 'LeftForeArm', 1.6, 2.85, 0],
  ['RightArm', 'Spine2', -1.3, 4.75, 0],
  ['RightForeArm', 'RightArm', -1.5, 3.75, 0],
  ['RightHand', 'RightForeArm', -1.6, 2.85, 0],
  ['LeftUpLeg', 'Hips', 0.72, 2.6, 0],
  ['LeftLeg', 'LeftUpLeg', 0.72, 1.6, 0],
  ['LeftFoot', 'LeftLeg', 0.72, 0.6, 0],
  ['RightUpLeg', 'Hips', -0.72, 2.6, 0],
  ['RightLeg', 'RightUpLeg', -0.72, 1.6, 0],
  ['RightFoot', 'RightLeg', -0.72, 0.6, 0],
  ['Antenna', 'Head', 0, 9.4, 0],
  ['Scarf1', 'Spine2', -0.95, 5.1, -1.2],
  ['Scarf2', 'Scarf1', -1.05, 4.3, -1.3],
  ['Scarf3', 'Scarf2', -1.15, 3.5, -1.4],
]);
const rig = createRig(BONES);
const { part } = rig;

/** @type {THREE.BufferGeometry | null} */
let sharedGeometry = null;

function buildGeometry() {
  const { BODY, ACCENT, VISOR: LENS, LIGHT } = SLOT;
  const WHITE = SLOT.TRIM;
  const lit = [
    part(ball(1.62, 0, 3.75, 0, 1, 1.02, 0.86), 'Spine', BODY),
    part(ball(1.45, 0, 4.4, 0, 1, 0.9, 0.86), 'Spine2', BODY),
    part(ball(1.02, 0, 3.55, 0.72, 1, 1.05, 0.84), 'Spine', WHITE),
    part(ball(2.35, 0, 7.35, 0, 1.06, 0.93, 0.98), 'Head', BODY),
    // Hood seam, over the crown and down the back.
    part(new THREE.TorusGeometry(2.3, 0.13, 6, 40).rotateY(Math.PI / 2).scale(1, 0.95, 1).translate(0, 7.35, 0), 'Head', ACCENT),
    // Visor: a dark lens in a bright rim, set into the front of the head.
    part(ball(2.0, 0, 7.2, 1.05, 1.0, 0.77, 0.79), 'Head', ACCENT),
    part(ball(1.88, 0, 7.2, 1.05, 1.0, 0.76, 0.86), 'Head', LENS),
    part(limb(0.1, 0, 10.05, 0, 9.4), 'Antenna', ACCENT),
    // Glider pack: a shell between two little boosters.
    part(new THREE.CapsuleGeometry(0.82, 0.5, 6, 16).scale(1.05, 1, 0.75).translate(0, 4.0, -1.55), 'Spine2', WHITE),
    part(new THREE.TorusGeometry(0.42, 0.12, 8, 20).translate(0, 4.15, -2.12), 'Spine2', ACCENT),
    // Scarf: a snug ring, and a tail in three swaying lengths.
    part(new THREE.TorusGeometry(1.22, 0.36, 10, 28).rotateX(Math.PI / 2).scale(1, 1, 0.92).translate(0, 5.12, 0), 'Spine2', ACCENT),
  ];
  const glowing = [
    part(ball(0.32, 0, 10.2, 0), 'Antenna', LIGHT),
    part(ball(0.36, 0, 4.15, -2.12, 1, 1, 0.45), 'Spine2', LIGHT),
  ];
  for (let i = 1; i <= 3; i++) {
    const [name, , x, y, z] = /** @type {typeof BONES[number]} */ (BONES.find((b) => b[0] === `Scarf${i}`));
    lit.push(part(new THREE.CapsuleGeometry(0.36 + i * 0.05, 0.6, 4, 12).scale(1, 1, 0.36).translate(x, y - 0.4, z), name, ACCENT));
  }
  for (const side of [1, -1]) {
    const s = side > 0 ? 'Left' : 'Right';
    lit.push(
      part(limb(0.5, side * 1.35, 4.7, side * 1.5, 3.85), `${s}Arm`, BODY),
      part(limb(0.46, side * 1.5, 3.75, side * 1.6, 3.2), `${s}ForeArm`, BODY),
      part(limb(0.64, side * 0.72, 2.6, side * 0.72, 1.8), `${s}UpLeg`, BODY),
      part(limb(0.58, side * 0.72, 1.6, side * 0.72, 0.95), `${s}Leg`, BODY),
      part(ball(0.62, side * 1.62, 2.75, 0), `${s}Hand`, ACCENT),
      part(ball(0.78, side * 0.74, 0.5, 0.28, 0.92, 0.64, 1.35), `${s}Foot`, ACCENT),
      // Headphones: a disc with a pale cap.
      part(new THREE.CylinderGeometry(0.62, 0.74, 0.4, 20).rotateZ(-side * Math.PI / 2).translate(side * 2.5, 7.35, 0), 'Head', ACCENT),
      part(ball(0.44, side * 2.68, 7.35, 0, 0.4, 1, 1), 'Head', WHITE),
      part(new THREE.CapsuleGeometry(0.3, 0.7, 4, 12).translate(side * 0.98, 3.75, -1.6), 'Spine2', BODY),
    );
    glowing.push(
      part(ball(0.34, side * 0.7, 7.28, 2.56, 0.78, 1.3, 0.4), 'Head', SLOT.EYES),
      part(ball(0.25, side * 0.98, 3.1, -1.6), 'Spine2', LIGHT),
    );
  }
  const groups = [lit, glowing].map((parts) => /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)));
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(groups, true));
}

function suitIndex(/** @type {string} */ seed) {
  let h = 7;
  for (const ch of seed) h = Math.imul(h ^ /** @type {number} */ (ch.codePointAt(0)), 0x01000193) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) % SUITS.length;
}

/** @type {Map<number, THREE.BufferGeometry>} */
const suits = new Map();

/** The shared shape painted in one suit's colours; everyone wearing that suit draws the same one. */
function suitGeometry(/** @type {string} */ seed) {
  const index = suitIndex(seed);
  let geo = suits.get(index);
  if (geo) return geo;
  sharedGeometry ??= buildGeometry();
  const [body, accent, light] = SUITS[index];
  const palette = [body, accent, TRIM, VISOR, light, EYES].map((hex) => new THREE.Color(hex));
  palette[SLOT.LIGHT].multiplyScalar(GLOW);
  palette[SLOT.EYES].multiplyScalar(GLOW);
  const { slot, ...shape } = sharedGeometry.attributes;
  const colors = new Float32Array(slot.count * 3);
  for (let i = 0; i < slot.count; i++) palette[slot.getX(i)].toArray(colors, i * 3);
  geo = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(shape)) geo.setAttribute(name, attribute);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(sharedGeometry.index);
  for (const g of sharedGeometry.groups) geo.addGroup(g.start, g.count, g.materialIndex);
  suits.set(index, geo);
  return geo;
}

const materials = [
  new THREE.MeshLambertMaterial({ vertexColors: true }),
  new THREE.MeshBasicMaterial({ vertexColors: true }),
];

/** @param {string} seed - picks the suit: a public id, or a name until that's known @returns {THREE.Object3D} PLAYER_TARGET_HEIGHT tall, feet at y = 0 */
export function createVibeling(seed) {
  const model = rig.skin(suitGeometry(seed), materials);
  model.name = 'vibeling';
  model.scale.setScalar(PLAYER_TARGET_HEIGHT / 10.5);
  return model;
}

/** Change suits once a better seed is known. Other avatars are left alone. */
export function tintVibeling(/** @type {THREE.Object3D} */ root, /** @type {string} */ seed) {
  const model = root.getObjectByName('vibeling');
  const mesh = model?.children.find((o) => /** @type {any} */ (o).isSkinnedMesh);
  if (mesh) /** @type {THREE.SkinnedMesh} */ (mesh).geometry = suitGeometry(seed);
}

/**
 * Secondary motion: the scarf streams out behind and the antenna whips against the movement.
 * @param {THREE.Object3D} model
 * @returns {(motion: import('./avatar-rig.js').Avatar['motion'], t: number, dt: number) => void}
 */
export function createSway(model) {
  const bone = (/** @type {string} */ name) => /** @type {THREE.Object3D} */ (model.getObjectByName(name));
  const scarf = [bone('Scarf1'), bone('Scarf2'), bone('Scarf3')];
  const antenna = bone('Antenna');
  let lift = 0;
  let side = 0;
  let whip = 0;
  let whipVel = 0;
  return ({ speed, vy, turn }, t, dt) => {
    const rush = Math.min(speed / 45, 1.3);
    const goal = Math.min(1.5, rush + Math.max(0, -vy) / 40);
    lift += (goal - lift) * (1 - Math.exp(-7 * dt));
    side += (turn * 0.16 - side) * (1 - Math.exp(-6 * dt));
    const flutter = 0.05 + lift * 0.13;
    scarf.forEach((b, i) => {
      const wave = t * (2.2 + lift * 9) - i * 1.1;
      b.rotation.set(0.1 + lift * (i ? 0.1 : 0.72) + Math.sin(wave) * flutter, 0, side + Math.sin(wave * 0.7) * flutter);
    });
    const steps = Math.max(1, Math.ceil(dt * 90));
    for (let i = 0; i < steps; i++) {
      whipVel += ((-rush * 0.4 + vy * 0.004 - whip) * 190 - whipVel * 7) * (dt / steps);
      whip += whipVel * (dt / steps);
    }
    antenna.rotation.set(THREE.MathUtils.clamp(whip, -0.8, 0.8) + Math.sin(t * 1.9) * 0.05, 0, side * 0.7);
  };
}
