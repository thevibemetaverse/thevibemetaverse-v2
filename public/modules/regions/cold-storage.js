// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { setHeadShade } from '../horizon.js';
import { createSolids } from './cold-storage-solid.js';
import { updateLook } from './cold-storage-look.js';
import { CX, CZ, RADIUS } from './cold-storage-plan.js';
import { buildHeadSolid, buildLand } from './cold-storage-land.js';
import { buildHalls } from './cold-storage-halls.js';
import { initAir, updateAir } from './cold-storage-air.js';

/** @type {THREE.Group} */
let group;

export async function init() {
  const { HEAD_SHADE } = await import('./cold-storage-shade.js');
  group = new THREE.Group();
  group.name = 'cold-storage';
  const solids = createSolids({ x: CX, z: CZ, r: RADIUS + 24 });
  buildLand(solids, group);
  buildHalls(solids, group);
  initAir(group);
  await buildHeadSolid(solids);
  setHeadShade(HEAD_SHADE);
  state.scene?.add(group);
}

export function update(/** @type {number} */ delta, /** @type {number} */ distance) {
  updateLook();
  updateAir(delta, distance);
}

export function sleep(/** @type {boolean} */ asleep) {
  group.visible = !asleep;
}
