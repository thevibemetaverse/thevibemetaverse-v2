// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLAYER_TARGET_HEIGHT } from './constants.js';

/**
 * The Vibeling: a small round character built entirely in code, and what everyone is
 * until they pick something else. It needs no download, so it also stands in while the
 * model file of another avatar loads. Each person has their own colour.
 *
 * Bone names match the Mixamo convention so rigs and hats find the same joints.
 */

const CREAM = 0xfff1df;
const VISOR = 0x1b1430;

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
]);
/** @type {Map<string, number>} */
const boneIndex = new Map(BONES.map(([name], i) => [name, i]));

/** @type {THREE.BufferGeometry | null} */
let sharedGeometry = null;

/** Rigidly bind a part to one bone and give it a flat colour. */
function part(/** @type {THREE.BufferGeometry} */ geo, /** @type {string} */ bone, /** @type {number} */ color, glow = 1) {
  const n = geo.attributes.position.count;
  const c = new THREE.Color(color).multiplyScalar(glow);
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    skinIndex[i * 4] = /** @type {number} */ (boneIndex.get(bone));
    skinWeight[i * 4] = 1;
    c.toArray(colors, i * 3);
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute('uv');
  return geo;
}

const ball = (/** @type {number} */ r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.SphereGeometry(r, r > 1 ? 32 : 14, r > 1 ? 22 : 10).scale(sx, sy, sz).translate(x, y, z);

/** Capsule between two heights, leaning from x0 (top) to x1 (bottom). */
function limb(/** @type {number} */ r, /** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  return new THREE.CapsuleGeometry(r, len, 5, 12)
    .rotateZ(Math.atan2(x1 - x0, y0 - y1))
    .translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
}

function buildGeometry() {
  const WHITE = 0xffffff;
  /** Tinted by the player's colour. */
  const tinted = [
    part(ball(1.62, 0, 3.75, 0, 1, 1.02, 0.86), 'Spine', WHITE),
    part(ball(1.45, 0, 4.4, 0, 1, 0.9, 0.86), 'Spine2', WHITE),
    part(ball(2.35, 0, 7.35, 0, 1.06, 0.93, 0.98), 'Head', WHITE),
    part(limb(0.09, 0, 10.05, 0, 9.4), 'Head', WHITE),
  ];
  const fixed = [
    part(ball(1.02, 0, 3.55, 0.72, 1, 1.05, 0.84), 'Spine', CREAM),
    // Visor: a dark lens set into the front of the head.
    part(ball(1.88, 0, 7.2, 1.05, 1.0, 0.76, 0.86), 'Head', VISOR),
    part(ball(0.42, 2.45, 7.35, 0, 0.55, 1.2, 1.2), 'Head', CREAM),
    part(ball(0.42, -2.45, 7.35, 0, 0.55, 1.2, 1.2), 'Head', CREAM),
  ];
  const glowing = [
    part(ball(0.3, 0, 10.2, 0), 'Head', 0xffd977, 1.7),
  ];
  for (const side of [1, -1]) {
    const s = side > 0 ? 'Left' : 'Right';
    tinted.push(
      part(limb(0.5, side * 1.35, 4.7, side * 1.5, 3.85), `${s}Arm`, WHITE),
      part(limb(0.46, side * 1.5, 3.75, side * 1.6, 3.2), `${s}ForeArm`, WHITE),
      part(limb(0.64, side * 0.72, 2.6, side * 0.72, 1.8), `${s}UpLeg`, WHITE),
      part(limb(0.58, side * 0.72, 1.6, side * 0.72, 0.95), `${s}Leg`, WHITE),
    );
    fixed.push(
      part(ball(0.62, side * 1.62, 2.75, 0), `${s}Hand`, CREAM),
      part(ball(0.78, side * 0.74, 0.5, 0.28, 0.92, 0.64, 1.35), `${s}Foot`, CREAM),
    );
    glowing.push(part(ball(0.34, side * 0.7, 7.28, 2.56, 0.78, 1.3, 0.4), 'Head', 0xbdf4ff, 1.5));
  }
  const groups = [tinted, fixed, glowing].map((parts) => /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)));
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(groups, true));
}

/** Stable, cheerful colour for a person. */
function seedColor(/** @type {string} */ seed) {
  let h = 7;
  for (const ch of seed) h = (h * 31 + /** @type {number} */ (ch.codePointAt(0))) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.72, 0.6);
}

const fixedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });

/** @param {string} seed - picks the colour: a public id, or a name until that's known @returns {THREE.Object3D} PLAYER_TARGET_HEIGHT tall, feet at y = 0 */
export function createVibeling(seed) {
  sharedGeometry ??= buildGeometry();
  const model = new THREE.Group();
  model.name = 'vibeling';
  const bones = BONES.map(([boneName, parent, x, y, z]) => {
    const bone = new THREE.Bone();
    bone.name = boneName;
    const p = parent ? BONES[/** @type {number} */ (boneIndex.get(parent))] : null;
    bone.position.set(x - (p?.[2] ?? 0), y - (p?.[3] ?? 0), z - (p?.[4] ?? 0));
    return bone;
  });
  BONES.forEach(([, parent], i) => {
    if (parent) bones[/** @type {number} */ (boneIndex.get(parent))].add(bones[i]);
  });
  const mesh = new THREE.SkinnedMesh(sharedGeometry, [
    new THREE.MeshLambertMaterial({ vertexColors: true, color: seedColor(seed) }), fixedMaterial, glowMaterial,
  ]);
  mesh.castShadow = true;
  model.add(bones[0], mesh);
  model.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  model.scale.setScalar(PLAYER_TARGET_HEIGHT / 10.5);
  return model;
}

/** Recolour once a better seed is known. */
export function tintVibeling(/** @type {THREE.Object3D} */ root, /** @type {string} */ seed) {
  root.traverse((o) => {
    const m = /** @type {any} */ (o);
    if (m.isSkinnedMesh && Array.isArray(m.material)) m.material[0].color.copy(seedColor(seed));
  });
}
