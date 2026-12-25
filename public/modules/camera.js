// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { terrainHeight } from './terrain.js';
import { roomClear, surfaceBelow, viewClear } from './physics.js';
import { MOVE_FLAGS } from './net.js';
import { facing, setSightline } from './load-field.js';
import { partner } from './say.js';
import {
  CAMERA_DRESS_BODY,
  CAMERA_DRESS_MIDDLE,
  CAMERA_DRESS_TOP,
  CAMERA_FAR,
  CAMERA_FOLLOW_DELAY,
  CAMERA_FOLLOW_EASE,
  CAMERA_FOLLOW_LEAD,
  CAMERA_FOLLOW_MAX_SPEED,
  CAMERA_FOLLOW_MAX_SPEED_CALM,
  CAMERA_FOLLOW_SETTLE,
  CAMERA_FOLLOW_SPRING,
  CAMERA_FOV,
  CAMERA_GROUND_CLEARANCE,
  CAMERA_LOOK_HEIGHT,
  CAMERA_LOOK_Y_WITH_MODEL,
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  CAMERA_NEAR,
  CAMERA_PITCH_DEFAULT,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
  CAMERA_SKY_TILT,
  LAKE_LEVEL,
  PLAYER_MOVE_SPEED,
  SEA_LEVEL,
  XR_RIG_FOOT_OFFSET_Y,
  XR_THIRD_PERSON_ORBIT_DISTANCE,
  XR_THIRD_PERSON_ORBIT_HEIGHT,
  ZONES,
} from './constants.js';

/**
 * Third-person camera. `state.orbitAngle / orbitPitch / orbitDistance` are where
 * the player wants it; this eases there, stays behind them as they turn, trails
 * the body a touch, and breathes with speed. Set `state.cameraOverride` to take
 * over completely (photo mode).
 */

const { clamp, euclideanModulo, smoothstep } = THREE.MathUtils;
/** Further than this from its target in one frame means a teleport: cut, don't fly. */
const SNAP_DISTANCE = 60;
const PORTRAIT_EXTRA_FOV = 10;

const damp = (/** @type {number} */ rate, /** @type {number} */ dt) => 1 - Math.exp(-rate * dt);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const focus = new THREE.Vector3();
const view = { yaw: 0, pitch: CAMERA_PITCH_DEFAULT, distance: 0, roll: 0, fov: CAMERA_FOV, pull: 0, clear: 1, close: false, tilt: CAMERA_SKY_TILT, stand: CAMERA_MAX_DISTANCE, shoulder: 0, side: 1, lean: 1, lift: 0, jumped: true, sit: 0, dress: 0, covered: 0 };
/** What the camera backs away from: the player's head, or a point past their shoulder. */
const eye = new THREE.Vector3();
/** Closer than this it starts to move to the shoulder; how far across and up that is, and how far it feels for room. */
const SHOULDER_FROM = 13;
const SHOULDER_OUT = 3.2;
const SHOULDER_UP = 0.9;
const SHOULDER_REACH = 4;
/** Radians to either side in which walls are felt before they arrive. */
const WHISKER = 0.24;
/** A bit more than half a doorway. */
const JAMB = 6;
const edge = new THREE.Vector3();
const GIVE_WAY = 40;
/** Less than this to stand back in, and a camera left alone goes looking for more. */
const CRAMPED = 9;
const SEATED_DISTANCE = 17;
/** Nearer than this there is nothing to see but the back of your own head. */
const TOO_CLOSE = 3.2;
const BUILDING_CLOSE = 11;
/** How far back it could stand, at angles around the present one. */
const rooms = new Float32Array(13).fill(-1);
let look = 0;
/** The two-shot while someone is talking to you: `k` eases in and out, `at` is the point between you. */
const two = { k: 0, nudged: 0, since: 0, yaw: 0, apart: 0, at: new THREE.Vector3(), who: /** @type {object | null} */ (null) };
/** Turning the view by less than this, all told, doesn't end it. */
const NUDGE = 0.12;
const FACE_HEIGHT = 9;
/** Closest and furthest the camera stands for it, and how far across the frame the two of you are kept. */
const TWO_NEAR = 12.5;
const TWO_ACROSS = 6;
/** Going round behind the player: how fast, to where, where it last left the view, and seconds left to finish in. */
const chase = { speed: 0, behind: 0, yaw: 0, left: 0 };
let trauma = 0;
let settled = false;

export function createCamera() {
  state.camera = new THREE.PerspectiveCamera(CAMERA_FOV, window.innerWidth / window.innerHeight, CAMERA_NEAR, CAMERA_FAR);
  state.orbitPitch = CAMERA_PITCH_DEFAULT;
  state.lastLookAt = 0;
  state.cameraOverride = null;
  state.xrRig = new THREE.Group();
  state.xrTrackingScale = new THREE.Group();
  state.xrTrackingScale.name = 'xr-tracking-scale';
}

/** Player-driven look, shared by mouse and touch. Angles in radians. */
export function orbitBy(/** @type {number} */ yaw, /** @type {number} */ pitch) {
  state.orbitAngle += yaw;
  state.orbitPitch = clamp(state.orbitPitch + pitch, state.buildMode ? -1.15 : CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);
  // A hand resting on the mouse isn't looking around.
  two.nudged += Math.abs(yaw) + Math.abs(pitch);
  if (two.who && two.nudged < NUDGE) return;
  state.lastLookAt = performance.now();
}

/** @param {number} factor - above 1 moves away */
export function zoomBy(factor) {
  state.orbitDistance = clamp(state.orbitDistance * factor, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);
}

/** Jolt the view. 0.2 is a bump, 1 is an earthquake. */
export function shakeCamera(/** @type {number} */ amount) {
  if (!calm.matches) trauma = Math.min(1, trauma + amount);
}

export function updateCamera(delta = 1 / 60) {
  const { player, camera } = state;
  if (!player || !camera) return;

  const presenting = state.renderer?.xr?.isPresenting === true;
  if (!presenting && camera.parent) camera.parent.remove(camera);
  if (presenting && state.xrRig) {
    placeXrRig(player.position, state.xrRig, camera);
    return;
  }
  if (state.cameraOverride) {
    state.cameraOverride(camera, delta);
    if (view.close) player.visible = !(view.close = false);
    settled = false;
    state.cameraFollow = chase.speed = chase.left = 0;
    setSightline(0, 0, 0, 0);
    return;
  }
  frameTalk(player.position, delta);
  followBehind(delta);
  easeView(delta);
  placeCamera(camera, delta);
}

/** @param {THREE.Vector3} p @param {THREE.Group} rig @param {THREE.Camera} camera */
function placeXrRig(p, rig, camera) {
  if (state.vrPov === 'first') {
    rig.position.set(p.x, p.y + XR_RIG_FOOT_OFFSET_Y, p.z);
    rig.rotation.set(0, 0, 0);
  } else {
    rig.position.set(
      p.x + Math.sin(state.orbitAngle) * XR_THIRD_PERSON_ORBIT_DISTANCE,
      p.y + XR_THIRD_PERSON_ORBIT_HEIGHT,
      p.z + Math.cos(state.orbitAngle) * XR_THIRD_PERSON_ORBIT_DISTANCE
    );
    rig.lookAt(p.x, p.y + CAMERA_LOOK_Y_WITH_MODEL, p.z);
  }
  camera.position.set(0, 0, 0);
  camera.rotation.set(0, 0, 0);
}

/** How much a friend standing about would be in the picture from there: 0 not at all, up to 3 each. */
function crowding(/** @type {THREE.Vector3} */ mid, /** @type {number} */ yaw) {
  let sum = 0;
  for (const { group } of state.remotePlayers.values()) {
    const dx = group.position.x - mid.x;
    const dz = group.position.z - mid.z;
    const along = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    if (along < 0.5 || along > TWO_NEAR + 2 || Math.abs(group.position.y - mid.y) > 14) continue;
    const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw));
    sum += 3 * (1 - smoothstep(across, 2, 6));
  }
  return sum;
}

/**
 * When someone talks to you, step round to the side until you can see them past yourself, then hold still. Looking
 * around yourself ends it at once: it's an offer.
 * @param {THREE.Vector3} p
 */
function frameTalk(p, /** @type {number} */ delta) {
  const talk = partner();
  const at = talk?.at;
  if (talk && at && talk !== two.who) {
    two.since = performance.now();
    two.nudged = 0;
    two.apart = Math.hypot(at.x - p.x, at.z - p.z);
    const toward = Math.atan2(at.x - p.x, at.z - p.z);
    const side = Math.asin(clamp(TWO_ACROSS / Math.max(two.apart, 0.1), 0.45, 0.98));
    const mid = new THREE.Vector3((p.x + at.x) / 2, p.y + CAMERA_LOOK_HEIGHT, (p.z + at.z) / 2);
    let best = -Infinity;
    // From behind you, left or right; or, where that way is a wall, from behind them.
    for (const yaw of [toward + Math.PI - side, toward + Math.PI + side, toward - side, toward + side]) {
      const room = viewClear(mid, mid.x + Math.sin(yaw) * TWO_NEAR, mid.y + 2, mid.z + Math.cos(yaw) * TWO_NEAR);
      // Their face matters most, then room to stand, then the shortest way round.
      const score = Math.cos(yaw - (talk.face?.() ?? 0)) * (two.apart > 3 ? 0.8 : 0.3) + room * 2 + Math.cos(yaw - state.orbitAngle) * 0.7 + Math.cos(yaw - toward - Math.PI) * 0.5;
      const seen = score - crowding(mid, yaw);
      if (seen > best) { best = seen; two.yaw = yaw; }
    }
  }
  two.who = talk;
  const on = talk && at && state.lastLookAt < two.since && two.apart < 24;
  two.k += ((on ? 1 : 0) - two.k) * damp(on ? 3 : 4.5, delta);
  facing.w = two.k;
  if (!on || !at) return;
  const up = (at.y ?? p.y) - p.y;
  facing.set(at.x, p.y + up + FACE_HEIGHT, at.z, two.k);
  two.at.set((at.x - p.x) / 2, clamp(up / 2, -3, 3), (at.z - p.z) / 2);
  state.orbitAngle += turnBetween(state.orbitAngle, two.yaw) * damp(2.6, delta);
  state.orbitPitch += (0.1 - state.orbitPitch) * damp(2.6, delta);
}

/** Shortest way round from `from` to `to`. */
const turnBetween = (/** @type {number} */ from, /** @type {number} */ to) => euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;

/**
 * Stay behind the player: a critically damped spring, so it eases in, never overshoots, and trails a bend just enough
 * to show it. Looking around yourself takes over; it comes back once you've let go and are on the move.
 */
function followBehind(/** @type {number} */ delta) {
  const idle = (performance.now() - state.lastLookAt) / 1000 - CAMERA_FOLLOW_DELAY;
  const free = !state.isPointerDown && !state.buildMode && idle > 0;
  if (free && state.localPlayerMoving) {
    state.cameraFollow = Math.min(1, idle / CAMERA_FOLLOW_EASE) * (1 - two.k);
    chase.behind = /** @type {THREE.Group} */ (state.player).rotation.y + Math.PI;
    chase.left = CAMERA_FOLLOW_SETTLE;
  } else {
    // Stopped halfway round: finish the move, unless something else has turned the view since.
    chase.left = free && state.orbitAngle === chase.yaw ? chase.left - delta : 0;
    if (chase.left <= 0) {
      state.cameraFollow = chase.speed = 0;
      return;
    }
  }
  let off = turnBetween(state.orbitAngle, chase.behind);
  // Straight behind is as near one way as the other: keep going the way it's going.
  if (Math.abs(off) > 2.8 && off * chase.speed < 0) off -= Math.sign(off) * Math.PI * 2;
  const turning = state.localPlayerMoving ? clamp(state.avatar?.motion.turn ?? 0, -2.5, 2.5) * CAMERA_FOLLOW_LEAD : 0;
  const pull = off * CAMERA_FOLLOW_SPRING ** 2 + turning * 2 * CAMERA_FOLLOW_SPRING;
  const most = calm.matches ? CAMERA_FOLLOW_MAX_SPEED_CALM : CAMERA_FOLLOW_MAX_SPEED;
  chase.speed = clamp((chase.speed + pull * delta) / (1 + 2 * CAMERA_FOLLOW_SPRING * delta), -most, most);
  const step = chase.speed * state.cameraFollow * delta;
  state.orbitAngle += step;
  // The view moved, not the player's mind: whatever they're holding still means the same way across the ground.
  state.steerAngle -= step;
  chase.yaw = state.orbitAngle;
  if (!state.localPlayerMoving && Math.abs(off) < 0.005) chase.left = 0;
}

function easeView(/** @type {number} */ delta) {
  const player = /** @type {THREE.Group} */ (state.player);
  const p = player.position;
  const v = state.playerVel;
  const flags = state.moveFlags;
  const gliding = !!(flags & MOVE_FLAGS.GLIDING);
  const speed = Math.hypot(v.x, v.z);
  const portrait = window.innerHeight > window.innerWidth;

  // On a chair: lower, and closer.
  view.sit += ((state.avatar?.emote?.id === 'chair' ? 1 : 0) - view.sit) * damp(3, delta);
  // Changing clothes with a panel over the lower part of the screen: head to toe, in what's left of it.
  if (state.dressing) view.covered = state.dressing;
  view.dress += ((state.dressing ? 1 : 0) - view.dress) * damp(5, delta);
  const goalY = p.y + CAMERA_LOOK_HEIGHT - two.k * 0.4 - view.sit * 2.2 - (CAMERA_LOOK_HEIGHT - CAMERA_DRESS_MIDDLE) * view.dress * (1 - view.sit);
  const jumped = !settled || focus.distanceToSquared(p) > SNAP_DISTANCE ** 2;
  if (jumped) {
    focus.set(p.x, goalY, p.z);
    view.yaw = state.orbitAngle;
    view.pitch = state.orbitPitch;
    view.distance = state.orbitDistance;
    settled = view.jumped = true;
  }
  focus.x += (p.x - focus.x) * damp(13, delta);
  focus.z += (p.z - focus.z) * damp(13, delta);
  // Small hops barely move the camera; long drops are followed closely.
  focus.y += (goalY - focus.y) * damp(4.5 + Math.abs(goalY - focus.y) * 0.7, delta);

  view.yaw += (state.orbitAngle - view.yaw) * damp(20, delta);
  view.pitch += (state.orbitPitch - view.pitch) * damp(20, delta);
  const rush = clamp((speed - PLAYER_MOVE_SPEED) / 60, 0, 1);
  view.pull += ((gliding ? 0.38 : flags & MOVE_FLAGS.BOARDING ? 0.18 : 0) + rush * 0.12 - view.pull) * damp(2.2, delta);
  view.distance += (state.orbitDistance - view.distance) * damp(12, delta);
  view.tilt += (skyTilt() - view.tilt) * damp(6, delta);

  const base = CAMERA_FOV + (portrait ? PORTRAIT_EXTRA_FOV : 0);
  view.fov += (base + (calm.matches ? 0 : rush * 13) - view.fov) * damp(4, delta);
  const turn = state.avatar?.motion.turn ?? 0;
  const banking = !calm.matches && flags & (MOVE_FLAGS.GLIDING | MOVE_FLAGS.BOARDING);
  view.roll += ((banking ? clamp(turn, -2.4, 2.4) * 0.035 * rush : 0) - view.roll) * damp(4, delta);
  trauma = Math.max(0, trauma - delta * 1.9);
}

/** Lowest height a camera at (x, y, z) may have. What rises higher than this looks for is a wall, and stops it sooner. */
function cameraFloor(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ y) {
  const ground = surfaceBelow(x, z, y, true).y;
  const overLake = (x - ZONES.LAKE.x) ** 2 + (z - ZONES.LAKE.z) ** 2 < ZONES.LAKE.r ** 2;
  // A hillside behind you can rise past the probe; never look out from inside it.
  return Math.max(ground, terrainHeight(x, z), overLake ? LAKE_LEVEL : SEA_LEVEL) + CAMERA_GROUND_CLEARANCE;
}

/** Looking down or zoomed in, the player is the subject: centre them again. */
function skyTilt() {
  return CAMERA_SKY_TILT * (1 - smoothstep(view.pitch, 0.15, 0.7)) * smoothstep(view.distance, 14, 26);
}

/** How far a camera could stand back from `from` at this yaw, 0..1 of `d`. */
function room(/** @type {THREE.Vector3} */ from, /** @type {number} */ yaw, /** @type {number} */ d) {
  const flat = Math.cos(view.pitch) * d;
  return viewClear(from, from.x + Math.sin(yaw) * flat, from.y + Math.sin(view.pitch) * d, from.z + Math.cos(yaw) * flat);
}

/**
 * Nowhere to stand back: look past the player's shoulder, on whichever side has the room, instead of into their coat.
 * Writes `eye`, the point the camera backs away from.
 */
function leanOut(/** @type {number} */ delta) {
  const goal = (1 - smoothstep(view.stand, SHOULDER_FROM * 0.55, SHOULDER_FROM)) * (1 - two.k);
  view.shoulder += (goal - view.shoulder) * damp(5, delta);
  eye.copy(focus);
  if (view.shoulder < 0.01) return;
  const rx = Math.cos(view.yaw);
  const rz = -Math.sin(view.yaw);
  const right = viewClear(focus, focus.x + rx * SHOULDER_REACH, focus.y, focus.z + rz * SHOULDER_REACH);
  const left = viewClear(focus, focus.x - rx * SHOULDER_REACH, focus.y, focus.z - rz * SHOULDER_REACH);
  if (right < 0.7 && left > right + 0.15) view.side = -1;
  else if (left < 0.7 && right > left + 0.15) view.side = 1;
  view.lean += (view.side - view.lean) * damp(4, delta);
  const out = view.lean * SHOULDER_OUT * view.shoulder;
  const most = (out > 0 ? right : left) * SHOULDER_REACH;
  const k = clamp(out, -most, most);
  eye.x += rx * k;
  eye.z += rz * k;
  eye.y += SHOULDER_UP * view.shoulder;
}

/** Standing still with a wall at your back, the view drifts round to where there's room, one look a frame. */
function findRoom(/** @type {number} */ delta, /** @type {number} */ d) {
  if (state.localPlayerMoving || state.isPointerDown || state.buildMode || two.k > 0.05) { rooms.fill(-1); return; }
  look = (look + 1) % rooms.length;
  // All the way round, from where it is now.
  const off = (look - (rooms.length - 1) / 2) * (Math.PI * 2 / rooms.length);
  // A gap with something shut on either side is a doorway, and through it is another room.
  const way = state.orbitAngle + off;
  rooms[look] = Math.min(room(focus, way, d), room(focus, way - WHISKER, d), room(focus, way + WHISKER, d)) * d;
  if (view.stand > CRAMPED || performance.now() - state.lastLookAt < 1500) return;
  let best = -1;
  let score = view.stand + 4;
  for (let i = 0; i < rooms.length; i++) {
    if (rooms[i] < 0) return;
    const s = rooms[i] - Math.abs(i - (rooms.length - 1) / 2) * 0.8;
    if (s > score) { score = s; best = i; }
  }
  if (best >= 0) state.orbitAngle += Math.sign(best - (rooms.length - 1) / 2) * 0.8 * delta;
}

/**
 * How far back you can stand without backing out through a doorway: feel along both sides of the view, a door's width
 * apart. If both are shut and only the middle is open, it's a door, and the camera stays in here with you.
 */
function thisSide(/** @type {number} */ d) {
  const rx = Math.cos(view.yaw);
  const rz = -Math.sin(view.yaw);
  const flat = Math.cos(view.pitch) * d;
  const up = Math.sin(view.pitch) * d;
  let most = 0;
  for (let side = -1; side <= 1; side += 2) {
    const out = side * JAMB * 0.96 * viewClear(focus, focus.x + rx * side * JAMB, focus.y, focus.z + rz * side * JAMB);
    edge.set(focus.x + rx * out, focus.y, focus.z + rz * out);
    most = Math.max(most, viewClear(edge, edge.x + Math.sin(view.yaw) * flat, edge.y + up, edge.z + Math.cos(view.yaw) * flat));
  }
  return most;
}

/** @param {THREE.PerspectiveCamera} camera */
function placeCamera(camera, /** @type {number} */ delta) {
  let d = view.distance * (1 + view.pull);
  d += (Math.max(TWO_NEAR, two.apart * 1.5) - d) * two.k;
  d += (Math.min(d, SEATED_DISTANCE) - d) * view.sit;
  const half = Math.tan(THREE.MathUtils.degToRad(view.fov / 2));
  d += (CAMERA_DRESS_BODY / ((1 - view.covered - CAMERA_DRESS_TOP) * 2 * half) - d) * view.dress;
  focus.addScaledVector(two.at, two.k);
  if (view.jumped) { view.stand = d; view.clear = room(focus, view.yaw, d); }
  findRoom(delta, d);
  leanOut(delta);
  // A wall about to come between you is felt from either side of the view, so by the time it does there's little left
  // to give; the rest goes in the blink it takes a wall to pass.
  const cx = eye.x + Math.sin(view.yaw) * Math.cos(view.pitch) * d;
  const cy = eye.y + Math.sin(view.pitch) * d;
  const cz = eye.z + Math.cos(view.yaw) * Math.cos(view.pitch) * d;
  const clear = Math.min(viewClear(eye, cx, cy, cz), room(focus, view.yaw, d));
  const left = room(eye, view.yaw - WHISKER, d);
  const right = room(eye, view.yaw + WHISKER, d);
  const soon = Math.min(left, right);
  const inside = roomClear(focus, cx, cy, cz);
  // Both sides shut and the middle open is a door or a window: stay on this side of it.
  const door = thisSide(d);
  const goal = Math.min(clear, inside, Math.max(left, right), door, soon + (1 - soon) * 0.4);
  view.clear += (goal - view.clear) * damp(goal >= view.clear ? 2.6 : goal === door ? 5.5 : 9, delta);
  if (view.clear > clear) view.clear = clear + (view.clear - clear) * Math.exp(-GIVE_WAY * delta);
  d *= view.clear;
  view.stand += (d - view.stand) * damp(6, delta);
  // While building, your own back is in the way of what you're aiming at much sooner.
  if (state.player && d < (state.buildMode ? BUILDING_CLOSE : TOO_CLOSE) !== view.close) state.player.visible = !(view.close = !view.close);
  const flat = Math.cos(view.pitch) * d;
  const x = eye.x + Math.sin(view.yaw) * flat;
  const z = eye.z + Math.cos(view.yaw) * flat;
  const y = eye.y + Math.sin(view.pitch) * d;
  const lift = Math.max(0, cameraFloor(x, z, y) - y);
  view.lift = view.jumped ? lift : view.lift + (lift - view.lift) * damp(lift > view.lift ? 14 : 6, delta);
  view.jumped = false;
  camera.position.set(x, Math.max(y + view.lift, terrainHeight(x, z) + 1), z);
  camera.lookAt(eye);
  focus.addScaledVector(two.at, -two.k);
  // Opened toward you, never toward the middle of the two of you: that can be a counter.
  setSightline(focus.x, focus.y, focus.z, 1);
  camera.rotateX(view.tilt * view.clear * (1 - two.k) * (1 - view.dress) - Math.atan((view.covered - CAMERA_DRESS_TOP) * half) * view.dress);
  camera.rotateZ(view.roll);
  if (trauma > 0) shake(camera);
  if (Math.abs(camera.fov - view.fov) > 0.02) {
    camera.fov = view.fov;
    camera.updateProjectionMatrix();
  }
}

/** Trauma squared, so small bumps stay subtle. @param {THREE.Camera} camera */
function shake(camera) {
  const t = performance.now() / 1000;
  const k = trauma * trauma;
  camera.position.x += Math.sin(t * 61) * k * 1.3;
  camera.position.y += Math.sin(t * 73 + 1) * k * 1.3;
  camera.rotateZ(Math.sin(t * 57 + 2) * k * 0.05);
}
