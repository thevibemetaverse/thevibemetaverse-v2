// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { PLOTS } from './constants.js';
import { burst } from './fx.js';
import { isConnected, sendNet } from './net.js';
import { playSfx } from './audio.js';
import { isTyping, openPanelId, toast } from './ui.js';
import {
  CELL_COUNT, MAT, PLOT_HALF, SHAPE, SHAPE_TURNS, cellIndex, countBlocks, distanceToPlot, inGrid, isThing, matOf,
  packBlock, rotOf, shapeOf,
} from '../shared/plots-codec.js';
import { blockAt, cellCentre, plotFrames, plotGrids, plotToWorld, setBlock } from './plots-data.js';
import { FACE_NORMALS, MATERIALS, buildGhostGeometry } from './plots-geometry.js';
import { blockUniforms, createBlockMaterial, insideCutaway } from './plots-material.js';
import { lift, pick, pickBlock } from './plots-physics.js';

/**
 * Build mode: aiming, placing, undoing, hovering, and keeping the shared grid in
 * step with the server. Edits show instantly; the server echoes the final word.
 */

/** Order of the palette and of the digit keys (Shift + digit reaches the second ten). */
export const PALETTE = Object.freeze([
  MAT.WHITE, MAT.SAND, MAT.BUTTER, MAT.CORAL, MAT.ROSE, MAT.SAGE, MAT.SKY, MAT.PLUM, MAT.INK, MAT.OAK, MAT.WALNUT,
  MAT.STONE, MAT.BRICK, MAT.RED_TILE, MAT.SLATE, MAT.LEAF, MAT.BLOSSOM, MAT.GLASS, MAT.WATER, MAT.GLOW, MAT.LANTERN,
  MAT.FLOWERS,
]);

export const build = {
  active: false,
  plot: -1,
  mat: /** @type {number} */ (MAT.OAK),
  shape: /** @type {number} */ (SHAPE.BLOCK),
  rot: 0,
  erase: false,
};

const FLUSH_MS = 90;
const CELLS_PER_MESSAGE = 32;
const UNDO_LIMIT = 200;
const TAP_MS = 450;
const TAP_SLOP = { mouse: 6, pen: 8, touch: 12 };

/** Called whenever `build` changes, so the hotbar can redraw. @type {() => void} */
let onChange = () => {};
/** Plays the placement pop on a cell. @type {(p: number, i: number) => void} */
let pop = () => {};

/** @param {Partial<typeof build>} next */
export function choose(next) {
  Object.assign(build, next);
  build.rot %= isThing(build.mat) ? 1 : SHAPE_TURNS[build.shape];
  playSfx('click');
  onChange();
}

export function rotate() {
  choose({ rot: build.rot + 1 });
}

export function cycleShape() {
  choose({ shape: (build.shape + 1) % SHAPE_TURNS.length, rot: 0, erase: false, ...(isThing(build.mat) && { mat: MAT.OAK }) });
}

// ── Edits ─────────────────────────────────────────────────────

/** @type {Array<{ p: number, i: number, before: number }>} */
const undoStack = [];
/** @type {number[]} */
let outbox = [];
let outboxPlot = -1;
let lastFlush = 0;
/** My edits still on the wire, per cell. Echoes older than my latest click must not flash the old block back. */
const inFlight = new Map();

const key = (/** @type {number} */ p, /** @type {number} */ i) => p * CELL_COUNT + i;
const spot = new THREE.Vector3();

function celebrate(/** @type {number} */ p, /** @type {number} */ i, /** @type {number} */ before, /** @type {number} */ after, volume = 1) {
  cellCentre(p, i, spot);
  const placed = after !== 0;
  const { color } = MATERIALS[matOf(placed ? after : before)];
  playSfx(placed ? 'place' : 'remove', { position: spot, volume, pitch: 1 + (spot.y / 40) * 0.5 });
  if (placed) {
    pop(p, i);
    burst({ position: spot, count: 7, color: [color, '#fff6ee'], speed: 6, size: 0.32, spread: 1.6, life: 0.4 });
  } else {
    burst({ position: spot, count: 16, color, speed: 11, size: 0.6, spread: 1.1, life: 0.55, gravity: 26 });
  }
}

/** @param {number} p @param {number} i @param {number} value @returns {boolean} */
function edit(p, i, value) {
  const before = plotGrids[p][i];
  if (before === value) return false;
  if (!isConnected()) {
    toast('Reconnecting. Your blocks are safe, hold on a second.');
    return false;
  }
  if (value && !before && countBlocks(plotGrids[p]) >= PLOTS.MAX_BLOCKS) {
    toast(`That’s all ${PLOTS.MAX_BLOCKS.toLocaleString()} blocks this plot can hold`, { kind: 'bad' });
    return false;
  }
  setBlock(p, i, value);
  celebrate(p, i, before, value);
  if (outboxPlot !== p) flush();
  outboxPlot = p;
  outbox.push(i, value);
  inFlight.set(key(p, i), (inFlight.get(key(p, i)) ?? 0) + 1);
  if (value) emit('quest', { id: 'build' });
  onChange();
  return true;
}

function flush() {
  lastFlush = performance.now();
  while (outbox.length) sendNet({ type: 'plot_edit', p: outboxPlot, e: outbox.splice(0, CELLS_PER_MESSAGE * 2) });
}

/** @param {number} i @param {number} value */
function userEdit(i, value) {
  const p = build.plot;
  const before = plotGrids[p][i];
  if (!edit(p, i, value)) return;
  undoStack.push({ p, i, before });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}

export function undo() {
  for (;;) {
    const last = undoStack.pop();
    if (!last) {
      toast('Nothing left to undo');
      return;
    }
    if (last.p === build.plot && edit(last.p, last.i, last.before)) return;
  }
}

/** @param {{ p: number, by: string, e: number[], why?: string }} msg */
export function receiveEdits({ p, by, e, why }) {
  const mine = by === state.localPlayerId;
  for (let k = 0; k < e.length; k += 2) {
    const i = e[k];
    const id = key(p, i);
    const pending = inFlight.get(id) ?? 0;
    if (mine && pending > 1) inFlight.set(id, pending - 1);
    else if (mine) inFlight.delete(id);
    if (pending > (mine ? 1 : 0)) continue;
    const before = plotGrids[p][i];
    if (setBlock(p, i, e[k + 1]) && !mine) celebrate(p, i, before, e[k + 1], 0.5);
  }
  if (why === 'full') toast('This plot is full', { kind: 'bad' });
  if (build.active) onChange();
}

/** The grid was replaced wholesale, so old undo steps would only make a mess. @param {number} p */
export function forgetEdits(p) {
  for (let k = undoStack.length - 1; k >= 0; k--) if (undoStack[k].p === p) undoStack.splice(k, 1);
  for (const id of inFlight.keys()) if (Math.floor(id / CELL_COUNT) === p) inFlight.delete(id);
}

// ── Aiming ────────────────────────────────────────────────────

const pointer = { x: 0, y: 0, over: false };
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const aim = { valid: false, x: 0, y: 0, z: 0, value: 0 };
const probe = new THREE.Vector3();

const seeThrough = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) =>
  insideCutaway(/** @type {THREE.Camera} */ (state.camera).position, cellCentre(build.plot, cellIndex(x, y, z), probe));

/** Panels go flat against whatever wall you point at. @param {number} dir */
function turnFor(dir) {
  if (build.shape !== SHAPE.PANEL || dir === 2 || dir === 3) return build.rot;
  return [1, 3, 0, 0, 0, 2][dir];
}

/** Work out which cell a click at (clientX, clientY) would change. @param {boolean} erase */
function takeAim(erase, clientX = pointer.x, clientY = pointer.y) {
  aim.valid = false;
  if (!state.camera) return;
  ndc.set((clientX / window.innerWidth) * 2 - 1, 1 - (clientY / window.innerHeight) * 2);
  raycaster.setFromCamera(ndc, state.camera);
  if (!pickBlock(build.plot, raycaster.ray, seeThrough)) return;
  let { x, y, z } = pick;
  if (!erase) {
    const n = FACE_NORMALS[pick.dir];
    x += n[0];
    y += n[1];
    z += n[2];
  } else if (pick.ground) return;
  if (!inGrid(x, y, z) || (!erase && blockAt(build.plot, x, y, z))) return;
  Object.assign(aim, { valid: true, x, y, z, value: erase ? 0 : packBlock(build.mat, build.shape, turnFor(pick.dir)) });
}

function act(/** @type {boolean} */ erase, /** @type {number} */ clientX, /** @type {number} */ clientY) {
  takeAim(erase, clientX, clientY);
  if (aim.valid) userEdit(cellIndex(aim.x, aim.y, aim.z), aim.value);
}

/** Take the block under the pointer into your hand. */
function pickUp(/** @type {number} */ clientX, /** @type {number} */ clientY) {
  takeAim(true, clientX, clientY);
  if (!aim.valid) return;
  const v = blockAt(build.plot, aim.x, aim.y, aim.z);
  choose({ mat: matOf(v), shape: shapeOf(v), rot: rotOf(v), erase: false });
}

// ── Input ─────────────────────────────────────────────────────

/** @type {Map<number, { x: number, y: number, at: number, button: number, type: string }>} */
const presses = new Map();
/** -1 sinking, 1 rising, 0 holding still. */
let lifting = 0;

/** @param {number} direction */
export function holdLift(direction) {
  lifting = direction;
}

const onWorld = (/** @type {Event} */ e) => e.target === state.renderer?.domElement;

/** @type {Record<string, () => void>} */
const KEYS = {
  KeyR: rotate,
  KeyT: cycleShape,
  KeyX: () => choose({ erase: !build.erase }),
  KeyV: () => pickUp(pointer.x, pointer.y),
  KeyB: () => exitBuild(),
  Escape: () => exitBuild(),
};

/** Runs in the capture phase so digits and E mean "build" here, not "emote" and "interact". @param {KeyboardEvent} e */
function onKeyDown(e) {
  if (!build.active || isTyping(e.target)) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault();
    e.stopImmediatePropagation();
    undo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || (e.code === 'Escape' && openPanelId())) return;
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit) {
    const slot = (Number(digit[1]) + 9) % 10;
    if (!e.repeat) choose({ mat: PALETTE[slot + (e.shiftKey ? 10 : 0)], erase: false });
  } else if (e.code === 'KeyE' || e.code === 'KeyQ') {
    holdLift(e.code === 'KeyE' ? 1 : -1);
  } else if (KEYS[e.code]) {
    if (!e.repeat) KEYS[e.code]();
  } else return;
  e.stopImmediatePropagation();
}

function bindInput() {
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyE' || e.code === 'KeyQ') holdLift(0);
  }, true);
  window.addEventListener('blur', () => holdLift(0));
  window.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.over = e.pointerType !== 'touch' && onWorld(e);
  });
  window.addEventListener('pointerdown', (e) => {
    if (!build.active || !onWorld(e)) return;
    // A second finger means pinch, never a tap.
    if (presses.size) presses.forEach((press) => (press.at = -Infinity));
    presses.set(e.pointerId, {
      x: e.clientX, y: e.clientY, at: presses.size ? -Infinity : e.timeStamp, button: e.button, type: e.pointerType,
    });
  });
  window.addEventListener('pointercancel', (e) => presses.delete(e.pointerId));
  window.addEventListener('pointerup', (e) => {
    const press = presses.get(e.pointerId);
    presses.delete(e.pointerId);
    if (!press || !build.active || e.timeStamp - press.at > TAP_MS) return;
    const slop = TAP_SLOP[/** @type {'mouse'} */ (press.type)] ?? TAP_SLOP.mouse;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > slop) return;
    if (press.button === 1) pickUp(e.clientX, e.clientY);
    else act(build.erase || press.button === 2, e.clientX, e.clientY);
  });
}

// ── Ghost, grid, hover disc ───────────────────────────────────

const PLACE_COLOR = new THREE.Color('#fff6ee');
const ERASE_COLOR = new THREE.Color('#ff5d73');

/** @type {THREE.Mesh} */
let ghost;
/** @type {THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>} */
let outline;
/** @type {THREE.LineSegments} */
let floorGrid;
/** @type {THREE.Mesh} */
let hoverDisc;
let ghostValue = -1;

function createVisuals() {
  ghost = new THREE.Mesh(new THREE.BufferGeometry(), createBlockMaterial({ ghost: true }));
  outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(PLOTS.CELL * 1.02, PLOTS.CELL * 1.02, PLOTS.CELL * 1.02)),
    new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9, fog: false })
  );
  /** @type {THREE.Vector3[]} */
  const lines = [];
  for (let i = 0; i <= PLOTS.SIZE; i++) {
    const t = i * PLOTS.CELL - PLOT_HALF;
    lines.push(new THREE.Vector3(t, 0, -PLOT_HALF), new THREE.Vector3(t, 0, PLOT_HALF));
    lines.push(new THREE.Vector3(-PLOT_HALF, 0, t), new THREE.Vector3(PLOT_HALF, 0, t));
  }
  floorGrid = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(lines),
    new THREE.LineBasicMaterial({ color: 0xfff6ee, transparent: true, opacity: 0.32, depthWrite: false })
  );
  hoverDisc = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 2.6, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1, 0.6), transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false })
  );
  for (const o of [ghost, outline, floorGrid, hoverDisc]) {
    o.visible = false;
    o.renderOrder = 3;
    state.scene?.add(o);
  }
  ghost.name = 'plots-ghost';
}

/** A press that has wandered is a camera drag, not a click in progress. */
function isDragging() {
  for (const p of presses.values()) if (Math.hypot(pointer.x - p.x, pointer.y - p.y) > TAP_SLOP.mouse) return true;
  return false;
}

/** Ease the ghost to the aimed cell so sweeping across a wall feels like sliding, not flickering. */
function updateGhost(/** @type {number} */ delta) {
  const show = pointer.over && !isDragging();
  if (show) takeAim(build.erase);
  const visible = show && aim.valid;
  const wasVisible = outline.visible;
  outline.visible = visible;
  ghost.visible = visible && !build.erase;
  if (!visible) return;
  cellCentre(build.plot, cellIndex(aim.x, aim.y, aim.z), spot);
  outline.position.lerp(spot, wasVisible ? 1 - Math.exp(-28 * delta) : 1);
  outline.scale.setScalar(build.erase ? 1.04 : 1);
  outline.material.color.copy(build.erase ? ERASE_COLOR : PLACE_COLOR);
  if (!ghost.visible) return;
  ghost.position.copy(outline.position);
  ghost.rotation.y = plotFrames[build.plot].sign > 0 ? 0 : Math.PI;
  if (aim.value !== ghostValue) {
    ghostValue = aim.value;
    ghost.geometry.dispose();
    ghost.geometry = buildGhostGeometry(aim.value) ?? new THREE.BufferGeometry();
  }
}

/** E and Q raise and lower an invisible platform, so roofs are as easy to reach as doorsteps. */
function updateLift(/** @type {number} */ delta) {
  const { position } = /** @type {THREE.Group} */ (state.player);
  if (lifting) {
    if (lift.y === -Infinity && lifting > 0) lift.y = position.y;
    lift.y = Math.min(PLOTS.LIFT_MAX, lift.y + lifting * PLOTS.LIFT_SPEED * delta);
    if (lift.y <= 0) lift.y = -Infinity;
    if (lifting > 0 && position.y < lift.y) {
      position.y = lift.y;
      state.playerVel.y = Math.max(0, state.playerVel.y);
    }
  }
  hoverDisc.visible = lift.y > -Infinity;
  if (hoverDisc.visible) hoverDisc.position.set(position.x, lift.y + 0.1, position.z);
}

// ── Mode ──────────────────────────────────────────────────────

/** @param {number} p */
export function enterBuild(p) {
  if (build.active && build.plot === p) return;
  Object.assign(build, { active: true, plot: p, erase: false });
  Object.assign(state, { buildMode: true });
  document.body.classList.add('is-building');
  blockUniforms.uGrid.value = 1;
  plotToWorld(p, floorGrid.position.set(0, 0.2, 0));
  floorGrid.visible = true;
  playSfx('click');
  onChange();
}

export function exitBuild() {
  if (!build.active) return;
  flush();
  Object.assign(build, { active: false, plot: -1 });
  Object.assign(state, { buildMode: false });
  document.body.classList.remove('is-building');
  blockUniforms.uGrid.value = 0;
  lift.y = -Infinity;
  lifting = 0;
  presses.clear();
  for (const o of [ghost, outline, floorGrid, hoverDisc]) o.visible = false;
  onChange();
}

/** @param {{ onChange: () => void, pop: (p: number, i: number) => void }} hooks */
export function initBuild(hooks) {
  onChange = hooks.onChange;
  pop = hooks.pop;
  createVisuals();
  bindInput();
  on('net:close', () => {
    outbox = [];
    inFlight.clear();
  });
}

/** @param {number} delta */
export function updateBuild(delta) {
  if (!build.active || !state.player) return;
  const { x, z } = state.player.position;
  if (distanceToPlot(build.plot, x, z) > PLOTS.BUILD_REACH) {
    exitBuild();
    return;
  }
  updateLift(delta);
  updateGhost(delta);
  if (outbox.length && performance.now() - lastFlush > FLUSH_MS) flush();
}
