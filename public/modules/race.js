// @ts-check
/**
 * Sky Race: walk up to the gate, press E, fly the course. The server times every run
 * (server/features/race.js); this side draws it and decides when a ring was flown through.
 */
import { state } from './state.js';
import { emit, on } from './bus.js';
import { MOVE_FLAGS, isConnected, onNet, sendNet } from './net.js';
import { addInteractable } from './interact.js';
import { onKey, toast } from './ui.js';
import { teleportPlayer } from './player.js';
import { playSfx } from './audio.js';
import { burst } from './fx.js';
import { groundHeightAt } from './physics.js';
import { COUNTDOWN_MS, GATE, RINGS, RING_RADIUS, START_REACH } from '../shared/race-course.js';
import { RACE_CLOCK_MS, RACE_LOST_DIST, RACE_PREVIEW_DIST, RACE_RING_GRACE } from './constants.js';
import {
  RING_LOOK, START_YAW, createGate, createPointer, createRings, drawLeaderboard, formatTime, lightRing, popRing, updateRaceProps,
} from './race-props.js';
import { hideGhost, loadGhost, updateGhost } from './race-ghost.js';
import { initRaceHud, setClock, setProgress, showCount, showHud, showResult, showSplit } from './race-hud.js';

/** @typedef {{ pid: string, name: string, ms: number }} Entry */

/** Pentatonic climb, so a clean run plays itself a tune. */
const SCALE = [0, 2, 4, 7, 9];
/** Where runners line up: a step behind the line. */
const LINE = { x: GATE.x - Math.sin(START_YAW) * 6, y: 0, z: GATE.z - Math.cos(START_YAW) * 6 };
const CHEST = 5;

/** @type {{ daily: Entry[], allTime: Entry[], best: number, splits: number[] }} */
const records = { daily: [], allTime: [], best: 0, splits: [] };
/** @type {'idle' | 'countdown' | 'running' | 'finishing'} */
let phase = 'idle';
let next = 0;
let startedAt = 0;
let shownCount = '';
let clockShownAt = 0;
let previewing = false;
/** Who the ghost is, announced at the start. */
let ghostName = '';
const before = { x: 0, y: 0, z: 0 };

// ── Run ──

function beginCountdown() {
  if (phase === 'countdown') return;
  if (!isConnected()) {
    toast('Still connecting. Try again in a second.', { kind: 'bad' });
    return;
  }
  if (phase === 'running') quitQuietly();
  phase = 'countdown';
  startedAt = performance.now() + COUNTDOWN_MS;
  next = 0;
  shownCount = '';
  ghostName = '';
  loadGhost(null);
  sendNet({ type: 'race_ghost' });
  teleportPlayer(LINE.x, groundHeightAt(LINE.x, LINE.z, 20), LINE.z);
  state.orbitAngle = START_YAW + Math.PI;
  showHud(true);
  RINGS.forEach((_, i) => lightRing(i, i === 0 ? RING_LOOK.NEXT : i === 1 ? RING_LOOK.LATER : 0));
}

function holdOnLine() {
  const p = /** @type {import('three').Group} */ (state.player).position;
  p.x = LINE.x;
  p.z = LINE.z;
  state.playerVel.x = state.playerVel.z = 0;
  const left = startedAt - performance.now();
  if (left <= 0) {
    go();
    return;
  }
  const number = String(Math.ceil(left / 1000));
  if (number === shownCount) return;
  shownCount = number;
  showCount(number);
  playSfx('countdown');
}

function go() {
  if (!sendNet({ type: 'race_start' })) {
    end();
    toast('Lost the connection. Try again in a second.', { kind: 'bad' });
    return;
  }
  phase = 'running';
  startedAt = performance.now();
  clockShownAt = 0;
  showCount('Go');
  setTimeout(() => phase !== 'countdown' && showCount(''), 700);
  playSfx('countdown', { pitch: 2 });
  if (ghostName) toast(`Racing the ghost of ${ghostName}`);
  rememberPosition();
}

function rememberPosition() {
  const p = /** @type {import('three').Group} */ (state.player).position;
  before.x = p.x;
  before.y = p.y + CHEST;
  before.z = p.z;
}

/** Did the path since last frame pass within reach of the ring's centre? */
function flewThrough(/** @type {{ x: number, y: number, z: number }} */ ring) {
  const p = /** @type {import('three').Group} */ (state.player).position;
  const dx = p.x - before.x;
  const dy = p.y + CHEST - before.y;
  const dz = p.z - before.z;
  const rx = ring.x - before.x;
  const ry = ring.y - before.y;
  const rz = ring.z - before.z;
  const length2 = dx * dx + dy * dy + dz * dz;
  const t = length2 > 0 ? Math.min(1, Math.max(0, (rx * dx + ry * dy + rz * dz) / length2)) : 0;
  const reach = RING_RADIUS + RACE_RING_GRACE;
  return (rx - dx * t) ** 2 + (ry - dy * t) ** 2 + (rz - dz * t) ** 2 < reach * reach;
}

function run(/** @type {number} */ delta) {
  const now = performance.now();
  const elapsed = now - startedAt;
  updateGhost(elapsed, delta);
  if (phase !== 'running') return;
  if (now - clockShownAt > RACE_CLOCK_MS) {
    clockShownAt = now;
    setClock(elapsed);
  }
  const ring = RINGS[next];
  if (flewThrough(ring)) passRing(elapsed);
  else if (Math.hypot(before.x - ring.x, before.z - ring.z) > RACE_LOST_DIST) quit();
  rememberPosition();
}

function passRing(/** @type {number} */ elapsed) {
  const ring = RINGS[next];
  sendNet({ type: 'race_ring', i: next });
  popRing(next);
  burst({ position: ring, count: 64, color: [0xffd977, 0xff9d6c, 0xffffff], speed: 40, size: 1, life: 0.8, shell: true });
  playSfx('ring', { pitch: 2 ** ((SCALE[next % 5] + 12 * Math.floor(next / 5)) / 12) });
  const best = records.splits[next];
  if (best) showSplit(elapsed - best);
  next++;
  setProgress(next);
  if (next < RINGS.length) {
    lightRing(next, RING_LOOK.NEXT);
    if (next + 1 < RINGS.length) lightRing(next + 1, RING_LOOK.LATER);
    return;
  }
  phase = 'finishing';
  setClock(elapsed);
  celebrate();
}

function celebrate() {
  const palettes = [[0xffd977, 0xffffff], [0xff9d6c, 0xffd1e3], [0x8fe3ff, 0xb79bff]];
  palettes.forEach((color, i) => {
    setTimeout(() => {
      const side = (i - 1) * 16;
      const position = { x: GATE.x + Math.cos(START_YAW) * side, y: 30 + (i % 2) * 9, z: GATE.z - Math.sin(START_YAW) * side };
      burst({ position, count: 130, color, speed: 46, size: 1.3, life: 1.9, gravity: 9, shell: true });
      playSfx('firework', { position });
    }, 120 + i * 260);
  });
}

/** Back to nothing happening. */
function end() {
  phase = 'idle';
  previewing = false;
  showCount('');
  showHud(false);
  hideGhost();
  RINGS.forEach((_, i) => lightRing(i, 0));
}

function quitQuietly() {
  sendNet({ type: 'race_quit' });
  end();
}

function quit() {
  if (phase === 'idle') return;
  quitQuietly();
  toast('Race stopped. The gate is there when you want another go.');
}

// ── Idle: show the course to anyone standing near the gate ──

function preview() {
  const p = /** @type {import('three').Group} */ (state.player).position;
  const near = p.y < 30 && Math.hypot(p.x - GATE.x, p.z - GATE.z) < RACE_PREVIEW_DIST;
  if (near === previewing) return;
  previewing = near;
  RINGS.forEach((_, i) => lightRing(i, near && i < RINGS.length - 1 ? RING_LOOK.PREVIEW : 0));
}

// ── Network ──

const redraw = () => drawLeaderboard({ ...records, pid: state.wallet.pid });

function onResult(/** @type {any} */ r) {
  if (r.improved) Object.assign(records, { best: r.ms, splits: r.splits });
  redraw();
  end();
  showResult(r, { onAgain: beginCountdown });
  playSfx(r.medal >= 0 ? 'claim' : 'reward');
  emit('quest', { id: 'race_finish' });
}

function subscribe() {
  onNet('welcome', (msg) => {
    if (msg.race) Object.assign(records, msg.race);
    redraw();
  });
  onNet('race_board', ({ daily, allTime }) => {
    Object.assign(records, { daily, allTime });
    redraw();
  });
  onNet('race_ghost', ({ ghost, today }) => {
    if (phase !== 'countdown' || !ghost) return;
    loadGhost(ghost.path);
    const owner = ghost.pid === state.wallet.pid ? 'your own best run' : ghost.name;
    ghostName = `${owner}, ${formatTime(ghost.ms)}${today ? '' : ' all time'}`;
  });
  onNet('race_result', onResult);
  onNet('race_void', () => {
    if (phase === 'idle') return;
    end();
    toast('Lost track of you mid-air, so that run won’t count. Try again?', { kind: 'bad', ms: 4500 });
  });
  onNet('race_record', ({ id, name, ms, allTime }) => {
    if (id === state.localPlayerId) return; // they get the result card
    toast(`${name} set ${allTime ? 'an all-time' : 'today’s'} Sky Race record: ${formatTime(ms)}`, { kind: 'event', ms: 5000 });
  });
  on('net:close', () => {
    if (phase === 'idle') return;
    end();
    toast('Lost the connection, so that run is gone.', { kind: 'bad' });
  });
}

export function initRace() {
  createGate();
  createRings();
  createPointer();
  redraw();
  initRaceHud({ onQuit: quit });
  addInteractable({
    position: { x: GATE.x, y: 0, z: GATE.z },
    radius: START_REACH,
    label: () => (records.best ? 'Race again' : 'Start the Sky Race'),
    enabled: () => phase === 'idle' && !(state.moveFlags & MOVE_FLAGS.RIDING),
    onInteract: beginCountdown,
  });
  onKey('Escape', quit);
  subscribe();
}

/** @param {number} delta */
export function updateRace(delta) {
  if (!state.player) return;
  if (phase === 'idle') preview();
  else if (phase === 'countdown') holdOnLine();
  else run(delta);
  updateRaceProps(delta, phase === 'running' ? next : -1);
}
