// @ts-check
/**
 * Building. B opens it on your own ground. Look, click, and it's there.
 *
 *   click place · right click delete one thing · X delete mode: point at things and click them away · R or wheel turn · middle click copy · Shift place freely · Z undo
 *
 * With fingers: tap a spot and the piece goes there, tap the piece to set it down, slide it to move it. Anywhere else, a drag looks round.
 * In delete mode a tap deletes; if that would bring other things down, the first tap shows them and a second one means it.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { isTyping, onKey } from './ui.js';
import { playSfx } from './audio.js';
import { orbitBy, zoomBy } from './camera.js';
import { whenLifted } from './mobile-controls.js';
import { mayBuild } from './land.js';
import { carrying } from './carry.js';
import { whisper } from './say.js';
import { ghostMaterial } from './build-material.js';
import { burst } from './fx.js';
import { mark, pointed, unmark } from './build-bin.js';
import { sharedGeometry } from './build-mesh.js';
import { findPlace } from './build-snap.js';
import { purse } from './tokens.js';
import { addPieces, addWire, allowed, cutWire, mayWire, paintPiece, removePieces, roleAt, siteHere, yours } from './build-store.js';
import { closeStrip, openStrip, refreshStrip, tooDear } from './build-ui.js';
import { BY_KEY, PIECES, YAWS, quantize, rotate, tiltOf, yawOf } from '../shared/pieces.js';
import { priceOf } from '../shared/tokens.js';
import { nextSpot } from '../shared/first-house.js';

/** @typedef {import('../shared/pieces.js').Piece} Piece */
/** @typedef {import('./build-house.js').House} House */

const FAR = 170;
/** With nothing to aim at, a piece lands no further from you than this. */
const ARM = 56;
/** A press that moved less than this, in px, was a click and not a look round. */
const STILL = 6;
/** Fingers wobble more, and cover more: how far from the piece still counts as touching it, in px. */
const STILL_TOUCH = 16;
const THUMB = 56;
/** How close to a suggested spot you have to point for the piece to settle there, as a share of the screen's height. */
const PULL = 0.07;
const PULL_TOUCH = 0.13;
const AIM_EVERY = 0.045;
/** How far back the camera stands: to see the house outdoors, to see past the furniture indoors. */
const BUILD_DISTANCE = 44;
/** A phone held upright sees a narrow slice, so it stands further off. */
const UPRIGHT_DISTANCE = 62;
const ROOM_DISTANCE = 15;
const OVERLOOK = 0.5;
const FRONT = 0.5;
const MAX_UNDO = 80;
const LEAVE_AT = 150;

/** What's in your hand. */
export const hand = { t: BY_KEY.foundation.id, m: BY_KEY.foundation.mats[0], tint: 0, yaw: 0, tilt: 0, turned: false, free: false, brush: false, away: false };
/** Where the piece in your hand would go now, in the lot's axes. */
export const aimed = () => plan;

/** @type {import('./build-house.js').House | null} */
let house = null;
/** @type {THREE.Mesh | null} */
let ghost = null;
/** @type {ReturnType<typeof ghostMaterial>} */
let glass;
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
/** What each step did; `wires` were cut by it. @type {Array<{ add?: Array<[number, Piece]>, del?: Array<[number, Piece]>, wires?: number[][], paint?: [number, number] }>} */
const undo = [];
let undoLot = -1;

const pointer = new THREE.Vector2(0, 0.12);
const press = { x: 0, y: 0, t: 0, button: -1, live: false, id: -1 };
/** A finger moving the piece itself. */
const slide = { id: -1, x: 0, y: 0, atX: 0, atY: 0 };
/** Since the last piece went down, nobody has pointed anywhere: on a touchscreen the suggestion holds the next one. */
let unpointed = true;
/** The piece the first lesson is about, by key. '' for none. */
let guide = '';
/** A fainter one, where the next piece could go. @type {THREE.Mesh | null} */
let hint = null;
/** @type {ReturnType<typeof ghostMaterial>} */
let mist;
let breath = 0;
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
  const here = within();
  if (!here) return;
  // Your first house needs somebody it belongs to.
  if (roleAt(here) === 'owner' && !here.structure.count && !state.account) {
    emit('account:needed', { next: start });
    return;
  }
  house = here;
  if (house.lot !== undoLot) undo.length = 0;
  undoLot = house.lot;
  byFinger = state.isTouchDevice;
  onWorld = true;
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
    mist = ghostMaterial();
    mist.depthWrite = false;
    hint = new THREE.Mesh(ghost.geometry, mist);
    hint.renderOrder = 4;
    hint.visible = false;
    state.scene?.add(hint);
  }
  take(hand);
  sinceAim = 1;
  unpointed = true;
  facing = null;
  facedFor = '';
  pointer.set(0, 0.12);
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
  if (hint) hint.visible = false;
  setAway(false);
  slide.id = -1;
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
  setAway(false);
  const g = sharedGeometry(t, hand.m);
  if (ghost) ghost.geometry = g;
  if (hint) hint.geometry = g;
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

/** The lesson's piece: a faint one stands where it could go, until it's in the hand no longer. */
export function guideTo(/** @type {string} */ key) {
  if (guide === key) return;
  guide = key;
  document.body.classList.toggle('is-learning', !!key);
}

const outside = () => (innerHeight > innerWidth ? UPRIGHT_DISTANCE : BUILD_DISTANCE);

/** Where the view is easing to, to face the next piece; null once it's there or you've taken over. @type {number | null} */
let facing = null;
let facedFor = '';

const middle = new THREE.Vector3();
/** Where a piece's middle is on the screen, -1..1; z > 1 is behind you. @param {House} h @param {{ x: number, y: number, z: number, turn: number }} p @param {number} t */
function onScreen(h, p, t) {
  const [x, y, z] = PIECES[t].centre;
  const c = rotate(p.turn, x, y, z);
  h.toWorld(p.x + c[0], p.y + c[1], p.z + c[2], middle);
  return middle.project(/** @type {THREE.Camera} */ (state.camera));
}
/** Distance on screen in px between a -1..1 point and another. */
const apart = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ u, /** @type {number} */ v) => Math.hypot((x - u) * innerWidth, (y - v) * innerHeight) / 2;

/** The suggested spot, if the hand holds the piece it's about and hasn't gone its own way. @param {House} h @returns {{ piece: Piece, strength: number, pulls: boolean } | null} */
function suggested(h) {
  if (!guide || PIECES[hand.t].key !== guide || hand.free || hand.turned || hand.tilt || !state.camera) return null;
  const s = nextSpot(h.structure, hand.t, hand.m);
  if (!s) return null;
  const piece = quantize({ t: hand.t, m: hand.m, tint: hand.tint, ...s });
  if (!allowed(h, piece)) return null;
  const at = onScreen(h, piece, hand.t).clone();
  // People point at where a wall stands as often as at the wall.
  const foot = h.toWorld(piece.x, piece.y, piece.z).project(state.camera);
  const seen = at.z < 1 && Math.abs(at.x) < 0.92 && at.y > -0.6 && at.y < 0.9;
  const touch = state.isTouchDevice;
  // On a small screen the next spot is easily out of sight. Turn to it, once.
  const id = `${piece.t}:${piece.x}:${piece.y}:${piece.z}:${piece.turn}`;
  if (touch && unpointed && facedFor !== id) {
    facedFor = id;
    const p = /** @type {THREE.Group} */ (state.player).position;
    const w = h.toWorld(piece.x, 0, piece.z, middle);
    facing = at.z > 1 || Math.abs(at.x) > 0.45 ? Math.atan2(w.x - p.x, w.z - p.z) + Math.PI : null;
  }
  const pulls = seen && touch && unpointed || seen && Math.min(apart(at.x, at.y, pointer.x, pointer.y), apart(foot.x, foot.y, pointer.x, pointer.y)) < innerHeight * (touch ? PULL_TOUCH : PULL);
  return { piece, strength: Math.max(0.3, h.structure.test(piece)), pulls };
}

function showHint(/** @type {House} */ h, /** @type {Piece | null} */ p) {
  if (!hint) return;
  hint.visible = !!p;
  if (!p) return;
  h.toWorld(p.x, p.y, p.z, hint.position);
  hint.rotation.set(0, (yawOf(p.turn) / YAWS) * Math.PI * 2 + h.at.yaw, 0, 'YXZ');
}

function aim() {
  const seen = look();
  if (!seen || !house) return;
  const h = house;
  const hit = seen.slot >= 0 ? seen : null;
  const ready = suggested(h);
  showHint(h, ready && !ready.pulls ? ready.piece : null);
  const { piece, strength } = ready?.pulls ? ready : findPlace(h, { from: h.toLocal(from), to: h.toLocal(to), hit, at: h.toLocal(seen.at), deep: seen.deep, room: indoors && state.camera && state.player ? Math.max(4, state.camera.position.distanceTo(state.player.position) - 4) : undefined }, hand);
  const ok = strength > 0 && allowed(h, piece) && priceOf(piece.t, piece.m) <= purse();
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
  if (hand.away) return takeAway();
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
  if (!plan.ok) {
    refuse();
    if (plan.strength > 0 && priceOf(plan.piece.t, plan.piece.m) > purse()) tooDear();
    return;
  }
  const { piece } = plan;
  remember({ add: addPieces(house, [piece]).map((i) => /** @type {[number, Piece]} */ ([i, piece])) });
  emit('build:placed', { house, piece: plan.piece });
  if ('vibrate' in navigator && state.isTouchDevice) navigator.vibrate(10);
  unpointed = true;
  plan = null;
  sinceAim = 1;
  refreshStrip();
}

/** Delete what you're pointing at. */
export function takeAway() {
  if (!house) return;
  const h = house;
  const seen = pointed(h, pointer, { cables: hand.away, finger: byFinger });
  if (!seen) return;
  if (seen.wire >= 0) {
    const w = h.wires[seen.wire];
    if (!w) return;
    if (!mayTake(h, seen)) return refuse();
    playSfx('remove', { position: seen.at, volume: 0.4, pitch: 1.4 });
    remember({ wires: [w] });
    h.unwire(seen.wire);
    cutWire(h, seen.wire);
    forget();
    return;
  }
  if (!mayTake(h, seen)) return refuse();
  const who = roleAt(h) === 'guest' ? undefined : h.guests.get(seen.slot);
  burst({ position: seen.at, count: 12, color: [0xff5a48, 0xb9ad9a], speed: 8, size: 0.4, life: 0.5, spread: 1.2, gravity: 8 });
  takeSlots(h, [seen.slot], seen.at);
  forget();
  if (who) tidied = { lot: h.lot, ...who, at: performance.now() };
  // Nothing left to delete: back to building.
  if (!h.structure.count) setAway(false);
}
const mayTake = (/** @type {House} */ h, /** @type {import('./build-bin.js').Seen} */ seen) => {
  if (seen.wire < 0) return yours(h, [seen.slot]);
  const w = h.wires[seen.wire];
  return !!w && mayWire(h, w[0]) && mayWire(h, w[1]);
};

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

// ── Delete mode: see what goes before it goes ─────────────────

/** What a click would delete. `falls` is how many more come down with it. @type {{ name: string, falls: number, blocked: boolean } | null} */
let doomed = null;
let doomedKey = '';
/** The last thing to point was a finger, which can't hover. */
let byFinger = false;
/** The mouse is on the world and not on a button. */
let onWorld = true;

/** Into delete mode, or out of it. */
export function setAway(/** @type {boolean} */ on_) {
  if (hand.away === on_ || (on_ && !house?.structure.count)) return;
  hand.away = on_;
  if (on_ && hand.brush) {
    hand.brush = false;
    hand.tint = 0;
  }
  document.body.classList.toggle('is-deleting', on_);
  playSfx('click', { volume: 0.3, pitch: on_ ? 0.75 : 1.1 });
  forget();
  plan = null;
  sinceAim = 1;
  refreshStrip();
}
function forget() {
  doomed = null;
  doomedKey = '';
  unmark();
  refreshStrip();
}

/** Turn what's pointed at red, and what it holds up amber. */
function markPointed() {
  if (!house) return;
  const h = house;
  const seen = onWorld || byFinger ? pointed(h, pointer, { cables: true, finger: byFinger }) : null;
  const key = seen ? `${seen.wire}:${seen.slot}:${h.structure.count}` : '';
  if (key === doomedKey) return;
  forget();
  doomedKey = key;
  if (!seen) return;
  const blocked = !mayTake(h, seen);
  const falls = blocked || seen.wire >= 0 ? [] : h.structure.falls([seen.slot]);
  const p = h.pieces[seen.slot];
  doomed = { name: seen.wire >= 0 || !p ? 'cable' : PIECES[p.t].name.toLowerCase(), falls: falls.length, blocked };
  if (!blocked) mark(h, seen, falls);
  refreshStrip();
}
/** A tap in delete mode. Alone, a thing goes at once; if others would fall, only the second tap takes it. */
function tapAway() {
  const was = doomedKey;
  markPointed();
  if (!doomed) return;
  if (doomed.blocked) return refuse();
  if (doomed.falls && doomedKey !== was) {
    playSfx('click', { volume: 0.4, pitch: 0.75 });
    if ('vibrate' in navigator) navigator.vibrate(10);
    return;
  }
  takeAway();
  if ('vibrate' in navigator) navigator.vibrate(18);
}
/** What a click would delete, for the strip to say. */
export const marked = () => doomed;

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
  }
  for (const [a, b, slack] of step.wires ?? []) if (h.pieces[a] && h.pieces[b]) addWire(h, a, b, slack);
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
  const spot = (/** @type {number} */ x, /** @type {number} */ y) => {
    const r = canvas.getBoundingClientRect();
    return /** @type {const} */ ([((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2]);
  };
  const point = (/** @type {PointerEvent} */ e) => {
    unpointed = false;
    byFinger = e.pointerType === 'touch';
    onWorld = e.target === canvas;
    pointer.set(...spot(e.clientX, e.clientY));
  };
  /** Under your finger, the piece itself? @param {PointerEvent} e @param {number} [reach] */
  const onPiece = (e, reach = THUMB) => {
    if (!house || !plan || !ghost?.visible || !state.camera || hand.brush || hand.away) return false;
    const [x, y] = spot(e.clientX, e.clientY);
    const at = onScreen(house, plan.piece, hand.t);
    if (at.z > 1) return false;
    if (apart(x, y, at.x, at.y) < reach) return true;
    ray.setFromCamera(middle.set(x, y, 0), state.camera);
    return ray.intersectObject(ghost, false).length > 0;
  };
  // Ahead of the camera's own handler: a finger that starts on the piece moves the piece, not the view.
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.buildMode || e.pointerType !== 'touch' || slide.id >= 0 || !onPiece(e)) return;
    e.stopImmediatePropagation();
    const at = onScreen(/** @type {House} */ (house), /** @type {NonNullable<typeof plan>} */ (plan).piece, hand.t);
    Object.assign(slide, { id: e.pointerId, x: e.clientX, y: e.clientY, atX: at.x, atY: at.y });
    Object.assign(press, { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, live: true, id: e.pointerId });
    whenLifted(e.pointerId, () => { if (slide.id === e.pointerId) slide.id = -1; });
  }, { capture: true });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== slide.id || !state.buildMode) return;
    if (press.live && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= STILL_TOUCH) return;
    press.live = false;
    unpointed = false;
    const r = canvas.getBoundingClientRect();
    // From where the piece was, not from the finger: it stays in sight above your thumb.
    pointer.set(slide.atX + ((e.clientX - slide.x) / r.width) * 2, slide.atY - ((e.clientY - slide.y) / r.height) * 2);
  });
  window.addEventListener('pointermove', (e) => {
    if (!state.buildMode || e.pointerType === 'touch') return;
    point(e);
    if (press.live && Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL) press.live = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.buildMode) return;
    if (e.button === 1) e.preventDefault(); // no autoscroll
    Object.assign(press, { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, live: e.pointerType === 'touch' || e.isPrimary, id: e.pointerId });
  });
  window.addEventListener('pointerup', (e) => {
    if (!state.buildMode || !press.live || e.button !== press.button || e.pointerId !== press.id) return;
    press.live = false;
    const touch = e.pointerType === 'touch';
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > (touch ? STILL_TOUCH : STILL) || performance.now() - press.t > 600) return;
    if (touch) {
      // A finger points first. On the piece itself, it sets it down.
      if (onPiece(e)) return place();
      point(e);
      if (hand.away) return tapAway();
      sinceAim = 1;
      return;
    }
    point(e);
    sinceAim = 1;
    if (e.button === 0) place(); // or deletes, in delete mode
    else if (e.button === 2) takeAway();
    else if (e.button === 1) copy();
  });
  // Ahead of the camera's own wheel handler: here the wheel turns the piece, and zooms with Ctrl or Alt held.
  canvas.addEventListener('wheel', (e) => {
    if (!state.buildMode || e.ctrlKey || hand.away) return; // nothing in hand to turn: it zooms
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
  when('KeyR', () => { if (!hand.away) turnHand(1); });
  when('KeyV', () => { if (!hand.away) tipHand(); });
  when('KeyX', () => setAway(!hand.away));
  when('Delete', () => setAway(!hand.away));
  when('KeyZ', undoLast);
  when('Escape', () => (hand.away ? setAway(false) : stop()));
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
    forget();
    if (state.buildMode) openStrip(h);
  });
  on('build:refused', ({ why }) => {
    refuse();
    if (why === 'tokens') tooDear();
    if (why === 'account') { stop(); emit('account:needed', { next: start }); }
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
    if (under !== indoors) state.orbitDistance = under ? ROOM_DISTANCE : indoors === null ? Math.max(state.orbitDistance, outside()) : outside();
    indoors = under;
  }
  sinceAim += delta;
  if (sinceAim > AIM_EVERY) {
    sinceAim = 0;
    if (hand.brush || hand.away) {
      ghost.visible = false;
      plan = null;
      if (hint) hint.visible = false;
      // A finger can't hover: what it marked stays marked until the house changes.
      if (hand.away && !byFinger) markPointed();
      else if (doomedKey && !doomedKey.endsWith(`:${house.structure.count}`)) forget();
    } else aim();
  }
  if (facing !== null) {
    const left = Math.atan2(Math.sin(facing - state.orbitAngle), Math.cos(facing - state.orbitAngle));
    if (state.isPointerDown || slide.id >= 0 || Math.abs(left) < 0.02) facing = null;
    else state.orbitAngle += left * (1 - Math.exp(-delta * 3.5));
  }
  if (hint?.visible) {
    breath += delta;
    mist.uniforms.uAlpha.value = 0.3 + 0.14 * Math.sin(breath * 2.2);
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
