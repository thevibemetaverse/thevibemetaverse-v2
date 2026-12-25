// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { addBroadcastTarget } from '../broadcast.js';
import { emit } from '../bus.js';
import { headState, setHeadShade, stirHead } from '../horizon.js';
import { createSolids } from './cold-storage-solid.js';
import { surge, updateLook } from './cold-storage-look.js';
import { CHIN, CX, CZ, EAR, FLOOR, GATE, RADIUS, ROOM, wz } from './cold-storage-plan.js';
import { buildHeadSolid, buildLand } from './cold-storage-land.js';
import { buildHalls } from './cold-storage-halls.js';
import { air, initAir, updateAir } from './cold-storage-air.js';
import { buildClimb } from './cold-storage-climb.js';
import { DESK, buildInside, updateInside } from './cold-storage-inside.js';
import { buildHeat, updateHeat } from './cold-storage-heat.js';
import { updateGlows } from './cold-storage-lights.js';
import { soundscape, updateSound } from './cold-storage-sound.js';
import { inside } from './cold-storage-inside.js';
import { stacks } from './cold-storage-heat.js';
import { env } from '../env.js';
import { HALLS } from './cold-storage-plan.js';

/**
 * Cold Storage: everything the world remembers, kept cold, under a head that hasn't finished loading.
 * Bus: `cold:stack {x, z, linked}` · `cold:melted {id}` · `cold:ring` · `cold:woken` · `cold:ear`
 */

/** Places for people and words. y is the floor; heading 0 faces +Z. */
export const anchors = {
  /** By the door under his chin, facing whoever walks up. */
  door: { x: CX + 12, y: FLOOR, z: wz(GATE.v + 26), heading: 0 },
  /** The desk under him; the empty chair; the spot in the ring nobody has taken. */
  desk: { x: DESK.x, y: DESK.y, z: DESK.z, heading: Math.PI },
  chair: { x: DESK.x + 1.8, y: DESK.y, z: DESK.z - 9, heading: 0 },
  ringGap: { x: ROOM.x + CX, y: FLOOR, z: DESK.z + 38, heading: Math.PI },
  papers: { x: DESK.x - 2.6, y: DESK.y + 4.3, z: DESK.z - 0.4, heading: 0 },
  /** The bench with the view, and the landing by his ear. */
  lookout: { x: CX + CHIN.x + 14, y: CHIN.y, z: wz(CHIN.v), heading: 0 },
  ear: { x: CX + EAR.x, y: EAR.y, z: wz(EAR.v), heading: -Math.PI / 2 },
  /** Start of the street of halls, on the side with the first ember. */
  street: { x: CX + 16, y: 1, z: wz(478), heading: 0 },
};

/** @type {THREE.Group} */
let group;

const sound = soundscape({
  wind: { hz: 420, q: 0.6 },
  whistle: { hz: 1150, q: 9 },
  /** The halls: a chord too low to name. */
  hum: { hz: 210, wave: 'sawtooth', tones: [[55, 0.3], [55.4, 0.3], [82.6, 0.16], [110.3, 0.1]] },
  fans: { hz: 260, q: 0.9 },
  hollow: { hz: 170, tones: [[36.7, 0.5], [73.6, 0.22], [110.1, 0.1], [146.9, 0.05]] },
  steam: { type: 'highpass', hz: 2600, q: 0.4 },
});
let beatWas = 0;

function updateSounds() {
  const p = state.player?.position;
  if (!p) return;
  const t = env.shaderTime;
  const gust = 0.55 + 0.45 * Math.sin(t * 0.23) * Math.sin(t * 0.11 + 2);
  const out = air.near * (1 - air.indoors);
  sound.set('wind', out * (0.16 + 0.22 * air.height) * (0.6 + gust), 340 + 260 * gust + 260 * air.height);
  sound.set('whistle', out * (0.02 + 0.07 * air.height) * gust * gust, 900 + 500 * gust);
  let near = 1e9;
  for (const h of HALLS) near = Math.min(near, Math.hypot(Math.max(0, Math.abs(p.x - CX - h.x) - h.w / 2), Math.max(0, Math.abs(p.z - CZ - h.v) - h.d / 2)));
  const close = Math.max(0, 1 - near / 70) * (1 - air.height);
  sound.set('hum', out * close * 0.1 + air.indoors * 0.05, 150 + close * 120);
  sound.set('fans', air.indoors * (0.1 + inside.beat * 0.09), 230 + inside.beat * 120, 0.06);
  sound.set('hollow', air.indoors * 0.2, 170, 0.8);
  let steam = 0;
  for (const s of stacks) steam = Math.max(steam, Math.max(0, 1 - Math.hypot(p.x - s.x, p.z - s.z) / 60) * (0.012 + 0.09 * Math.min(1, s.power * 4)));
  sound.set('steam', steam * out, 2600);
  if (air.indoors > 0.2 && inside.beat > 0.55 && beatWas <= 0.55) sound.thump(0.34 * air.indoors, 44);
  beatWas = inside.beat;
}

export async function init() {
  const { HEAD_SHADE } = await import('./cold-storage-shade.js');
  group = new THREE.Group();
  group.name = 'cold-storage';
  const solids = createSolids({ x: CX, z: CZ, r: RADIUS + 24 });
  const him = await buildHeadSolid(solids);
  buildLand(solids, group, him);
  buildHalls(solids, group);
  initAir(group);
  setHeadShade(HEAD_SHADE);
  buildClimb(solids, group, him);
  await buildInside(solids, group);
  await buildHeat(solids, group);
  addBroadcastTarget({
    position: { x: CX + EAR.x - 8, y: EAR.y, z: wz(EAR.v) }, radius: 14, label: 'Hold',
    enabled: () => (state.player?.position.y ?? 0) > EAR.y - 6,
    onDone: () => {
      // He hears you. He just can't wake up yet.
      stirHead(headState().wake > 0 ? 0 : 2.4);
      surge.value = 1.4;
      emit('cold:ear');
    },
  });
  state.scene?.add(group);
}

export function update(/** @type {number} */ delta, /** @type {number} */ distance) {
  updateLook();
  updateAir(delta, distance);
  updateHeat(delta);
  updateInside(delta, air.indoors);
  updateGlows(delta);
  updateSounds();
  updateSound(delta);
}

export function sleep(/** @type {boolean} */ asleep) {
  group.visible = !asleep;
  if (!asleep) return;
  air.near = 0;
  sound.hush();
}
