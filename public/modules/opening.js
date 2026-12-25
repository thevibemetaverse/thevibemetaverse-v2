// @ts-check
import * as THREE from 'three';
import { on } from './bus.js';
import { state } from './state.js';
import { env } from './env.js';
import { arrive } from './player.js';
import { home } from './land.js';
import { beenHere, onNet, sendNet } from './net.js';
import { openReturn } from './account.js';
import { endWelcomeBack, greetAtHome, sayWelcomeBack, updateGreeting } from './greeting.js';
import { el, openPanelId } from './ui.js';
import { whisper } from './say.js';
import { setNametagsHidden } from './nametag.js';
import { setUnload } from './load-field.js';
import { onVista } from './vista.js';
import { isInvite } from './invite.js';
import { cameBack } from './updating.js';
import { terrainHeight } from './terrain.js';
import { LOTS, arrivalOf } from '../shared/land.js';

/**
 * The first thing you see. With a home, it's your own street and a welcome: no picture, nothing to press.
 * Without one, it's the picture. You, the tower, the cathedral, hills like felt, a flat blue sky.
 * It holds until you touch something. Then it unloads around you, and you're standing on the last bit
 * of ground with a dead streetlight. On a browser that doesn't know you, a line under it opens your home.
 */

const VEIL_LIMIT_MS = 4500;
const STAND = { x: -7.6, z: 22 };
const DROP_SECONDS = 1.9;

/** @type {HTMLElement | null} */
let veil = null;
const lift = () => veil?.classList.add('is-up');
const lower = () => veil?.classList.remove('is-up');
/** @type {'waiting' | 'picture' | 'leaving' | 'done'} */
let stage = 'waiting';
let since = 0;
let ground = 0;
/** Their home from the first version was moved here just now. */
let returned = false;
/** The way in for someone this browser doesn't know. @type {HTMLButtonElement | null} */
let door = null;
/** Their empty lot went to somebody new while they were away, and they have another. */
let moved = false;
const eye = new THREE.Vector3();
const look = new THREE.Vector3();

/** Held at arm's length, breathing a little. */
function frameSelfie(/** @type {THREE.PerspectiveCamera} */ camera) {
  const t = env.shaderTime;
  const wide = camera.aspect > 1;
  eye.set(STAND.x + (wide ? 0.75 : 0.4), ground + 8.95 + Math.sin(t * 0.9) * 0.04, STAND.z + (wide ? 5.3 : 8.4));
  look.set(STAND.x + (wide ? 4.2 : 1.6) + Math.sin(t * 0.37) * 0.05, ground + 10.9, STAND.z - 12);
  camera.position.copy(eye);
  camera.lookAt(look);
  camera.fov = wide ? 50 : 62;
  camera.updateProjectionMatrix();
}

/** Nobody has to sign in, so it's one quiet line, and touching anything else starts as before. */
function offerReturn() {
  if (home.lit || state.account) return;
  door = /** @type {HTMLButtonElement} */ (el('button', 'picture-return', beenHere ? 'I already have a home' : 'I’ve been here before'));
  door.type = 'button';
  door.addEventListener('click', openReturn);
  document.body.append(door);
}

function showPicture() {
  stage = 'picture';
  document.body.classList.add('is-picture');
  ground = terrainHeight(STAND.x, STAND.z);
  arrive(STAND.x, STAND.z, 0.22);
  env.staged = 1;
  state.gameState = 'PROMPTING';
  state.cameraOverride = frameSelfie;
  state.avatar?.playEmote('selfie');
  setNametagsHidden(true);
  offerReturn();
  if (beenHere) sayWelcomeBack('picture');
}

function leavePicture() {
  if (stage !== 'picture') return;
  door?.remove();
  door = null;
  endWelcomeBack();
  stage = 'leaving';
  since = 0;
  if (home.lit) veil?.classList.add('is-quick');
  if (home.lit) veil?.classList.remove('is-up');
}

/** Close your eyes, be somewhere else. @param {() => void} go */
export function blink(go) {
  if (stage !== 'done') return;
  veil?.classList.add('is-quick');
  lower();
  setTimeout(() => {
    go();
    setTimeout(lift, 120);
  }, 450);
}
/** Stand at the lamp of lot `i`, `aside` units along the street so nobody lands on anybody. */
export function standAt(/** @type {number} */ i, aside = 0) {
  if (!LOTS[i]) return;
  const { x, z } = arrivalOf(i);
  arrive(x + aside, z, Math.PI);
}

function goHome() {
  stage = 'done';
  document.body.classList.remove('is-picture');
  env.staged = 0;
  setUnload(0, 0, 0);
  state.cameraOverride = null;
  state.avatar?.stopEmote();
  setNametagsHidden(false);
  standAt(home.lot);
  if (!home.lit) env.unloaded = 1;
  else if (beenHere) greetAtHome();
  state.keys = {};
  state.gameState = 'EXPLORING';
  sendNet({ type: 'emote', id: 'rest' });
  setTimeout(lift, 120);
  if (returned) setTimeout(() => whisper('Your old house. It has a street now.'), 2600);
  else if (moved) setTimeout(() => whisper('Somebody new needed your old lot. This one’s yours. It’s the same light.'), 2600);
}

export function initOpening() {
  veil = document.getElementById('veil');
  const query = new URLSearchParams(location.search);
  // Someone sent you to a place, or you came through a portal: go straight there.
  let elsewhere = ['pos', 'invite', 'portal', 'ref', 'bench', 'night'].some((k) => query.has(k));
  // The page loaded itself again after an update: stand where you stood.
  const back = elsewhere ? null : cameBack();
  if (back) {
    elsewhere = true;
    arrive(back.x, back.z, back.heading);
  }
  // Following a friend: wait in the dark until we know where they live. A link to nobody opens like any other day.
  let following = !elsewhere && isInvite(query.get('with'));
  let known = false;
  if (!elsewhere && !following) document.body.classList.add('is-picture'); // no controls over it
  if (!elsewhere && !following) env.staged = 1; // from the first frame, so light and reflections are the picture's
  let late = false;
  const start = () => {
    if (stage !== 'waiting' || following) return;
    if (!elsewhere && home.lit) return goHome();
    // Someone who's been here may have a home: hear from the server before showing them the picture.
    if (!elsewhere && beenHere && !known && !late) return;
    if (elsewhere) stage = 'done'; // land.js already knows where they stand
    else showPicture();
    lift();
  };
  on('local:model', () => {
    if (stage === 'picture') state.avatar?.playEmote('selfie');
  });
  on('land:ready', () => { known = true; });
  onNet('welcome', (msg) => {
    returned ||= msg.returned === true;
    moved ||= msg.land?.moved === true;
  });
  let ready = false;
  onVista(() => { ready = true; setTimeout(start, 60); });
  on('net:open', () => {
    if (stage === 'picture' && home.lit) leavePicture(); // the server took its time
    else if (ready || (home.lit && !elsewhere)) start(); // home doesn't wait for the tower
  });
  on('invite:settled', ({ found }) => {
    if (!following) return;
    following = false;
    elsewhere = found;
    if (!found) env.staged = 1;
    if (ready || found || home.lit) start();
  });
  setTimeout(() => {
    following = false;
    late = true;
    start();
  }, VEIL_LIMIT_MS);
  const signingIn = (/** @type {Event} */ e) => openPanelId() !== null || (door !== null && e.target === door);
  const go = () => {
    // Until the server says who you are there's nowhere to go, but never hold anyone more than a moment.
    if (known || since > 6) leavePicture();
  };
  window.addEventListener('keydown', (e) => {
    if (stage !== 'picture' || e.metaKey || e.ctrlKey || e.altKey || /^(F\d+|Shift|Meta|Control|Alt|PrintScreen|Tab|Escape)/.test(e.key)) return;
    if (!signingIn(e)) go();
  });
  window.addEventListener('pointerdown', (e) => { if (!signingIn(e)) go(); });
}

export function updateOpening(/** @type {number} */ delta) {
  updateGreeting(delta);
  if (stage !== 'picture' && stage !== 'leaving') return;
  since += delta;
  if (stage === 'picture') return;
  if (home.lit) {
    if (since > 0.55) goHome();
    return;
  }
  // The world lets go, from your feet outward, and takes the sky with it.
  const k = Math.min(1, since / DROP_SECONDS);
  setUnload(STAND.x, STAND.z, 4 + k * k * 900);
  env.staged = 1 - k;
  env.unloaded = Math.sqrt(k);
  if (k > 0.86) {
    veil?.classList.add('is-quick');
    veil?.classList.remove('is-up');
  }
  if (since > DROP_SECONDS + 0.5) goHome();
}
