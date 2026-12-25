// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { terrainHeight } from './terrain.js';
import { surfaceBelow, viewClear } from './physics.js';
import { MOVE_FLAGS } from './net.js';
import { openPanelId } from './ui.js';
import {
  CAMERA_AUTO_FOLLOW_DELAY,
  CAMERA_FAR,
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
 * the player wants it; this eases there, trails the body a touch, and breathes
 * with speed. Set `state.cameraOverride` to take over completely (photo mode).
 */

const { clamp, euclideanModulo, smoothstep } = THREE.MathUtils;
/** Further than this from its target in one frame means a teleport: cut, don't fly. */
const SNAP_DISTANCE = 60;
const PORTRAIT_EXTRA_FOV = 10;

const damp = (/** @type {number} */ rate, /** @type {number} */ dt) => 1 - Math.exp(-rate * dt);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const focus = new THREE.Vector3();
const view = { yaw: 0, pitch: CAMERA_PITCH_DEFAULT, distance: 0, roll: 0, fov: CAMERA_FOV, pull: 0, clear: 1, close: false, tilt: CAMERA_SKY_TILT };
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
    settled = false;
    return;
  }
  autoFollow(delta);
  easeView(delta);
  placeCamera(camera);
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

/**
 * Swing back behind the player when they aren't steering the camera themselves,
 * so keyboard-only and one-thumb players can still see where they're going.
 */
function autoFollow(/** @type {number} */ delta) {
  if (state.isPointerDown || !state.localPlayerMoving || state.buildMode) return;
  const idle = (performance.now() - state.lastLookAt) / 1000 - CAMERA_AUTO_FOLLOW_DELAY;
  if (idle <= 0) return;
  const behind = /** @type {THREE.Group} */ (state.player).rotation.y + Math.PI;
  const off = euclideanModulo(behind - state.orbitAngle + Math.PI, Math.PI * 2) - Math.PI;
  const flying = state.moveFlags & (MOVE_FLAGS.GLIDING | MOVE_FLAGS.BOARDING);
  // sin() leaves you alone when running straight at the camera.
  state.orbitAngle += Math.sin(off) * (flying ? 1.5 : 0.55) * Math.min(1, idle) * delta;
}

function easeView(/** @type {number} */ delta) {
  const player = /** @type {THREE.Group} */ (state.player);
  const p = player.position;
  const v = state.playerVel;
  const flags = state.moveFlags;
  const gliding = !!(flags & MOVE_FLAGS.GLIDING);
  const speed = Math.hypot(v.x, v.z);
  const portrait = window.innerHeight > window.innerWidth;

  const goalY = p.y + CAMERA_LOOK_HEIGHT;
  const jumped = !settled || focus.distanceToSquared(p) > SNAP_DISTANCE ** 2;
  if (jumped) {
    focus.set(p.x, goalY, p.z);
    view.yaw = state.orbitAngle;
    view.pitch = state.orbitPitch;
    view.distance = state.orbitDistance;
    settled = true;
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

/** Lowest height the camera may have at (x, z). */
function cameraFloor(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ from) {
  const ground = surfaceBelow(x, z, from, true).y;
  const overLake = (x - ZONES.LAKE.x) ** 2 + (z - ZONES.LAKE.z) ** 2 < ZONES.LAKE.r ** 2;
  // A hillside behind you can rise past the probe; never look out from inside it.
  return Math.max(ground, terrainHeight(x, z), overLake ? LAKE_LEVEL : SEA_LEVEL) + CAMERA_GROUND_CLEARANCE;
}

/** Looking down, zoomed in or at the wardrobe mirror, the player is the subject: centre them again. */
function skyTilt() {
  if (openPanelId() === 'wardrobe') return 0;
  return CAMERA_SKY_TILT * (1 - smoothstep(view.pitch, 0.15, 0.7)) * smoothstep(view.distance, 14, 26);
}

/** @param {THREE.PerspectiveCamera} camera */
function placeCamera(camera) {
  let d = view.distance * (1 + view.pull);
  // Walls push the camera in at once and let it out slowly.
  const clear = viewClear(focus, focus.x + Math.sin(view.yaw) * Math.cos(view.pitch) * d, focus.y + Math.sin(view.pitch) * d, focus.z + Math.cos(view.yaw) * Math.cos(view.pitch) * d);
  view.clear = Math.min(clear, view.clear + (1 - view.clear) * 0.06);
  d *= view.clear;
  // Back against a wall: see past yourself, not into your own coat.
  if (state.player && d < (state.buildMode ? 11 : 5) !== view.close) state.player.visible = !(view.close = !view.close);
  const flat = Math.cos(view.pitch) * d;
  const x = focus.x + Math.sin(view.yaw) * flat;
  const z = focus.z + Math.cos(view.yaw) * flat;
  const y = focus.y + Math.sin(view.pitch) * d;
  camera.position.set(x, Math.max(y, cameraFloor(x, z, Math.max(y, focus.y) + 8)), z);
  camera.lookAt(focus);
  camera.rotateX(view.tilt * view.clear);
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
