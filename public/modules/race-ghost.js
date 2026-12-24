// @ts-check
/** The record holder's last great lap, replayed as a translucent runner. */
import * as THREE from 'three';
import { state } from './state.js';
import { createPlaceholderAvatar } from './character.js';
import { MOVE_FLAGS } from './net.js';
import { GHOST_FIELDS, GHOST_SCALE, GHOST_STEP_MS } from '../shared/race-course.js';

const material = new THREE.MeshBasicMaterial({
  color: new THREE.Color(0.45, 1.05, 1.5), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending,
});
const SHOWN_OPACITY = 0.4;

/** @type {THREE.Group | null} */
let group = null;
/** @type {import('./avatar-rig.js').Avatar | null} */
let avatar = null;
let dressedParts = 0;
/** Decoded samples in world units, GHOST_FIELDS per sample. @type {number[]} */
let path = [];

/** @param {number[] | null} coded - delta-coded path from the server, or null for no ghost */
export function loadGhost(coded) {
  path = [];
  if (group) group.visible = false;
  if (!Array.isArray(coded) || coded.length < GHOST_FIELDS * 2) return;
  const sum = new Array(GHOST_FIELDS).fill(0);
  coded.forEach((v, i) => {
    const field = i % GHOST_FIELDS;
    sum[field] += v;
    path.push(field < 3 ? sum[field] / GHOST_SCALE : sum[field]);
  });
  if (group) return;
  avatar = createPlaceholderAvatar('ghost');
  group = new THREE.Group();
  group.name = 'race-ghost';
  group.visible = false;
  group.add(avatar.root);
  state.scene?.add(group);
}

export function hideGhost() {
  if (group) group.visible = false;
}

/** Board and glider are added the first time they are used, so re-check when parts appear. */
function dress() {
  if (!avatar || avatar.root.children.length === dressedParts) return;
  dressedParts = avatar.root.children.length;
  avatar.root.traverse((o) => {
    const mesh = /** @type {THREE.Mesh} */ (o);
    if (!mesh.isMesh) return;
    mesh.material = material;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
}

/** @param {number} elapsedMs @param {number} delta */
export function updateGhost(elapsedMs, delta) {
  if (!group || !avatar || !path.length) return;
  const last = path.length / GHOST_FIELDS - 1;
  const at = Math.max(0, elapsedMs / GHOST_STEP_MS);
  if (at >= last) {
    group.visible = false;
    return;
  }
  const i = Math.floor(at) * GHOST_FIELDS;
  const j = i + GHOST_FIELDS;
  const t = at % 1;
  const p = group.position;
  p.set(
    path[i] + (path[j] - path[i]) * t,
    path[i + 1] + (path[j + 1] - path[i + 1]) * t,
    path[i + 2] + (path[j + 2] - path[i + 2]) * t
  );
  const perSecond = 1000 / GHOST_STEP_MS;
  const vx = (path[j] - path[i]) * perSecond;
  const vz = (path[j + 2] - path[i + 2]) * perSecond;
  const speed = Math.hypot(vx, vz);
  if (speed > 3) {
    const turn = Math.atan2(vx, vz) - group.rotation.y;
    group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * delta));
  }
  const m = avatar.motion;
  m.flags = path[i + 3] & ~MOVE_FLAGS.RIDING;
  m.speed = speed;
  m.moving = speed > 3;
  m.vy = (path[j + 1] - path[i + 1]) * perSecond;
  avatar.update(delta);
  dress();
  // Never block the view of whoever is running inside it.
  const player = state.player?.position;
  const near = player ? THREE.MathUtils.smoothstep(p.distanceTo(player), 3, 14) : 1;
  material.opacity = SHOWN_OPACITY * (0.15 + 0.85 * near);
  group.visible = true;
}
