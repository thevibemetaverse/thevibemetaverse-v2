// @ts-check
import * as THREE from 'three';
import { patchLoad } from './load-field.js';
import { J } from './avatar-poses.js';
import { dye, join } from './trinkets.js';
import { WARDROBE } from '../shared/clothes.js';

/**
 * Things worn over your clothes: hats, glasses, what hangs round your neck or off your shoulder. Each is made in the
 * Explorer's resting shape (10 tall, facing +Z) and hung on one bone, so it goes wherever that bone goes.
 */

const { PI } = Math;
const box = (w = 1, h = 1, d = 1, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const tube = (top = 1, bottom = 1, h = 1, seg = 14, open = false) => new THREE.CylinderGeometry(top, bottom, h, seg, 1, open);
const orb = (r = 1, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const lathe = (/** @type {number[][]} */ profile, seg = 28) => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg);
/** A strap: a round line through points. @param {number[][]} points @param {number} r */
const strap = (points, r, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), closed), 44, r, 6, closed);

/** The Explorer's head: middle, half its width, and half its depth, hair and all; and where the top is. */
export const HEAD = { y: 9.32, z: -0.36, rx: 0.53, rz: 0.62, top: 10.02, eyes: 9.27, face: 0.27 };
/** The rest of them stands a little behind the middle too. */
const BODY_Z = -0.3;
/** Let out, front to back and side to side, about the middle of them. */
const fit = (/** @type {number} */ x, /** @type {number} */ z) => new THREE.Matrix4().makeTranslation(0, 0, BODY_Z * (1 - z)).scale(new THREE.Vector3(x, 1, z));
/** Straps and belts go over a coat, or sit close on a shirt. */
const OVER = fit(1.16, 1.3);
const CLOSE = fit(1, 0.9);
/** Close over the hair, from `from` radians below the crown. */
function cap(/** @type {number} */ from, grow = 0.07) {
  return new THREE.SphereGeometry(1, 30, 16, 0, PI * 2, 0, from).scale(HEAD.rx + grow, HEAD.top - HEAD.y + grow, HEAD.rz + grow).translate(0, HEAD.y, HEAD.z);
}
/** Round the head at height y. */
const band = (/** @type {number} */ y, /** @type {number} */ r, grow = 0.08) => {
  const k = Math.sqrt(Math.max(0.1, 1 - ((y - HEAD.y) / (HEAD.top - HEAD.y)) ** 2));
  return new THREE.TorusGeometry(1, r, 8, 34).rotateX(PI / 2).scale((HEAD.rx + grow) * k, 1, (HEAD.rz + grow) * k).translate(0, y, HEAD.z);
};

/** Which bone, and the shape. Name as in shared/unlocks.js. @type {Record<string, [number, () => THREE.BufferGeometry]>} */
const GEAR = {
  headphones: [J.HEAD, () => join([
    dye(new THREE.TorusGeometry(1, 0.075, 8, 30, PI).scale(HEAD.rx + 0.13, HEAD.top - HEAD.y + 0.12, 1).translate(0, HEAD.y + 0.02, HEAD.z), '#2b2e36'),
    ...[1, -1].flatMap((s) => [
      dye(tube(0.33, 0.33, 0.24, 20).rotateZ(PI / 2).translate(s * (HEAD.rx + 0.12), HEAD.y - 0.06, HEAD.z), '#2b2e36'),
      dye(tube(0.2, 0.2, 0.05, 16).rotateZ(PI / 2).translate(s * (HEAD.rx + 0.25), HEAD.y - 0.06, HEAD.z), '#ff9a90', 1.3),
    ]),
  ])],
  beanie: [J.HEAD, () => {
    const parts = [dye(cap(1.36, 0.1), '#5b6b52'), dye(band(HEAD.y + 0.2, 0.12, 0.1), '#4b5a44'), dye(orb(0.13).translate(0, HEAD.top + 0.15, HEAD.z), '#4b5a44')];
    return join(parts).applyMatrix4(tip(-0.2));
  }],
  headscarf: [J.HEAD, () => join([
    dye(cap(1.42, 0.085), '#b5493a').applyMatrix4(tip(-0.2)),
    dye(band(HEAD.y + 0.14, 0.05, 0.09), '#e8d7b4').applyMatrix4(tip(-0.2)),
    dye(orb(0.17).scale(1.3, 0.85, 0.85).translate(0, HEAD.y - 0.16, HEAD.z - HEAD.rz - 0.1), '#b5493a'),
    ...[0.1, -0.14].map((x, i) => dye(new THREE.CapsuleGeometry(0.1, 0.5, 4, 8).scale(1, 1, 0.45).rotateX(0.3).rotateZ(x * 1.4).translate(x, HEAD.y - 0.56 - i * 0.06, HEAD.z - HEAD.rz - 0.2), '#a53f32')),
  ])],
  'conductor-cap': [J.HEAD, () => join([
    dye(tube(0.76, 0.7, 0.36, 28).scale(HEAD.rx + 0.18, 1, HEAD.rz + 0.16).translate(0, HEAD.y + 0.34, 0), '#14181f'),
    dye(tube(0.98, 0.76, 0.3, 28).scale(HEAD.rx + 0.18, 1, HEAD.rz + 0.16).rotateX(0.08).translate(0, HEAD.y + 0.62, 0), '#24476a'),
    dye(orb(0.98, 26, 8).scale(HEAD.rx + 0.18, 0.14, HEAD.rz + 0.16).rotateX(0.08).translate(0, HEAD.y + 0.76, 0), '#24476a'),
    dye(new THREE.CylinderGeometry(1.02, 1.08, 0.06, 24, 1, false, -0.95, 1.9).scale(HEAD.rx + 0.12, 1, HEAD.rz + 0.24).rotateX(0.24).translate(0, HEAD.y + 0.26, 0.04), '#0d0f13'),
    dye(orb(0.09, 10, 8).translate(0, HEAD.y + 0.4, HEAD.rz * 0.86 + 0.02), '#d9b25e'),
  ]).scale(1.06, 1, 1.1).translate(0, -0.06, HEAD.z - 0.07)],
  'free-cap': [J.HEAD, () => join([
    dye(cap(1.36, 0.1), '#e9e1d8'),
    dye(new THREE.CylinderGeometry(1.02, 1.04, 0.07, 26, 1, false, -0.85, 1.7).scale(HEAD.rx + 0.14, 1, HEAD.rz + 0.62).rotateX(0.12).translate(0, HEAD.y + 0.24, HEAD.z), '#e8836f'),
    dye(new THREE.TorusGeometry(0.16, 0.035, 8, 24).rotateX(-0.42).translate(0, HEAD.y + 0.46, HEAD.z + HEAD.rz * 0.84 + 0.12), '#e8836f'),
    dye(orb(0.07).translate(0, HEAD.top + 0.1, HEAD.z), '#e8836f'),
  ]).applyMatrix4(tip(-0.16))],
  'fishing-hat': [J.HEAD, () => join([
    dye(lathe([[0, 0.98], [0.5, 0.95], [0.84, 0.74], [0.98, 0.28], [1.02, 0.22], [1.5, -0.12], [1.62, -0.26], [1.58, -0.29], [1.0, 0.12]]).scale(HEAD.rx + 0.12, 0.72, HEAD.rz + 0.1).translate(0, HEAD.y + 0.3, HEAD.z), '#6b7452'),
    dye(tube(1.0, 1.04, 0.2, 28, true).scale(HEAD.rx + 0.13, 1, HEAD.rz + 0.11).translate(0, HEAD.y + 0.53, HEAD.z), '#3c4a3a'),
    // Two flies and a feather, for looks.
    dye(new THREE.ConeGeometry(0.06, 0.3, 6).rotateZ(-0.7).translate(HEAD.rx + 0.1, HEAD.y + 0.55, HEAD.z + 0.3), '#d86a4a'), dye(new THREE.ConeGeometry(0.045, 0.5, 6).rotateZ(-0.35).translate(HEAD.rx + 0.12, HEAD.y + 0.66, HEAD.z + 0.08), '#e9dfc6'),
  ])],
  glasses: [J.HEAD, () => join([1, -1].flatMap((s) => [
    dye(new THREE.TorusGeometry(0.17, 0.028, 8, 24).translate(s * 0.23, HEAD.eyes, HEAD.face + 0.08), '#5d3a24'),
    dye(box(0.028, 0.04, 0.62, s * (HEAD.rx - 0.06), HEAD.eyes + 0.04, HEAD.face - 0.25), '#5d3a24'),
    dye(box(0.13, 0.03, 0.03, s * 0.43, HEAD.eyes + 0.04, HEAD.face + 0.06), '#5d3a24'),
  ]).concat(dye(box(0.13, 0.03, 0.03, 0, HEAD.eyes + 0.04, HEAD.face + 0.1), '#5d3a24')))],
  mask: [J.HEAD, () => join([
    ...[1, -1].map((s) => dye(orb(0.27, 18, 12).scale(1.05, 0.74, 0.36).rotateY(s * 0.28).translate(s * 0.21, HEAD.eyes + 0.4, HEAD.face - 0.09), '#2f3a5c')),
    dye(band(HEAD.eyes + 0.4, 0.045, 0.05), '#d8cdb8'),
    // Two shut eyes, embroidered.
    ...[1, -1].map((s) => dye(new THREE.TorusGeometry(0.1, 0.017, 6, 14, PI).rotateZ(PI).translate(s * 0.22, HEAD.eyes + 0.42, HEAD.face + 0.03), '#e9dcc0')),
  ])],
  key: [J.CHEST, () => join([
    dye(strap([[-0.5, 8.12, -0.05], [-0.36, 7.7, 0.62], [0, 7.02, 0.86], [0.36, 7.7, 0.62], [0.5, 8.12, -0.05]], 0.032), '#3a2a20'),
    dye(new THREE.TorusGeometry(0.12, 0.036, 8, 18).translate(0, 6.9, 0.9), '#d0a04e'), dye(box(0.066, 0.42, 0.06, 0, 6.6, 0.9), '#d0a04e'), dye(box(0.17, 0.06, 0.06, 0.07, 6.44, 0.9), '#d0a04e'), dye(box(0.13, 0.06, 0.06, 0.06, 6.56, 0.9), '#d0a04e'),
  ])],
  whistle: [J.CHEST, () => join([
    dye(strap([[-0.5, 8.12, -0.05], [-0.36, 7.7, 0.62], [0, 7.02, 0.86], [0.36, 7.7, 0.62], [0.5, 8.12, -0.05]], 0.036), '#8d2f2a'),
    dye(tube(0.15, 0.15, 0.16, 18).rotateZ(PI / 2).translate(0, 6.8, 0.92), '#d9dde0'), dye(box(0.13, 0.1, 0.3, 0, 6.89, 1.02), '#d9dde0'),
  ])],
  satchel: [J.HIPS, () => join([
    dye(box(0.44, 0.96, 1.24, 1.12, 4.9, -0.05), '#7a5233'), dye(box(0.1, 0.54, 1.3, 1.36, 5.16, -0.05), '#8d623e'), dye(box(0.05, 0.16, 0.16, 1.43, 4.94, -0.05), '#d0a04e'),
    dye(strap([[1.1, 5.3, 0.42], [0.62, 6.1, 0.86], [-0.2, 7.2, 0.86], [-0.72, 8.1, 0.2], [-0.62, 7.7, -0.6], [0.1, 6.6, -0.78], [0.9, 5.5, -0.5]], 0.055), '#6a452a'),
  ])],
  toolbelt: [J.HIPS, () => join([
    dye(tube(0.98, 1, 0.24, 30, true).scale(1, 1, 0.7).translate(0, 5.62, 0.02), '#6d4a2c'),
    ...[[0.98, 0.2], [-0.98, 0.1]].flatMap(([x, z]) => [dye(box(0.36, 0.6, 0.5, x, 5.22, z), '#85592f'), dye(box(0.4, 0.16, 0.54, x, 5.48, z), '#6d4a2c')]),
    dye(tube(0.045, 0.045, 0.9, 8).translate(1.02, 5.6, 0.2), '#c0392f'), dye(box(0.1, 0.16, 0.5, -1.0, 5.86, 0.1), '#aeb4b9'), dye(tube(0.05, 0.05, 0.6, 8).translate(-1.0, 5.6, 0.1), '#a07a4c'),
    dye(box(0.3, 0.26, 0.06, 0, 5.62, 0.74), '#d0a04e'),
  ])],
  broom: [J.CHEST, () => {
    const g = join([
      dye(tube(0.075, 0.075, 7.6, 10), '#93704a'),
      dye(new THREE.ConeGeometry(0.62, 1.5, 14).scale(1.3, 1, 0.5).translate(0, 4.4, 0).rotateZ(PI).translate(0, 8.6, 0), '#c2a362'),
      dye(tube(0.2, 0.34, 0.34, 12).scale(1.2, 1, 0.7).rotateZ(PI).translate(0, 3.6, 0), '#7c2f2a'),
    ]);
    return join([
      g.rotateZ(0.62).translate(0.1, 7, -0.92),
      dye(strap([[0.75, 8.05, -0.2], [0.35, 7.5, 0.78], [-0.5, 6.4, 0.84], [-0.92, 5.9, 0], [-0.4, 6.4, -0.86], [0.5, 7.6, -0.8]], 0.05, true), '#4f3826'),
    ]);
  }],
};
/** Tipped back a little, the way a hat sits. */
function tip(/** @type {number} */ by) {
  return new THREE.Matrix4().makeTranslation(0, HEAD.y, HEAD.z).multiply(new THREE.Matrix4().makeRotationX(by)).multiply(new THREE.Matrix4().makeTranslation(0, -HEAD.y, -HEAD.z));
}

/** @type {Map<string, THREE.BufferGeometry>} */
const made = new Map();
/** @type {THREE.Material | null} */
let cloth = null;

/**
 * Remember how each bone sat in the resting shape, so a thing made for that shape can be hung on it later, mid-stride.
 * @param {import('./avatar-rig.js').Avatar} avatar - just made, not posed yet
 */
export function measure(avatar) {
  /** @type {Record<number, { node: THREE.Object3D, rest: THREE.Matrix4 }>} */
  const pegs = {};
  const up = avatar.root.matrixWorld.clone().invert();
  for (const { joint, node } of avatar.bones) {
    if (joint === J.HEAD || joint === J.CHEST || joint === J.HIPS) pegs[joint] = { node, rest: up.clone().multiply(node.matrixWorld).invert() };
  }
  avatar.root.userData.pegs = pegs;
}

/** Put on whatever `look` says, and take off the rest. @param {THREE.Object3D} root - an avatar's @param {number[]} look */
export function gearUp(root, look) {
  const { pegs } = root.userData;
  if (!pegs) return; // not the Explorer: nobody's measured it
  for (const mesh of root.userData.gear ?? []) mesh.removeFromParent();
  root.userData.gear = [];
  WARDROBE.forEach(({ options }, i) => {
    const item = options[look[i]]?.item ?? '';
    const gear = GEAR[item];
    const peg = gear && pegs[gear[0]];
    if (!peg) return;
    let geo = made.get(item);
    if (!geo) {
      geo = gear[1]();
      if (gear[0] !== J.HEAD) geo.translate(0, 0, BODY_Z);
      made.set(item, geo);
    }
    cloth ??= patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, side: THREE.DoubleSide }), true);
    const mesh = new THREE.Mesh(geo, cloth);
    mesh.name = `worn:${item}`;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(peg.rest);
    if (gear[0] !== J.HEAD) mesh.matrix.multiply(look[0] ? OVER : CLOSE);
    peg.node.add(mesh);
    root.userData.gear.push(mesh);
  });
}
export const GEAR_ITEMS = Object.keys(GEAR);
