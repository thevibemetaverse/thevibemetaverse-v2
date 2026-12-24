// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { emit } from './bus.js';
import { burst } from './fx.js';
import { toast } from './ui.js';
import { playSfx } from './audio.js';
import { addInteractable } from './interact.js';
import { addSurface, STEP_UP } from './physics.js';
import { MOVE_FLAGS, onNet, sendNet } from './net.js';
import { body } from './locomotion.js';
import { whaleNow } from './event-clock.js';
import { SEA_LEVEL } from './constants.js';
import { WHALE_FAREWELL_S, WHALE_VISIT_S, createWhalePose, whaleAscends, whalePose } from '../shared/whale-path.js';
import { BLOWHOLE, backHeight, buildWhaleGeometry, flankHalfWidth, swimY } from './whale-model.js';
import { createSkinMap } from './whale-skin.js';
import { BELL, GARDEN_POSTS, TREE_Z, buildGardenGeometry } from './whale-garden.js';
import { createBodyMaterial, createGardenMaterial, updateWhaleLook } from './whale-material.js';
import { createDrifters, createMist, createRibbons, updateWake } from './whale-wake.js';

/**
 * The sky whale: where it is this frame, standing on it, being carried by it,
 * the lift beneath it, and its breath. Its shape lives in whale-model.js, its
 * route in shared/whale-path.js.
 */

const SWIM_PERIOD_S = 6.5;
const SPOUT_EVERY_S = 27;
const FIRST_SPOUT_S = 37; // the top of the breach
const SPOUT_LENGTH_S = 1.3;
const SPOUT_PUFF_S = 0.07;
const SPLASH_PUFF_S = 0.09;
const LIFT = { side: 36, length: 64, below: 82, above: 5, speed: 36, accel: 170 };

const phaseAt = (/** @type {number} */ s) => (s / SWIM_PERIOD_S) * Math.PI * 2;

const group = new THREE.Group();
/** @type {THREE.Mesh | null} */
let ribbons = null;

const visit = { index: 0, s: 0, active: false };
/** Pose this frame, and the pose the rider was last moved to. */
const now = createWhalePose();
const carried = createWhalePose();
/** How far it swam this frame. */
const drift = new THREE.Vector3();
let nowPhase = 0;
let carriedPhase = 0;
/** env.shaderTime changes exactly once per frame, before the player moves: it names the frame. */
let posedFrame = -1;
let carriedFrame = -1;
let aboard = false;
let greeted = false;
let farewellShown = false;
let wasActive = false;

const local = new THREE.Vector3();
const scratch = new THREE.Vector3();
const bellWorld = new THREE.Vector3(0, -1e4, 0);

export function initWhale() {
  group.name = 'sky-whale';
  group.visible = false;
  group.matrixAutoUpdate = false;
  state.scene?.add(group);
  buildInIdleTime();

  addSurface({ heightAt, resolve, carry });
  addInteractable({
    position: bellWorld,
    radius: 13,
    label: 'Ring the bell',
    enabled: () => aboard,
    onInteract: ringBell,
  });
  onNet('whale_bell', answerBell);
}

/** Sculpting takes a while; do it a slice at a time once the world is up, not while it loads. */
function buildInIdleTime() {
  const rich = state.quality !== 'low';
  /** @type {THREE.BufferGeometry} */
  let shape;
  const steps = [
    () => (shape = buildWhaleGeometry()),
    () => group.add(new THREE.Mesh(shape, createBodyMaterial(createSkinMap(rich ? 2048 : 1024)))),
    () => group.add(new THREE.Mesh(buildGardenGeometry(), createGardenMaterial())),
    () => {
      ribbons = createRibbons();
      ribbons.visible = visit.active;
      state.scene?.add(ribbons);
      group.add(createMist(rich ? 40 : 22), createDrifters(new THREE.Vector3(0, 29, TREE_Z), rich ? 200 : 90));
    },
  ];
  const later = window.requestIdleCallback ?? ((/** @type {() => void} */ cb) => setTimeout(cb, 60));
  const next = () => {
    steps.shift()?.();
    if (steps.length) later(next, { timeout: 800 });
  };
  later(next, { timeout: 800 });
}

// ── Where it is ───────────────────────────────────────────────

/** Fix the whale's pose for this frame. Whoever asks first in a frame triggers it. */
function syncPose() {
  if (posedFrame === env.shaderTime) return;
  posedFrame = env.shaderTime;
  Object.assign(visit, whaleNow());
  if (!visit.active) return;
  nowPhase = phaseAt(visit.s);
  drift.set(-now.x, 0, -now.z);
  whalePose(visit.s, visit.index, now);
  drift.x += now.x;
  drift.z += now.z;
}

/** 0 solid … 1 gone. It climbs out of sight as sparks; a dive needs no fade. */
function fadeAmount() {
  const left = WHALE_VISIT_S - visit.s;
  return whaleAscends(visit.index) ? 1 - THREE.MathUtils.smoothstep(left, 2, 20) : 0;
}

function solid() {
  return visit.active && fadeAmount() < 0.5;
}

/** World → whale space. */
function toLocal(/** @type {import('../shared/whale-path.js').WhalePose} */ p, /** @type {{x:number,y:number,z:number}} */ w, /** @type {THREE.Vector3} */ out) {
  const dx = w.x - p.x;
  const dy = w.y - p.y;
  const dz = w.z - p.z;
  return out.set(
    dx * p.sx + dy * p.sy + dz * p.sz,
    dx * p.ux + dy * p.uy + dz * p.uz,
    dx * p.fx + dy * p.fy + dz * p.fz
  );
}

/** Whale space → world. */
function toWorld(/** @type {import('../shared/whale-path.js').WhalePose} */ p, /** @type {THREE.Vector3} */ l, /** @type {THREE.Vector3} */ out) {
  const { x, y, z } = l;
  return out.set(
    p.x + p.sx * x + p.ux * y + p.fx * z,
    p.y + p.sy * x + p.uy * y + p.fy * z,
    p.z + p.sz * x + p.uz * y + p.fz * z
  );
}

// ── Standing on it ────────────────────────────────────────────

const REACH_SQ = 78 ** 2;

/** @param {number} x @param {number} z @param {number} maxY */
function heightAt(x, z, maxY) {
  syncPose();
  if (!solid() || (x - now.x) ** 2 + (z - now.z) ** 2 > REACH_SQ) return -Infinity;
  // The back is a height field in whale space; slide along the world vertical until we meet it.
  scratch.set(x, now.y + 11, z);
  for (let i = 0; i < 6; i++) {
    toLocal(now, scratch, local);
    const back = backHeight(local.x, local.z, nowPhase);
    if (back === -Infinity) return -Infinity;
    const gap = back - local.y;
    scratch.y += gap / now.uy;
    if (Math.abs(gap) < 0.01) break;
  }
  return scratch.y <= maxY ? scratch.y : -Infinity;
}

/** Move the rider exactly as the patch of skin beneath them moved since last frame. */
function carry(/** @type {THREE.Vector3} */ pos) {
  syncPose();
  if (carriedFrame === env.shaderTime) return;
  if (aboard && visit.active) {
    toLocal(carried, pos, local);
    local.y += swimY(local.z, nowPhase) - swimY(local.z, carriedPhase);
    toWorld(now, local, pos);
    const turn = Math.atan2(now.fx, now.fz) - Math.atan2(carried.fx, carried.fz);
    body.heading += turn;
    state.orbitAngle += turn;
  }
  carriedFrame = env.shaderTime;
  carriedPhase = nowPhase;
  Object.assign(carried, now);
}

/** Solid flanks, tree trunk and gate posts. */
function resolve(/** @type {THREE.Vector3} */ pos, /** @type {number} */ radius, /** @type {number} */ height) {
  syncPose();
  if (!solid() || (pos.x - now.x) ** 2 + (pos.z - now.z) ** 2 > REACH_SQ) return;
  toLocal(now, pos, local);
  const back = backHeight(local.x, local.z, nowPhase);
  if (local.y + STEP_UP < back || back === -Infinity) pushOffFlank(pos, radius, height);
  else if (local.y - back < 13) pushOffPosts(pos, radius);
}

function pushOffFlank(/** @type {THREE.Vector3} */ pos, /** @type {number} */ radius, /** @type {number} */ height) {
  const half = flankHalfWidth(local.y + height * 0.5, local.z, nowPhase);
  const depth = half + radius - Math.abs(local.x);
  if (half === 0 || depth <= 0 || local.y > 6) return;
  const push = Math.sign(local.x || 1) * depth;
  pos.x += now.sx * push;
  pos.z += now.sz * push;
}

function pushOffPosts(/** @type {THREE.Vector3} */ pos, /** @type {number} */ radius) {
  for (const [px, pz, r] of GARDEN_POSTS) {
    const dx = local.x - px;
    const dz = local.z - pz;
    const d = Math.hypot(dx, dz);
    const min = r + radius;
    if (d >= min || d < 1e-3) continue;
    const k = min / d - 1;
    pos.x += now.sx * dx * k + now.fx * dz * k;
    pos.z += now.sz * dx * k + now.fz * dz * k;
  }
}

/** Warm air under and around it lifts gliders to its back. */
function applyLift(/** @type {number} */ delta) {
  if (!state.player || !(state.moveFlags & MOVE_FLAGS.GLIDING) || !solid()) return;
  toLocal(now, state.player.position, local);
  if (Math.abs(local.x) > LIFT.side || Math.abs(local.z) > LIFT.length) return;
  const back = backHeight(0, THREE.MathUtils.clamp(local.z, -40, 55), nowPhase);
  if (local.y < -LIFT.below || local.y > back + LIFT.above) return;
  // The warm air travels with the whale, so circling in it keeps you beneath it.
  if (drift.lengthSq() < 25) state.player.position.add(drift);
  // Once clear of the back, ease off so they can settle onto it.
  const target = LIFT.speed * THREE.MathUtils.smoothstep(back + LIFT.above - local.y, 0, LIFT.above);
  if (state.playerVel.y < target) state.playerVel.y = Math.min(target, state.playerVel.y + LIFT.accel * delta);
}

// ── Breath, bell and sea spray ────────────────────────────────

let spoutUntil = -1;
let spoutTimer = 0;
let lastSpout = -1;
let splashTimer = 0;

const SPOUT = {
  count: 9, color: [0xffffff, 0xbfefff, 0x9fd8ff, 0xd9c8ff], speed: 5, size: 2.1, life: 2.6, gravity: 9, spread: 0.8,
  position: new THREE.Vector3(), velocity: new THREE.Vector3(),
};
const SPRAY = {
  count: 14, color: [0xffffff, 0xd8f4ff, 0xa8dcf5], speed: 22, size: 4.2, life: 2.2, gravity: 20, spread: 9,
  position: new THREE.Vector3(), velocity: new THREE.Vector3(0, 26, 0),
};

function spout() {
  spoutUntil = visit.s + SPOUT_LENGTH_S;
  playSfx('whale', { position: toWorld(now, BLOWHOLE, SPOUT.position) });
}

function updateSpout(/** @type {number} */ delta) {
  const n = Math.floor((visit.s - FIRST_SPOUT_S) / SPOUT_EVERY_S);
  if (n !== lastSpout) {
    if (n >= 0 && lastSpout !== -1 || n === 0) spout();
    lastSpout = n;
  }
  if (visit.s > spoutUntil) return;
  spoutTimer -= delta;
  if (spoutTimer > 0) return;
  spoutTimer = SPOUT_PUFF_S;
  local.copy(BLOWHOLE);
  local.y += swimY(local.z, nowPhase);
  toWorld(now, local, SPOUT.position);
  SPOUT.velocity.set(now.ux, now.uy, now.uz).multiplyScalar(52);
  burst(SPOUT);
}

/** Water flies wherever the body is crossing the surface of the sea. */
function updateSplash(/** @type {number} */ delta) {
  if (now.y > 75) return;
  splashTimer -= delta;
  if (splashTimer > 0) return;
  splashTimer = SPLASH_PUFF_S;
  for (let z = -60; z <= 60; z += 15) {
    toWorld(now, local.set((Math.random() - 0.5) * 20, 0, z), SPRAY.position);
    if (Math.abs(SPRAY.position.y - SEA_LEVEL) > 12) continue;
    SPRAY.position.y = SEA_LEVEL + 1;
    burst(SPRAY);
  }
}

function ringBell() {
  playSfx('star', { position: bellWorld, pitch: 0.5 });
  burst({ position: bellWorld, count: 40, color: [0xffd98a, 0xfff3cf], speed: 16, size: 0.7, life: 1.2, shell: true });
  if (!sendNet({ type: 'whale_bell' })) answerBell();
}

/** Everyone sees it: someone aboard rang, and the whale sang back. */
function answerBell() {
  if (visit.active) spout();
}

// ── Per frame ─────────────────────────────────────────────────

export function updateWhale(/** @type {number} */ delta) {
  syncPose();
  if (visit.active !== wasActive) {
    wasActive = visit.active;
    group.visible = visit.active;
    if (ribbons) ribbons.visible = visit.active;
    lastSpout = -1;
    spoutUntil = -1;
    emit(visit.active ? 'event:start' : 'event:end', { id: 'whale' });
  }
  if (!visit.active) {
    aboard = false;
    farewellShown = false;
    bellWorld.y = -1e4;
    return;
  }
  const fade = fadeAmount();
  group.matrix.set(
    now.sx, now.ux, now.fx, now.x,
    now.sy, now.uy, now.fy, now.y,
    now.sz, now.uz, now.fz, now.z,
    0, 0, 0, 1
  );
  group.matrixWorldNeedsUpdate = true;
  updateWhaleLook(nowPhase, fade);
  if (ribbons) updateWake(visit.s, visit.index, phaseAt, fade);
  updateSpout(delta);
  updateSplash(delta);

  applyLift(delta);
  updateRider();
}

function updateRider() {
  aboard = carriedFrame === env.shaderTime;
  local.copy(BELL);
  local.y += swimY(BELL.z, nowPhase);
  toWorld(now, local, bellWorld);
  if (!aboard) return;
  if (!greeted) {
    greeted = true;
    toast("You're riding the whale", { kind: 'event', ms: 4200 });
    emit('quest', { id: 'whale' });
  }
  if (!farewellShown && WHALE_VISIT_S - visit.s < WHALE_FAREWELL_S) {
    farewellShown = true;
    toast(
      whaleAscends(visit.index)
        ? 'The whale is climbing to the stars. Stay on, or glide down now.'
        : 'The whale is about to dive. Time to glide.',
      { kind: 'event', ms: 5200 }
    );
  }
}
