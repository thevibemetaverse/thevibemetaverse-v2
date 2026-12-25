// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { groundHeightAt } from './physics.js';
import { addInteractable } from './interact.js';

/**
 * The carry verb: pick one thing up, walk, put it where it belongs.
 * Bus: `carry:pick {id}` · `carry:drop {id, placed}`
 *
 * @typedef {{ position: { x: number, y: number, z: number }, radius: number, label: string, onPlace: () => void }} Socket
 * @typedef {{ id: string, object: THREE.Object3D, label: string, socket?: () => Socket | null, biome?: number }} Carryable - biome: what spreads if you broadcast while holding it
 */

/** @type {Carryable | null} */
let load = null;
let since = 0;
const at = new THREE.Vector3();

export const carrying = () => load;
/** Something arrives in your hands: a catch, a gift. */
export function hold(/** @type {Carryable} */ c) { load = c; since = 0; emit('carry:pick', { id: c.id }); }

/** @param {Carryable} c @returns {() => void} unregister */
export function addCarryable(c) {
  const off = addInteractable({
    position: c.object.position, radius: 11, label: c.label,
    enabled: () => load === null && c.object.visible,
    onInteract: () => {
      load = c;
      since = 0;
      emit('carry:pick', { id: c.id });
    },
  });
  return () => {
    if (load === c) load = null;
    off();
  };
}

function put(/** @type {boolean} */ placed) {
  const c = /** @type {Carryable} */ (load);
  load = null;
  if (!placed && state.player) {
    const { x, z } = state.player.position;
    const yaw = state.player.rotation.y;
    c.object.position.set(x + Math.sin(yaw) * 5, 0, z + Math.cos(yaw) * 5);
    c.object.position.y = groundHeightAt(c.object.position.x, c.object.position.z, state.player.position.y) + 0.9;
  }
  emit('carry:drop', { id: c.id, placed });
}

export function initCarry() {
  const here = { x: 0, y: 0, z: 0 };
  addInteractable({
    get position() { return load?.socket?.()?.position ?? here; },
    get radius() { return load?.socket?.()?.radius ?? 0; },
    label: () => load?.socket?.()?.label ?? '',
    enabled: () => since > 0.25 && !!load?.socket?.(),
    onInteract: () => {
      const s = load?.socket?.();
      if (!s) return;
      put(true);
      s.onPlace();
    },
  });
  addInteractable({
    get position() { return state.player?.position ?? here; },
    // Only wins when nothing better is close: the player is always at distance zero from themselves.
    radius: 1, label: 'Put down',
    enabled: () => {
      const s = load?.socket?.();
      const p = state.player?.position;
      return since > 0.25 && load !== null && !(s && p && Math.hypot(s.position.x - p.x, s.position.z - p.z) < s.radius);
    },
    onInteract: () => put(false),
  });
}

export function updateCarry(/** @type {number} */ delta) {
  if (!load || !state.player) return;
  since += delta;
  const yaw = state.player.rotation.y;
  at.copy(state.player.position);
  at.x += Math.sin(yaw) * 2.6;
  at.z += Math.cos(yaw) * 2.6;
  at.y += 5.4 + Math.sin(performance.now() / 600) * 0.12;
  load.object.position.lerp(at, 1 - Math.exp(-delta * 14));
  load.object.rotation.y = yaw;
}
