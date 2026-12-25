// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { env } from './env.js';
import { home, lots } from './land.js';
import { streetAt } from './quests.js';
import { pieceLump, trinketMaterial } from './trinkets.js';
import { groundHeightAt } from './physics.js';
import { LOTS, lampOf } from '../shared/land.js';
import { findSpot } from '../shared/quests.js';

/**
 * What everyone can see of what you chose: the thing you brought back, standing by Oz's wall, and a photograph pinned to
 * your lamp. (Your lamp's color is lamps.js; Mika's doorway and the gray are neighbors.js.)
 */

const VISIBLE = 700;
const MOST = 16;
const SCALE = /** @type {Record<string, number>} */ ({ bakery: 1.35, elm: 2, corner: 1.35 });
/** @type {Record<string, THREE.InstancedMesh>} */
const drawn = {};
let since = 1;
const m = new THREE.Matrix4();
const turn = new THREE.Matrix4().makeRotationY(-0.35);

/** Made the first time there's one to draw. */
function mesh(/** @type {string} */ key) {
  if (!drawn[key]) {
    const geo = key === 'photo' ? pieceLump('photo-elbow').translate(0, -7.5, 0.5) : pieceLump(key, SCALE[key]);
    const made = new THREE.InstancedMesh(geo, trinketMaterial(), MOST);
    made.castShadow = made.receiveShadow = true;
    made.frustumCulled = false; // chosen by distance around the player
    state.scene?.add(made);
    drawn[key] = made;
  }
  return drawn[key];
}

function place() {
  const p = state.player?.position;
  if (!p) return;
  /** @type {Record<string, THREE.Matrix4[]>} */
  const want = {};
  const shown = new Set([...lots.keys(), ...(home.lit && home.lot >= 0 ? [home.lot] : [])]);
  if (!env.staged) {
    for (const i of shown) {
      const s = streetAt(i);
      if (!s.find && !s.photo) continue;
      if (Math.hypot(LOTS[i].x - p.x, LOTS[i].z - p.z) > VISIBLE) continue;
      if (s.find) {
        const { x, z } = findSpot(i);
        (want[s.find] ??= []).push(m.makeTranslation(x, groundHeightAt(x, z, 6), z).multiply(turn).clone());
      }
      if (s.photo) {
        const { x, z } = lampOf(i);
        (want.photo ??= []).push(m.makeTranslation(x, 9.4, z).clone());
      }
    }
  }
  for (const key of new Set([...Object.keys(drawn), ...Object.keys(want)])) {
    const list = (want[key] ?? []).slice(0, MOST);
    const it = mesh(key);
    list.forEach((at, n) => it.setMatrixAt(n, at));
    it.count = list.length;
    it.instanceMatrix.needsUpdate = true;
  }
}

export function initStreet() {
  for (const e of ['street', 'land:lot', 'lamp:lit']) on(e, () => { since = 1; });
}
export function updateStreet(/** @type {number} */ delta) {
  if ((since += delta) < 0.8) return;
  since = 0;
  place();
}
