// @ts-check
/**
 * Houses. Other modules need only this:
 *   spawnBuild(scene, showHomes.mika, { x, z, yaw })   a finished house anywhere, walkable, lit at night
 */
import { state } from './state.js';
import { House, houses, updateHelperLight } from './build-house.js';
import { startFrame } from './build-mesh.js';
import { updateBuildMaterials } from './build-material.js';
import { updateCover } from './build-cover.js';
import { initBuildStore, updateBuildStore } from './build-store.js';
import { initBuildMode, updateBuildMode } from './build-mode.js';
import { updateStrip } from './build-ui.js';
import { initWiring, updateWiring } from './components-wiring.js';
import { updateHum } from './components-sound.js';
import { initLesson, updateLesson } from './build-lesson.js';

export { showHomes } from './build-homes.js';

/**
 * Stand a build somewhere. `yaw` in radians. Call `.dispose()` on what you get back to take it away.
 * @param {import('three').Object3D} group must sit at the origin, unturned
 * @param {import('../shared/pieces.js').Build} build
 * @param {{ x: number, z: number, y?: number, yaw?: number, solid?: boolean }} at
 */
export const spawnBuild = (group, build, at) => new House(group, build, at);

export function initBuild() {
  initBuildStore();
  initBuildMode();
  initWiring();
  initLesson();
}

/** @param {number} delta */
export function updateBuild(delta) {
  if (!state.camera) return;
  const eye = state.camera.position;
  updateBuildMaterials();
  updateBuildStore();
  updateBuildMode(delta);
  updateStrip(delta);
  updateWiring(delta);
  startFrame();
  for (const h of houses) h.update(delta, eye);
  updateLesson(delta, eye);
  updateHelperLight(delta);
  updateHum(delta);
  if (state.player) updateCover(state.player.position, houses);
}
