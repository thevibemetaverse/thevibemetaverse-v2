// @ts-check
/**
 * Tokens: how many you have, where they lie about, and the racks that make them. The number is always on screen, in
 * the corner or on the building strip, and lights up when it changes. Rules and prices: shared/tokens.js.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { addInteractable } from './interact.js';
import { carrying } from './carry.js';
import { playSfx } from './audio.js';
import { burst } from './fx.js';
import { el } from './ui.js';
import { groundHeightAt } from './physics.js';
import { isLoaded } from './load-field.js';
import { home } from './land.js';
import { owing, sites } from './build-store.js';
import { EMOTE_POSES, J, B, idlePose } from './avatar-poses.js';
import { PIECES } from '../shared/pieces.js';
import { holdingCable } from './components-wiring.js';
import { SEAM, SEAMS, seamAt } from '../shared/tokens.js';

/** Tokens you could spend this moment: what the server says, less what it hasn't answered about yet. */
export const purse = () => state.tokens - owing();

// ── The number ────────────────────────────────────────────────

const LIT_FOR = 3.5;
/** A block of the unfinished world with its lit seam, as loose ground has. */
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7zM3.5 7 12 11.5 20.5 7"/><path class="tokens__seam" d="M3.5 12 12 16.5 20.5 12"/></svg>';
/** @type {HTMLElement | null} */
let counter = null;
/** @type {HTMLElement} */
let count;
/** @type {HTMLElement} */
let unit;
let litFor = 0;

/** Nothing until the server has said how many: a wrong number is worse than none. */
function tally() {
  if (!counter) {
    counter = el('p', 'tokens');
    counter.title = 'Tokens';
    counter.setAttribute('role', 'status');
    counter.innerHTML = ICON;
    count = el('span');
    unit = el('span', 'tokens__unit'); // for screen readers: the icon says it to everyone else
    counter.append(count, unit);
    document.body.append(counter);
  }
  count.textContent = String(state.tokens);
  unit.textContent = state.tokens === 1 ? ' token' : ' tokens';
}
function light() {
  if (state.buildMode) return; // the strip says it
  counter?.classList.add('is-lit');
  litFor = LIT_FOR;
}
function dim() {
  litFor = 0;
  counter?.classList.remove('is-lit');
}

// ── Loose ground ──────────────────────────────────────────────

const SEE = 330;
/** Drawn at once; the nearest win. */
const MOST = 16;
const SHARDS = SEAM.PIECES;
const LOOK_EVERY = 0.4;
/** Moving this far from where you started puts the work down. */
const STRAY = 4;
const FLIGHT = 0.55;

/** What's gone from each, for you. @type {Map<string, { left: number, whole: number }>} whole: when it has grown back, performance.now() */
const worked = new Map();
/** @type {Array<{ id: string, at: THREE.Vector3, left: number }>} */
let near = [];
/** @type {{ stone: THREE.InstancedMesh, edge: THREE.InstancedMesh } | null} */
let mesh = null;
/** @type {{ id: string, x: number, z: number, wait: number } | null} */
let work = null;
/** @type {(typeof near)[number] | null} */
let closest = null;
/** Coming to you. @type {Array<{ mesh: THREE.Mesh, from: THREE.Vector3, t: number }>} */
const flying = [];
const nowhere = { x: 0, y: -1e5, z: 0 };
let since = 1;
let drawn = '';

const leftIn = (/** @type {string} */ id) => {
  const w = worked.get(id);
  if (!w) return SEAM.PIECES;
  if (performance.now() < w.whole) return w.left;
  worked.delete(id);
  return SEAM.PIECES;
};

/** Slabs that stopped halfway: one leaning on the next. [x, z, width, height, depth, turn, lean] @type {number[][]} */
const SHAPE = [
  [0, 0, 2.6, 5.2, 1.5, 0.3, 0.16], [1.9, 0.9, 1.7, 3.6, 1.3, 1.1, -0.3], [-1.8, 0.7, 2, 3, 1.4, -0.5, 0.34], [0.5, -1.7, 2.1, 2.3, 1.6, 0.9, -0.22], [-0.7, 2.1, 1.5, 1.6, 1.7, 0.1, 0.28],
];
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const s = new THREE.Vector3();
const stoneMat = () => new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.42, metalness: 0.35 });
const edgeMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.95, 1.15) });

function build() {
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const stone = new THREE.InstancedMesh(box, stoneMat(), MOST * SHARDS);
  // One lit seam across the face of each, where it was cut off.
  const edge = new THREE.InstancedMesh(new THREE.BoxGeometry(1.012, 0.03, 1.012).translate(0, 0.8, 0), edgeMat(), MOST * SHARDS);
  stone.castShadow = true;
  stone.receiveShadow = true;
  stone.name = 'loose-ground';
  stone.count = edge.count = 0;
  state.scene?.add(stone, edge);
  return { stone, edge };
}

function draw() {
  const key = near.map((n) => `${n.id}:${n.left}:${n.at.y.toFixed(1)}`).join();
  if (key === drawn) return;
  drawn = key;
  mesh ??= build();
  let i = 0;
  for (const n of near) {
    const turn = (n.at.x * 0.37 + n.at.z * 0.91) % 6.28;
    // The tall one goes last.
    for (let k = 0; k < n.left; k++) {
      const [x, z, w, h, d, yaw, lean] = SHAPE[k];
      e.set(lean, yaw + turn, lean * 0.6, 'YXZ');
      q.setFromEuler(e);
      v.set(n.at.x + x * Math.cos(turn) + z * Math.sin(turn), n.at.y - 0.7, n.at.z - x * Math.sin(turn) + z * Math.cos(turn));
      m4.compose(v, q, s.set(w, h, d));
      mesh.stone.setMatrixAt(i, m4);
      mesh.edge.setMatrixAt(i++, m4);
    }
  }
  for (const part of [mesh.stone, mesh.edge]) {
    part.count = i;
    part.instanceMatrix.needsUpdate = true;
    if (i) part.computeBoundingSphere();
  }
}

function lookRound() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  near = SEAMS.filter((a) => Math.abs(a.x - p.x) < SEE && Math.abs(a.z - p.z) < SEE && isLoaded(a.x, a.z))
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, MOST)
    .map((a) => ({ id: a.id, at: new THREE.Vector3(a.x, groundHeightAt(a.x, a.z, 40), a.z), left: leftIn(a.id) }));
  draw();
  const [first] = near.filter((n) => n.left > 0);
  closest = first && Math.hypot(first.at.x - p.x, first.at.z - p.z) < SEAM.REACH + 4 ? first : null;
}

/** Bent over it, both hands down, rocking it loose. @type {(p: Float32Array, c: { t: number, seed: number }) => void} */
EMOTE_POSES.prise = {
  length: Infinity,
  pose: (p, c) => {
    idlePose(p, c);
    const pull = 0.5 + 0.5 * Math.sin((c.t / (SEAM.WORK_MS / 1000)) * Math.PI * 4);
    const put = (/** @type {number} */ joint, x = 0, y = 0, z = 0) => { p[joint * 3] = x; p[joint * 3 + 1] = y; p[joint * 3 + 2] = z; };
    put(J.SPINE, 0.42 - pull * 0.1);
    put(J.CHEST, 0.42 - pull * 0.16);
    put(J.HEAD, -0.2);
    put(J.ARM_L, -0.95 + pull * 0.2, 0, 0.1);
    put(J.ARM_R, -0.95 + pull * 0.2, 0, -0.1);
    put(J.FORE_L, -0.3 - pull * 0.35);
    put(J.FORE_R, -0.3 - pull * 0.35);
    put(J.THIGH_L, -0.8, 0, 0.12);
    put(J.SHIN_L, 1.1);
    put(J.FOOT_L, -0.3);
    put(J.THIGH_R, -0.5, 0, -0.12);
    put(J.SHIN_R, 0.95);
    put(J.FOOT_R, -0.45);
    p[B.PLANT] = 1;
  },
};

function start() {
  const p = state.player?.position;
  if (!closest || !p) return;
  work = { id: closest.id, x: p.x, z: p.z, wait: SEAM.WORK_MS / 1000 };
  if (state.player) state.player.rotation.y = Math.atan2(closest.at.x - p.x, closest.at.z - p.z);
  state.avatar?.playEmote('prise');
}
function rest() {
  if (!work) return;
  work = null;
  if (state.avatar?.emote?.id === 'prise') state.avatar.stopEmote();
}

/** One bit comes away: it goes to your hands. */
function comeAway(/** @type {string} */ id, /** @type {number} */ left) {
  const n = near.find((x) => x.id === id);
  if (!n || !state.scene) return;
  const [, , w, h, d] = SHAPE[Math.min(left, SHARDS - 1)];
  const bit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, h * 0.35, d * 0.5), stoneMat());
  bit.position.set(n.at.x, n.at.y + 2, n.at.z);
  state.scene.add(bit);
  flying.push({ mesh: bit, from: bit.position.clone(), t: 0 });
  burst({ position: bit.position, count: 9, color: [0x9fd8e8, 0x5b6670], speed: 7, size: 0.32, life: 0.5, gravity: 14, spread: 1.2 });
  playSfx('place', { position: n.at, volume: 0.7, pitch: 1.5 - left * 0.09 });
}

function updateWork(/** @type {number} */ delta) {
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i];
    f.t += delta / FLIGHT;
    const p = state.player?.position;
    if (f.t >= 1 || !p) {
      f.mesh.removeFromParent();
      f.mesh.geometry.dispose();
      /** @type {THREE.Material} */ (f.mesh.material).dispose();
      flying.splice(i, 1);
      continue;
    }
    f.mesh.position.lerpVectors(f.from, v.set(p.x, p.y + 5, p.z), f.t * f.t * (3 - 2 * f.t));
    f.mesh.position.y += Math.sin(f.t * Math.PI) * 2.5;
    f.mesh.rotation.set(f.t * 3, f.t * 4, 0);
    f.mesh.scale.setScalar(1 - f.t * 0.75);
  }
  if (!work) return;
  const p = state.player?.position;
  if (!p || state.buildMode || state.localPlayerMoving || Math.hypot(p.x - work.x, p.z - work.z) > STRAY || leftIn(work.id) <= 0) return rest();
  if ((work.wait -= delta) > 0) return;
  work.wait = SEAM.WORK_MS / 1000;
  if (!sendNet({ type: 'seam', id: work.id })) rest();
}

// ── Racks ─────────────────────────────────────────────────────

/** What the racks at home hold. @type {{ n: number, rate: number, room: number, at: number }} */
let racks = { n: 0, rate: 0, room: 0, at: 0 };
const ENOUGH = 5;
/** @type {THREE.Vector3 | null} */
let rack = null;
const made = () => Math.floor(Math.max(racks.n, Math.min(racks.room, racks.n + (racks.rate * (performance.now() - racks.at)) / 60_000)));

function nearestRack() {
  rack = null;
  const h = home.lit ? sites.get(home.lot) : undefined;
  const p = state.player?.position;
  if (!h || !p || !racks.room || made() < ENOUGH || Math.hypot(h.at.x - p.x, h.at.z - p.z) > 400) return;
  let best = 11;
  for (const part of h.power?.parts.values() ?? []) {
    if (part.key !== 'server' || !h.pieces[part.slot] || PIECES[h.pieces[part.slot].t].key !== 'server') continue;
    const at = h.toWorld(part.x, part.y - 5, part.z);
    const d = at.distanceTo(p);
    if (d < best) {
      best = d;
      rack = at;
    }
  }
}

export function initTokens() {
  onNet('welcome', ({ tokens }) => {
    if (!tokens) return;
    state.tokens = tokens.n;
    tally();
    worked.clear();
    for (const [id, [left, wait]] of Object.entries(tokens.seams)) if (seamAt(id)) worked.set(id, { left, whole: performance.now() + wait });
    emit('tokens', { n: tokens.n, d: 0 });
  });
  onNet('tokens', ({ n, d }) => {
    state.tokens = n;
    emit('tokens', { n, d });
    tally();
    light();
  });
  onNet('seam', ({ id, left, back }) => {
    const had = leftIn(id);
    worked.set(id, { left, whole: performance.now() + back });
    since = LOOK_EVERY;
    if (left < had) comeAway(id, left);
  });
  onNet('racks', ({ lot, n, rate, room }) => { if (lot === home.lot) racks = { n, rate, room, at: performance.now() }; });
  on('net:close', () => { rest(); racks = { n: 0, rate: 0, room: 0, at: 0 }; });
  on('build:mode', ({ on: building }) => { if (building) dim(); });
  addInteractable({
    get position() { return closest?.at ?? nowhere; }, radius: SEAM.REACH, label: 'Work it loose',
    enabled: () => !!closest && !work && !state.buildMode && !carrying(),
    onInteract: start,
  });
  addInteractable({
    // Full racks come before their cables: one press and it's out of the way.
    get position() { return rack && state.player ? state.player.position : nowhere; }, radius: 1, label: () => `Take ${made()} tokens`,
    enabled: () => !!rack && !state.buildMode && !carrying() && !holdingCable(),
    onInteract: () => {
      sendNet({ type: 'rack_take', lot: home.lot });
      playSfx('click', { volume: 0.6, pitch: 0.8 });
      racks = { ...racks, n: 0, at: performance.now() };
      rack = null;
    },
  });
}

export function updateTokens(/** @type {number} */ delta) {
  if (!state.player) return;
  if (litFor > 0 && (litFor -= delta) <= 0) dim();
  since += delta;
  if (since >= LOOK_EVERY) {
    since = 0;
    lookRound();
    nearestRack();
  }
  updateWork(delta);
}
