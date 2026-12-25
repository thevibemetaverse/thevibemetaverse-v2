// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { emit } from '../bus.js';
import { MOVE_FLAGS } from '../net.js';
import { burst } from '../fx.js';
import { createPlaceholderAvatar } from '../character.js';
import { material } from '../materials.js';
import { Mesher } from './cold-storage-mesher.js';
import { pace, valueNoise } from './cold-storage-solid.js';
import { CX, CZ, START, TRACK, TRACK_HALF } from './chip-mesa-plan.js';

/**
 * An old race line across the washes. Cross the painted stones on a board and it has begun; nothing says so.
 * Ride it all the way round once, and the next time someone made of dust rides with you: you, on your best day.
 */

const KEY = 'vibe:dry-track';
const STEP = 0.1;
const LONGEST = 150;
const STRAY = 48;
const LINE_HALF = 15;

/** @type {THREE.InstancedMesh} */
let lamps;
/** Lamp positions in track order. @type {number[][]} */
const posts = [];
/** @type {{ note: (hz: number, o?: any) => void } | null} */
let voice = null;

/** @type {THREE.Group | null} */
let ghost = null;
/** @type {import('../avatar-rig.js').Avatar | null} */
let rider = null;
let dressed = 0;
const dust = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.92, 0.5), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });

const run = {
  on: false, time: 0, at: 0, astray: 0, side: 0,
  /** @type {number[]} */ path: [],
  /** Seconds since the last finish, and whether it was the best yet. */
  since: 1e9, best: false,
};
export const lap = run;
/** @type {{ time: number, path: number[] } | null} */
let best = null;

function remember() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (kept && kept.time > 0 && Array.isArray(kept.path) && kept.path.every(Number.isFinite)) best = kept;
  } catch { /* nothing kept */ }
}

const RAG = [0.62, 0.13, 0.08];
const PALE = [0.75, 0.66, 0.5];
const tone = new THREE.Color();

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group @param {(x: number, z: number) => number} ground @param {{ note: (hz: number, o?: any) => void }} sound */
export function buildTrack(solids, group, ground, sound) {
  voice = sound;
  remember();
  const wood = new Mesher();
  const cloth = new Mesher();
  const flat = new Mesher();

  // Stakes both sides, tilted by forty winters, a rag on most.
  pace(TRACK.map(([u, v]) => [CX + u, 0, CZ + v]), 27, ([x, , z], yaw, i) => {
    for (const s of [-1, 1]) {
      const r = valueNoise(i * 2.7, s * 4.1, 17);
      if (r < 0.2) continue;
      const out = s * (TRACK_HALF + 3.4 + r * 1.6);
      const px = x + Math.cos(yaw) * out;
      const pz = z - Math.sin(yaw) * out;
      const y = ground(px, pz);
      const h = 5 + r * 2;
      for (const m of [wood, cloth]) m.at(px, y - 1, pz, yaw, (r - 0.5) * 0.35, s * (0.05 + (r - 0.5) * 0.3));
      wood.box(0, 0, 0, 0.42, h + 1, 0.42, 0.7 + r * 0.5);
      cloth.box(0, h - 0.7, -1.2, 0.07, 1.5, 2.4, s > 0 ? RAG : PALE);
      if (s > 0) posts.push([px, y + h + 0.25, pz]);
    }
  });
  // Oil drums where it bends hardest.
  for (let i = 3; i < TRACK.length - 3; i += 3) {
    const [u, v] = TRACK[i];
    const a = TRACK[i - 3];
    const b = TRACK[i + 3];
    const turn = Math.atan2((u - a[0]) * (b[1] - v) - (v - a[1]) * (b[0] - u), (u - a[0]) * (b[0] - u) + (v - a[1]) * (b[1] - v));
    if (Math.abs(turn) < 0.62) continue;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const du = (b[0] - a[0]) / l;
    const dv = (b[1] - a[1]) / l;
    const out = -Math.sign(turn) * (TRACK_HALF + 7);
    for (let k = -1; k < 2; k++) {
      const x = CX + u - dv * out + k * 3.1 * du;
      const z = CZ + v + du * out + k * 3.1 * dv;
      const y = ground(x, z);
      cloth.at(x, y - 0.4, z, k, 0, (valueNoise(i, k, 3) - 0.5) * 0.3).add(new THREE.CylinderGeometry(1.35, 1.35, 4.2, 14).translate(0, 2.1, 0), k ? 0.34 : 0.62);
      solids.box({ x, z, w: 2.6, d: 2.6, minY: y - 1, maxY: y + 3.8 });
    }
  }
  // The line: two rows of painted stones, and two tall posts with what is left of a banner.
  const yaw = Math.atan2(START.du, START.dv);
  const sx = CX + START.u;
  const sz = CZ + START.v;
  for (let i = 0; i < 12; i++) {
    for (let k = 0; k < 2; k++) {
      const across = (i - 5.5) * 1.7;
      const x = sx + Math.cos(yaw) * across + START.du * (k - 0.5) * 1.7;
      const z = sz - Math.sin(yaw) * across + START.dv * (k - 0.5) * 1.7;
      flat.at(x, ground(x, z) - 0.5, z, yaw + (valueNoise(i, k, 5) - 0.5) * 0.2).box(0, 0, 0, 1.55, 0.66, 1.55, (i + k) % 2 ? [0.95, 0.9, 0.8] : 0.09);
    }
  }
  for (const s of [-1, 1]) {
    const x = sx + Math.cos(yaw) * s * 13;
    const z = sz - Math.sin(yaw) * s * 13;
    const y = ground(x, z);
    wood.at(x, y - 1, z, yaw, 0, -s * 0.05).box(0, 0, 0, 0.9, 19, 0.9, 0.9);
    solids.box({ x, z, w: 1.4, d: 1.4, minY: y - 1, maxY: y + 17 });
    posts.push([x - Math.cos(yaw) * s * 0.9, y + 18.4, z + Math.sin(yaw) * s * 0.9]);
    // The banner tore down the middle a long time ago.
    for (let i = 0; i < 6; i++) for (let k = 0; k < 2; k++) {
      const t = 11.8 - i * 1.7;
      cloth.at(sx + Math.cos(yaw) * s * t, y + 14.9 - k * 1.6 - i * i * 0.12, sz - Math.sin(yaw) * s * t, yaw, 0, s * i * 0.06).box(0, 0, 0, 1.72, 1.62, 0.07, (i + k) % 2 ? [0.72, 0.66, 0.54] : 0.11);
    }
  }
  /** @type {[Mesher, THREE.Material, string][]} */
  const all = [
    [wood, material('wood', { vertexColors: true, tint: 0xd8c4a6 }), 'track-posts'],
    [cloth, material('paint', { vertexColors: true, side: THREE.DoubleSide }), 'track-rags'],
    [flat, material('paint', { vertexColors: true }), 'track-line'],
  ];
  for (const [m, mat, name] of all) {
    const mesh = new THREE.Mesh(m.geometry(), mat);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), posts.length);
  const m = new THREE.Matrix4();
  posts.forEach(([x, y, z], i) => {
    lamps.setMatrixAt(i, m.makeTranslation(x, y, z));
    lamps.setColorAt(i, tone.setRGB(0.1, 0.07, 0.05));
  });
  lamps.name = 'track-lamps';
  lamps.computeBoundingSphere();
  group.add(lamps);
}

function begin() {
  Object.assign(run, { on: true, time: 0, at: 0, astray: 0, path: [], best: false });
  if (!best) return;
  if (!ghost) {
    rider = createPlaceholderAvatar();
    ghost = new THREE.Group();
    ghost.name = 'dust-rider';
    ghost.add(rider.root);
    state.scene?.add(ghost);
  }
  emit('mesa:ghost');
}

function finish() {
  run.on = false;
  run.since = 0;
  run.best = !best || run.time < best.time;
  if (run.best) {
    best = { time: run.time, path: run.path.slice() };
    try { localStorage.setItem(KEY, JSON.stringify(best)); } catch { /* storage blocked */ }
  }
  const p = state.player?.position;
  if (p) burst({ position: { x: p.x, y: p.y + 2, z: p.z }, count: run.best ? 46 : 18, color: [0xe8b277, 0xffd9a0], speed: 13, size: 0.8, spread: 5, life: 1.1 });
  (run.best ? [220, 277, 330, 440, 554] : [220, 196]).forEach((hz, i) => voice?.note(hz, { delay: i * 0.13, length: 1.6, level: 0.1 }));
  emit('mesa:lap', { time: run.time, best: run.best });
}

export function updateTrack(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  const u = p.x - CX;
  const v = p.z - CZ;
  const riding = !!(state.moveFlags & MOVE_FLAGS.BOARDING);
  // Which side of the line, and are we between the posts?
  const ahead = (u - START.u) * START.du + (v - START.v) * START.dv;
  const across = Math.abs((u - START.u) * START.dv - (v - START.v) * START.du);
  const crossed = across < LINE_HALF && run.side < 0 && ahead >= 0 && ahead < 14;
  run.side = Math.abs(ahead) > 40 ? 0 : ahead;
  if (run.on) {
    run.time += delta;
    // Follow along the line; skipping a bend doesn't count.
    for (let i = run.at; i < Math.min(TRACK.length, run.at + 5); i++) if (Math.hypot(TRACK[i][0] - u, TRACK[i][1] - v) < 24) run.at = i;
    const here = TRACK[run.at];
    run.astray = !riding || Math.hypot(here[0] - u, here[1] - v) > STRAY ? run.astray + delta : 0;
    if (run.path.length / 3 <= run.time / STEP) for (const c of [p.x, p.y, p.z]) run.path.push(Math.round(c * 10) / 10);
    if (crossed && run.at >= TRACK.length - 7) finish();
    else if (run.astray > 3 || run.time > LONGEST) run.on = false;
  }
  if (crossed && riding && (!run.on || run.at < 4)) begin();
  updateGhost(delta);
  updateLamps(delta);
}

function updateGhost(/** @type {number} */ delta) {
  if (!ghost || !rider) return;
  const path = best?.path;
  const n = path ? path.length / 3 : 0;
  const t = run.time / STEP;
  if (!path || !run.on || t >= n - 1) {
    ghost.visible = false;
    return;
  }
  const i = Math.floor(t) * 3;
  const f = t % 1;
  const g = ghost.position;
  g.set(path[i] + (path[i + 3] - path[i]) * f, path[i + 1] + (path[i + 4] - path[i + 1]) * f, path[i + 2] + (path[i + 5] - path[i + 2]) * f);
  const vx = (path[i + 3] - path[i]) / STEP;
  const vz = (path[i + 5] - path[i + 2]) / STEP;
  const speed = Math.hypot(vx, vz);
  if (speed > 3) {
    const turn = Math.atan2(vx, vz) - ghost.rotation.y;
    ghost.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * delta));
  }
  const m = rider.motion;
  m.flags = MOVE_FLAGS.BOARDING;
  m.speed = speed;
  m.moving = speed > 3;
  m.vy = 0;
  rider.update(delta);
  if (rider.root.children.length !== dressed) {
    dressed = rider.root.children.length;
    rider.root.traverse((o) => {
      const mesh = /** @type {THREE.Mesh} */ (o);
      if (!mesh.isMesh) return;
      mesh.material = dust;
      mesh.castShadow = mesh.receiveShadow = false;
    });
  }
  const p = /** @type {THREE.Group} */ (state.player).position;
  dust.opacity = 0.34 * (0.2 + 0.8 * THREE.MathUtils.smoothstep(g.distanceTo(p), 3, 14));
  ghost.visible = true;
}

/** Lamps on the stakes: dead, until you beat yourself. Then they come on, one after another. */
let lampState = -1;
function updateLamps(/** @type {number} */ delta) {
  run.since += delta;
  const lit = run.best ? Math.min(posts.length, Math.floor(run.since * 26)) : 0;
  const glow = lit ? 0.5 + 0.5 * env.night : 0;
  const now = lit * 100 + Math.round(glow * 20);
  if (now === lampState) return;
  lampState = now;
  for (let i = 0; i < posts.length; i++) lamps.setColorAt(i, i < lit ? tone.setRGB(3.2, 1.7, 0.6).multiplyScalar(glow) : tone.setRGB(0.1, 0.07, 0.05));
  if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
}

export const startLine = { x: CX + START.u + 6, y: 2.4, z: CZ + START.v + 20, heading: Math.PI };
