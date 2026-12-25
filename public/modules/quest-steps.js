// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { home } from './land.js';
import { addInteractable } from './interact.js';
import { addBroadcastTarget } from './broadcast.js';
import { addCarryable, carrying } from './carry.js';
import { groundHeightAt } from './physics.js';
import { whisper } from './say.js';
import { playSfx } from './audio.js';
import { burst } from './fx.js';
import { alsoLost } from './lost-things.js';
import { CARRY_SHAPES, PALM, halo, pieceLump, trinket } from './trinkets.js';
import { quests, stepDone, underway } from './quests.js';
import { placeOf, stepOf, stepPlace } from '../shared/quests.js';

/**
 * The doing part of a quest: things to fetch and put somewhere, places to stand with your arms out, places to leave
 * something. Each exists only for the player who's been asked, only while it's their next step.
 */

/** Things in hand sit this far off the ground (carry.js). */
const HELD = 0.9;
const SEEN = 60;

/** @typedef {{ key: string, off: Array<() => void>, at: { x: number, y: number, z: number } | null, live?: THREE.Object3D }} Live at: what there is to find */
/** @type {Map<string, Live>} */
const live = new Map();
/** @type {THREE.Sprite} */
let glow;
let since = 0;
/** What came back for a moment, out where it used to stand. @type {{ mesh: THREE.Mesh, t: number } | null} */
let risen = null;

const grounded = (/** @type {{ x: number, z: number, y?: number }} */ p) => ({ x: p.x, z: p.z, y: p.y ?? groundHeightAt(p.x, p.z, 60) });

/** @param {import('../shared/quests.js').Quest} q @param {import('../shared/quests.js').Step} step @returns {Live | null} */
function begin(q, step) {
  const to = stepPlace(step, home.lot);
  if (!to || step.kind === 'talk' || step.kind === 'flag') return null;
  const at = grounded(to);
  const done = () => { stepDone(q.id); };
  if (step.kind === 'bring') {
    const from = placeOf(step.from, home.lot);
    if (!from) return null;
    const mesh = trinket(CARRY_SHAPES[step.what]());
    const start = grounded(from);
    mesh.position.set(start.x, start.y + HELD, start.z);
    mesh.rotation.y = 0.5;
    state.scene?.add(mesh);
    const off = addCarryable({
      id: `quest:${q.id}`, object: mesh, label: step.take, palm: PALM.has(step.what),
      socket: () => ({
        position: at, radius: 18, label: step.put,
        onPlace: () => { playSfx('given', { position: at }); done(); },
      }),
    });
    return { key: '', off: [off, () => { mesh.removeFromParent(); mesh.geometry.dispose(); }], at: mesh.position, live: mesh };
  }
  if (step.kind === 'use') {
    const p = () => state.player?.position;
    const off = addInteractable({
      // Standing there with it in your hand, that's what you've come to do.
      get position() { const me = p(); return me && Math.hypot(me.x - at.x, me.z - at.z) < 9 ? me : at; },
      radius: 9, label: step.label, enabled: () => !carrying(),
      onInteract: () => {
        burst({ position: { x: at.x, y: at.y + 3, z: at.z }, count: 18, color: [0xfff1d8, 0xe8b679], speed: 6, size: 0.3, life: 1.2, spread: 1, gravity: 3 });
        playSfx('given', { position: at });
        done();
      },
    });
    return { key: '', off: [off], at };
  }
  const off = addBroadcastTarget({
    position: at, radius: 24, label: 'Hold', enabled: () => !carrying(),
    onDone: () => {
      playSfx('given');
      if (step.loads) rise(step.loads, at);
      done();
    },
  });
  return { key: '', off: [off], at };
}

/** For as long as it takes to see it, it's back. Then it's where you said it should go. */
function rise(/** @type {string} */ key, /** @type {{ x: number, y: number, z: number }} */ at) {
  drop();
  const mesh = trinket(pieceLump(key, key === 'elm' ? 2 : 1.5));
  mesh.position.set(at.x, at.y, at.z);
  const p = state.player?.position;
  if (p) mesh.rotation.y = Math.atan2(p.x - at.x, p.z - at.z);
  // Not on top of you.
  if (p) mesh.position.add(new THREE.Vector3(at.x - p.x, 0, at.z - p.z).setLength(13));
  mesh.scale.setScalar(0.001);
  state.scene?.add(mesh);
  risen = { mesh, t: 0 };
  setTimeout(() => whisper('It remembers. It’s going home ahead of you.'), 1800);
}
function drop() {
  risen?.mesh.removeFromParent();
  risen?.mesh.geometry.dispose();
  risen = null;
}

/** Whatever's asked of you is out there, and nothing else is. */
function sync() {
  /** @type {Set<string>} */
  const keep = new Set();
  if (home.lot >= 0) {
    for (const q of underway()) {
      const key = `${quests().log[q.id].a}:${quests().log[q.id].n}:${home.lot}`;
      keep.add(q.id);
      if (live.get(q.id)?.key === key) continue;
      end(q.id);
      const made = begin(q, /** @type {any} */ (stepOf(quests(), q.id)));
      live.set(q.id, { ...(made ?? { off: [], at: null }), key });
    }
  }
  for (const id of live.keys()) if (!keep.has(id)) end(id);
}
function end(/** @type {string} */ id) {
  for (const off of live.get(id)?.off ?? []) off();
  live.delete(id);
}

export function initQuestSteps() {
  glow = halo('#ffe2b0', 8);
  glow.visible = false;
  state.scene?.add(glow);
  for (const e of ['quests', 'land:ready']) on(e, sync);
  alsoLost(() => nearest(Infinity));
}

/** The closest thing you've been asked to see to. */
function nearest(/** @type {number} */ within) {
  const p = state.player?.position;
  let best = null;
  let d = within;
  if (!p || carrying()) return null;
  for (const { at } of live.values()) {
    const far = at ? Math.hypot(at.x - p.x, at.z - p.z) : Infinity;
    if (at && far < d) { d = far; best = at; }
  }
  return best;
}

export function updateQuestSteps(/** @type {number} */ delta) {
  if (risen) {
    risen.t += delta;
    const up = 1 - Math.exp(-risen.t * 2.4);
    const away = Math.max(0, risen.t - 5.5);
    risen.mesh.scale.setScalar(Math.max(0.001, up * Math.max(0, 1 - away / 1.2)));
    if (away > 1.2) drop();
  }
  since += delta;
  if (since < 0.3) return;
  since = 0;
  // A little light on the spot itself. From across the lawn there's nothing to see; that's what asking people is for.
  const at = nearest(SEEN);
  glow.visible = !!at;
  if (at) {
    glow.position.set(at.x, at.y + 1.2, at.z);
    /** @type {THREE.SpriteMaterial} */ (glow.material).opacity = 0.32;
  }
}
