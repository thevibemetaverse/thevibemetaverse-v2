import { createSky } from './sky.js';
import { createGround } from './ground.js';
import { createTrees } from './trees.js';

export { terrainHeight } from './terrain.js';
export { updateTrees } from './trees.js';

export function createWorld() {
  createSky();
  createGround();
  createTrees();
}

