// @ts-check
import { state } from './state.js';
import { on } from './bus.js';
import { burst } from './fx.js';
import { playSfx } from './audio.js';
import { sendNet } from './net.js';
import { el, slot } from './ui.js';
import { progress } from './progress-state.js';
import { pointOutNearestMote } from './stardust.js';

/**
 * The first minute: one short line at a time, finished by actually doing it. The server
 * remembers how far you got, so it never comes back once it's done or skipped.
 *
 * @typedef {Object} Step
 * @property {(string | { key: string })[]} text - words, and keys drawn as keycaps
 * @property {string} touch - the same thing for touch screens
 */

/** Distance walked before "move" counts as learned. */
const WALK_DISTANCE = 26;
const FINALE_MS = 5200;

const key = (/** @type {string} */ k) => ({ key: k });

/** @type {readonly Step[]} */
const STEPS = [
  { text: ['Look around with the mouse, walk with ', key('W'), key('A'), key('S'), key('D')], touch: 'Drag the left stick to walk, drag anywhere else to look' },
  { text: ['Jump with ', key('Space')], touch: 'Tap jump' },
  { text: ['Jump, jump again in the air, then hold ', key('Space'), ' to glide'], touch: 'Jump, jump again in the air, then hold to glide' },
  { text: ['Catch a mote of stardust. They glow gold'], touch: 'Catch a mote of stardust. They glow gold' },
  { text: ['Say hi. Press ', key('1'), ' to wave'], touch: 'Say hi. Tap the smile and wave' },
];
const MOVE = 0;
const JUMP = 1;
const GLIDE = 2;
const DUST = 3;
const WAVE = 4;

/** @type {{ root: HTMLElement, line: HTMLElement, dots: HTMLElement[] } | null} */
let card = null;
let step = -1;
let walked = 0;
/** Walking to the plaza usually catches a mote or two before anyone asks. */
let caughtDust = false;
let lastX = 0;
let lastZ = 0;

/** The server keeps this for good; the local copy stops the card reopening meanwhile. */
function remember(/** @type {number} */ reached, skipped = false) {
  progress.onboarding = reached;
  sendNet({ type: 'onboarding', step: reached, skipped });
}

function build() {
  const root = el('div', 'guide');
  root.setAttribute('role', 'status');
  const line = el('div', 'guide__line');
  const foot = el('div', 'guide__foot');
  const dots = STEPS.map(() => el('i', 'guide__dot'));
  const track = el('span', 'guide__dots');
  track.append(...dots);
  const skip = /** @type {HTMLButtonElement} */ (el('button', 'guide__skip', 'Skip'));
  skip.type = 'button';
  skip.addEventListener('click', () => {
    skip.blur();
    remember(STEPS.length + 1, true);
    close();
  });
  foot.append(track, skip);
  root.append(line, foot);
  slot('top-center').appendChild(root);
  card = { root, line, dots };
}

function close() {
  step = -1;
  card?.root.remove();
  card = null;
}

function show(/** @type {number} */ index) {
  if (!card) build();
  const { root, line, dots } = /** @type {NonNullable<typeof card>} */ (card);
  step = index;
  walked = 0;
  line.replaceChildren();
  if (state.isTouchDevice) line.textContent = STEPS[index].touch;
  else line.append(...STEPS[index].text.map((t) => (typeof t === 'string' ? t : el('kbd', '', t.key))));
  dots.forEach((dot, i) => dot.classList.toggle('is-done', i < index));
  root.classList.remove('guide--in');
  void root.offsetWidth; // restart the entrance for each new line
  root.classList.add('guide--in');
}

function finale() {
  if (!card) return;
  step = -1;
  card.root.classList.add('guide--finale');
  card.root.replaceChildren(el('div', 'guide__line', 'The world is yours'), el('div', 'guide__sub', 'Quests are in the journal. The sky is up.'));
  if (state.player) {
    const { x, y, z } = state.player.position;
    burst({ position: { x, y: y + 6, z }, count: 60, color: [0xffd977, 0xff9d6c, 0xb79bff, 0x8fe3ff], speed: 24, size: 0.8, life: 1.3, gravity: 8 });
  }
  setTimeout(close, FINALE_MS);
}

/** Finish `index` if it's the one being asked for. */
function complete(/** @type {number} */ index) {
  if (step !== index) return;
  const next = index + 1 === DUST && caughtDust ? WAVE : index + 1;
  playSfx('reward', { volume: 0.5 });
  if (next < STEPS.length) {
    remember(next);
    show(next);
  } else {
    remember(STEPS.length + 1);
    finale();
  }
}

export function initOnboarding() {
  on('progress', () => {
    if (card || progress.onboarding > STEPS.length || !state.player) return;
    lastX = state.player.position.x;
    lastZ = state.player.position.z;
    show(Math.min(progress.onboarding, STEPS.length - 1));
  });
  on('local:jump', () => complete(JUMP));
  on('local:glide', (e) => e?.on !== false && complete(GLIDE));
  on('stardust', () => {
    caughtDust = true;
    complete(DUST);
  });
  on('emote', (e) => e?.target === 'local' && complete(WAVE));
}

/** @param {number} delta */
export function updateOnboarding(delta) {
  if (step === MOVE && state.player) {
    const { x, z } = state.player.position;
    walked += Math.hypot(x - lastX, z - lastZ);
    lastX = x;
    lastZ = z;
    if (walked > WALK_DISTANCE) complete(MOVE);
  } else if (step === DUST) {
    pointOutNearestMote(delta);
  }
}
