// @ts-check
/** The Ward's four: Noor at the counter, Bex at the door, Low in the booth, Juno at the curb. Who they are is in npc-cast.js. */
import { state } from '../state.js';
import { createNpc } from '../npc.js';
import { HEAD } from '../npc-cast.js';
import { say } from '../say.js';
import { finishTalk, nextTalk } from '../story.js';
import { CLUB, RAMEN } from '../../shared/ward.js';
import { UPPER, WARD } from './neon-ward-plan.js';
import { ramenPhase } from './ramen.js';

const at = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => ({ x: WARD.x + x, y, z: WARD.z + z });
const C = { x: RAMEN.x - WARD.x, z: RAMEN.z - WARD.z };

/** World coordinates; heading 0 faces +z. */
export const anchors = Object.freeze({
  noor: { position: at(C.x + 1.4, 0.1, C.z - 7), heading: 0, pose: 'stir' },
  bex: { position: at(-29.5, UPPER, -152.4), heading: 0.5, pose: 'folded' },
  low: { position: at(CLUB.floor.x - WARD.x, 4.3, -263.4), heading: 0, pose: 'deck' },
  juno: { position: at(84, 0.1, 13), heading: 1.9, pose: 'pockets' },
});

/** Out through the gap in the counter, to somewhere you can be watched doing it wrong. */
const STEP_OUT = [at(C.x - 12.8, 0.1, C.z - 7), at(C.x - 13.4, 0.1, C.z + 2), at(C.x - 13, 0.1, C.z + 9.4)];

/** @type {import('../npc.js').Npc | null} */
let noor = null;
let out = false;
let walking = false;
let stared = 0;
let quiet = 0;

export function initCast() {
  noor = createNpc({ id: 'noor', ...anchors.noor });
  for (const id of /** @type {const} */ (['bex', 'low', 'juno'])) createNpc({ id, ...anchors[id] });
}

export function updateCast(/** @type {number} */ delta) {
  const cooking = ramenPhase() !== 'idle';
  if (noor && !walking && cooking !== out) {
    out = cooking;
    walking = true;
    noor.busy = true;
    const n = noor;
    n.walkTo(cooking ? STEP_OUT : [STEP_OUT[1], STEP_OUT[0], anchors.noor.position]).then(() => {
      walking = false;
      n.face(cooking ? at(C.x, 0, C.z - 4) : 0);
      n.pose(cooking ? 'folded' : 'stir');
      n.busy = cooking;
    });
  }
  // The face over the square finishes your sentence, if you stand and look at it long enough to have one.
  quiet -= delta;
  const cam = state.camera;
  if (!cam || quiet > 0) return;
  const e = cam.matrixWorld.elements;
  const dx = WARD.x - 100 - e[12];
  const dy = 146 - e[13];
  const dz = WARD.z - 171 - e[14];
  const d = Math.hypot(dx, dy, dz);
  const facing = -(dx * e[8] + dy * e[9] + dz * e[10]) / d;
  stared = d < 400 && dz < -60 && facing > 0.9 && !state.localPlayerMoving ? stared + delta : 0;
  if (stared < 4) return;
  stared = 0;
  quiet = 50;
  const t = nextTalk(HEAD.billboard);
  if (t) say('sol', t.lines, { auto: true, onDone: () => finishTalk(t) });
}
