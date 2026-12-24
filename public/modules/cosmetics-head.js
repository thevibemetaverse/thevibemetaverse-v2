// @ts-check
import * as THREE from 'three';

/**
 * Finds where a hat belongs on any avatar: the head bone's own vertices tell us how big the
 * skull is and where its top is, so the same hat fits a robot, a hare or a round little Vibeling.
 */

/** Used when an avatar has no head bone: a cap on top of the 10-unit body. */
const FALLBACK = { top: 10, radius: 1.5 };
/** Hats look better a touch too big, and small realistic heads still need one you can see from the camera. */
const GENEROSITY = 1.08;
const MIN_SCALE = 0.95;
const MAX_SAMPLES = 1500;

const v = new THREE.Vector3();
const toOwner = new THREE.Matrix4();
const ownerInverse = new THREE.Matrix4();

/** @param {THREE.Object3D} model */
function findHeadBone(model) {
  /** @type {THREE.Object3D | null} */
  let head = null;
  model.traverse((o) => {
    if (!head && /** @type {any} */ (o).isBone && /head/i.test(o.name) && !/top|end/i.test(o.name)) head = o;
  });
  return /** @type {THREE.Object3D | null} */ (head);
}

/**
 * Head vertices in the owner's upright space, in whatever pose the avatar is in.
 * @param {THREE.Object3D} model @param {THREE.Object3D} bone @param {THREE.Matrix4} boneToOwner
 */
function headVertices(model, bone, boneToOwner) {
  /** @type {THREE.Vector3[]} */
  const found = [];
  model.traverse((o) => {
    const mesh = /** @type {THREE.SkinnedMesh} */ (o);
    if (!mesh.isSkinnedMesh) return;
    const joint = mesh.skeleton.bones.indexOf(/** @type {THREE.Bone} */ (bone));
    if (joint < 0) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    toOwner.multiplyMatrices(boneToOwner, mesh.skeleton.boneInverses[joint]).multiply(mesh.bindMatrix);
    const stride = Math.max(1, Math.floor(position.count / MAX_SAMPLES));
    for (let i = 0; i < position.count; i += stride) {
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) !== joint || skinWeight.getComponent(i, k) < 0.6) continue;
        found.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toOwner));
        break;
      }
    }
  });
  return found;
}

/** @param {THREE.Vector3[]} points @returns {{ x: number, y: number, z: number, radius: number }} */
function measure(points) {
  const box = new THREE.Box3().setFromPoints(points);
  // Chins, jaws and collars are narrower or lower than the part a hat sits on.
  const upper = box.max.y - (box.max.y - box.min.y) * 0.62;
  box.makeEmpty();
  for (const p of points) if (p.y > upper) box.expandByPoint(p);
  const x = (box.min.x + box.max.x) / 2;
  const z = (box.min.z + box.max.z) / 2;
  // The narrower axis ignores ear pods on one side and noses or muzzles on the other.
  const radius = Math.min(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  // Read the height off a ring around the middle: antennas and hair tufts sit inside it.
  let ringTop = -Infinity;
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.z - z) / radius;
    if (d > 0.3 && d < 0.65) ringTop = Math.max(ringTop, p.y);
  }
  const y = ringTop > -Infinity ? ringTop + radius * 0.08 : box.max.y;
  return { x, y, z, radius };
}

/**
 * An empty group on the avatar's head: origin at the top of the skull, +Y up, +Z forward,
 * one unit = about one head radius. Animations carry it along because it hangs off the bone.
 * @param {THREE.Object3D} owner - the player's group (feet at the origin, facing +Z)
 * @param {THREE.Object3D} model
 */
export function createHeadAnchor(owner, model) {
  const anchor = new THREE.Group();
  anchor.name = 'head-anchor';
  owner.updateWorldMatrix(true, true);
  const bone = findHeadBone(model);
  const points = [];
  const boneToOwner = new THREE.Matrix4();
  if (bone) {
    ownerInverse.copy(owner.matrixWorld).invert();
    boneToOwner.multiplyMatrices(ownerInverse, bone.matrixWorld);
    points.push(...headVertices(model, bone, boneToOwner));
  }
  if (!bone || points.length < 12) {
    anchor.position.y = FALLBACK.top;
    anchor.scale.setScalar(FALLBACK.radius);
    model.add(anchor);
    return anchor;
  }
  const { x, y, z, radius } = measure(points);
  const local = new THREE.Matrix4().compose(v.set(x, y, z), new THREE.Quaternion(), new THREE.Vector3().setScalar(Math.max(MIN_SCALE, radius * GENEROSITY)));
  local.premultiply(boneToOwner.invert());
  local.decompose(anchor.position, anchor.quaternion, anchor.scale);
  bone.add(anchor);
  return anchor;
}
