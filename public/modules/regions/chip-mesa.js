// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { createSolids } from './cold-storage-solid.js';
import { updateLook } from './chip-mesa-look.js';
import { buildLand } from './chip-mesa-land.js';
import { CX, CZ, RADIUS } from './chip-mesa-plan.js';
/** @type {THREE.Group} */
let group;
export async function init() {
  group = new THREE.Group();
  group.name = 'chip-mesa';
  const solids = createSolids({ x: CX, z: CZ, r: RADIUS + 24 });
  buildLand(solids, group);
  state.scene?.add(group);
}
export function update(/** @type {number} */ delta) { updateLook(delta); }
export function sleep(/** @type {boolean} */ asleep) { group.visible = !asleep; }
