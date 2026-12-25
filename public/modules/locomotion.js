// @ts-check
import * as THREE from 'three';
import { emit } from './bus.js';
import { resolveWalls, surfaceBelow } from './physics.js';
import * as C from './constants.js';

/**
 * Character physics: how a body with an input vector runs, jumps, glides, rides a
 * board and swims. Knows nothing about keys, cameras, meshes or the network.
 * player.js feeds it input and reads the result.
 *
 * @typedef {'ground' | 'air' | 'glide' | 'swim'} Mode
 *
 * @typedef {Object} MoveInput
 * @property {number} x - world-space direction, length 0..1
 * @property {number} z
 * @property {boolean} sprint
 * @property {boolean} jumpHeld
 * @property {boolean} dive - nose down while gliding
 */

const { clamp, euclideanModulo } = THREE.MathUtils;
const BODY_HEIGHT = 9;
/** Buried deeper than this under a slope, pop up instead of falling through the world. */
const RESCUE_HEIGHT = 14;
const REVERSE_ANGLE = 2.4;

export const wrapAngle = (/** @type {number} */ a) => euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
const damp = (/** @type {number} */ rate, /** @type {number} */ dt) => 1 - Math.exp(-rate * dt);
const approach = (/** @type {number} */ v, /** @type {number} */ goal, /** @type {number} */ step) =>
  v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step);

export const body = {
  /** Shared with state.player.position / state.playerVel by player.js. */
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  /** @type {Mode} */
  mode: 'air',
  boarding: false,
  /** Facing, radians; 0 looks along +Z. */
  heading: 0,
  /** Smoothed turn rate, rad/s, left positive. */
  turn: 0,
  /** Rise over run of the ground travelled, smoothed. */
  slope: 0,
  /** Water surface under or over the body, or -Infinity. */
  water: -Infinity,
  airTime: 0,
  coyote: 0,
  jumpBuffer: 0,
  canDoubleJump: true,
  /** The current rise came from a jump key, so letting go cuts it short. */
  cuttable: false,
  /** Vertical distance the visible body still has to catch up after stepping onto a ledge. */
  stepLag: 0,
  /** @type {import('./physics.js').SurfaceProvider | null} */
  platform: null,
  platformVel: new THREE.Vector3(),
};

const _before = new THREE.Vector3();
let floor = 0;
/** @type {import('./physics.js').SurfaceProvider | null} */
let floorProvider = null;

const speedOf = () => Math.hypot(body.vel.x, body.vel.z);

/** Look for ground and water at the body's column, starting from height `y`. */
function probe(/** @type {number} */ y) {
  const { pos } = body;
  let hit = surfaceBelow(pos.x, pos.z, y);
  if (hit.y === -Infinity) hit = surfaceBelow(pos.x, pos.z, y + RESCUE_HEIGHT);
  floor = hit.y;
  floorProvider = hit.provider;
  body.water = -Infinity;
  const { LAKE } = C.ZONES;
  if (floor < C.LAKE_LEVEL && (pos.x - LAKE.x) ** 2 + (pos.z - LAKE.z) ** 2 < LAKE.r * LAKE.r) {
    body.water = C.LAKE_LEVEL;
  }
  // The board skims over water as if it were ground.
  if (body.boarding && body.water > floor) {
    floor = body.water;
    floorProvider = null;
  }
}

const deepEnoughToSwim = () => body.water - floor > C.SWIM_DRAFT - 0.2;

// -- Transitions --

function jump(/** @type {number} */ speed) {
  const { vel, platformVel } = body;
  vel.y = speed;
  vel.x += platformVel.x;
  vel.z += platformVel.z;
  body.platform = null;
  body.mode = 'air';
  body.airTime = 0;
  body.coyote = 0;
  body.jumpBuffer = 0;
  body.cuttable = true;
}

function leaveGround() {
  const { vel, platformVel } = body;
  vel.x += platformVel.x;
  vel.z += platformVel.z;
  // Crest a hill fast enough on the board and you fly off it.
  vel.y = body.boarding ? Math.max(0, body.slope * speedOf() * 0.9) : 0;
  body.platform = null;
  body.mode = 'air';
  body.airTime = 0;
  body.coyote = C.COYOTE_TIME;
  body.cuttable = false;
}

function touchDown() {
  const impact = Math.max(0, -body.vel.y);
  const { airTime } = body;
  setGliding(false);
  body.pos.y = floor;
  body.vel.y = 0;
  body.mode = 'ground';
  body.platform = floorProvider;
  body.canDoubleJump = true;
  body.slope = 0;
  if (airTime > 0.12) emit('local:land', { position: body.pos, impact });
}

function enterWater() {
  const impact = Math.max(0, -body.vel.y);
  setGliding(false);
  body.mode = 'swim';
  body.canDoubleJump = true;
  body.vel.y = Math.max(body.vel.y, -34);
  emit('local:splash', { position: body.pos, impact, water: body.water });
}

function setGliding(/** @type {boolean} */ on) {
  if ((body.mode === 'glide') === on) return;
  body.mode = on ? 'glide' : 'air';
  emit('local:glide', { position: body.pos, on });
}

export function setBoarding(/** @type {boolean} */ on) {
  if (body.boarding === on) return;
  body.boarding = on;
  if (on && body.mode === 'swim') {
    body.pos.y = body.water;
    body.vel.y = 0;
    body.mode = 'ground';
  }
  emit('local:board', { position: body.pos, on });
}

/** Thrown by something else: bounce pads, geysers, updrafts. */
export function onLaunched() {
  if (body.mode !== 'glide') body.mode = 'air';
  body.platform = null;
  body.airTime = 0;
  body.coyote = 0;
  body.cuttable = false;
  body.canDoubleJump = true;
}

/** @returns {boolean} whether a buffered press was spent */
function tryJump() {
  if (body.jumpBuffer <= 0) return false;
  if (body.mode === 'ground' || (body.mode === 'air' && body.coyote > 0)) {
    jump(C.JUMP_SPEED);
    emit('local:jump', { position: body.pos });
    return true;
  }
  if (body.mode === 'swim') {
    if (body.pos.y < body.water - C.SWIM_DRAFT - 2) return false; // still coming up for air
    body.platformVel.set(0, 0, 0);
    jump(C.SWIM_LEAP_SPEED);
    emit('local:splash', { position: body.pos, impact: 30, water: body.water });
    emit('local:jump', { position: body.pos });
    return true;
  }
  const aboutToLand = body.vel.y < 0 && body.pos.y - floor < -body.vel.y * C.JUMP_BUFFER_TIME;
  if (body.mode === 'air' && body.canDoubleJump && !aboutToLand) {
    body.platformVel.set(0, 0, 0);
    jump(Math.max(body.vel.y, C.DOUBLE_JUMP_SPEED));
    body.canDoubleJump = false;
    emit('local:doublejump', { position: body.pos });
    return true;
  }
  return false;
}

// -- Horizontal movement per mode --

function turnToward(/** @type {number} */ angle, /** @type {number} */ rate, /** @type {number} */ gain, /** @type {number} */ dt) {
  const step = clamp(wrapAngle(angle - body.heading) * gain, -rate, rate);
  body.heading = wrapAngle(body.heading + step * dt);
  body.turn += (step - body.turn) * damp(9, dt);
}

/** Move velocity toward `(gx, gz)` by at most `step`. */
function steer(/** @type {number} */ gx, /** @type {number} */ gz, /** @type {number} */ step) {
  const dx = gx - body.vel.x;
  const dz = gz - body.vel.z;
  const d = Math.hypot(dx, dz);
  const k = d <= step || d === 0 ? 1 : step / d;
  body.vel.x += dx * k;
  body.vel.z += dz * k;
}

function moveOnFoot(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const amount = Math.hypot(input.x, input.z);
  const wade = clamp((body.water - body.pos.y) / C.SWIM_DRAFT, 0, 1);
  const top = (input.sprint ? C.PLAYER_SPRINT_SPEED : C.PLAYER_MOVE_SPEED) * (1 - wade * 0.45);
  if (amount < 0.01) {
    const keep = Math.exp(-C.GROUND_FRICTION * dt);
    body.vel.x *= keep;
    body.vel.z *= keep;
    body.turn *= Math.exp(-9 * dt);
    return;
  }
  // Arriving faster than you can run (a launch, a dive) bleeds off as a slide.
  const accel = speedOf() > top * 1.15 ? C.GROUND_ACCEL * 0.4 : C.GROUND_ACCEL;
  steer(input.x * top, input.z * top, accel * dt);
  turnToward(Math.atan2(input.x, input.z), 40, 17, dt);
}

function moveInAir(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const amount = Math.hypot(input.x, input.z);
  if (amount < 0.01) {
    const keep = Math.exp(-C.AIR_DRAG * dt);
    body.vel.x *= keep;
    body.vel.z *= keep;
    body.turn *= Math.exp(-5 * dt);
    return;
  }
  const speed = speedOf();
  const top = input.sprint ? C.PLAYER_SPRINT_SPEED : C.PLAYER_MOVE_SPEED;
  const along = (body.vel.x * input.x + body.vel.z * input.z) / amount;
  // Never brake momentum the player is steering along with.
  const goal = along > 0 ? Math.max(top * amount, speed * (along / Math.max(speed, 0.01))) : top * amount;
  steer((input.x / amount) * goal, (input.z / amount) * goal, C.AIR_ACCEL * dt);
  turnToward(Math.atan2(input.x, input.z), 14, 9, dt);
}

function moveGliding(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const { vel } = body;
  let speed = speedOf();
  if (speed > 4) body.heading = Math.atan2(vel.x, vel.z);
  const steering = Math.hypot(input.x, input.z) > 0.15;
  const want = Math.atan2(input.x, input.z);
  const pullUp = steering && Math.abs(wrapAngle(want - body.heading)) > REVERSE_ANGLE;
  if (steering && !pullUp) turnToward(want, C.GLIDE_TURN_RATE, 2.6, dt);
  else body.turn *= Math.exp(-4 * dt);

  let climb;
  if (input.dive) {
    speed = approach(speed, C.GLIDE_MAX_SPEED, C.GLIDE_DIVE_ACCEL * dt);
    climb = -C.GLIDE_DIVE_SINK;
  } else if (pullUp && speed > C.GLIDE_STALL_SPEED) {
    climb = (speed - C.GLIDE_STALL_SPEED) * C.GLIDE_CLIMB_PER_SPEED;
    speed = approach(speed, C.GLIDE_STALL_SPEED, C.GLIDE_CLIMB_DRAG * dt);
  } else {
    const cruise = pullUp ? C.GLIDE_STALL_SPEED : steering ? C.GLIDE_CRUISE_SPEED : C.GLIDE_IDLE_SPEED;
    speed += (cruise - speed) * damp(speed < cruise ? 1.8 : 0.5, dt);
    climb = -C.GLIDE_SINK + Math.max(0, speed - cruise) * 0.16;
  }
  vel.y += (climb - vel.y) * damp(2.7, dt);
  vel.x = Math.sin(body.heading) * speed;
  vel.z = Math.cos(body.heading) * speed;
}

function moveOnBoard(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const { vel } = body;
  const onGround = body.mode === 'ground';
  const amount = Math.hypot(input.x, input.z);
  const want = Math.atan2(input.x, input.z);
  const speed = speedOf();
  const braking = amount > 0.15 && speed > 16 && Math.abs(wrapAngle(want - body.heading)) > REVERSE_ANGLE;
  if (amount > 0.05 && !braking) {
    const agility = onGround ? 1 : 0.55;
    turnToward(want, (C.BOARD_TURN_RATE + 3 * clamp(1 - speed / 30, 0, 1)) * agility, 4.5, dt);
  } else {
    body.turn *= Math.exp(-6 * dt);
  }

  const fx = Math.sin(body.heading);
  const fz = Math.cos(body.heading);
  let forward = vel.x * fx + vel.z * fz;
  let slip = vel.x * fz - vel.z * fx;
  if (onGround) {
    const top = C.BOARD_SPEED * amount * (input.sprint ? 1.12 : 1);
    if (braking) forward = approach(forward, 0, C.BOARD_BRAKE * dt);
    else if (forward < top) forward = Math.min(top, forward + C.BOARD_ACCEL * dt);
    else forward = approach(forward + (top - forward) * damp(C.BOARD_COAST, dt), top, 6 * dt);
    forward -= clamp(body.slope, -1, 1) * C.GRAVITY * 0.3 * dt;
    slip *= Math.exp(-C.BOARD_GRIP * dt);
  } else {
    slip *= Math.exp(-0.9 * dt);
  }
  vel.x = fx * forward + fz * slip;
  vel.z = fz * forward - fx * slip;
}

function moveSwimming(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const top = input.sprint ? C.SWIM_SPRINT_SPEED : C.SWIM_SPEED;
  if (Math.hypot(input.x, input.z) < 0.01) {
    const keep = Math.exp(-2.4 * dt);
    body.vel.x *= keep;
    body.vel.z *= keep;
    body.turn *= Math.exp(-5 * dt);
  } else {
    steer(input.x * top, input.z * top, C.SWIM_ACCEL * dt);
    turnToward(Math.atan2(input.x, input.z), 6, 6, dt);
  }
  // Buoyancy: a damped spring toward the waterline.
  const lift = (body.water - C.SWIM_DRAFT - body.pos.y) * 30;
  body.vel.y += (lift - body.vel.y * 6.5) * dt;
}

// -- Integration --

const aside = { side: 0, left: 0, blocked: 0 };
const feeler = new THREE.Vector3();
const fits = () => {
  const { x, z } = feeler;
  resolveWalls(feeler, C.PLAYER_RADIUS, BODY_HEIGHT);
  return Math.hypot(feeler.x - x, feeler.z - z) < 0.05;
};

/**
 * Walking straight at a post, a crate or a cart takes you round it, by the nearer side, if there is one within a few
 * steps. A wall stays a wall. `into`: how much of the wish the obstacle took, 0..1.
 */
function goRound(/** @type {MoveInput} */ input, /** @type {number} */ into, /** @type {number} */ dt) {
  const wish = Math.hypot(input.x, input.z);
  if (wish < 0.4 || body.mode !== 'ground') { aside.left = aside.blocked = 0; return; }
  const fx = input.x / wish;
  const fz = input.z / wish;
  if (into > 0.8) {
    aside.blocked += dt;
    if (aside.left <= 0 && aside.blocked > C.GO_ROUND_AFTER) {
      aside.blocked = 0;
      search: for (let s = 1.5; s <= C.GO_ROUND_REACH; s += 1.3) {
        for (const side of SIDES) {
          feeler.copy(body.pos);
          feeler.x += fz * s * side;
          feeler.z -= fx * s * side;
          if (!fits()) continue;
          feeler.x += fx * 2.4;
          feeler.z += fz * 2.4;
          if (!fits()) continue;
          aside.side = side;
          aside.left = 0.45;
          break search;
        }
      }
    }
  } else if (aside.left <= 0) aside.blocked = 0;
  if (aside.left <= 0) return;
  aside.left -= dt;
  if (into < 0.3) return;
  body.vel.x += (fz * aside.side * C.GO_ROUND_SPEED - body.vel.x) * damp(12, dt);
  body.vel.z += (-fx * aside.side * C.GO_ROUND_SPEED - body.vel.z) * damp(12, dt);
}
const SIDES = [1, -1];

function moveHorizontally(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const { pos, vel } = body;
  pos.x += vel.x * dt;
  pos.z += vel.z * dt;
  const x = pos.x;
  const z = pos.z;
  resolveWalls(pos, C.PLAYER_RADIUS, BODY_HEIGHT);
  const nx = pos.x - x;
  const nz = pos.z - z;
  const n = Math.hypot(nx, nz);
  goRound(input, n > 1e-5 ? -(input.x * nx + input.z * nz) / (n * Math.max(0.01, Math.hypot(input.x, input.z))) : 0, dt);
  if (n > 1e-5) {
    const into = (vel.x * nx + vel.z * nz) / n;
    if (into < 0) {
      vel.x -= (nx / n) * into;
      vel.z -= (nz / n) * into;
    }
  }
  pos.x = clamp(pos.x, -C.PLAYER_WORLD_LIMIT, C.PLAYER_WORLD_LIMIT);
  pos.z = clamp(pos.z, -C.PLAYER_WORLD_LIMIT, C.PLAYER_WORLD_LIMIT);
}

function fall(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  const { pos, vel } = body;
  const y0 = pos.y;
  if (body.mode === 'glide') {
    pos.y += vel.y * dt;
  } else {
    let g = C.GRAVITY;
    if (vel.y < 0) g *= C.FALL_GRAVITY_SCALE;
    else if (body.cuttable && !input.jumpHeld) g *= C.JUMP_CUT_GRAVITY_SCALE;
    const v1 = Math.max(-C.MAX_FALL_SPEED, vel.y - g * dt);
    pos.y += (vel.y + v1) * 0.5 * dt;
    vel.y = v1;
  }
  if (pos.y > C.PLAYER_CEILING) {
    pos.y = C.PLAYER_CEILING;
    vel.y = Math.min(vel.y, 0);
  }
  body.airTime += dt;
  body.coyote -= dt;
  probe(Math.max(y0, pos.y));
  if (vel.y <= 0 && body.water > pos.y + 2 && deepEnoughToSwim() && !body.boarding) enterWater();
  else if (pos.y <= floor) {
    if (vel.y <= 0) touchDown();
    else pos.y = floor;
  } else {
    updateGlideIntent(input);
  }
}

function updateGlideIntent(/** @type {MoveInput} */ input) {
  if (body.mode === 'glide') {
    if (!input.jumpHeld) setGliding(false);
    return;
  }
  const overWaterOrGround = body.pos.y - Math.max(floor, body.water);
  if (input.jumpHeld && body.vel.y < 1 && body.airTime > 0.2 && overWaterOrGround > C.GLIDE_MIN_CLEARANCE) {
    setGliding(true);
  }
}

function followGround(/** @type {number} */ dt) {
  const { pos } = body;
  const y0 = pos.y;
  probe(y0);
  if (body.water > y0 && deepEnoughToSwim() && !body.boarding) {
    body.platform = null;
    enterWater();
    return;
  }
  const run = speedOf() * dt;
  const reach = body.platform?.carry ? 3 : body.boarding ? 0.02 + run * 0.5 : 0.7 + run * 1.4;
  if (floor < y0 - reach) {
    leaveGround();
    return;
  }
  const rise = floor - y0;
  pos.y = floor;
  body.platform = floorProvider;
  if (Math.abs(rise) > 0.35 + run * 1.2) {
    body.stepLag -= rise;
  } else if (run > 0.02) {
    body.slope += (rise / run - body.slope) * damp(14, dt);
  } else {
    body.slope *= Math.exp(-10 * dt);
  }
}

function step(/** @type {MoveInput} */ input, /** @type {number} */ dt) {
  tryJump();
  if (body.mode === 'glide') moveGliding(input, dt);
  else if (body.mode === 'swim') moveSwimming(input, dt);
  else if (body.boarding) moveOnBoard(input, dt);
  else if (body.mode === 'ground') moveOnFoot(input, dt);
  else moveInAir(input, dt);
  moveHorizontally(input, dt);

  if (body.mode === 'ground') {
    followGround(dt);
  } else if (body.mode === 'swim') {
    body.pos.y += body.vel.y * dt;
    probe(body.pos.y);
    if (body.water === -Infinity || !deepEnoughToSwim()) {
      body.vel.y = 0;
      body.mode = 'ground';
      if (body.pos.y < floor) {
        body.stepLag -= floor - body.pos.y;
        body.pos.y = floor;
      }
    } else if (body.pos.y < floor) {
      body.pos.y = floor;
      body.vel.y = Math.max(0, body.vel.y);
    }
  } else {
    fall(input, dt);
  }
}

/** Ride along with whatever moving thing is underfoot. */
function ridePlatform(/** @type {number} */ delta) {
  body.platformVel.set(0, 0, 0);
  if (body.mode !== 'ground' || !body.platform?.carry || delta <= 0) return;
  _before.copy(body.pos);
  body.platform.carry(body.pos, delta);
  body.platformVel.subVectors(body.pos, _before).divideScalar(delta);
  body.platformVel.y = 0;
}

/**
 * Advance the body by one frame. Long frames are split so behaviour doesn't
 * depend on frame rate.
 * @param {number} delta @param {MoveInput} input @param {boolean} jumpPressed
 */
export function moveBody(delta, input, jumpPressed) {
  if (jumpPressed) body.jumpBuffer = C.JUMP_BUFFER_TIME;
  // Someone gave a standing player upward velocity directly.
  if (body.mode === 'ground' && body.vel.y > 1) onLaunched();
  ridePlatform(delta);
  const steps = Math.max(1, Math.ceil(delta / C.PHYSICS_STEP));
  const dt = delta / steps;
  for (let i = 0; i < steps; i++) {
    step(input, dt);
    body.jumpBuffer -= dt;
  }
  body.stepLag *= Math.exp(-15 * delta);
}

/** Put the body somewhere at rest. */
export function placeBody(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  setGliding(false);
  body.pos.set(x, y, z);
  body.vel.set(0, 0, 0);
  body.mode = 'air';
  body.platform = null;
  body.airTime = 0;
  body.stepLag = 0;
  body.turn = 0;
}
