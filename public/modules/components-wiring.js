// @ts-check
/**
 * Hands on the house: opening doors, and running cable. Walk up to a machine, take an end, walk to the next, connect.
 * Connecting two that are joined already takes the cable out again.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { playSfx } from './audio.js';
import { addInteractable } from './interact.js';
import { carrying } from './carry.js';
import { material } from './materials.js';
import { hang, plugOf, tubePart } from './components-cables.js';
import { houses } from './build-house.js';
import { addWire, cutWire, mayWire, moveDoor, siteHere } from './build-store.js';
import { PIECES, WIRE_REACH, rotate } from '../shared/pieces.js';
import { COMPONENTS } from '../shared/power.js';

const DOOR_REACH = 8.5;
const PLUG_REACH = 9;
const EVERY = 0.12;
/** A bead of light runs down a cable once, the moment it's connected. */
const PULSE_SPEED = 46;

const nowhere = { x: 0, y: -1e5, z: 0 };
/** @type {{ house: import('./build-house.js').House, slot: number, at: THREE.Vector3, open: boolean } | null} */
let door = null;
/** @type {{ house: import('./build-house.js').House, slot: number, at: THREE.Vector3 } | null} */
let plug = null;
/** The end in your hand. @type {{ house: import('./build-house.js').House, slot: number, from: number[] } | null} */
let held = null;
/** @type {THREE.Mesh | null} */
let rope = null;
/** @type {{ mesh: THREE.Mesh, path: THREE.Vector3[], d: number, len: number } | null} */
let pulse = null;
let since = 0;
const spot = new THREE.Vector3();

/** More machines than this is a system somebody may want to rewire; fewer, and once it all runs there's nothing to offer. */
const SIMPLE = 6;
/** @param {import('./build-house.js').House} h */
function settled(h) {
  const parts = [...(h.power?.parts.values() ?? [])];
  return parts.length <= SIMPLE && parts.some((p) => p.need > 0) && parts.every((p) => p.need <= 0 || p.level > 0.9);
}

export const holdingCable = () => held !== null;

function nearest() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  door = null;
  plug = null;
  let bestDoor = DOOR_REACH;
  let bestPlug = PLUG_REACH;
  const site = siteHere();
  for (const h of houses) {
    if (!h.view.isNear || p.distanceTo(h.view.centre) > h.view.radius + 20) continue;
    for (const [slot, d] of h.doors) {
      const q = h.pieces[slot];
      if (!q) continue;
      const c = rotate(q.turn, PIECES[q.t].centre[0], 0, 0);
      h.toWorld(q.x + c[0], q.y, q.z + c[2], spot);
      if (Math.abs(spot.y - p.y) > 6) continue;
      const far = Math.hypot(spot.x - p.x, spot.z - p.z);
      if (far < bestDoor) {
        bestDoor = far;
        door = { house: h, slot, at: spot.clone(), open: d.open };
      }
    }
    if (h !== site || !h.power || (!held && settled(h))) continue;
    for (const [slot] of h.power.parts) {
      const q = h.pieces[slot];
      if (!q || COMPONENTS[q.t]?.fixed || (held && held.slot === slot) || !mayWire(h, slot)) continue;
      h.toWorld(q.x, q.y, q.z, spot);
      if (Math.abs(spot.y - p.y) > 9) continue;
      const far = Math.hypot(spot.x - p.x, spot.z - p.z);
      if (far < bestPlug) {
        bestPlug = far;
        plug = { house: h, slot, at: spot.clone().setY(p.y) };
      }
    }
  }
}

const joined = () => (held && plug ? held.house.wires.findIndex((w) => w && held && plug && ((w[0] === held.slot && w[1] === plug.slot) || (w[1] === held.slot && w[0] === plug.slot))) : -1);

function useCable() {
  if (!held) {
    if (!plug) return;
    const p = /** @type {import('../shared/pieces.js').Piece} */ (plug.house.pieces[plug.slot]);
    held = { house: plug.house, slot: plug.slot, from: plugOf(p) };
    playSfx('click', { position: plug.at, volume: 0.5, pitch: 0.8 });
    emit('cable:held', { slot: plug.slot });
    return;
  }
  if (!plug || plug.house !== held.house) {
    drop();
    return;
  }
  const i = joined();
  if (i >= 0) cutWire(held.house, i);
  else {
    const a = held.house.pieces[held.slot];
    const b = held.house.pieces[plug.slot];
    if (a && b) addWire(held.house, held.slot, plug.slot, 1.5 + Math.random() * 1.5);
  }
  playSfx('click', { position: plug.at, volume: 0.7, pitch: i >= 0 ? 0.7 : 1.1 });
  drop(false);
}

function drop(heard = true) {
  if (!held) return;
  held = null;
  if (rope) rope.visible = false;
  if (heard) playSfx('click', { volume: 0.3, pitch: 0.6 });
}

export function initWiring() {
  addInteractable({
    get position() { return door?.at ?? nowhere; }, radius: DOOR_REACH + 1,
    label: () => (door?.open ? 'Close' : 'Open'),
    enabled: () => !!door && !state.buildMode && !held,
    onInteract: () => { if (door) moveDoor(door.house, door.slot, !door.open); since = 1; },
  });
  addInteractable({
    get position() { return plug?.at ?? nowhere; }, radius: PLUG_REACH + 1,
    label: () => (held ? (joined() < 0 ? 'Connect' : 'Unplug') : 'Run a cable'),
    enabled: () => !!plug && !state.buildMode && !carrying(),
    onInteract: () => { useCable(); since = 1; },
  });
  addInteractable({
    get position() { return state.player?.position ?? nowhere; }, radius: 1, label: 'Let go',
    enabled: () => held !== null && !plug,
    onInteract: () => drop(),
  });
  on('build:mode', () => drop(false));
  on('net:close', () => drop(false));
  on('build:wired', ({ house, i }) => {
    const c = house.cables.get(i);
    if (!c || !state.scene) return;
    pulse?.mesh.removeFromParent();
    const path = c.path.map((/** @type {number[]} */ q) => house.toWorld(q[0], q[1], q[2]));
    const len = path.reduce((/** @type {number} */ s, /** @type {THREE.Vector3} */ q, /** @type {number} */ n) => s + (n ? q.distanceTo(path[n - 1]) : 0), 0);
    pulse = { mesh: bead(), path, d: 0, len };
    state.scene.add(pulse.mesh);
  });
}

/** @type {THREE.Mesh | null} */
let beadMesh = null;
const bead = () => (beadMesh ??= new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.7) })));

/** The loose end, from the plug to your hand. */
function drawRope() {
  if (!held || !state.player || !state.scene) return;
  const p = state.player.position;
  const yaw = state.player.rotation.y;
  // Right hand, a little forward.
  spot.set(p.x + Math.sin(yaw) * 1.5 - Math.cos(yaw) * 1.7, p.y + 4.6, p.z + Math.cos(yaw) * 1.5 + Math.sin(yaw) * 1.7);
  const a = held.house.toWorld(held.from[0], held.from[1], held.from[2]);
  const far = a.distanceTo(spot);
  if (far > WIRE_REACH || !held.house.pieces[held.slot]) {
    drop();
    return;
  }
  const h = held.house;
  const path = hang([a.x, a.y, a.z], [spot.x, spot.y, spot.z], 2.4, (x, y, z) => Math.max(h.at.y, h.collider?.heightAt(x, z, y + 0.6) ?? 0));
  const t = tubePart(path);
  if (!rope) {
    rope = new THREE.Mesh(new THREE.BufferGeometry(), material('paint', { tint: 0x111214 }));
    rope.frustumCulled = false;
    state.scene.add(rope);
  }
  // Small and only while it's in your hand: fresh buffers each frame are fine.
  const g = rope.geometry;
  const have = g.getAttribute('position');
  if (!have || have.count !== t.n) {
    g.dispose();
    rope.geometry = new THREE.BufferGeometry();
    rope.geometry.setAttribute('position', new THREE.BufferAttribute(t.pos, 3).setUsage(THREE.DynamicDrawUsage));
    rope.geometry.setAttribute('normal', new THREE.BufferAttribute(t.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    rope.geometry.setIndex(new THREE.BufferAttribute(t.idx, 1));
  } else {
    /** @type {THREE.BufferAttribute} */ (have).copyArray(t.pos).needsUpdate = true;
    /** @type {THREE.BufferAttribute} */ (g.getAttribute('normal')).copyArray(t.nrm).needsUpdate = true;
  }
  rope.visible = true;
}

/** @param {number} delta */
export function updateWiring(delta) {
  if (!state.player) return;
  since += delta;
  if (since > EVERY) {
    since = 0;
    nearest();
  }
  drawRope();
  if (!pulse) return;
  pulse.d += delta * PULSE_SPEED;
  let left = pulse.d;
  const { path, mesh } = pulse;
  for (let i = 1; i < path.length; i++) {
    const step = path[i].distanceTo(path[i - 1]);
    if (left <= step) {
      mesh.position.lerpVectors(path[i - 1], path[i], left / step);
      return;
    }
    left -= step;
  }
  mesh.removeFromParent();
  pulse = null;
}
