// @ts-check
/**
 * The first ten pieces. Once your lamp is lit there's a stack of timber on your lot; it teaches building by being
 * the only thing there. One short line at a time, each gone the moment you've done it, all of it gone for good
 * once there's a lit lamp in the house.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { el } from './ui.js';
import { addInteractable } from './interact.js';
import { home } from './land.js';
import { BuildView } from './build-mesh.js';
import { guideTo, hand, take, toggleBuild } from './build-mode.js';
import { speaking } from './say.js';
import { siteHere, sites } from './build-store.js';
import { BY_KEY, MAT, PIECES, draft } from '../shared/pieces.js';
import { COMPONENTS } from '../shared/power.js';

/** Where the stack lies, from the lot's centre: beside the way in, clear of a first house. */
const STACK = { x: -26, z: 48 };
/** Two pieces of ground have six sides. */
const SIDES = 6;
/** Two up from the front wall, two from the back; they meet in the middle. */
const SLOPES = 4;
const DONE_AT = 60;
/** Before the first piece: a line now and then, never a voice that won't stop. Seconds shown, then quiet. */
const NUDGE = 9;
const REST = 45;
/** Long enough to look round first. */
const SETTLE = 5;
/** From any side of the timber, the street's too. */
const REACH = 27;

/** @type {BuildView | null} */
let stack = null;
/** @type {HTMLElement | null} */
let line = null;
let shown = '';
let since = 0;
/** How long they've stood on their own empty ground without starting. */
let waited = 0;
let done = false;
/** The last thing we put in their hand, so we never take a choice away from them twice. */
let offered = '';
const at = new THREE.Vector3(0, -1e5, 0);

const count = (/** @type {import('./build-house.js').House} */ h, /** @type {(d: import('../shared/pieces.js').PieceDef) => boolean} */ ok) => h.pieces.reduce((n, p) => n + (p && ok(PIECES[p.t]) ? 1 : 0), 0);

/** What to do next, and what to be holding for it. @param {import('./build-house.js').House} h @returns {{ id: string, line: string, touch?: string, key?: string, m?: number } | null} null when there's nothing left to learn */
function next(h) {
  const ground = count(h, (d) => d.group === 'floor');
  const walls = count(h, (d) => d.group === 'wall' && !d.door);
  const roofs = count(h, (d) => d.group === 'roof');
  const makers = count(h, (d) => !!d.component && !!COMPONENTS[d.id].make);
  const lamps = count(h, (d) => d.key === 'lamp');
  const lit = [...(h.power?.parts.values() ?? [])].some((p) => (COMPONENTS[BY_KEY[p.key].id].light ?? 0) >= 0.5 && p.level > 0.1);
  if (lit) return null;
  if (!state.buildMode) {
    const ready = makers && lamps;
    return { id: 'idle', line: ready ? 'Run a cable from the generator to the lamp' : h.structure.count ? 'B picks the tools up again' : nudge(), touch: ready ? undefined : h.structure.count ? 'The hammer picks the tools up again' : undefined };
  }
  if (ground < 2) return { id: 'ground', key: 'foundation', line: 'Click to lay the ground', touch: ground ? 'And one more beside it' : 'Slide the ground where you want it. Tap it to set it down' };
  if (walls < 3) return { id: 'walls', key: 'wall', m: MAT.TIMBER, line: 'Walls stand along the edges. R turns', touch: 'Walls stand along the edges' };
  if (!count(h, (d) => d.key === 'window')) return { id: 'window', key: 'window', m: MAT.TIMBER, line: 'A window goes up the same way' };
  if (!count(h, (d) => d.key === 'doorway' || d.key === 'archway')) return { id: 'door', key: 'doorway', m: MAT.TIMBER, line: 'Leave a way in' };
  if (count(h, (d) => d.key === 'doorway') && !count(h, (d) => !!d.door)) return { id: 'hang', key: 'door', m: MAT.TIMBER, line: 'And a door to close behind you' };
  if (walls < SIDES) return { id: 'close', key: 'wall', m: MAT.TIMBER, line: 'And the last side' };
  if (roofs < SLOPES) return { id: 'roof', key: 'roof-half', m: MAT.TILE, line: 'Look at the top of a wall for the roof', touch: 'The roof rests on top of the walls' };
  if (!makers) return { id: 'power', key: 'generator', line: 'The generator can go anywhere' };
  if (!lamps) return { id: 'lamp', key: 'lamp', line: 'And a lamp, inside' };
  return { id: 'leave', line: 'B puts the tools down. One cable, and it’s home', touch: 'Close the tools. One cable, and it’s home' };
}

/** Said to somebody with a lit lamp and nothing built. */
function nudge() {
  const t = waited - SETTLE;
  return t > 0 && t % (NUDGE + REST) < NUDGE ? 'Somebody left you some timber' : '';
}

function layStack() {
  if (stack || !state.scene || home.lot < 0) return;
  const l = sites.get(home.lot);
  if (!l) return;
  const b = draft();
  // Ten pieces and a generator, strapped and waiting.
  b.put('foundation-half', 0, -1.55, 0, { m: MAT.TIMBER });
  for (let i = 0; i < 3; i++) b.put('wall', 0.3 - i * 0.2, 1.3 + i * 1.3, 9, { tilt: 6, m: MAT.TIMBER, yaw: 0 });
  for (let i = 0; i < 4; i++) b.put('beam', 0, 5.9, -6.5 + i * 1.7, { m: MAT.TIMBER });
  for (let i = 0; i < 2; i++) b.put('beam', 0.3, 7.4, -5.6 + i * 1.8, { m: MAT.TIMBER });
  b.put('generator', 13, 0, 0, { m: MAT.IRON });
  stack = new BuildView(state.scene, { x: l.at.x + STACK.x, z: l.at.z + STACK.z });
  stack.load(b.pieces);
  at.set(l.at.x + STACK.x + 4, 0, l.at.z + STACK.z);
}

function say(/** @type {string} */ text) {
  if (text === shown) return;
  shown = text;
  if (!line) {
    line = el('p', 'build-line');
    line.setAttribute('role', 'status');
    document.body.append(line);
  }
  line.textContent = text;
  line.hidden = !text;
}

export function initLesson() {
  addInteractable({
    position: at, radius: REACH, label: 'Start building',
    enabled: () => !!stack && !state.buildMode,
    onInteract: toggleBuild,
  });
  on('net:close', () => say(''));
}

/** @param {number} delta @param {THREE.Vector3} eye */
export function updateLesson(delta, eye) {
  stack?.update(delta, eye);
  since += delta;
  if (done || since < 0.25) return;
  const passed = since;
  since = 0;
  const h = home.lit ? siteHere() : null;
  if (!h || h.lot !== home.lot || !state.player) {
    guideTo('');
    say('');
    return;
  }
  const step = next(h);
  if (!step || h.structure.count > DONE_AT) {
    done = true;
    guideTo('');
    say('');
    stack?.dispose();
    stack = null;
    at.y = -1e5;
    return;
  }
  if (!h.structure.count) layStack();
  else if (stack) {
    // Used up: the first piece is made of it, and nothing's left standing in the way.
    stack.dispose();
    stack = null;
    at.y = -1e5;
  }
  const near = state.player.position.distanceTo(new THREE.Vector3(h.at.x, 0, h.at.z)) < 90;
  waited = near && !state.buildMode && !h.structure.count ? waited + passed : 0;
  guideTo(step.key ?? '');
  if (step.key && offered !== step.id && state.buildMode && !hand.away) {
    offered = step.id;
    if (PIECES[hand.t].key !== step.key) take({ t: BY_KEY[step.key].id, m: step.m });
  }
  say(near && !speaking() && !hand.away ? (state.isTouchDevice && step.touch) || step.line : '');
}
