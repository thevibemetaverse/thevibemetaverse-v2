// @ts-check
/**
 * Building. B opens it on your own ground. Look, click, and it's there.
 *
 *   click place · right click or X take away · R or wheel turn · middle click copy · Shift place freely · Z undo
 */
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { isTyping, onKey } from './ui.js';
import { playSfx } from './audio.js';
import { orbitBy, zoomBy } from './camera.js';
import { mayBuild } from './land.js';
import { carrying } from './carry.js';
import { whisper } from './say.js';
import { ghostMaterial } from './build-material.js';
import { pieceGeometry } from './build-mesh.js';
import { findPlace } from './build-snap.js';
import { addPieces, addWire, allowed, paintPiece, removePieces, roleAt, siteHere, yours } from './build-store.js';
import { closeStrip, openStrip, refreshStrip } from './build-ui.js';
import { BY_KEY, PIECES, YAWS, tiltOf, yawOf } from '../shared/pieces.js';

/** @typedef {import('../shared/pieces.js').Piece} Piece */
/** @typedef {import('./build-house.js').House} House */

const FAR = 170;
/** With nothing to aim at, a piece lands no further from you than this. */
const ARM = 56;
/** A press that moved less than this, in px, was a click and not a look round. */
const STILL = 6;
const AIM_EVERY = 0.045;
/** How far back the camera stands: to see the house outdoors, to see past the furniture indoors. */
const BUILD_DISTANCE = 44;
const ROOM_DISTANCE = 15;
const OVERLOOK = 0.5;
const FRONT = 0.5;
const MAX_UNDO = 80;
const LEAVE_AT = 150;

/** What's in your hand. */
export const hand = { t: BY_KEY.foundation.id, m: BY_KEY.foundation.mats[0], tint: 0, yaw: 0, tilt: 0, turned: false, free: false, brush: false };
/** Where the piece in your hand would go now, in the lot's axes. */
export const aimed = () => plan;

/** @type {import('./build-house.js').House | null} */
let house = null;
/** @type {THREE.Mesh | null} */
let ghost = null;
/** @type {ReturnType<typeof ghostMaterial>} */
let glass;
/** @type {Map<string, THREE.BufferGeometry>} */
const shapes = new Map();
const goal = new THREE.Vector3();
const turnGoal = new THREE.Quaternion();
const tone = new THREE.Color();
/** Under a roof or a ceiling. @type {boolean | null} */
let indoors = null;
let sinceRoom = 0;
let shiver = 0;
let sinceAim = 1;
let restoreDistance = 0;
/** @type {{ piece: Piece, strength: number, ok: boolean } | null} */
let plan = null;
/** @type {Array<{ add?: Array<[number, Piece]>, del?: Array<[number, Piece]>, wires?: number[][], paint?: [number, number] }>} */
const undo = [];
let undoLot = -1;

const pointer = new THREE.Vector2(0, 0.12);
const press = { x: 0, y: 0, t: 0, button: -1, live: false };
const ray = new THREE.Raycaster();
const from = new THREE.Vector3();
const to = new THREE.Vector3();
const euler = new THREE.Euler();

const STRONG = new THREE.Color(0.72, 0.9, 1);
const WEAK = new THREE.Color(1, 0.72, 0.36);
const NO = new THREE.Color(0.85, 0.24, 0.16);

export function toggleBuild() {
  if (state.buildMode) stop();
  else start();
}

/** The house you could start on from where you stand. */
export function within() {
  if (state.gameState !== 'EXPLORING' || state.cameraOverride || carrying()) return null;
  const h = siteHere();
  const p = state.player?.position;
  if (!h || !p) return null;
  return Math.hypot(p.x - h.at.x, p.z - h.at.z) <= LEAVE_AT || roleAt(h) === 'owner' && mayBuild(p.x, p.z) ? h : null;
}

function start() {
  house = within();
  if (!house) return;
  if (house.lot !== undoLot) undo.length = 0;
  undoLot = house.lot;
  state.buildMode = true;
  restoreDistance = state.orbitDistance;
  overlook(house);
  indoors = null;
  sinceRoom = 1;
  document.body.classList.add('is-building');
  openStrip(house);
  playSfx('click', { volume: 0.4 });
  if (!ghost) {
    glass = ghostMaterial();
    ghost = new THREE.Mesh(new THREE.BufferGeometry(), glass);
    ghost.frustumCulled = false;
    ghost.renderOrder = 5;
    state.scene?.add(ghost);
  }
  take(hand);
  sinceAim = 1;
  emit('build:mode', { on: true });
}

/** Look down on the ground you're about to build on; if there's nothing there yet, across it from the street, clear of the lamp. */
function overlook(/** @type {House} */ h) {
  const p = /** @type {THREE.Group} */ (state.player).position;
  const under = !!h.collider?.pick({ x: p.x, y: p.y + 8, z: p.z }, { x: p.x, y: p.y + 60, z: p.z });
  if (under) return;
  const turn = h.structure.count ? 0 : FRONT - state.orbitAngle;
  orbitBy(Math.atan2(Math.sin(turn), Math.cos(turn)), Math.max(0, OVERLOOK - state.orbitPitch));
}

export function stop() {
  if (!state.buildMode) return;
  state.buildMode = false;
  if (restoreDistance) state.orbitDistance = restoreDistance;
  orbitBy(0, 0); // back within the everyday limits
  house = null;
  plan = null;
  if (ghost) ghost.visible = false;
  document.body.classList.remove('is-building');
  closeStrip();
  emit('build:mode', { on: false });
}

/** Pick something up. @param {{ t: number, m?: number, tint?: number }} what */
export function take({ t, m, tint }) {
  const d = PIECES[t];
  if (t !== hand.t) {
    hand.turned = false;
    hand.tilt = 0;
    hand.yaw -= hand.yaw % (YAWS / 4);
  }
  hand.t = t;
  hand.m = m !== undefined && d.mats.includes(m) ? m : d.mats.includes(hand.m) ? hand.m : d.mats[0];
  if (tint !== undefined) hand.tint = tint;
  hand.brush = false;
  const key = `${t}:${hand.m}`;
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = pieceGeometry(t, hand.m)));
  if (ghost) ghost.geometry = g;
  plan = null;
  sinceAim = 1;
  refreshStrip();
}

/** @param {number} by quarter turns, or 15° steps when placing freely */
export function turnHand(by) {
  hand.yaw = (hand.yaw + by * (hand.free ? 1 : YAWS / 4) + YAWS * 4) % YAWS;
  hand.turned = true;
  sinceAim = 1;
  playSfx('click', { volume: 0.18, pitch: 1.5 });
}
/** Tip it over: floors become walls and walls become ramps. */
export function tipHand() {
  hand.tilt = (hand.tilt + 1) % 8;
  hand.turned = true;
  sinceAim = 1;
  playSfx('click', { volume: 0.18, pitch: 1.3 });
}
export function setFree(/** @type {boolean} */ free) {
  if (hand.free === free) return;
  hand.free = free;
  if (!free) hand.yaw -= hand.yaw % (YAWS / 4);
  sinceAim = 1;
  refreshStrip();
}

/** From the eye, past your own shoulder, to whatever is there. @returns {import('./build-snap.js').Hit & { at: THREE.Vector3, deep: number } | null} */
function look() {
  if (!house?.collider || !state.camera || !state.player) return null;
  ray.setFromCamera(pointer, state.camera);
  const { origin, direction } = ray.ray;
  const skip = Math.max(0, origin.distanceTo(state.player.position) * 0.55 - 6);
  from.copy(origin).addScaledVector(direction, skip);
  to.copy(from).addScaledVector(direction, FAR);
  // Nothing there at all, as when looking up at the sky: about where a ceiling would be.
  let t = 1;
  const open = (skip * 0.8 + 26) / FAR;
  /** @type {import('./build-snap.js').Hit} */
  let hit = house.collider.pick(from, to);
  if (hit) t = hit.t;
  const ground = direction.y < -0.01 ? (house.at.y - from.y) / (to.y - from.y) : 2;
  if (ground >= 0 && ground < t) {
    t = ground;
    hit = null;
  }
  const at = new THREE.Vector3().lerpVectors(from, to, Math.min(t, 1));
  // Looking at the sky or a long way off: put it down within reach, on whatever ground you're standing on.
  const p = state.player.position;
  const away = Math.hypot(at.x - p.x, at.z - p.z);
  if (!hit && (t >= 1 || away > ARM)) {
    const flat = Math.hypot(direction.x, direction.z) || 1;
    const reach = t >= 1 ? ARM * 0.5 : ARM;
    at.set(p.x + (direction.x / flat) * reach, house.at.y, p.z + (direction.z / flat) * reach);
  }
  return Object.assign(hit ?? { slot: -1, t, normal: [0, 1, 0] }, { at, deep: (t >= 1 ? open : Math.min(t, (skip + ARM * 1.6) / FAR)) * FAR });
}

function aim() {
  const seen = look();
  if (!seen || !house) return;
  const h = house;
  const hit = seen.slot >= 0 ? seen : null;
  const { piece, strength } = findPlace(h, { from: h.toLocal(from), to: h.toLocal(to), hit, at: h.toLocal(seen.at), deep: seen.deep, room: indoors && state.camera && state.player ? Math.max(4, state.camera.position.distanceTo(state.player.position) - 4) : undefined }, hand);
  const ok = strength > 0 && allowed(h, piece);
  const moved = !plan || plan.piece.x !== piece.x || plan.piece.y !== piece.y || plan.piece.z !== piece.z || plan.piece.turn !== piece.turn;
  plan = { piece, strength, ok };
  if (!moved || !ghost) return;
  h.toWorld(piece.x, piece.y, piece.z, goal);
  euler.set((tiltOf(piece.turn) / 8) * Math.PI * 2, (yawOf(piece.turn) / YAWS) * Math.PI * 2 + h.at.yaw, 0, 'YXZ');
  turnGoal.setFromEuler(euler);
  if (!ghost.visible || ghost.position.distanceToSquared(goal) > 60 ** 2) {
    ghost.position.copy(goal);
    ghost.quaternion.copy(turnGoal);
  }
  ghost.visible = true;
}

function remember(/** @type {(typeof undo)[number]} */ step) {
  undo.push(step);
  if (undo.length > MAX_UNDO) undo.shift();
}

/** Not there, or not yours. */
function refuse() {
  shiver = 1;
  playSfx('error', { volume: 0.25, pitch: 0.8 });
}

/** Put it down. */
export function place() {
  if (!house) return;
  if (hand.brush) {
    const seen = look();
    const p = seen && house.pieces[seen.slot];
    if (!p) return;
    if (!yours(house, [seen.slot])) return refuse();
    remember({ paint: [seen.slot, p.tint] });
    paintPiece(house, seen.slot, hand.tint);
    return;
  }
  aim();
  if (!plan) return;
  if (!plan.ok) return refuse();
  const { piece } = plan;
  remember({ add: addPieces(house, [piece]).map((i) => /** @type {[number, Piece]} */ ([i, piece])) });
  emit('build:placed', { house, piece: plan.piece });
  if ('vibrate' in navigator && state.isTouchDevice) navigator.vibrate(10);
  plan = null;
  sinceAim = 1;
  refreshStrip();
}

/** Take away what you're looking at. */
export function takeAway() {
  if (!house) return;
  const seen = look();
  if (!seen || seen.slot < 0) return;
  const p = house.pieces[seen.slot];
  if (!p) return;
  if (!yours(house, [seen.slot])) return refuse();
  const who = roleAt(house) === 'guest' ? undefined : house.guests.get(seen.slot);
  takeSlots(house, [seen.slot], seen.at);
  if (who) tidied = { lot: house.lot, ...who, at: performance.now() };
}

/** @param {House} h @param {number[]} slots @param {THREE.Vector3} [at] */
function takeSlots(h, slots, at) {
  const before = h.pieces.slice();
  const wires = /** @type {number[][]} */ (h.wires.filter(Boolean));
  playSfx('remove', at ? { position: at, volume: 0.6 } : { volume: 0.5 });
  const gone = [...slots, ...removePieces(h, slots)];
  remember({ del: gone.map((i) => /** @type {[number, Piece]} */ ([i, before[i]])), wires: wires.filter((w) => gone.includes(w[0]) || gone.includes(w[1])) });
  sinceAim = 1;
  refreshStrip();
}

/** Whose addition you last took away. @type {{ lot: number, pid: string, name: string, at: number } | null} */
let tidied = null;
/** After taking away one thing a stranger added: the rest of theirs, for a moment. @returns {{ name: string, pid: string, ids: number[] } | null} */
export function leftBehind() {
  if (!house || !tidied || tidied.lot !== house.lot || performance.now() - tidied.at > 8000) return null;
  const { pid, name } = tidied;
  const ids = [...house.guests].filter(([, g]) => g.pid === pid).map(([i]) => i);
  return ids.length ? { pid, name, ids } : null;
}
/** All of it at once; undo brings it back. */
export function clearLeftBehind() {
  const left = leftBehind();
  tidied = null;
  if (left && house) takeSlots(house, left.ids);
}

export function undoLast() {
  const step = undo.pop();
  if (!step || !house) return;
  const h = house;
  if (step.add) {
    // Somebody may have taken it since, and put something of theirs in its place.
    const still = step.add.filter(([i, p]) => { const q = h.pieces[i]; return q && q.t === p.t && q.x === p.x && q.y === p.y && q.z === p.z; }).map(([i]) => i);
    if (still.length && !yours(h, still)) refuse();
    else if (still.length) {
      playSfx('remove', { volume: 0.4 });
      removePieces(h, still);
    }
  }
  if (step.paint) paintPiece(h, step.paint[0], step.paint[1]);
  if (step.del) {
    // From the ground up, or there's nothing to stand on.
    const back = step.del.filter(([i]) => !h.pieces[i]).sort((a, b) => a[1].y - b[1].y);
    /** @type {Array<[number, Piece]>} */
    let left = back;
    for (let round = 0; round < 12 && left.length; round++) {
      const ready = left.filter(([, p]) => h.structure.test(p)).slice(0, 20);
      if (!ready.length) break;
      addPieces(h, ready.map(([, p]) => ({ ...p })), ready.map(([i]) => i));
      left = left.filter((x) => !ready.includes(x));
    }
    for (const [a, b, slack] of step.wires ?? []) addWire(h, a, b, slack);
  }
  sinceAim = 1;
  refreshStrip();
}

function copy() {
  const seen = look();
  const p = seen && house?.pieces[seen.slot];
  if (!p) return;
  take(p);
  hand.yaw = yawOf(p.turn);
  hand.tilt = tiltOf(p.turn);
  hand.turned = true;
  playSfx('click', { volume: 0.4, pitch: 1.2 });
}

function bindPointer(/** @type {HTMLElement} */ canvas) {
  const point = (/** @type {PointerEvent} */ e) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  };
  window.addEventListener('pointermove', (e) => {
    if (!state.buildMode || e.pointerType === 'touch') return;
    point(e);
    if (press.live && Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL) press.live = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.buildMode) return;
    if (e.button === 1) e.preventDefault(); // no autoscroll
    Object.assign(press, { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, live: e.isPrimary });
  });
  window.addEventListener('pointerup', (e) => {
    if (!state.buildMode || !press.live || e.button !== press.button) return;
    press.live = false;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL * (e.pointerType === 'touch' ? 2 : 1) || performance.now() - press.t > 600) return;
    point(e);
    sinceAim = 1;
    // A finger points first; the button on the strip puts it down.
    if (e.pointerType === 'touch') return;
    if (e.button === 0) place();
    else if (e.button === 2) takeAway();
    else if (e.button === 1) copy();
  });
  // Ahead of the camera's own wheel handler: here the wheel turns the piece, and zooms with Ctrl or Alt held.
  canvas.addEventListener('wheel', (e) => {
    if (!state.buildMode || e.ctrlKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.altKey) zoomBy(Math.exp(e.deltaY * 0.0011));
    else if (Math.abs(wheel += e.deltaY) > 40) {
      turnHand(Math.sign(wheel));
      wheel = 0;
    }
  }, { capture: true, passive: false });
}
let wheel = 0;

export function initBuildMode() {
  onKey('KeyB', toggleBuild);
  const when = (/** @type {string} */ code, /** @type {() => void} */ fn) => onKey(code, () => { if (state.buildMode) fn(); });
  when('KeyR', () => turnHand(1));
  when('KeyV', tipHand);
  when('KeyX', takeAway);
  when('KeyZ', undoLast);
  when('Escape', stop);
  when('Equal', () => zoomBy(0.85));
  when('Minus', () => zoomBy(1.18));
  window.addEventListener('keydown', (e) => { if (state.buildMode && e.key === 'Shift' && !isTyping()) setFree(true); });
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') setFree(false); });
  if (state.renderer) bindPointer(state.renderer.domElement);
  on('net:close', stop);
  // The same house, sent again.
  on('build:site', ({ lot, house: h }) => {
    if (house?.lot !== lot) return;
    house = h;
    plan = null;
    if (state.buildMode) openStrip(h);
  });
  on('build:refused', ({ why }) => {
    refuse();
    if (why === 'guest') whisper('That’s all you can add here for now.');
  });
}

/** @param {number} delta */
export function updateBuildMode(delta) {
  if (!state.buildMode || !house || !ghost || !state.player) return;
  const p = state.player.position;
  if (Math.hypot(p.x - house.at.x, p.z - house.at.z) > LEAVE_AT && !(roleAt(house) === 'owner' && mayBuild(p.x, p.z))) {
    stop();
    return;
  }
  sinceRoom += delta;
  if (sinceRoom > 0.4) {
    sinceRoom = 0;
    const under = !!house.collider?.pick({ x: p.x, y: p.y + 8, z: p.z }, { x: p.x, y: p.y + 60, z: p.z });
    // Only on the way in and out: in between, the distance is yours.
    if (under !== indoors) state.orbitDistance = under ? ROOM_DISTANCE : indoors === null ? Math.max(state.orbitDistance, BUILD_DISTANCE) : BUILD_DISTANCE;
    indoors = under;
  }
  sinceAim += delta;
  if (sinceAim > AIM_EVERY) {
    sinceAim = 0;
    if (hand.brush) {
      ghost.visible = false;
      plan = null;
    } else aim();
  }
  if (!plan) return;
  const k = 1 - Math.exp(-delta * 24);
  ghost.position.lerp(goal, k);
  ghost.quaternion.slerp(turnGoal, k);
  shiver = Math.max(0, shiver - delta * 4);
  if (shiver) ghost.position.x += Math.sin(shiver * 40) * shiver * 0.12;
  if (plan.ok) tone.copy(WEAK).lerp(STRONG, Math.min(1, plan.strength * 1.7));
  else tone.copy(NO);
  glass.uniforms.uTone.value.lerp(tone, k);
  glass.uniforms.uAlpha.value = plan.ok ? 1 : 0.62;
}
