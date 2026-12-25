// @ts-check
import * as THREE from 'three';
import { on } from './bus.js';
import { state } from './state.js';
import { home } from './land.js';
import { drawPlate } from './lamps.js';
import { lookAtYourself } from './mirror.js';
import { rename } from './nametag.js';
import { idle, say, whisper } from './say.js';
import { el } from './ui.js';
import { lampOf } from '../shared/land.js';

/**
 * Who you are, settled at your own lamp. Once the light is in the post there's a blank plate to put a name on; once the
 * light is on there's a puddle to see yourself in. Both can be left alone: you keep the name you came with, and the
 * clothes you woke up in.
 */

const PLATE_Y = 6.4;
/** How far off the plate you read it from: farther on a narrow screen. */
const NEAR = 4.2;
const NEAR_TALL = 7.4;
const LEAN_SECONDS = 0.9;
/** Let the light finish coming in the post, and the world finish coming back. */
const PLATE_AFTER_MS = 900;
const PUDDLE_AFTER_MS = 7000;
/** Busy talking, building or gone for a walk: ask again a bit later, and not for ever. */
const AGAIN_MS = 1500;
const TRIES = 60;
const BESIDE = 40;
/** No answer about a name by now: carry on with it. */
const ANSWER_MS = 2500;

/** @type {HTMLFormElement} */
let form;
/** @type {HTMLInputElement} */
let input;
/** @type {HTMLElement} */
let line;
/** @type {HTMLElement} */
let otherwise;
/** The name has been handed in. @type {ReturnType<typeof setTimeout> | undefined} */
let waiting;
let leant = 0;
const from = new THREE.Vector3();
const eye = new THREE.Vector3();
const look = new THREE.Vector3();

/** Lean in from wherever the view was. */
function frame(/** @type {THREE.PerspectiveCamera} */ camera, /** @type {number} */ delta) {
  if (!leant) from.copy(camera.position);
  leant = Math.min(1, leant + delta / LEAN_SECONDS);
  const k = 1 - (1 - leant) ** 3;
  const { x, z } = lampOf(home.lot);
  look.set(x, PLATE_Y - 0.35, z + 0.7);
  eye.set(x + 0.7, PLATE_Y + 0.25, z + 0.7 + (camera.aspect > 1 ? NEAR : NEAR_TALL));
  camera.position.lerpVectors(from, eye, k);
  camera.lookAt(look);
  camera.fov = 46;
  camera.updateProjectionMatrix();
}
const isOpen = () => state.cameraOverride === frame;

function askName() {
  // A name that came along through a portal is the one you chose.
  if (home.lot < 0 || home.lit || state.cameraOverride || state.gameState !== 'EXPLORING' || state.renderer?.xr.isPresenting) return;
  if (new URLSearchParams(location.search).get('username')) return drawPlate(state.localPlayerName);
  leant = 0;
  state.keys = {};
  state.gameState = 'PROMPTING';
  state.cameraOverride = frame;
  if (state.player) state.player.visible = false; // you'd be standing in the way of it
  document.body.classList.add('is-close');
  form.hidden = false;
  blank();
}

/** Hand the name in, and wait to hear that it's one people can read. */
function submit() {
  if (!isOpen() || waiting) return;
  const name = input.value.trim();
  if (!name || name === state.localPlayerName) return done();
  waiting = setTimeout(done, ANSWER_MS);
  rename(name);
}

function refused(/** @type {string} */ name) {
  if (!isOpen()) return whisper(`That name won’t do here. You’re ${name}.`);
  clearTimeout(waiting);
  waiting = undefined;
  line.textContent = 'That won’t go on the plate. What else do people call you?';
  blank();
}

function blank() {
  drawPlate('');
  input.value = '';
  input.placeholder = state.localPlayerName;
  otherwise.textContent = `Leave it empty and you’re ${state.localPlayerName}.`;
  input.focus({ preventScroll: true });
}

function done() {
  if (!isOpen()) return;
  clearTimeout(waiting);
  waiting = undefined;
  drawPlate(state.localPlayerName);
  input.blur();
  form.hidden = true;
  document.body.classList.remove('is-close');
  state.cameraOverride = null;
  if (state.player) state.player.visible = true;
  // A moment later, so the key that closes it doesn't do anything else.
  setTimeout(() => { state.gameState = 'EXPLORING'; });
}

/** Where to find it again, said once. */
const later = () => whisper(state.isTouchDevice ? 'You can always change, from the menu.' : 'Press C to change, wherever you are.');

function askLook(tries = TRIES) {
  const p = state.player?.position;
  if (!p || tries <= 0 || state.renderer?.xr.isPresenting) return;
  const at = lampOf(home.lot);
  const free = idle() && state.gameState === 'EXPLORING' && !state.cameraOverride && !state.buildMode && !state.localPlayerMoving;
  if (!free || Math.hypot(at.x - p.x, at.z - p.z) > BESIDE) {
    setTimeout(() => askLook(tries - 1), AGAIN_MS);
    return;
  }
  say('', 'There’s a puddle by the post. That’s you in it.', {
    hush: true, at: { x: p.x, z: p.z }, reach: 14,
    answers: [{ id: 'look', say: 'Look closer.' }, { id: 'leave', say: 'That’s me, all right.' }],
    onAnswer: (id) => { if (id === 'look') lookAtYourself(at, later); else later(); },
  });
}

export function initWhoami() {
  form = /** @type {HTMLFormElement} */ (el('form', 'plate'));
  form.hidden = true;
  input = /** @type {HTMLInputElement} */ (el('input', 'plate__name'));
  Object.assign(input, { type: 'text', maxLength: 20, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' });
  input.setAttribute('aria-label', 'Your name');
  const button = /** @type {HTMLButtonElement} */ (el('button', 'plate__done', 'Done'));
  button.type = 'submit';
  const row = el('div', 'plate__row');
  row.append(input, button);
  line = el('p', 'plate__line', 'The plate on the post is blank. What do people call you?');
  line.setAttribute('aria-live', 'polite');
  otherwise = el('p', 'plate__else');
  form.append(line, row, otherwise);
  document.body.append(form);
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  input.addEventListener('input', () => drawPlate(input.value.trim()));
  on('name:ok', () => { if (waiting) done(); });
  on('name:no', ({ name }) => refused(name));
  window.addEventListener('keydown', (e) => {
    if (!isOpen() || e.code !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    input.value = '';
    done();
  }, true);
  // A gamepad's A is "that one" (input.js).
  window.addEventListener('pad:yes', (e) => {
    if (!isOpen()) return;
    e.preventDefault();
    submit();
  });
  on('lamp:seated', () => setTimeout(askName, PLATE_AFTER_MS));
  on('lamp:lit', () => setTimeout(askLook, PUDDLE_AFTER_MS));
}
