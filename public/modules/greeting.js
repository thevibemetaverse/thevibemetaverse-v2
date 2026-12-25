// @ts-check
import { state } from './state.js';
import { CAMERA_ORBIT_DISTANCE } from './constants.js';
import { el } from './ui.js';

/**
 * "Welcome back": your name, and you, in what you had on last time. At home the view starts in front of you and comes
 * round behind. It never takes the controls: walk or look around and it lets go at once.
 */

const HOLD_SECONDS = 3.4;
const TURN_SECONDS = 1.8;
/** Where the view starts: a little to one side of straight ahead, close enough to see a coat. */
const START_SIDE = 0.38;
const START_DISTANCE = 17;

/** @type {HTMLElement | null} */
let words = null;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const shot = { on: false, t: 0, since: 0, from: 0, angle: 0, distance: 0 };

/** @param {'home' | 'picture'} where */
export function sayWelcomeBack(where) {
  words?.remove();
  words = el('div', `greeting greeting--${where}`);
  words.setAttribute('role', 'status');
  words.append(el('div', 'greeting__line', 'Welcome back'), el('div', 'greeting__name', state.localPlayerName));
  document.body.append(words);
}

export function endWelcomeBack() {
  const old = words;
  words = null;
  old?.classList.add('is-over');
  setTimeout(() => old?.remove(), 900);
}

/** Call once they're standing at home, facing it. */
export function greetAtHome() {
  sayWelcomeBack('home');
  const heading = state.player?.rotation.y ?? 0;
  Object.assign(shot, { on: true, t: 0, since: performance.now(), from: heading + START_SIDE, angle: heading + START_SIDE, distance: START_DISTANCE });
  state.orbitAngle = shot.angle;
  state.orbitDistance = shot.distance;
}

/** Whether they, or anything else, have started steering the view. */
const taken = () => state.localPlayerMoving || state.isPointerDown || state.buildMode || state.cameraOverride !== null
  || state.lastLookAt > shot.since || state.orbitAngle !== shot.angle || state.orbitDistance !== shot.distance;

export function updateGreeting(/** @type {number} */ delta) {
  if (!shot.on) return;
  shot.t += delta;
  if (taken()) {
    // A distance they chose themselves stays.
    if (state.orbitDistance === shot.distance) state.orbitDistance = CAMERA_ORBIT_DISTANCE;
    shot.on = false;
    return endWelcomeBack();
  }
  const turned = calm.matches ? Number(shot.t > HOLD_SECONDS) : Math.min(1, Math.max(0, (shot.t - HOLD_SECONDS) / TURN_SECONDS));
  const k = turned * turned * (3 - 2 * turned);
  state.orbitAngle = shot.angle = shot.from + (Math.PI - START_SIDE) * k;
  state.orbitDistance = shot.distance = START_DISTANCE + (CAMERA_ORBIT_DISTANCE - START_DISTANCE) * k;
  if (turned < 1) return;
  shot.on = false;
  endWelcomeBack();
}
