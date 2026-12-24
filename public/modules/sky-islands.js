// @ts-check
/**
 * The sky islands: nine places to climb to, the wind and springs that take you there,
 * and ten hidden echoes. Layout: ../shared/sky.js. Looks: sky-island-geometry.js, sky-island-fx.js.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { MOVE_FLAGS, onNet, sendNet } from './net.js';
import { STEP_UP, addSurface, groundHeightAt } from './physics.js';
import { launchPlayer } from './player.js';
import { playSfx } from './audio.js';
import { burst } from './fx.js';
import { toast } from './ui.js';
import { BRIDGES, ECHOES, ECHO_REACH, ISLANDS, LAUNCH_PADS, LEDGE, UPDRAFTS } from '../shared/sky.js';
import {
  FALL_GRAVITY_SCALE, GRAVITY, PAD_APEX_CLEARANCE, PAD_GUIDANCE, PAD_RADIUS, PAD_TOP,
  UPDRAFT_CENTERING, UPDRAFT_DRAG, UPDRAFT_LIFT, UPDRAFT_RELEASE, UPDRAFT_RISE, UPDRAFT_RISE_GLIDING,
} from './constants.js';
import { bridgeHeight, buildIsland, buildLinks, buildOrrery, rimRadius, topHeight } from './sky-island-geometry.js';
import { createEchoes, createGlowMaterial, createMotes, createSkyWater, createWind, updateSkyUniforms } from './sky-island-fx.js';

export { ISLANDS };

const TAGLINES = {
  blossom: 'Petals all year',
  lanterns: 'Best seat at sunset',
  ruins: 'Nobody remembers who built them',
  pond: 'Mind the edge',
  windgate: 'Listen to it',
  spire: 'It hums at night',
  ferns: 'One bridge to go',
  observatory: 'Top of the world. Try the ledge',
  castaway: 'How did you get here?',
};

/** Upright cylinders to bump into, filled in as each island is built. @type {import('./sky-island-geometry.js').Solid[]} */
const solids = [];
/** @type {Set<number>} islands stood on this session */
const visited = new Set();

// ── Surfaces ──

const bridges = BRIDGES.map((bridge) => {
  const dx = bridge.bx - bridge.ax;
  const dz = bridge.bz - bridge.az;
  return { bridge, dx, dz, length: Math.hypot(dx, dz) };
});
const onBridge = { t: 0, side: 0 };

/** Position along (0..1) and across a bridge. Returns a shared object. */
function bridgeCoords(/** @type {typeof bridges[number]} */ b, /** @type {number} */ x, /** @type {number} */ z) {
  const px = x - b.bridge.ax;
  const pz = z - b.bridge.az;
  onBridge.t = (px * b.dx + pz * b.dz) / (b.length * b.length);
  onBridge.side = (px * b.dz - pz * b.dx) / b.length;
  return onBridge;
}

function skyHeightAt(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ maxY) {
  let best = -Infinity;
  for (const island of ISLANDS) {
    const dx = x - island.x;
    const dz = z - island.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > (island.r * 1.2) ** 2 || island.y > maxY + 4) continue;
    if (d2 > rimRadius(island, Math.atan2(dz, dx)) ** 2) continue;
    const h = island.y + topHeight(island, dx, dz);
    if (h <= maxY && h > best) best = h;
  }
  for (const b of bridges) {
    const { t, side } = bridgeCoords(b, x, z);
    if (t < 0 || t > 1 || Math.abs(side) > b.bridge.halfWidth + 0.5) continue;
    const h = bridgeHeight(b.bridge, t);
    if (h <= maxY && h > best) best = h;
  }
  if (LEDGE.y <= maxY && Math.abs(x - LEDGE.x) <= LEDGE.halfWidth && z >= LEDGE.z1 && z <= LEDGE.z0) best = Math.max(best, LEDGE.y);
  for (const s of solids) {
    if (s.flat && s.y1 <= maxY && s.y1 > best && (x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r) best = s.y1;
  }
  for (const p of LAUNCH_PADS) {
    const h = p.y + PAD_TOP;
    if (h <= maxY && h > best && (x - p.x) ** 2 + (z - p.z) ** 2 <= (PAD_RADIUS + 1) ** 2) best = h;
  }
  return best;
}

function skyResolve(/** @type {THREE.Vector3} */ pos, /** @type {number} */ radius, /** @type {number} */ height) {
  for (const s of solids) {
    if (pos.y + (s.flat ? STEP_UP : 0) >= s.y1 || pos.y + height <= s.y0) continue;
    const dx = pos.x - s.x;
    const dz = pos.z - s.z;
    const min = s.r + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min || d2 < 1e-6) continue;
    const k = min / Math.sqrt(d2);
    pos.x = s.x + dx * k;
    pos.z = s.z + dz * k;
  }
  // Ropes keep walkers on a bridge; anyone in the air can hop over them.
  if (!state.grounded) return;
  for (const b of bridges) {
    const { t, side } = bridgeCoords(b, pos.x, pos.z);
    const limit = b.bridge.halfWidth - 0.8;
    if (t < 0.03 || t > 0.97 || Math.abs(side) <= limit || Math.abs(side) > limit + 2) continue;
    if (Math.abs(pos.y - bridgeHeight(b.bridge, t)) > 1) continue;
    const push = side - Math.sign(side) * limit;
    pos.x -= (b.dz / b.length) * push;
    pos.z += (b.dx / b.length) * push;
  }
}

// ── Building ──

/** Islands go up one per idle moment, so the world is playable before the sky is finished. */
function buildInTurns(/** @type {THREE.Material} */ material) {
  const queue = ISLANDS.map((island) => () => {
    const { geometry, solids: mine } = buildIsland(island);
    solids.push(...mine);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `island-${island.kind}`;
    mesh.position.set(island.x, island.y, island.z);
    mesh.castShadow = state.quality !== 'low';
    mesh.receiveShadow = true;
    settle(mesh);
  });
  queue.push(() => {
    const links = new THREE.Mesh(buildLinks(), material);
    links.name = 'sky-links';
    links.receiveShadow = true;
    settle(links);
  });
  const next = () => {
    queue.shift()?.();
    if (queue.length) soon(next);
  };
  soon(next);
}

const soon = (/** @type {() => void} */ cb) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 250 }) : setTimeout(cb, 16);

/** Static: compute its matrix once. */
function settle(/** @type {THREE.Object3D} */ object) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
  state.scene?.add(object);
}

// ── Echoes ──

/** @type {THREE.Points | null} */
let echoes = null;
/** @type {{ x: number, y: number, z: number }[]} */
let echoSpots = [];
/** @type {Set<number>} */
const found = new Set();
/** Don't ask the server about the same echo again until this time (ms). */
let echoQuietUntil = 0;

function setFound(/** @type {number[]} */ list) {
  found.clear();
  for (const n of list) found.add(n);
  const attribute = /** @type {THREE.BufferAttribute} */ (echoes?.geometry.getAttribute('aFound'));
  ECHOES.forEach((_, n) => attribute.setX(n, found.has(n) ? 1 : 0));
  attribute.needsUpdate = true;
}

function onEcho(/** @type {{ n: number, found: number[] }} */ msg) {
  setFound(msg.found);
  const spot = echoSpots[msg.n];
  burst({ position: spot, count: 70, color: [0xb68cff, 0x7fe9ff, 0xffffff], speed: 26, size: 1.1, life: 1.6, shell: true });
  burst({ position: spot, count: 40, color: [0xffe9a8, 0xb68cff], speed: 9, size: 0.7, life: 2.2, gravity: -5 });
  playSfx('echo', { position: spot, pitch: 1 + msg.found.length * 0.06 });
  const all = msg.found.length === ECHOES.length;
  toast(all ? 'All ten echoes. The island sings back.' : `You found an echo. ${msg.found.length} of ${ECHOES.length}.`, { kind: 'event', ms: 4500 });
}

function checkEchoes(/** @type {THREE.Vector3} */ p) {
  const now = performance.now();
  if (now < echoQuietUntil) return;
  for (let n = 0; n < echoSpots.length; n++) {
    const e = echoSpots[n];
    const dy = p.y + 5 - e.y;
    if (found.has(n) || (p.x - e.x) ** 2 + dy * dy + (p.z - e.z) ** 2 > ECHO_REACH * ECHO_REACH) continue;
    if (sendNet({ type: 'echo', n })) echoQuietUntil = now + 700;
    return;
  }
}

// ── Springs ──

/** The current throw: a horizontal path the player is held near until just before landing. */
const flight = { active: false, t: 0, duration: 1, x: 0, z: 0, dx: 0, dz: 0 };

function checkPads(/** @type {THREE.Vector3} */ p) {
  if (!state.grounded || flight.active) return;
  for (const pad of LAUNCH_PADS) {
    if ((p.x - pad.x) ** 2 + (p.z - pad.z) ** 2 > PAD_RADIUS * PAD_RADIUS || Math.abs(p.y - pad.y - PAD_TOP) > 1.5) continue;
    const target = ISLANDS[pad.to];
    const apex = target.y - pad.y + PAD_APEX_CLEARANCE;
    const vy = Math.sqrt(2 * GRAVITY * apex);
    launchPlayer(0, vy, 0);
    flight.active = true;
    flight.t = 0;
    flight.duration = vy / GRAVITY + Math.sqrt((2 * PAD_APEX_CLEARANCE) / (GRAVITY * FALL_GRAVITY_SCALE));
    flight.x = p.x;
    flight.z = p.z;
    flight.dx = target.x - p.x;
    flight.dz = target.z - p.z;
    burst({ position: p, count: 46, color: [0xffb45e, 0xffe9c0, target.glow], speed: 30, size: 1, life: 0.9, velocity: { x: 0, y: 22, z: 0 } });
    return;
  }
}

function guideFlight(/** @type {THREE.Vector3} */ p, /** @type {number} */ delta) {
  flight.t += delta;
  const t = flight.t / flight.duration;
  if (t >= 1 || (state.grounded && flight.t > 0.25)) {
    flight.active = false;
    return;
  }
  const pull = 1 - Math.exp(-PAD_GUIDANCE * delta);
  p.x += (flight.x + flight.dx * t - p.x) * pull;
  p.z += (flight.z + flight.dz * t - p.z) * pull;
}

// ── Updrafts ──

/** @type {typeof UPDRAFTS[number] | null} */
let riding = null;

function updraftAt(/** @type {THREE.Vector3} */ p) {
  for (const u of UPDRAFTS) {
    if (p.y < u.y0 - 2.5 || p.y > u.y1 + 4) continue;
    if ((p.x - u.x) ** 2 + (p.z - u.z) ** 2 < u.r * u.r) return u;
  }
  return null;
}

function rideUpdraft(/** @type {THREE.Vector3} */ p, /** @type {number} */ delta) {
  const u = updraftAt(p);
  if (u && !riding) {
    playSfx('glide', { pitch: 0.8 });
    burst({ position: p, count: 22, color: [0xffffff, 0xbff2ff], speed: 12, size: 0.6, life: 0.9, spread: 5, velocity: { x: 0, y: 26, z: 0 } });
  }
  riding = u;
  if (!u) return;
  const top = state.moveFlags & MOVE_FLAGS.GLIDING ? UPDRAFT_RISE_GLIDING : UPDRAFT_RISE;
  // Eases to a hover at the top, so you can hang there and pick a direction.
  const rise = Math.min(top, (u.y1 - p.y) * 2.5);
  const vel = state.playerVel;
  vel.y = vel.y < rise ? Math.min(rise, vel.y + UPDRAFT_LIFT * delta) : Math.max(rise, vel.y - UPDRAFT_LIFT * delta);
  if (u.y1 - p.y > UPDRAFT_RELEASE) {
    // The column catches you, so running in at full tilt doesn't shoot you out the far side.
    const keep = Math.exp(-UPDRAFT_DRAG * delta);
    vel.x *= keep;
    vel.z *= keep;
  }
  if (!state.localPlayerMoving) {
    const pull = 1 - Math.exp(-UPDRAFT_CENTERING * delta);
    p.x += (u.x - p.x) * pull;
    p.z += (u.z - p.z) * pull;
  }
}

// ── Arrivals ──

function noteArrival(/** @type {THREE.Vector3} */ p) {
  if (!state.grounded || p.y < 30) return;
  for (let n = 0; n < ISLANDS.length; n++) {
    const island = ISLANDS[n];
    if (visited.has(n) || Math.abs(p.y - island.y) > 4 || Math.hypot(p.x - island.x, p.z - island.z) > island.r) continue;
    visited.add(n);
    toast(`${island.name}. ${TAGLINES[island.kind]}.`, { kind: 'event', ms: 3600 });
    burst({ position: p, count: 30, color: [island.glow, 0xffffff], speed: 16, size: 0.7, life: 1.1 });
    emit('quest', { id: 'island', n });
  }
}

export function initSkyIslands() {
  addSurface({ heightAt: skyHeightAt, resolve: skyResolve });

  const glow = createGlowMaterial();
  buildInTurns(glow);
  const orrery = new THREE.Mesh(buildOrrery(), createGlowMaterial({ spin: true }));
  orrery.name = 'orrery';
  const top = /** @type {import('../shared/sky.js').Island} */ (ISLANDS.find((i) => i.kind === 'observatory'));
  orrery.position.set(top.x, top.y + 27, top.z);
  settle(orrery);
  settle(createWind());
  settle(createSkyWater());
  settle(createMotes());

  echoSpots = ECHOES.map((e) => ({ x: e.x, y: e.ground ? Math.max(0, groundHeightAt(e.x, e.z, 60)) + e.y : e.y, z: e.z }));
  echoes = createEchoes(echoSpots.map((e) => e.y));
  settle(echoes);
  onNet('welcome', (msg) => setFound(msg.echoes ?? []));
  onNet('echo', onEcho);
}

/** @param {number} delta */
export function updateSkyIslands(delta) {
  updateSkyUniforms();
  if (!state.player || state.gameState !== 'EXPLORING') return;
  const p = state.player.position;
  if (state.moveFlags & (MOVE_FLAGS.RIDING | MOVE_FLAGS.SWIMMING)) {
    flight.active = false;
    riding = null;
  } else {
    checkPads(p);
    if (flight.active) guideFlight(p, delta);
    rideUpdraft(p, delta);
  }
  noteArrival(p);
  checkEchoes(p);
}
