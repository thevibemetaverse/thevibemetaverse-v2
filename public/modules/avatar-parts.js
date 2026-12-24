// @ts-check
import * as THREE from 'three';

/**
 * Building blocks for characters made in code: rounded parts, each bound to one bone.
 * Bone names match the Mixamo convention so poses and hats find the same joints.
 */

/** [name, parent, x, y, z] — absolute position in the hanging-arms stance. @typedef {readonly [string, string, number, number, number]} BoneSpec */

export const ball = (/** @type {number} */ r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.SphereGeometry(r, r > 1 ? 32 : 14, r > 1 ? 22 : 10).scale(sx, sy, sz).translate(x, y, z);

/** Capsule between two heights, leaning from x0 (top) to x1 (bottom). */
export function limb(/** @type {number} */ r, /** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  return new THREE.CapsuleGeometry(r, len, 5, 12)
    .rotateZ(Math.atan2(x1 - x0, y0 - y1))
    .translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
}

/** @param {readonly BoneSpec[]} specs - parents before children, root first */
export function createRig(specs) {
  const index = new Map(specs.map(([name], i) => [name, i]));
  const at = (/** @type {string} */ name) => /** @type {number} */ (index.get(name));

  /** Rigidly bind a part to one bone and note which colour slot it takes. */
  function part(/** @type {THREE.BufferGeometry} */ geo, /** @type {string} */ bone, slot = 0) {
    const n = geo.attributes.position.count;
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      skinIndex[i * 4] = at(bone);
      skinWeight[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    geo.setAttribute('slot', new THREE.BufferAttribute(new Uint8Array(n).fill(slot), 1));
    geo.deleteAttribute('uv');
    return geo;
  }

  /** A fresh skeleton wearing the geometry. @param {THREE.BufferGeometry} geometry @param {THREE.Material | THREE.Material[]} material */
  function skin(geometry, material) {
    const model = new THREE.Group();
    const bones = specs.map(([name, parent, x, y, z]) => {
      const bone = new THREE.Bone();
      bone.name = name;
      const p = parent ? specs[at(parent)] : null;
      bone.position.set(x - (p?.[2] ?? 0), y - (p?.[3] ?? 0), z - (p?.[4] ?? 0));
      return bone;
    });
    specs.forEach(([, parent], i) => {
      if (parent) bones[at(parent)].add(bones[i]);
    });
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.castShadow = true;
    model.add(bones[0], mesh);
    model.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    return model;
  }

  return { part, skin };
}
