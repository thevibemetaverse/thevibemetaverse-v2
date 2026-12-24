// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { PLOTS } from './constants.js';
import { burst } from './fx.js';
import { addInteractable } from './interact.js';
import { onNet, sendNet } from './net.js';
import { teleportPlayer } from './player.js';
import { playSfx } from './audio.js';
import { addDockButton, onKey, toast } from './ui.js';
import { CELL_COUNT, PLOT_COUNT, decodeGrid, distanceToPlot } from '../shared/plots-codec.js';
import {
  buildablePlotNear, canBuildOn, dirtyPlots, heartedToday, myPlot, plotAt, plotFrames, plotGrids, plotInfo, blockAt,
} from './plots-data.js';
import { buildPlotGeometry } from './plots-geometry.js';
import { MAX_POPS, blockUniforms, createBlockMaterial } from './plots-material.js';
import { initPlotPhysics } from './plots-physics.js';
import { doorstep, initStreet, mailboxPosition, refreshSign, updateStreet } from './plots-street.js';
import { build, enterBuild, exitBuild, forgetEdits, initBuild, receiveEdits, updateBuild } from './plots-build.js';
import { HOUSE_ICON, refreshHomePanel, syncBar, toggleHomePanel } from './plots-ui.js';

/**
 * The neighborhood: twenty plots anyone can claim, build on and visit.
 * This file owns the plot meshes, the network messages and the ways in
 * (claim, visit, go home). See plots-*.js for the parts.
 */

const POP_SECONDS = 0.28;
/** Long enough for the tallest build to finish assembling itself. */
const RAISE_SECONDS = 2.4;
/** Meshing is spread out so twenty homes arriving at once don't drop a frame. */
const REBUILDS_PER_FRAME = 1;
const VISIT_TOAST_GAP_MS = 10 * 60_000;
const ARRIVAL_YAW = 0.85;

// ── Meshes ────────────────────────────────────────────────────

/** @type {Array<{ solid: THREE.Mesh | null, clear: THREE.Mesh | null }>} */
const meshes = plotInfo.map(() => ({ solid: null, clear: null }));
const solidMaterial = createBlockMaterial({ cutaway: true });
const clearMaterial = createBlockMaterial({ cutaway: true, clear: true });

/** @param {THREE.Mesh | null} mesh @param {THREE.BufferGeometry | null} geometry @param {number} p @param {boolean} clear */
function swapGeometry(mesh, geometry, p, clear) {
  if (!mesh) {
    if (!geometry) return null;
    mesh = new THREE.Mesh(geometry, clear ? clearMaterial : solidMaterial);
    const f = plotFrames[p];
    mesh.position.set(f.x, 0, f.z);
    mesh.rotation.y = f.sign > 0 ? 0 : Math.PI;
    mesh.castShadow = !clear;
    mesh.receiveShadow = state.quality !== 'low';
    mesh.name = `plot-${p}${clear ? '-clear' : ''}`;
    state.scene?.add(mesh);
    return mesh;
  }
  mesh.geometry.dispose();
  mesh.visible = Boolean(geometry);
  if (geometry) mesh.geometry = geometry;
  return mesh;
}

/** @param {number} p */
function rebuild(p) {
  dirtyPlots.delete(p);
  const { solid, clear } = buildPlotGeometry(plotGrids[p], p);
  meshes[p].solid = swapGeometry(meshes[p].solid, solid, p, false);
  meshes[p].clear = swapGeometry(meshes[p].clear, clear, p, true);
}

function rebuildDirty() {
  if (!dirtyPlots.size) return;
  if (dirtyPlots.has(build.plot)) rebuild(build.plot); // your own clicks never wait in line
  let budget = REBUILDS_PER_FRAME;
  for (const p of dirtyPlots) {
    if (budget-- <= 0) return;
    rebuild(p);
  }
}

// ── Animation ─────────────────────────────────────────────────

let nextPop = 0;
/** @param {number} p @param {number} i */
function pop(p, i) {
  blockUniforms.uPops.value[nextPop].set(p * CELL_COUNT + i, 0);
  nextPop = (nextPop + 1) % MAX_POPS;
}

/** Make a whole home put itself together, ground floor first. @param {number} p */
function raise(p) {
  blockUniforms.uRaise.value.set(p, 0);
  rebuild(p);
}

function animateBlocks(/** @type {number} */ delta) {
  blockUniforms.uTime.value = env.shaderTime;
  blockUniforms.uNight.value = env.night;
  for (const slot of blockUniforms.uPops.value) {
    if (slot.x < 0) continue;
    slot.y += delta / POP_SECONDS;
    if (slot.y >= 1) slot.set(-1, 1);
  }
  const growing = blockUniforms.uRaise.value;
  if (growing.x < 0) return;
  growing.y += delta;
  if (growing.y > RAISE_SECONDS) growing.set(-1, 0);
}

const chest = new THREE.Vector3();
const sight = new THREE.Vector3();
let cutGoal = 0;
let frame = 0;

/** Is there a block between the camera and the player? Sampled every couple of units; exactness doesn't matter. */
function viewBlocked() {
  if (!state.camera) return false;
  sight.copy(state.camera.position).sub(chest);
  const steps = Math.ceil(sight.length() / 1.6);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const x = chest.x + sight.x * t;
    const y = chest.y + sight.y * t;
    const z = chest.z + sight.z * t;
    const p = plotAt(x, z);
    if (p < 0) continue;
    const f = plotFrames[p];
    const half = PLOTS.SIZE / 2;
    const cx = Math.floor(((x - f.x) * f.sign) / PLOTS.CELL + half);
    const cz = Math.floor(((z - f.z) * f.sign) / PLOTS.CELL + half);
    if (blockAt(p, cx, Math.floor(y / PLOTS.CELL), cz)) return true;
  }
  return false;
}

function updateCutaway(/** @type {number} */ delta) {
  if (!state.player) return;
  chest.copy(state.player.position);
  chest.y += 5;
  const following = !state.cameraOverride; // photos show homes whole
  blockUniforms.uLens.value = following ? 1 : 0;
  if (frame++ % 4 === 0) cutGoal = following && viewBlocked() ? 1 : 0;
  const cut = blockUniforms.uCut.value;
  cut.set(chest.x, chest.y, chest.z, cut.w + (cutGoal - cut.w) * (1 - Math.exp(-9 * delta)));
}

// ── Going home ────────────────────────────────────────────────

/** @type {THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>} */
let beacon;
let beaconPlot = -1;

function createBeacon() {
  const geo = new THREE.CylinderGeometry(7, 7, 90, 32, 1, true).translate(0, 45, 0);
  const y = geo.getAttribute('position');
  const fade = new Float32Array(y.count * 3);
  for (let i = 0; i < y.count; i++) fade.set(y.getY(i) > 45 ? [0, 0, 0] : [0.9, 0.5, 0.25], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(fade, 3));
  beacon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false,
  }));
  beacon.visible = false;
  beacon.name = 'plots-beacon';
  state.scene?.add(beacon);
}

function updateBeacon() {
  if (beaconPlot < 0) return;
  beacon.material.opacity = 0.32 + 0.14 * Math.sin(env.shaderTime * 3);
  if (plotInfo[beaconPlot].owner) {
    beaconPlot = -1;
    beacon.visible = false;
  }
}

/** Stand the player on the pavement outside plot `p`, looking at it. @param {number} p */
function arriveAt(p) {
  if (!state.player) return;
  const { sign } = plotFrames[p];
  const at = doorstep(p);
  teleportPlayer(at.x, 0.2, at.z);
  state.player.rotation.y = sign > 0 ? Math.PI : 0;
  state.orbitAngle = sign > 0 ? ARRIVAL_YAW : Math.PI - ARRIVAL_YAW;
  burst({ position: { x: at.x, y: 5, z: at.z }, count: 40, color: ['#ffd977', '#ff9d6c', '#fff6ee'], speed: 14, size: 0.6, spread: 3 });
  playSfx('join');
}

/** Teleport to your home, or to a plot that could become one. */
export function goHome() {
  const mine = myPlot();
  if (mine >= 0) arriveAt(mine);
  else if (!sendNet({ type: 'plot_find' })) toast('Still connecting. Try again in a moment.');
}

/** @param {{ p: number }} msg */
function showFreePlot({ p }) {
  if (p < 0) {
    toast('Every plot is taken right now. Someone may move on soon, so check back tomorrow.');
    return;
  }
  beaconPlot = p;
  beacon.position.set(plotFrames[p].x, 0, plotFrames[p].z);
  beacon.visible = true;
  arriveAt(p);
  toast(plotInfo[p].show ? 'This show home could be yours. Step in and claim it.' : 'This plot is free. Step onto it and claim it.', { kind: 'good', ms: 5000 });
}

// ── Network ───────────────────────────────────────────────────

/** @param {import('./plots-data.js').PlotInfo} info */
function applyInfo(info) {
  const old = plotInfo[info.p];
  plotInfo[info.p] = info;
  refreshSign(info.p);
  refreshHomePanel();
  return old;
}

/** @param {{ plot: import('./plots-data.js').PlotInfo }} msg */
function onPlot({ plot }) {
  const { p } = plot;
  const pid = state.wallet.pid;
  const old = applyInfo(plot);
  if (plot.owner === pid && old.owner !== pid) moveIn(p);
  const couldBuild = old.by.some((f) => f.pid === pid);
  if (plot.owner && !couldBuild && plot.by.some((f) => f.pid === pid)) {
    toast(`${plot.name || 'Someone'} says you can build at their place`, { kind: 'good', ms: 5000 });
  }
  if (build.active && build.plot === p) {
    if (canBuildOn(p)) syncBar();
    else exitBuild();
  }
}

/** @param {number} p */
function moveIn(p) {
  const { x, z } = plotFrames[p];
  playSfx('claim');
  for (const y of [8, 20]) {
    burst({ position: { x, y, z }, count: 90, color: ['#ffd977', '#ff9d6c', '#8fe3ff', '#b79bff', '#8ef0b0'], speed: 26, size: 0.8, spread: 8, life: 1.7, gravity: 14 });
  }
  toast(state.isTouchDevice ? 'Home sweet home. Tap Build here to make it yours.' : 'Home sweet home. Press B to make it yours.', { kind: 'good', ms: 6000 });
}

/** @param {{ list: Array<[number, string]>, fx?: boolean }} msg */
function onBlocks({ list, fx }) {
  if (!fx) for (const grid of plotGrids) grid.fill(0);
  for (const [p, text] of list) {
    if (!plotGrids[p]) continue;
    plotGrids[p].set(decodeGrid(text));
    forgetEdits(p);
    if (fx) raise(p);
  }
  if (!fx) for (let p = 0; p < PLOT_COUNT; p++) dirtyPlots.add(p);
  if (build.active) syncBar();
}

const REFUSALS = {
  taken: 'Someone beat you to that one',
  have_one: 'You already have a home',
  guest: 'Your browser is blocking storage, so we couldn’t keep a home for you',
  crowded: `${PLOTS.MAX_BUILDERS} friends is the most that can build here`,
  hearted: 'You already loved this place today',
};

/** @param {{ n: number, name?: string, away?: boolean }} msg */
function onLoved({ n, name, away }) {
  playSfx('heart');
  if (away) toast(`${n} ${n === 1 ? 'person' : 'people'} loved your place while you were away`, { kind: 'good', ms: 6000 });
  else toast(`${name || 'Someone'} loved your place`, { kind: 'good' });
}

/** @param {{ p: number }} msg */
function onHearted({ p }) {
  heartedToday.add(p);
  const at = mailboxPosition(p);
  at.y = 5;
  burst({ position: at, count: 34, color: ['#ff6d8d', '#ff9db0', '#ffd977'], speed: 13, size: 0.8, spread: 1.5, life: 1.3, gravity: -5 });
  playSfx('heart', { position: at });
  emit('quest', { id: 'heart' });
}

function bindNet() {
  onNet('welcome', (msg) => {
    if (!Array.isArray(msg.plots)) return;
    for (const info of msg.plots) applyInfo(info);
    heartedToday.clear();
    for (const p of msg.plotsHearted ?? []) heartedToday.add(p);
  });
  onNet('plot', onPlot);
  onNet('plot_blocks', onBlocks);
  onNet('plot_edit', receiveEdits);
  onNet('plot_found', showFreePlot);
  onNet('plot_hearted', onHearted);
  onNet('plot_loved', onLoved);
  onNet('plot_no', ({ why }) => {
    if (why === 'hearted') return;
    toast(REFUSALS[/** @type {keyof typeof REFUSALS} */ (why)] ?? 'That didn’t work. Try again.', { kind: 'bad' });
  });
}

// ── Visiting ──────────────────────────────────────────────────

const MOVE_CONFIRM_MS = 5000;
let moveAsked = { p: -1, at: 0 };

/** Moving house takes two presses; nobody should relocate by accident. @param {number} p */
function claim(p) {
  if (myPlot() < 0) {
    sendNet({ type: 'plot_claim', p });
    return;
  }
  const now = performance.now();
  if (moveAsked.p === p && now - moveAsked.at < MOVE_CONFIRM_MS) {
    sendNet({ type: 'plot_move', p });
    moveAsked.p = -1;
    return;
  }
  moveAsked = { p, at: now };
  toast('Move your whole home to this plot? Press again to do it.', { ms: MOVE_CONFIRM_MS });
}

/** @param {number} p */
function addPlotInteractions(p) {
  const { x, z } = plotFrames[p];
  const free = () => !plotInfo[p].owner;
  addInteractable({
    position: { x, y: 0, z },
    radius: 17.5,
    label: () => {
      if (!free()) return 'Build here';
      if (myPlot() >= 0) return 'Move your home here';
      return plotInfo[p].show ? 'Claim this home' : 'Claim this plot';
    },
    enabled: () => !build.active && (free() ? myPlot() < 0 || !plotInfo[p].show : canBuildOn(p)),
    onInteract: () => (free() ? claim(p) : enterBuild(p)),
  });
  addInteractable({
    position: mailboxPosition(p),
    radius: PLOTS.MAILBOX_RADIUS,
    label: () => (p === myPlot() ? 'Open home settings' : 'Leave a heart'),
    enabled: () => !build.active && !free() && !heartedToday.has(p),
    onInteract: () => (p === myPlot() ? toggleHomePanel() : sendNet({ type: 'plot_heart', p })),
  });
}

function toggleBuild() {
  const p = buildablePlotNear(PLOTS.BUILD_REACH / 2);
  if (p >= 0) enterBuild(p);
  else if (myPlot() >= 0) toast('Go home first, then press B to build');
  else toast('Claim a plot in the Neighborhood and you can build on it');
}

/** Player id → when we last announced them. @type {Map<string, number>} */
const visitors = new Map();
let sinceVisitCheck = 0;

/** Let owners know someone came by, wherever in the world they are. */
function greetVisitors(/** @type {number} */ delta) {
  sinceVisitCheck += delta;
  if (sinceVisitCheck < 1) return;
  sinceVisitCheck = 0;
  const mine = myPlot();
  if (mine < 0) return;
  const now = performance.now();
  for (const r of state.remotePlayers.values()) {
    if (distanceToPlot(mine, r.targetPosition.x, r.targetPosition.z) > 0) continue;
    const last = visitors.get(r.pid);
    visitors.set(r.pid, now);
    if (last === undefined || now - last > VISIT_TOAST_GAP_MS) toast(`${r.name || 'Someone'} is visiting your place`);
  }
}

export function initPlots() {
  initStreet();
  initPlotPhysics();
  initBuild({ onChange: syncBar, pop });
  createBeacon();
  for (let p = 0; p < PLOT_COUNT; p++) addPlotInteractions(p);
  addDockButton({ id: 'home', icon: HOUSE_ICON, label: 'Go home', onClick: goHome });
  onKey('KeyB', toggleBuild);
  bindNet();
}

/** @param {number} delta */
export function updatePlots(delta) {
  rebuildDirty();
  animateBlocks(delta);
  updateCutaway(delta);
  updateStreet();
  updateBuild(delta);
  updateBeacon();
  greetVisitors(delta);
}
