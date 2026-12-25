// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { on } from '../bus.js';
import { addCarryable, carrying } from '../carry.js';
import { addInteractable } from '../interact.js';
import { isSitting, sitOn } from './cold-storage-seat.js';
import { material } from '../materials.js';
import { BIOME } from '../../shared/land.js';
import { Mesher } from './cold-storage-mesher.js';
import { createSolids } from './cold-storage-solid.js';
import { updateGlows } from './cold-storage-lights.js';
import { soundscape, updateSound } from './cold-storage-sound.js';
import { signal, updateLook } from './chip-mesa-look.js';
import { buildLand } from './chip-mesa-land.js';
import { air, initAir, updateAir } from './chip-mesa-air.js';
import { JUKEBOX, booth, buildDiner, counter, diner, porch, updateDiner } from './chip-mesa-diner.js';
import { buildFab, fab, fabDoor, updateFab } from './chip-mesa-fab.js';
import { buildTrack, startLine, updateTrack } from './chip-mesa-track.js';
import { CX, CZ, FAB, RADIUS, SPIRE, START, groundLines, mesaEdge } from './chip-mesa-plan.js';

/**
 * Chip Mesa: a desert whose rock was wiring once. A road, a diner that never closed, a hall with light under the door.
 * Bus: `mesa:song {song}` · `mesa:fab` · `mesa:ghost` · `mesa:lap {time, best}`
 */

/** Places for people and words. y is the floor; heading 0 faces +Z. */
export const anchors = {
  /** Behind the counter; a booth by the window; outside by the door. */
  counter, booth, porch,
  /** The hall's door, and the old line in the sand. */
  fabDoor, startLine,
  jukebox: { ...JUKEBOX, x: JUKEBOX.x - 5, heading: Math.PI / 2 },
};

/** @type {THREE.Group} */
let group;
const sound = soundscape({
  wind: { hz: 260, q: 0.5 },
  crickets: { hz: 4300, q: 26 },
  buzz: { hz: 420, wave: 'sawtooth', tones: [[60, 0.35], [120, 0.22], [180, 0.12]] },
  room: { hz: 300, q: 0.8 },
  hall: { hz: 520, tones: [[98, 0.3], [147.2, 0.22], [196.3, 0.14], [392, 0.05]] },
});

export async function init() {
  group = new THREE.Group();
  group.name = 'chip-mesa';
  const solids = createSolids({ x: CX, z: CZ, r: RADIUS + 24 });
  const ground = buildLand(solids, group);
  initAir(group);
  await buildDiner(solids, group, ground);
  buildFab(solids, group);
  buildTrack(solids, group, ground, sound);
  buildSpire(solids, group, ground);
  buildSeeds(group, ground);
  on('broadcast:done', ({ x, z }) => {
    if (Math.hypot(x - CX, z - CZ) < RADIUS) signal.value.set(x, z, 0, 1);
  });
  on('mesa:song', ({ song }) => { tune = song; beat = 0; next = 0; });
  state.scene?.add(group);
}

/** Plated pins up the back of the thin one, and what somebody carried to the top. */
function buildSpire(/** @type {any} */ solids, /** @type {THREE.Group} */ group, /** @type {(x: number, z: number) => number} */ ground) {
  const RISE = 1.75;
  const pins = new Mesher();
  const m = SPIRE;
  /** @type {number[][]} */
  const way = [];
  const steps = Math.ceil(m.h / RISE);
  // Clear of the widest bit of rock between one pin and the next.
  const clear = (/** @type {number} */ a, /** @type {number} */ y) => Math.max(...[-0.2, -0.1, 0, 0.1, 0.2].map((d) => mesaEdge(m, a + d, y)));
  for (let i = 0; i <= steps + 2; i++) {
    const a = -Math.PI * 0.5 + i * 0.235;
    const y = 1.6 + i * RISE;
    const top = y >= m.h;
    const r = top ? Math.max(4, mesaEdge(m, a, m.h - 1) - 1.5 - (i - steps) * 3) : clear(a, Math.min(m.h - 0.5, y)) + 2.6;
    const x = CX + m.u + Math.cos(a) * r;
    const z = CZ + m.v + Math.sin(a) * r;
    way.push([x, Math.min(y, m.h + 1), z]);
    if (!top) pins.at(x, y - 0.4, z, Math.PI / 2 - a).box(0, 0, -1.4, 3.4, 0.4, 6.6, 1).box(0, -0.7, 1.75, 3.4, 0.8, 0.36, 0.9);
  }
  const [bx, , bz] = way[0];
  way.unshift([bx - 3, ground(bx, bz), bz - 2]);
  solids.walk(way, 2.7, false);
  const steel = new THREE.Mesh(pins.geometry(), material('steel', { vertexColors: true, tint: 0xe29a62 }));
  steel.name = 'spire-pins';
  steel.castShadow = steel.receiveShadow = true;

  // A folding chair facing where the sun goes down, and a radio.
  const red = [0.7, 0.2, 0.12];
  const chair = new Mesher().at(CX + m.u, m.h + 1.2, CZ + m.v, 0.15);
  chair.box(0, 2, 0, 3.2, 0.2, 2.8, red).beam([0, 2.9, 1.6], [0, 5, 2.2], 0.14, /** @type {any} */ (red), 2.9);
  for (const s of [-1.5, 1.5]) chair.beam([s, 2, 1.3], [s, 5.2, 2.2], 0.2, 1.6).beam([s, 0, -1.3], [s, 2.1, 1.3], 0.18, 1.6).beam([s, 0, 1.4], [s, 2.1, -1.3], 0.18, 1.6);
  chair.box(3.2, 0, 0.4, 1.8, 1.3, 0.8, [0.2, 0.32, 0.3]).box(3.7, 0.35, -0.02, 0.6, 0.6, 0.06, 1.8).beam([2.5, 1.3, 0.4], [2, 3.4, 0.7], 0.06, 2);
  const seat = new THREE.Mesh(chair.geometry(), material('paint', { vertexColors: true, side: THREE.DoubleSide }));
  seat.name = 'spire-chair';
  seat.castShadow = true;
  group.add(steel, seat);
  const top = { x: CX + m.u, y: m.h + 3.5, z: CZ + m.v, heading: Math.PI + 0.15 };
  solids.box({ x: top.x, z: top.z, w: 3, d: 2.8, minY: m.h, maxY: top.y - 0.1 });
  addInteractable({ position: top, radius: 5.5, label: 'Sit', enabled: () => !isSitting() && !carrying(), onInteract: () => sitOn(top) });
}

function buildSeeds(/** @type {THREE.Group} */ group, /** @type {(x: number, z: number) => number} */ ground) {
  // A jar of this desert, forgotten at the line.
  const tube = (/** @type {number} */ r, /** @type {number} */ h, /** @type {number} */ y, open = false) => new Mesher().add(new THREE.CylinderGeometry(r, r, h, 16, 1, open).translate(0, y, 0), 1).geometry();
  const jar = new THREE.Group();
  jar.add(
    new THREE.Mesh(tube(0.78, 1.3, -0.1), material('sand', { local: true })),
    new THREE.Mesh(tube(0.7, 0.4, 1.4), material('steel', { local: true, tint: 0xd89a62 })),
    new THREE.Mesh(tube(0.86, 2.1, 0.25, true), material('glass', { local: true }))
  );
  const x = CX + START.u + START.dv * 16.5;
  const z = CZ + START.v - START.du * 16.5;
  jar.position.set(x, ground(x, z) + 0.8, z);
  jar.name = 'sand-seed';
  // A piece of the layers, broken clean.
  const m = new Mesher();
  [[0.75, 0.32, 0.18], [0.95, 0.75, 0.5], [0.42, 0.45, 0.3], [0.9, 0.45, 0.22], [0.5, 0.22, 0.14]].forEach((c, i) => m.at((i % 2) * 0.12, -0.7 + i * 0.34, 0, i * 0.12).box(0, 0, 0, 2.2 - i * 0.16, 0.32, 1.5 - i * 0.1, c));
  const chip = new THREE.Mesh(m.geometry(), material('rock', { local: true, vertexColors: true, tint: 0xffe6cc }));
  chip.position.set(CX - 88, ground(CX - 88, CZ - 164) + 0.8, CZ - 164);
  chip.name = 'strata-seed';
  chip.castShadow = true;
  group.add(jar, chip);
  addCarryable({ id: jar.name, object: jar, label: 'Pick up', biome: BIOME.SAND });
  addCarryable({ id: chip.name, object: chip, label: 'Pick up', biome: BIOME.STONE });
}

// --- The jukebox: three records, all of them slow. ---

const step = (/** @type {number} */ n) => 110 * 2 ** (n / 12);
/** Per song: seconds per eighth, bass by bar, melody by eighth (null rests), voice. */
const SONGS = [
  { pace: 0.27, bass: [0, 0, 5, 0, 7, 5, 0, 7], tune: [12, null, 15, 16, null, 19, null, null, 21, null, 19, 16, null, 15, 12, null], third: 4, wave: /** @type {OscillatorType} */ ('triangle') },
  { pace: 0.34, bass: [0, -3, 5, 7, 0, -3, 2, 7], tune: [24, null, null, 19, null, 21, 23, null, 24, null, 16, null, 19, null, null, null], third: 4, wave: /** @type {OscillatorType} */ ('sine') },
  { pace: 0.3, bass: [0, 0, -4, -2, 0, 5, -4, 7], tune: [12, 15, null, 19, null, null, 22, null, 20, null, 19, null, 15, null, 14, null], third: 3, wave: /** @type {OscillatorType} */ ('triangle') },
];
let tune = -1;
let beat = 0;
let next = 0;
function playSong(/** @type {number} */ delta, /** @type {number} */ level) {
  if (tune < 0) return;
  next -= delta;
  if (next > 0) return;
  const song = SONGS[tune];
  next += song.pace;
  const bar = song.bass[Math.floor(beat / 8) % 8];
  const e = beat % 8;
  if (level > 0.004) {
    if (e % 4 === 0) sound.note(step(bar) / 2, { level: 0.34 * level, length: 1.1, wave: 'sine' });
    if (e % 4 === 2) for (const n of [12, 12 + song.third, 19]) sound.note(step(bar + n), { level: 0.05 * level, length: 0.5 });
    // Now and then the band leaves the tune out.
    const n = song.tune[(beat + (Math.floor(beat / 32) % 2) * 5) % 16];
    if (n !== null && Math.floor(beat / 16) % 4 !== 3) sound.note(step(n + (bar === 5 ? 5 : 0)), { level: 0.13 * level, length: 1.3, wave: song.wave, pan: 0.15 });
  }
  if (++beat > 8 * 32) tune = -1;
}

function updateSounds(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  const t = env.shaderTime;
  const gust = 0.5 + 0.5 * Math.sin(t * 0.17) * Math.sin(t * 0.07 + 1);
  const out = air.near * (1 - diner.inside * 0.85);
  const high = THREE.MathUtils.smoothstep(p.y, 20, 90);
  sound.set('wind', out * (0.07 + 0.12 * gust + 0.12 * high), 200 + 170 * gust + 160 * high);
  sound.set('crickets', out * env.night * 0.3 * (Math.sin(t * 38) > 0.2 && Math.sin(t * 1.9) > -0.3 ? 1 : 0.05), 4300, 0.02);
  const line = Math.max(0, 1 - groundLines(p.x - CX, p.z - CZ).trace / 14);
  sound.set('buzz', air.near * Math.max(env.night * 0.045 * line, diner.inside * 0.012), 260 + 300 * line);
  sound.set('room', diner.inside * 0.05, 300);
  const toHall = Math.max(0, 1 - Math.hypot(p.x - CX - FAB.u - 60, p.z - CZ - FAB.v) / 170);
  sound.set('hall', air.near * toHall * toHall * (0.05 + fab.open * 0.13), 300 + fab.open * 700);
  const d = Math.hypot(p.x - JUKEBOX.x, p.z - JUKEBOX.z);
  playSong(delta, air.near * Math.max(0, 1 - d / 190) ** 2 * (0.35 + 0.65 * diner.inside));
}

export function update(/** @type {number} */ delta, /** @type {number} */ distance) {
  air.roof = Math.max(diner.inside, fab.within);
  updateAir(distance);
  updateLook(delta);
  updateDiner(delta);
  updateFab(delta);
  updateTrack(delta);
  updateGlows(delta);
  updateSounds(delta);
  updateSound(delta);
}

export function sleep(/** @type {boolean} */ asleep) {
  group.visible = !asleep;
  if (!asleep) return;
  air.near = 0;
  sound.hush();
}
