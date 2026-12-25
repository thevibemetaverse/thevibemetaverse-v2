// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { on } from '../bus.js';
import { home } from '../land.js';
import { material } from '../materials.js';
import { addInteractable } from '../interact.js';
import { headGeometry } from '../horizon.js';
import { HEAD as SOL } from '../npc-cast.js';
import { say } from '../say.js';
import { finishTalk, nextTalk } from '../story.js';
import { LOTS } from '../../shared/land.js';

/** After he was asked what he wants: he sits on the rail of Mika's porch and is wrong about the weather. */

/** Mika's house on a street segment (neighbors.js), and the top of the rail on it (neighbors-houses.js). */
const HOUSE = { x: 64, z: 27 };
const RAIL = { x: 0.9, y: 6.5, z: 19.1 };
const SIZE = 0.95;

let here = false;

export async function moveIn() {
  if (here) return;
  here = true;
  const geo = await headGeometry();
  if (!geo) return;
  const head = new THREE.Mesh(geo, material('plaster', { local: true, tint: 0xb4b2ae }));
  head.name = 'porch-head';
  head.scale.setScalar(SIZE);
  head.rotation.y = 0.25;
  head.castShadow = head.receiveShadow = true;
  state.scene?.add(head);
  const place = () => {
    head.visible = home.lot >= 0;
    if (!head.visible) return;
    const lot = LOTS[home.lot];
    head.position.set(lot.minX + HOUSE.x + RAIL.x, RAIL.y + SIZE, lot.z + HOUSE.z + RAIL.z);
  };
  place();
  on('land:ready', place);
  on('lamp:lit', place);
  let talking = false;
  addInteractable({
    position: head.position, radius: 11, label: 'Talk', enabled: () => head.visible && !talking,
    onInteract: () => {
      const talk = nextTalk(SOL.porch) ?? SOL.idle[0];
      talking = true;
      say('sol', talk.lines, { at: head.position, onDone: () => { talking = false; finishTalk(talk); }, onLeave: () => { talking = false; } });
    },
  });
}
