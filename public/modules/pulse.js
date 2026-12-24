// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { burst } from './fx.js';
import { addBox, addDisc } from './physics.js';
import { el, slot } from './ui.js';
import { playKey, playSfx } from './audio.js';
import { BARS_PER_CYCLE, BREAK_BAR, BUILD_BAR, getBeat } from './beat.js';
import { EQ_COLUMNS, SOLIDS, buildPulse, keyAt, uniforms } from './pulse-stage.js';
import { PIANO_KEYS, PULSE_FLOOR_Y, PULSE_LED_RADIUS, PULSE_MAX_DANCERS, ZONES } from './constants.js';

/**
 * The Pulse: an open-air dance floor locked to the world's musical clock. The
 * more people dance, the bigger the show — worked out by every client from the
 * positions it already has, so there is nothing to sync.
 */

export { getBeat };

/** Beyond this the animation is too small to see; skip the work. */
const ACTIVE_DIST = 260;
/** Dancing keeps counting this long after someone stops, so a pause doesn't kill the mood. */
const DANCE_MEMORY_S = 5;
const EMOTE_DANCE_S = 14;
const MAX_GROOVE = 5;
const CONFETTI = [0xff9d6c, 0xff5c8a, 0xb79bff, 0x8fe3ff, 0xffd977];

const NEXT_UNLOCK = [
  'Dance to wake the floor',
  'Two dancers unlock lasers',
  'Three unlock confetti on the drop',
  'Four unlock a light storm',
  'Five unlock fireworks',
  'Full send',
];

/**
 * @typedef {Object} Guest
 * @property {number} heat - seconds of "dancing" left
 * @property {number} key - piano key they stand on, or −1
 * @property {number} hue
 */

/** @type {Map<string, Guest>} */
const guests = new Map();
/** @type {import('three').Group | null} */
let group = null;
let dancers = 0;
let onFloor = 0;
let lastCycle = -1;
let danceTime = 0;
let danceReported = false;
/** @type {{ root: HTMLElement, pips: HTMLElement[], hint: HTMLElement, shown: string } | null} */
let chip = null;

const LOCAL = 'local';
const spot = { x: 0, y: 0, z: 0 };

function guestFor(/** @type {string} */ id) {
  let g = guests.get(id);
  if (!g) guests.set(id, (g = { heat: 0, key: -1, hue: (guests.size * 0.31) % 1 }));
  return g;
}

/** Light up and sound the key under someone's feet when they step onto it. */
function stepOnKeys(/** @type {Guest} */ guest, x, y, z, isLocal) {
  const grounded = y < PULSE_FLOOR_Y + 1.1;
  const key = grounded ? keyAt(x, z) : -1;
  if (key === guest.key) return;
  guest.key = key;
  if (key < 0) return;
  uniforms.uKeys.value[key] = 1;
  spot.x = ZONES.PULSE.x + x;
  spot.y = PULSE_FLOOR_Y + 0.8;
  spot.z = ZONES.PULSE.z + z;
  playKey(key - 5, spot);
  burst({ position: spot, count: 7, color: CONFETTI[key % CONFETTI.length], speed: 6, size: 0.7, life: 0.8, gravity: -5, spread: 0.8 });
  if (isLocal) emit('quest', { id: 'piano' });
}

/** Track one player; returns whether they are on the dance floor. */
function track(id, position, moving, delta) {
  const x = position.x - ZONES.PULSE.x;
  const z = position.z - ZONES.PULSE.z;
  const r2 = x * x + z * z;
  const near = r2 < 23 * 23 && position.y < 24;
  if (!near && !guests.has(id)) return false;
  const guest = guestFor(id);
  stepOnKeys(guest, x, position.y, z, id === LOCAL);
  const here = near && r2 < (PULSE_LED_RADIUS + 1) ** 2;
  if (moving && here) guest.heat = Math.max(guest.heat, DANCE_MEMORY_S);
  guest.heat = Math.max(0, guest.heat - delta);
  if (!here) return false;
  const dancing = guest.heat > 0;
  if (dancing) dancers++;
  if (onFloor < PULSE_MAX_DANCERS) uniforms.uDancers.value[onFloor].set(x, z, dancing ? 1 : 0.45, guest.hue);
  onFloor++;
  return true;
}

function trackEveryone(/** @type {number} */ delta) {
  dancers = 0;
  onFloor = 0;
  const player = /** @type {import('three').Group} */ (state.player);
  const inside = track(LOCAL, player.position, state.localPlayerMoving, delta);
  for (const r of state.remotePlayers.values()) track(r.id, r.group.position, r.moving, delta);
  for (let i = Math.min(onFloor, PULSE_MAX_DANCERS); i < PULSE_MAX_DANCERS; i++) uniforms.uDancers.value[i].z = 0;
  return inside;
}

/** How hard the track is going right now, 0–1. */
function energyAt(/** @type {number} */ bar, /** @type {number} */ time) {
  if (bar < 8) return 1;
  if (bar < 16) return 0.9;
  if (bar < BREAK_BAR) return 0.75;
  if (bar < BUILD_BAR) return 0.35;
  return 0.4 + 0.6 * ((time / 4 - BUILD_BAR) / (BARS_PER_CYCLE - BUILD_BAR));
}

/** The equaliser follows the arrangement rather than the speakers, so it works on mute. */
function updateEq(delta, kick, phase, energy, time) {
  const eq = uniforms.uEq.value;
  const hat = Math.exp(-((phase + 0.5) % 1) * 5);
  for (let i = 0; i < EQ_COLUMNS; i++) {
    const f = i / (EQ_COLUMNS - 1);
    const drift = 0.5 + 0.5 * Math.sin(time * (1.1 + f * 2.7) + i * 1.9);
    const target = (kick * (1 - f) ** 1.5 * 0.85 + hat * f * 0.55 + drift * 0.3 * (1 - Math.abs(f - 0.45))) * energy + 0.06;
    eq[i] += (target - eq[i]) * Math.min(1, delta * (target > eq[i] ? 30 : 7));
  }
}

const above = { x: 0, y: 0, z: 0 };
function celebrateDrop(/** @type {number} */ level) {
  uniforms.uFlash.value = 0.55;
  if (level < 1) return;
  const { x, z } = ZONES.PULSE;
  for (const [dx, dz] of [[-6, -7], [-6, 7], [6, 0]]) {
    above.x = x + dx;
    above.y = 17;
    above.z = z + dz;
    burst({ position: above, count: level >= 3 ? 130 : 40, color: CONFETTI, speed: 16, size: 0.75, life: 3.4, gravity: 3.2, spread: 3 });
  }
  if (level < 5) return;
  for (const side of [-1, 1]) {
    above.x = x + 12;
    above.y = 44;
    above.z = z + side * 16;
    burst({ position: above, count: 220, color: CONFETTI, speed: 34, size: 1.3, life: 2.2, gravity: 5, shell: true });
    playSfx('firework', { position: above });
  }
}

// -- Groove meter --

function buildChip() {
  const root = el('div', 'chip groove-chip');
  root.hidden = true;
  root.append(el('span', '', 'Groove'));
  const pips = Array.from({ length: MAX_GROOVE }, () => el('i', 'groove-chip__pip'));
  const hint = el('span', 'dim');
  root.append(...pips, hint);
  slot('top-center').appendChild(root);
  chip = { root, pips, hint, shown: '' };
}

function updateChip(/** @type {boolean} */ inside, /** @type {number} */ level, /** @type {number} */ bar) {
  if (!chip) return;
  const text = !inside ? '' : bar >= BUILD_BAR ? 'Here it comes' : NEXT_UNLOCK[level];
  const key = `${text}${level}`;
  if (key === chip.shown) return; // touch the DOM only on change
  chip.shown = key;
  chip.root.hidden = !text;
  chip.hint.textContent = text;
  chip.pips.forEach((p, i) => p.classList.toggle('is-on', i < level));
}

// -- Lifecycle --

export function initPulse() {
  const { x, z } = ZONES.PULSE;
  group = buildPulse();
  group.position.set(x, 0, z);
  state.scene?.add(group);

  addDisc({ x, z, r: 20.8, y: PULSE_FLOOR_Y });
  for (const [minX, maxX, minZ, maxZ, minY, maxY] of SOLIDS) {
    addBox({ minX: x + minX, maxX: x + maxX, minZ: z + minZ, maxZ: z + maxZ, minY, maxY });
  }

  buildChip();
  on('emote', (e) => {
    const id = e?.target === 'local' ? LOCAL : e?.target?.id;
    if (id && guests.has(id)) guestFor(id).heat = EMOTE_DANCE_S;
  });
  on('remote:remove', (r) => guests.delete(r.id));
}

/** @param {number} delta */
export function updatePulse(delta) {
  if (!group || !state.player) return;
  const p = state.player.position;
  const near = Math.hypot(p.x - ZONES.PULSE.x, p.z - ZONES.PULSE.z) < ACTIVE_DIST;
  group.visible = near;
  if (!near) return;

  const { phase, bar, beat, time, cycle } = getBeat();
  const inside = trackEveryone(delta);
  const level = Math.min(MAX_GROOVE, dancers);
  const energy = energyAt(bar, time);
  const kickIn = (bar < BREAK_BAR || bar >= BUILD_BAR) && !(bar === BARS_PER_CYCLE - 1 && beat === 3);
  const kick = kickIn ? Math.exp(-phase * 4.5) : 0;

  const u = uniforms;
  u.uBeat.value = time;
  u.uKick.value = kick;
  u.uEnergy.value = energy;
  u.uGroove.value += (level / MAX_GROOVE - u.uGroove.value) * Math.min(1, delta * 2.5);
  u.uNight.value = env.night;
  u.uSun.value.copy(env.sunDir);
  u.uFlash.value *= Math.exp(-delta * 4);
  for (let i = 0; i < PIANO_KEYS; i++) u.uKeys.value[i] *= Math.exp(-delta * 2.6);
  updateEq(delta, kick, phase, energy, time);

  if (cycle !== lastCycle) {
    if (lastCycle >= 0) celebrateDrop(level);
    lastCycle = cycle;
  }
  updateChip(inside, level, bar);

  if (inside && guestFor(LOCAL).heat > 0) danceTime += delta;
  if (danceTime > 10 && !danceReported) {
    danceReported = true;
    emit('quest', { id: 'dance' });
  }
}
