// @ts-check
/** Things the Ward keeps to itself: a radio, a fallen letter, and somebody small who doesn't like to be chased. */
import * as THREE from 'three';
import { state } from '../state.js';
import { addCarryable } from '../carry.js';
import { playSfx } from '../audio.js';
import { BIOME } from '../../shared/land.js';
import { UPPER, VIEW_ROOF, WARD } from './neon-ward-plan.js';
import { uniforms } from './neon-ward-glsl.js';
import { trainZ } from './neon-ward-train.js';

const lit = (/** @type {THREE.ColorRepresentation} */ c, power = 3) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: power });
const matte = (/** @type {THREE.ColorRepresentation} */ c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 });
const add = (/** @type {THREE.Object3D} */ to, /** @type {THREE.BufferGeometry} */ g, /** @type {THREE.Material} */ m, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  to.add(mesh);
  return mesh;
};

/** @type {THREE.Group | null} */
let radio = null;
/** Where the radio is, for whoever is mixing the music. */
export const radioAt = () => radio?.position ?? null;

function createRadio() {
  const r = new THREE.Group();
  add(r, new THREE.BoxGeometry(2.6, 1.5, 0.9), matte(0x7a2a20), 0, 0.75);
  add(r, new THREE.CylinderGeometry(0.52, 0.52, 0.1, 18).rotateX(Math.PI / 2), matte(0x1a1a1c), -0.6, 0.72, 0.46);
  add(r, new THREE.BoxGeometry(0.95, 0.3, 0.06), lit(0xffa040, 1.6), 0.62, 1.08, 0.46);
  add(r, new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5).rotateZ(-0.5), matte(0xa8adb0), 1.5, 2.3);
  // Turned towards the sofa, next to the lamp.
  r.position.set(WARD.x + 58.6, VIEW_ROOF + 1.95, WARD.z + 106.8);
  r.rotation.y = 1.2;
  return r;
}

/** One stroke of a sign that came down years ago and never went out. */
function createLetter() {
  const l = new THREE.Group();
  const tube = lit(0xff2b1f, 3.6);
  const bend = (/** @type {number[][]} */ pts) => add(l, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom', 0.08), 26, 0.13, 7), tube);
  bend([[-0.9, 0.1], [-0.9, 3.2]]);
  bend([[0.9, 0.1], [0.9, 3.2]]);
  bend([[-0.9, 1.7], [0.9, 1.7], [1.3, 1.2]]);
  l.position.set(WARD.x - 233, 0.9, WARD.z + 14.8);
  l.rotation.set(0, 0.5, 0.35);
  return l;
}

// -- The cat --

const SPOTS = [
  [46, 2.6, -40, 1.4], [-11, 12.75, 35, 2.8], [-116, 7.1, 2, 0.4], [60, UPPER + 2.6, -86, 0], [66, VIEW_ROOF + 2.1, 101, -1.6], [-219, 6.7, 2.6, 1.8],
];
const PATIENCE_S = 5;
/** @type {{ root: THREE.Group, tail: THREE.Object3D[], legs: THREE.Object3D[], head: THREE.Group, spot: number, still: number, walked: number, gone: boolean } | null} */
let cat = null;

function createCat() {
  const fur = matte(0x121215);
  const root = new THREE.Group();
  add(root, new THREE.CapsuleGeometry(0.36, 1, 4, 10).rotateX(Math.PI / 2), fur, 0, 0.95, 0);
  const head = new THREE.Group();
  head.position.set(0, 1.42, 0.86);
  add(head, new THREE.SphereGeometry(0.36, 12, 10), fur);
  for (const s of [-1, 1]) {
    add(head, new THREE.ConeGeometry(0.13, 0.3, 4), fur, s * 0.2, 0.36, 0).rotation.z = -s * 0.2;
    add(head, new THREE.SphereGeometry(0.055, 8, 6), lit(0xd8ff7a, 2.2), s * 0.14, 0.06, 0.32);
  }
  root.add(head);
  const legs = [[-0.2, 0.55], [0.2, 0.55], [-0.2, -0.5], [0.2, -0.5]].map(([x, z]) => {
    const g = new THREE.Group();
    g.position.set(x, 0.8, z);
    add(g, new THREE.CylinderGeometry(0.09, 0.07, 0.8, 6), fur, 0, -0.4);
    root.add(g);
    return g;
  });
  /** @type {THREE.Object3D[]} */
  const tail = [];
  let end = /** @type {THREE.Object3D} */ (root);
  for (let i = 0; i < 5; i++) {
    const j = new THREE.Group();
    j.position.set(0, i ? 0.34 : 1.05, i ? 0 : -0.75);
    add(j, new THREE.CylinderGeometry(0.06, 0.07, 0.36, 6), fur, 0, 0.17);
    end.add(j);
    tail.push(j);
    end = j;
  }
  return { root, tail, legs, head, spot: 0, still: 0, walked: 0, gone: false };
}

function settle(/** @type {number} */ i) {
  if (!cat) return;
  const [x, y, z, face] = SPOTS[i];
  cat.spot = i;
  cat.still = 0;
  cat.root.position.set(WARD.x + x, y, WARD.z + z);
  cat.root.rotation.y = face;
}

let trainHere = false;
let purr = 0;

/** It moves house whenever a train goes over. Stand near it and do nothing, and it may come to you. */
function updateCat(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!cat || !p) return;
  const passing = trainZ() !== null;
  const { root } = cat;
  const dx = p.x - root.position.x;
  const dz = p.z - root.position.z;
  const d = Math.hypot(dx, dz);
  if (passing && !trainHere && d > 60) settle((cat.spot + 1 + Math.floor(Math.random() * (SPOTS.length - 1))) % SPOTS.length);
  trainHere = passing;
  root.visible = d < 260;
  if (!root.visible) return;
  const t = uniforms.uTime.value;
  const speed = Math.hypot(state.playerVel.x, state.playerVel.z);
  const level = Math.abs(p.y - root.position.y) < 9;
  cat.still = d < 26 && level && speed < 1 ? cat.still + delta : 0;
  let pace = 0;
  let face = root.rotation.y;
  if (cat.still > PATIENCE_S && d > 3.4) {
    pace = 7;
    face = Math.atan2(dx, dz);
  } else if (d < 9 && speed > 20) {
    // Not like that.
    pace = 34;
    face = Math.atan2(-dx, -dz);
  }
  if (pace) {
    root.position.x += Math.sin(face) * pace * delta;
    root.position.z += Math.cos(face) * pace * delta;
    const floor = level ? Math.min(root.position.y, p.y + 0.05) : root.position.y;
    root.position.y += (floor - root.position.y) * Math.min(1, delta * 6);
  } else if (cat.still > PATIENCE_S && (purr -= delta) < 0) {
    purr = 1.1;
    playSfx('lantern', { position: root.position, volume: 0.25, pitch: 0.25 });
  }
  root.rotation.y += Math.atan2(Math.sin(face - root.rotation.y), Math.cos(face - root.rotation.y)) * Math.min(1, delta * 7);
  cat.walked += pace * delta;
  cat.legs.forEach((l, i) => { l.rotation.x = pace ? Math.sin(cat ? cat.walked * 2.4 + (i % 3 ? Math.PI : 0) : 0) * 0.6 : 0; });
  cat.tail.forEach((j, i) => j.rotation.set(-0.5 + i * 0.25, 0, Math.sin(t * 1.4 - i * 0.7) * 0.22));
  const look = Math.atan2(dx, dz) - root.rotation.y;
  const turn = Math.atan2(Math.sin(look), Math.cos(look));
  cat.head.rotation.y += ((d < 40 ? Math.max(-1.2, Math.min(1.2, turn)) : Math.sin(t * 0.3) * 0.7) - cat.head.rotation.y) * Math.min(1, delta * 3);
}

export function initFinds(/** @type {THREE.Group} */ root) {
  radio = createRadio();
  const letter = createLetter();
  cat = createCat();
  settle(Math.floor(Math.random() * SPOTS.length));
  // Carried things can leave the Ward, so they hang from the scene, not from the streets.
  state.scene?.add(radio, letter);
  root.add(cat.root);
  addCarryable({ id: 'ward-radio', object: radio, label: 'Pick up the radio', biome: BIOME.NEON });
  addCarryable({ id: 'ward-letter', object: letter, label: 'Pick up the letter', biome: BIOME.NEON });
}

export const updateFinds = updateCat;
