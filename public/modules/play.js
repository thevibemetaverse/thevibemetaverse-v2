// @ts-check
import { state } from './state.js';
import { npcById } from './npc.js';
import { WARD } from '../shared/ward.js';

/** Things to play with. Each is loaded when it could matter, so none of it costs anything at the start. */

/** @typedef {{ init: () => void, update: (delta: number) => void }} Toy */
/** @type {{ when: () => boolean, load: () => Promise<Toy[]>, busy?: boolean }[]} */
const SHELF = [
  {
    // Someone may have fish at home anywhere on the Green, so this one is for everybody, once things are quiet.
    when: () => (state.clock?.elapsedTime ?? 0) > 1.5,
    load: async () => {
      const [rod, things] = await Promise.all([import('./lake/rod.js'), import('./lake/things.js')]);
      return [{ init: rod.initRod, update: rod.updateRod }, { init: things.initThings, update: things.updateThings }];
    },
  },
  {
    when: () => {
      const p = state.player?.position;
      // Once she's there to run with.
      return !!p && Math.hypot(p.x - WARD.x, p.z - WARD.z) < WARD.r + 60 && npcById('juno') !== null;
    },
    load: async () => {
      const m = await import('./run/run.js');
      return [{ init: m.initRun, update: m.updateRunGame }];
    },
  },
];
/** @type {Toy[]} */
const out = [];
let wait = 0;

export function initPlay() {}

export function updatePlay(/** @type {number} */ delta) {
  if (SHELF.length && (wait -= delta) < 0) {
    wait = 0.5;
    const next = SHELF.findIndex((s) => !s.busy && s.when());
    if (next >= 0) {
      const box = SHELF[next];
      box.busy = true;
      box.load().then((toys) => {
        SHELF.splice(SHELF.indexOf(box), 1);
        for (const toy of toys) { toy.init(); out.push(toy); }
      }).catch((err) => console.warn('[play]', err));
    }
  }
  for (const toy of out) toy.update(delta);
}
