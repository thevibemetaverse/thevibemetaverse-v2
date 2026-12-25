// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { partner } from './say.js';
import { emit, on } from './bus.js';
import { MOVE_FLAGS } from './net.js';
import { burst } from './fx.js';
import { actions } from './input.js';
import { lookKeys, moveKeys } from './key-scheme.js';
import { orbitBy, shakeCamera } from './camera.js';
import { body, moveBody, onLaunched, placeBody, setBoarding, wrapAngle } from './locomotion.js';
import { WINGTIPS } from './gear.js';
import { groundHeightAt } from './physics.js';
import {
  airJumpPuff, initMovementFx, jumpPuff, landingPuff, ring, splash, tintTrails, updateMovementFx, updateTrails,
} from './movement-fx.js';
import {
  GAMEPAD_ORBIT_SPEED,
  KEY_ORBIT_SPEED,
  MOVE_FLAG_FLIP,
  PLAYER_KILL_Y,
  PLAYER_SPAWN_Z,
  STEER_FRESH_ANGLE,
  STEER_MAX_LEAD,
  STEER_TURN_RATE,
  STEER_TURN_RATE_VEHICLE,
  VR_FP_COMFORT_YAW_SPEED,
  ZONES,
} from './constants.js';

/**
 * The local player: turns keys, touch, gamepad and VR sticks into input for
 * locomotion.js, then dresses the result up (avatar, effects, flags for others).
 */

/** Arrivals fan out a little so a crowd doesn't spawn inside itself. */
const SPAWN_SPREAD = 9;
/** Remotes only see 20 snapshots a second; hold the flip bit long enough to be in one. */
const FLIP_FLAG_SECONDS = 0.2;
const FULL_TILT = 0.92;

/** @type {import('./locomotion.js').MoveInput} */
const input = { x: 0, z: 0, sprint: false, jumpHeld: false, dive: false };
/** The direction held last frame, radians left of ahead, or null if none was. @type {number | null} */
let held = null;
let flipFlag = 0;
let sinceRipple = 0;
let sinceSpark = 0;
const emitters = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const trailStrength = [0, 0, 0];

export function createPlayer() {
  const player = new THREE.Group();
  body.pos = player.position;
  body.vel = state.playerVel;
  state.player = player;
  state.scene?.add(player);
  placeAtSpawn();
  initMovementFx();
  wireEffects();
}

function placeAtSpawn() {
  const angle = Math.random() * Math.PI * 2;
  const reach = Math.sqrt(Math.random()) * SPAWN_SPREAD; // sqrt spreads evenly over the disc
  const x = Math.sin(angle) * reach;
  const z = PLAYER_SPAWN_Z + Math.cos(angle) * reach;
  placeBody(x, groundHeightAt(x, z, 20), z);
  body.heading = Math.atan2(ZONES.PLAZA.x - x, ZONES.PLAZA.z - z);
  if (state.player) state.player.rotation.y = body.heading;
}

function wireEffects() {
  on('local:jump', ({ position }) => jumpPuff(position));
  on('local:doublejump', ({ position }) => {
    flipFlag = FLIP_FLAG_SECONDS;
    airJumpPuff(position);
  });
  on('local:land', ({ position, impact }) => {
    landingPuff(position, impact);
    state.avatar?.kick(-Math.min(impact, 110) * 0.075);
    if (impact > 75) shakeCamera((impact - 60) / 90);
  });
  on('local:splash', ({ position, water, impact }) => splash(position, water, impact));
  on('local:board', ({ position, on: riding }) => {
    ring(position, { radius: riding ? 7 : 4, strength: 0.8, color: 0x8fdcff });
  });
  on('local:cosmetics', tintTrails);
  on('local:glide', ({ on: open }) => {
    if (open) state.avatar?.kick(1.4);
  });
}

// -- Input --

/** Right stick and camera keys: orbit on a screen, comfort-turn in first-person VR. */
function applyLook(/** @type {number} */ delta, /** @type {boolean} */ firstPersonVr) {
  const keys = lookKeys();
  const stick = state.controllerLook;
  if (firstPersonVr) {
    state.vrComfortYaw -= (stick.x + keys.right) * VR_FP_COMFORT_YAW_SPEED * delta;
    return;
  }
  const x = stick.x * GAMEPAD_ORBIT_SPEED + keys.right * KEY_ORBIT_SPEED;
  const z = stick.z * GAMEPAD_ORBIT_SPEED - keys.up * KEY_ORBIT_SPEED;
  if (x === 0 && z === 0) return;
  orbitBy(-x * delta, z * 0.7 * delta);
}

/**
 * Turn the direction being held (`want`, radians left of ahead) into one relative to the camera. A new press means what
 * it looks like on screen, and keeps its way across the ground while the camera comes round behind: down turns you about
 * and you run on. Holding sideways goes on turning, so you can steer round a bend.
 */
function steer(/** @type {number} */ want, /** @type {number} */ amount, /** @type {number} */ delta) {
  const moved = held === null ? Infinity : wrapAngle(want - held);
  if (held === null || Math.abs(moved) > STEER_FRESH_ANGLE) state.steerAngle = want;
  // Easing a stick back to the middle ends in straight ahead, however far the camera has come round meanwhile.
  else if (want * held < 0 && Math.abs(want) < 1) state.steerAngle = want;
  else if (want * held >= 0 && Math.abs(want) < Math.abs(held)) state.steerAngle *= want / held;
  else state.steerAngle += moved;
  held = want;

  const side = Math.sin(want);
  const vehicle = body.boarding || body.mode === 'glide';
  const lead = wrapAngle(state.orbitAngle + Math.PI + state.steerAngle - body.heading) * Math.sign(side);
  const room = STEER_MAX_LEAD * Math.abs(side) - lead;
  const turn = (vehicle ? STEER_TURN_RATE_VEHICLE : STEER_TURN_RATE) * Math.abs(side) * amount * state.cameraFollow * delta;
  if (room > 0) state.steerAngle += Math.min(turn, room) * Math.sign(side);
  state.steerAngle = wrapAngle(state.steerAngle);
}

/** Combine every device into one world-space direction. */
function readInput(/** @type {number} */ delta, /** @type {boolean} */ firstPersonVr) {
  let { right, up: ahead } = moveKeys();
  const onKeys = right !== 0 || ahead !== 0;
  const keyLen = Math.hypot(right, ahead) || 1;
  right = right / keyLen + state.moveInput.x + state.controllerMove.x;
  ahead = ahead / keyLen - state.moveInput.z - state.controllerMove.z;
  const amount = Math.hypot(right, ahead);
  const push = Math.min(1, amount);
  if (push > 0) {
    const want = Math.atan2(-right, ahead);
    if (!firstPersonVr) steer(want, push, delta);
    const way = Math.PI + (firstPersonVr ? state.headYaw + state.vrComfortYaw + want : state.orbitAngle + state.steerAngle);
    input.x = Math.sin(way) * push;
    input.z = Math.cos(way) * push;
  } else {
    held = null;
    input.x = input.z = 0;
  }
  const stickTilt = Math.hypot(state.moveInput.x, state.moveInput.z);
  const shift = !!(state.keys.ShiftLeft || state.keys.ShiftRight);
  input.sprint = shift || actions.padSprint || (!onKeys && stickTilt > FULL_TILT);
  input.dive = shift || actions.padSprint || actions.touchDive;
  input.jumpHeld = !!state.keys.Space || actions.touchJump || actions.padJump;
}

function clearInput() {
  held = null;
  input.x = input.z = 0;
  input.sprint = input.dive = input.jumpHeld = false;
  actions.jumpQueued = false;
}

export function updatePlayer(/** @type {number} */ delta) {
  if (!state.player) return;
  const firstPersonVr = state.renderer?.xr?.isPresenting === true && state.vrPov === 'first';
  let jumpPressed = false;
  if (state.gameState === 'EXPLORING') {
    applyLook(delta, firstPersonVr);
    readInput(delta, firstPersonVr);
    jumpPressed = actions.jumpQueued;
    actions.jumpQueued = false;
  } else {
    clearInput();
  }

  // Photo mode takes the camera away: hang in the air until it's back, then carry on.
  const hovering = state.cameraOverride !== null && (body.mode === 'air' || body.mode === 'glide');
  if (!hovering) moveBody(delta, input, jumpPressed);
  if (body.pos.y < PLAYER_KILL_Y) respawnPlayer();
  const at = !input.x && !input.z && body.mode === 'ground' && !state.avatar?.emote ? partner()?.at : null;
  if (at) {
    const off = Math.atan2(at.x - body.pos.x, at.z - body.pos.z) - body.heading;
    body.heading += Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-6 * delta)); // look at who's talking
  }

  state.player.rotation.y = body.heading;
  publish(delta);
  animateAvatar(delta);
  trailEffects(delta);
  updateMovementFx(delta);
}

// -- Output --

/** Tell the rest of the game (and the network) what the player is doing. */
function publish(/** @type {number} */ delta) {
  const { mode, vel } = body;
  const speed = Math.hypot(vel.x, vel.z);
  flipFlag -= delta;
  let flags = 0;
  // Ignore the odd frame of air when running over bumps.
  if (mode === 'glide' || (mode === 'air' && (body.airTime > 0.1 || vel.y > 5))) flags |= MOVE_FLAGS.AIRBORNE;
  if (mode === 'glide') flags |= MOVE_FLAGS.GLIDING;
  if (mode === 'swim') flags |= MOVE_FLAGS.SWIMMING;
  if (body.boarding) flags |= MOVE_FLAGS.BOARDING;
  if (input.sprint && speed > 36 && mode === 'ground') flags |= MOVE_FLAGS.SPRINTING;
  if (mode === 'ground' && body.platform?.carry) flags |= MOVE_FLAGS.RIDING;
  if (flipFlag > 0) flags |= MOVE_FLAG_FLIP;
  state.moveFlags = flags;
  state.grounded = mode === 'ground';
  state.localPlayerMoving = speed > 2.5 && (Math.hypot(input.x, input.z) > 0.05 || speed > 14);
}

function animateAvatar(/** @type {number} */ delta) {
  const { avatar } = state;
  if (!avatar) return;
  const m = avatar.motion;
  m.flags = state.moveFlags;
  m.moving = state.localPlayerMoving;
  m.speed = Math.hypot(body.vel.x, body.vel.z);
  m.vy = body.vel.y;
  m.turn = body.turn;
  m.slope = Math.atan(body.slope);
  m.lag = body.stepLag;
  avatar.update(delta);
}

function trailEffects(/** @type {number} */ delta) {
  const { pos, vel, mode, water, heading } = body;
  const speed = Math.hypot(vel.x, vel.z);
  const skimming = body.boarding && mode === 'ground';

  sinceRipple += delta;
  const wet = water > pos.y || (skimming && water > -Infinity);
  const interval = skimming ? 0.09 : speed > 4 ? 0.26 : 0.95;
  if (wet && mode !== 'air' && sinceRipple > interval) {
    sinceRipple = 0;
    ring({ x: pos.x, y: water, z: pos.z }, { radius: 3.5 + speed * 0.05, strength: 0.5 });
  }

  // Carving throws sparks off the tail.
  sinceSpark += delta;
  const slip = Math.abs(vel.x * Math.cos(heading) - vel.z * Math.sin(heading));
  if (skimming && slip > 9 && sinceSpark > 0.03) {
    sinceSpark = 0;
    burst({
      position: { x: pos.x - Math.sin(heading) * 3, y: pos.y + 0.5, z: pos.z - Math.cos(heading) * 3 },
      count: 3, color: water > -Infinity ? [0xdff6ff, 0xffffff] : [0x8fe3ff, 0xb79bff], speed: 7, size: 0.4,
      life: 0.45, spread: 1, velocity: { x: vel.x * 0.35, y: 6, z: vel.z * 0.35 }, gravity: 25,
    });
  }

  const glider = state.avatar?.glider;
  const gliding = mode === 'glide' && glider;
  if (gliding) glider.updateWorldMatrix(true, false);
  for (let i = 0; i < 2; i++) {
    if (gliding) glider.localToWorld(emitters[i].copy(WINGTIPS[i]));
    trailStrength[i] = gliding ? THREE.MathUtils.clamp((speed - 38) / 50, 0, 0.7) : 0;
  }
  emitters[2].set(pos.x - Math.sin(heading) * 3.6, pos.y + 1.1, pos.z - Math.cos(heading) * 3.6);
  trailStrength[2] = body.boarding && mode !== 'glide' ? THREE.MathUtils.clamp((speed - 20) / 60, 0, 1) * 0.5 : 0;
  updateTrails(delta, emitters, trailStrength);
}

// -- API for other features --

/** Throw the player: replaces vertical velocity, adds horizontal. */
export function launchPlayer(/** @type {number} */ vx, /** @type {number} */ vy, /** @type {number} */ vz) {
  body.vel.x += vx;
  body.vel.y = vy;
  body.vel.z += vz;
  onLaunched();
  state.grounded = false;
  emit('local:launch', { position: body.pos });
}

/** Stand somewhere new, already facing `heading`, with the camera behind. */
export function arrive(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ heading) {
  placeBody(x, groundHeightAt(x, z, 20), z);
  turnTo(heading);
}

/** Face `heading`, with the camera behind. */
export function turnTo(/** @type {number} */ heading) {
  body.heading = heading;
  if (state.player) state.player.rotation.y = heading;
  state.orbitAngle = heading + Math.PI;
}

export function teleportPlayer(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  placeBody(x, y, z);
}

/** Back to the spawn point, facing the plaza. */
export function respawnPlayer() {
  setBoarding(false);
  placeAtSpawn();
  state.orbitAngle = 0;
  const { x, y, z } = body.pos;
  burst({ position: { x, y: y + 5, z }, count: 40, color: [0xffd977, 0xff9d6c, 0x8fe3ff], speed: 14, size: 0.7, spread: 3, life: 0.9 });
}
