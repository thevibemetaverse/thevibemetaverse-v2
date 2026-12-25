// @ts-check
/**
 * Fishing. Take a rod off the dock; hold and let go to cast; watch the float. The server says when something bites
 * and what it is. The fight is felt here: hold to pull, lean the rod against the run, let it go when it surges.
 */
import * as THREE from 'three';
import { state } from '../state.js';
import { body } from '../locomotion.js';
import { shakeCamera } from '../camera.js';
import { splash } from '../movement-fx.js';
import { playSfx } from '../audio.js';
import { addInteractable } from '../interact.js';
import { carrying } from '../carry.js';
import { isTyping } from '../ui.js';
import { on } from '../bus.js';
import { env } from '../env.js';
import { weather } from '../weather.js';
import { patchLoad } from '../load-field.js';
import { MOVE_FLAGS, onNet, sendNet, serverNow } from '../net.js';
import { EMOTE_POSES, J, idlePose } from '../avatar-poses.js';
import { DOCK_POSITION } from '../constants.js';
import { CAST, LAKE, WATER_Y, isWater, risesAt, skyAt } from '../../shared/lake.js';
import { LIVE, createSurface, ripple, under, updateSurface } from './surface.js';
import { Rig, handOf, rodGeometry } from './rig.js';
import { createFish } from './creatures.js';
import { setStrain } from './sound.js';

const { clamp, lerp, damp } = THREE.MathUtils;
/** At the shore end of the pier, against the first post. */
const RACK = { x: -116, y: DOCK_POSITION.y, z: DOCK_POSITION.z + 2 };
/** Seconds of holding for the longest cast. */
const WIND_UP = 1.25;
/** Hold the mouse still this long and it's a cast, not a look around. */
const STILL = 0.18;
const STILL_PX = 6;
/** The view steps aside after a cast so you aren't standing in front of your own float. */
const SWING = 0.34;
/** Landed when it's this close. */
const HERE = 8.5;
/** The line holds this long past its limit. */
const LIMIT = 0.55;
const SPOOK = 1.1;
const REMOTE_RODS = 4;

/** @typedef {'off' | 'ready' | 'wind' | 'throw' | 'fly' | 'wait' | 'take' | 'fight' | 'back'} Mode */
const rod = {
  /** @type {Mode} */ mode: 'off',
  t: 0,
  wound: 0,
  yaw: 0,
  /** Where the camera pointed before it stepped aside. */
  swing: 0, swingGoal: 0,
  nibbled: 9, missed: 9,
  from: new THREE.Vector3(), to: new THREE.Vector3(), flight: 1,
  dip: 0, dipGoal: 0,
};
const fight = { pull: 1, size: 3, old: false, tired: 0, tension: 0, over: 0, lean: 0, leanGoal: 0, run: 1, turnIn: 1, surge: 0, surgeIn: 2, reel: 0, sent: 0, d: 20, a: 0, landing: false, tick: 0, thrash: 0 };
/** Hands round your waist. @type {Set<string>} */
const helpers = new Set();
/** Whose waist your hands are round. */
let helping = '';

/** @type {Rig | null} */ let rig = null;
/** @type {THREE.InstancedMesh} */ let rack;
let casts = 0;
let landed = 0;
let pin = '';
let shown = false;

const holding = { key: false, pointer: false, still: 0, x: 0, y: 0, moved: 0, prompt: false };
const pressing = () => holding.key || holding.pointer || holding.prompt;

/** What everyone else's line is doing. @type {Map<string, { x: number, z: number, state: 'wait' | 'take' | 'fight', t: number, dip: number, rig: Rig | null, born: number, gone: number, tx: number, tz: number, helpers: Set<string> }>} */
const others = new Map();

const hand = new THREE.Vector3();
const v = new THREE.Vector3();

export const hasRod = () => rod.mode !== 'off';
/** The line is in the water: E is spoken for. */
export const lineOut = () => !['off', 'ready'].includes(rod.mode);
export const countLanded = () => { landed++; };

// -- How a body holds a rod --

/** What the arms are doing, by avatar seed. @type {Map<number, { up: number, pull: number, side: number }>} */
const stance = new Map();
const REST = { up: 0, pull: 0, side: 0 };
const set = (/** @type {Float32Array} */ p, /** @type {number} */ j, /** @type {number} */ x, y = 0, z = 0) => { p[j * 3] = x; p[j * 3 + 1] = y; p[j * 3 + 2] = z; };
EMOTE_POSES.rod = {
  length: Infinity,
  pose(p, c) {
    const s = stance.get(c.seed) ?? REST;
    idlePose(p, c);
    set(p, J.SPINE, -0.05 - s.pull * 0.16 - s.up * 0.1, s.side * 0.2, 0);
    set(p, J.CHEST, -0.03 - s.pull * 0.12, s.side * 0.22, s.side * 0.08);
    set(p, J.HEAD, 0.1 + s.pull * 0.1, -s.side * 0.2, 0);
    set(p, J.ARM_R, -0.62 - s.up * 1.35 + s.pull * 0.1, 0.12, -0.1);
    set(p, J.FORE_R, -1.05 - s.up * 0.35, 0, 0);
    set(p, J.ARM_L, -0.78 - s.up * 1.15 + s.pull * 0.1, 0.35, 0.02);
    set(p, J.FORE_L, -1.0 - s.up * 0.3, 0.35, 0);
    set(p, J.THIGH_L, -0.16 - s.pull * 0.24, 0, 0.05);
    set(p, J.SHIN_L, 0.24 + s.pull * 0.3);
    set(p, J.THIGH_R, 0.1 + s.pull * 0.06, 0, -0.05);
    set(p, J.SHIN_R, 0.12 + s.pull * 0.3);
  },
};
/** Arms round somebody's waist, leaning back. */
EMOTE_POSES.haul = {
  length: Infinity,
  pose(p, c) {
    idlePose(p, c);
    const heave = Math.sin(c.t * 5) * 0.05;
    set(p, J.SPINE, -0.2 + heave);
    set(p, J.CHEST, -0.1);
    set(p, J.ARM_R, -1.15, 0, -0.12); set(p, J.FORE_R, -0.35, 0, 0);
    set(p, J.ARM_L, -1.15, 0, 0.12); set(p, J.FORE_L, -0.35, 0, 0);
    set(p, J.THIGH_L, -0.5); set(p, J.SHIN_L, 0.6);
    set(p, J.THIGH_R, 0.12); set(p, J.SHIN_R, 0.35);
  },
};

/** Stand like this unless they're busy doing something else. @param {import('../avatar-rig.js').Avatar | null | undefined} avatar @param {string} id */
function stand(avatar, id) {
  if (!avatar || avatar.emote || avatar.motion.moving || avatar.motion.flags & (MOVE_FLAGS.AIRBORNE | MOVE_FLAGS.SWIMMING | MOVE_FLAGS.GLIDING)) return;
  avatar.playEmote(id);
}
function relax(/** @type {import('../avatar-rig.js').Avatar | null | undefined} */ avatar) {
  if (avatar?.emote?.id === 'rod' || avatar?.emote?.id === 'haul') avatar.stopEmote();
}

// -- Your hands --

function press(/** @type {'key' | 'pointer' | 'prompt'} */ how) {
  holding[how] = true;
  if (rod.mode === 'ready' && how !== 'pointer') wind();
  else if (rod.mode === 'take') strike();
  else if (rod.mode === 'wait' && how !== 'pointer') {
    // A twitch right after a nibble or a miss is a strike too early or late. Otherwise you've had enough.
    if (rod.nibbled < SPOOK || rod.missed < 0.9) strike();
    else reelIn();
  }
}

function release() {
  if (!pressing() && rod.mode === 'wind') let_go();
}

const aim = () => state.orbitAngle - rod.swing + Math.PI;

function wind() {
  if (body.mode !== 'ground' || carrying()) return;
  rod.mode = 'wind';
  rod.t = 0;
  rod.wound = 0;
  rod.swingGoal = 0;
}

function let_go() {
  const near = !isNearWater();
  if (near) { rod.mode = 'ready'; return; }
  rod.mode = 'throw';
  rod.t = 0;
  playSfx('rod-swish', { volume: 0.5 + rod.wound * 0.5, pitch: 0.9 + rod.wound * 0.25 });
}

function throwLine() {
  const p = body.pos;
  let d = lerp(CAST.MIN, CAST.MAX, rod.wound);
  const x = () => p.x + Math.sin(rod.yaw) * d;
  const z = () => p.z + Math.cos(rod.yaw) * d;
  // Nobody casts into the grass on purpose: short or long, it finds the nearest water along the way.
  for (let i = 0; i < 40 && !isWater(x(), z(), 0.5); i++) {
    d = lerp(CAST.MIN, CAST.MAX, rod.wound) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.6;
    if (d < 5 || d > CAST.MAX) d = clamp(d, 5, CAST.MAX);
  }
  rod.from.copy(/** @type {Rig} */ (rig).tip);
  rod.to.set(x(), WATER_Y, z());
  if (!isWater(rod.to.x, rod.to.z, 0)) { rod.mode = 'ready'; return; }
  rod.flight = 0.45 + d / 48;
  rod.mode = 'fly';
  rod.t = 0;
  playSfx('line-out', { volume: 0.4 + rod.wound * 0.6 });
}

function splashdown() {
  casts++;
  rod.mode = 'wait';
  rod.t = 0;
  rod.nibbled = rod.missed = 9;
  rod.dip = 1;
  rod.dipGoal = 0;
  rod.swingGoal = SWING;
  ripple(rod.to, 5, 0.9, 2.2);
  ripple(rod.to, 3, 0.7, 1.4);
  playSfx('plop', { position: rod.to });
  sendNet({ type: 'line_cast', x: rod.to.x, z: rod.to.z });
}

function strike() {
  sendNet({ type: 'line_strike' });
  rod.dipGoal = 0;
  const r = /** @type {Rig} */ (rig);
  r.bendVel.y += 2;
  playSfx('rod-swish', { volume: 0.4, pitch: 1.35 });
  ripple(rod.to, 2.4, 0.7, 1);
  rod.missed = 9;
  rod.nibbled = 9;
  whip = 1;
}
let whip = 0;

function reelIn(tell = true) {
  if (tell) sendNet({ type: 'line_in' });
  if (!['fly', 'wait', 'take', 'fight'].includes(rod.mode)) return;
  rod.mode = 'back';
  rod.t = 0;
  rod.from.copy(/** @type {Rig} */ (rig).end);
  rod.swingGoal = 0;
  setStrain(0, 0);
  playSfx('line-out', { volume: 0.35, pitch: 1.2 });
}

/** It's gone. The rod says so. */
function lose() {
  playSfx('slipped');
  playSfx('thrash', { position: rod.to, volume: 0.7 });
  ripple(rod.to, 8, 0.9, 2.2);
  if (rig) rig.bendVel.addScaledVector(rig.bend, -14);
  buzz(30);
  reelIn();
}

const buzz = (/** @type {number | number[]} */ ms) => { if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(ms); };

export function dropRod() {
  if (rod.mode === 'off') return;
  if (lineOut()) sendNet({ type: 'line_in' });
  rod.mode = 'off';
  rod.swingGoal = 0;
  setStrain(0, 0);
  relax(state.avatar);
  helpers.clear();
  under(0, '');
  under(1, '');
  if (rig) rig.show(false, false);
  rack.count = 2;
}

function takeRod() {
  if (carrying()) return;
  rig ??= new Rig();
  rig.show(true, false);
  rod.mode = 'ready';
  rack.count = 1;
  playSfx('rod-swish', { volume: 0.35, pitch: 0.8 });
}

function isNearWater() {
  const { x, z } = body.pos;
  for (const d of [8, 14, 22]) if (isWater(x + Math.sin(rod.yaw) * d, z + Math.cos(rod.yaw) * d, 0.5)) return true;
  return false;
}

// -- The fight --

function hook(/** @type {{ pull: number, size: number, old?: boolean }} */ m) {
  Object.assign(fight, { pull: m.pull, size: m.size, old: !!m.old, tired: 0, tension: 0.35, over: 0, lean: 0, leanGoal: 0, run: Math.random() < 0.5 ? -1 : 1, turnIn: 1.2, surge: 0.25, surgeIn: 2.5, reel: 0, sent: 0, landing: false, tick: 0, thrash: 0 });
  helpers.clear();
  const dx = rod.to.x - body.pos.x;
  const dz = rod.to.z - body.pos.z;
  fight.d = Math.hypot(dx, dz);
  fight.a = Math.atan2(dx, dz);
  rod.mode = 'fight';
  rod.t = 0;
  rod.dipGoal = 1;
  shakeCamera(0.16);
  buzz([20, 40, 60]);
  playSfx('thrash', { position: rod.to });
  splash(rod.to, WATER_Y, 18 + m.size * 5);
}

function updateFight(/** @type {number} */ delta) {
  const f = fight;
  const p = body.pos;
  rod.t += delta;
  // Walking along the bank changes the angle for real.
  const dx0 = rod.to.x - p.x;
  const dz0 = rod.to.z - p.z;
  f.d = Math.hypot(dx0, dz0);
  f.a = Math.atan2(dx0, dz0);

  const strength = f.old && helpers.size ? 0.72 : f.pull / (1 + helpers.size * 0.45);
  const fresh = 1 - f.tired;
  if ((f.turnIn -= delta) < 0) {
    f.run = -f.run;
    f.turnIn = 1.1 + Math.random() * 2.2 + f.tired * 1.5;
  }
  if ((f.surgeIn -= delta) < 0) {
    f.surge = 0.5 + 0.7 * fresh;
    f.surgeIn = 2.4 + Math.random() * 3 + f.tired * 4;
    if (f.pull > 0.25) {
      playSfx('thrash', { position: rod.to, volume: 0.35 + 0.5 * strength });
      shakeCamera(0.05 + strength * 0.08);
      buzz(35);
      splash(rod.to, WATER_Y, 8 + f.size * 3 * strength);
    }
  }
  f.surge = Math.max(0, f.surge - delta);
  const surging = Math.min(1, f.surge * 4);
  const force = strength * (0.3 + 0.7 * fresh) * (1 + surging * 0.85);

  // Drag sideways, or walk sideways, to lean the rod.
  const side = body.vel.x * Math.cos(f.a) - body.vel.z * Math.sin(f.a);
  f.leanGoal = damp(f.leanGoal, 0, 0.7, delta);
  f.lean = damp(f.lean, clamp(f.leanGoal + side * 0.045, -1, 1), 9, delta);
  const against = -f.lean * f.run;
  const pull = pressing();
  f.reel = damp(f.reel, pull ? 1 : 0, 8, delta);

  const goal = pull ? 0.3 + force * (0.95 - 0.38 * against) : 0.08 + force * 0.3;
  f.tension = damp(f.tension, goal, pull ? 4.5 : 7, delta);
  const speedIn = f.reel * Math.max(0.6, 8.2 - force * 6.5);
  const speedOut = (1 - f.reel) * force * (f.old ? 4.2 : 8.5) + surging * force * 3.2;
  f.d += (speedOut - speedIn) * delta;
  const sideways = f.run * (2 + 8 * force) * (1 - 0.45 * Math.max(0, against));
  f.a += (sideways / Math.max(8, f.d)) * delta;
  f.tired = clamp(f.tired + (pull ? (0.05 + 0.1 * f.tension + 0.11 * Math.max(0, against)) / (0.35 + strength) : -0.012) * delta, 0, 1);

  let x = p.x + Math.sin(f.a) * f.d;
  let z = p.z + Math.cos(f.a) * f.d;
  if (!isWater(x, z, -1)) {
    // Ran out of lake: it turns.
    f.run = -f.run;
    f.turnIn = 1.6;
    for (let i = 0; i < 20 && !isWater(x, z, -1); i++) {
      const k = 0.06;
      x += (LAKE.x - x) * k;
      z += (LAKE.z - 0 - z) * k;
    }
  }
  const moved = Math.hypot(x - rod.to.x, z - rod.to.z);
  rod.to.set(x, WATER_Y, z);

  // It isn't ready to come in: one more run.
  if (f.d < HERE && f.tired < 0.35 && f.pull > 0.2 && f.surge <= 0 && !f.landing) {
    f.surge = 1.3;
    f.surgeIn = 3;
    playSfx('thrash', { position: rod.to });
    splash(rod.to, WATER_Y, 14 + f.size * 3);
    shakeCamera(0.12);
  }
  if (f.landing) f.d = Math.min(f.d, HERE);
  else if (f.d < HERE && f.surge <= 0) {
    f.landing = true;
    sendNet({ type: 'line_land' });
    landAsk = 0.6;
  }
  if (f.landing && (landAsk -= delta) < 0) { landAsk = 0.6; sendNet({ type: 'line_land' }); }

  f.over = f.tension > 1 ? f.over + delta : Math.max(0, f.over - delta * 2);
  if (!f.landing && (f.over > LIMIT || f.d > CAST.LINE)) return lose();

  // Seen: a wake, now and then a back. Heard: the reel, the line.
  f.thrash += moved;
  if (f.thrash > 1.7) { f.thrash = 0; ripple(rod.to, 2.5 + f.size * 0.4, 0.35 + force * 0.4, 1.3); }
  f.tick += Math.abs(speedOut - speedIn) * delta;
  if (f.tick > 0.9) { f.tick = 0; playSfx('ratchet', { volume: speedOut > speedIn ? 1 : 0.5, pitch: speedOut > speedIn ? 1.3 : 0.9 }); }
  setStrain(f.landing ? 0 : f.tension, surging);
  under(0, 'shadow', x - Math.sin(f.a) * -1.5, z + Math.cos(f.a) * 1.5, 1.6 + f.size * 0.75, 0.9, f.a + f.run * (1.1 - f.reel * 0.7));
  if (f.old) under(1, 'light', x, z, 12, 0.7, f.a + f.run);
  if ((f.sent -= delta) < 0) {
    f.sent = 0.2;
    sendNet({ type: 'line_at', x, z, t: f.tension });
  }
}
let landAsk = 0;

// -- Everyone's lines --

function listen() {
  const me = (/** @type {{ id: string }} */ m) => m.id === state.localPlayerId;
  onNet('lake', (m) => { pin = m.sky || ''; });
  onNet('line', (m) => {
    if (me(m)) {
      if (m.x === undefined && ['wait', 'take', 'fight'].includes(rod.mode)) reelIn(false);
      return;
    }
    if (m.x === undefined) {
      const l = others.get(m.id);
      if (l) { l.gone = 0.01; l.helpers.clear(); }
      if (helping === m.id) letGoOf();
      return;
    }
    const old = others.get(m.id);
    others.set(m.id, { x: m.x, z: m.z, tx: m.x, tz: m.z, state: 'wait', t: 0, dip: 0, rig: old?.rig ?? null, born: 0, gone: 0, helpers: new Set() });
  });
  onNet('line_nibble', (m) => {
    const at = me(m) ? rod.to : others.get(m.id);
    if (!at) return;
    if (me(m)) { if (rod.mode !== 'wait') return; rod.nibbled = 0; }
    ripple(at, 2.2, 0.75, 1);
    playSfx('tick', { position: { x: at.x, y: WATER_Y, z: at.z } });
    const l = me(m) ? null : others.get(m.id);
    if (l) l.dip = 0.35; else rod.dip = 0.38;
  });
  onNet('line_take', (m) => {
    const l = others.get(m.id);
    if (me(m)) {
      if (rod.mode !== 'wait') return;
      rod.mode = 'take';
      rod.t = 0;
      rod.dipGoal = 1;
      buzz(50);
    } else if (l) l.state = 'take';
    const at = me(m) ? rod.to : l;
    if (!at) return;
    ripple(at, 4.5, 1, 1.6);
    playSfx('gulp', { position: { x: at.x, y: WATER_Y, z: at.z } });
  });
  onNet('line_left', (m) => {
    const l = others.get(m.id);
    if (me(m)) {
      if (rod.mode !== 'take' && rod.mode !== 'wait') return;
      rod.mode = 'wait';
      rod.dipGoal = 0;
      rod.missed = 0;
      ripple(rod.to, 3.4, 0.5, 1.8);
    } else if (l) l.state = 'wait';
  });
  onNet('line_fight', (m) => {
    if (me(m)) return void hook(m);
    const l = others.get(m.id);
    if (l) { l.state = 'fight'; splash({ x: l.x, y: WATER_Y, z: l.z }, WATER_Y, 20); }
  });
  onNet('line_at', (m) => {
    const l = me(m) ? null : others.get(m.id);
    if (l) { l.tx = m.x; l.tz = m.z; l.t = m.t; l.state = 'fight'; }
  });
  onNet('line_help', (m) => {
    const s = me(m) ? helpers : others.get(m.id)?.helpers;
    if (m.on) s?.add(m.by); else s?.delete(m.by);
    if (m.by === state.localPlayerId && !m.on && helping === m.id) letGoOf(false);
    if (me(m) && m.on) { shakeCamera(0.05); buzz(25); }
    const r = state.remotePlayers.get(m.by);
    if (r && !m.on) relax(r.avatar);
  });
  onNet('elder', (m) => surfaceElder(m.x, m.z));
  on('remote:remove', ({ id }) => { others.get(id)?.rig?.dispose(); others.delete(id); if (helping === id) helping = ''; });
}

function letGoOf(tell = true) {
  if (!helping) return;
  if (tell) sendNet({ type: 'line_help', id: helping, on: false });
  helping = '';
  relax(state.avatar);
}

/** They've got their hands full: put their rod away. */
export function restRod(/** @type {string} */ id) { const l = others.get(id); if (l) l.gone = 99; }

/** Somebody close by who is losing. */
function struggling() {
  for (const [id, l] of others) {
    const r = state.remotePlayers.get(id);
    if (l.state === 'fight' && !l.gone && r && r.group.position.distanceTo(body.pos) < 12) return { id, r };
  }
  return null;
}

let otherSlot = 0;
function updateOthers(/** @type {number} */ delta) {
  otherSlot = 0;
  let rods = 0;
  for (const [id, l] of others) {
    const r = state.remotePlayers.get(id);
    if (!r) { l.rig?.dispose(); others.delete(id); continue; }
    l.born += delta;
    if (l.gone) l.gone += delta;
    const far = r.group.position.distanceTo(body.pos) > 260;
    if (far || l.gone > 12 || (l.gone && r.moving && l.gone > 2) || ++rods > REMOTE_RODS) {
      if (l.rig) { l.rig.dispose(); l.rig = null; relax(r.avatar); }
      if (l.gone > 2) others.delete(id);
      continue;
    }
    l.rig ??= new Rig();
    stand(r.avatar, 'rod');
    l.x = damp(l.x, l.tx, 6, delta);
    l.z = damp(l.z, l.tz, 6, delta);
    const fighting = l.state === 'fight' && !l.gone;
    l.dip = damp(l.dip, l.state === 'wait' ? 0 : 1, 6, delta);
    const node = handOf(r.avatar);
    if (node) node.getWorldPosition(hand); else hand.copy(r.group.position).setY(r.group.position.y + 5);
    const yaw = l.gone ? r.group.rotation.y : Math.atan2(l.x - hand.x, l.z - hand.z);
    const out = Math.min(1, l.born / 0.8);
    if (l.gone) l.rig.end.lerp(v.copy(l.rig.tip).setY(l.rig.tip.y - 2), 1 - Math.exp(-delta * 6));
    else l.rig.end.set(lerp(l.rig.tip.x, l.x, out), lerp(l.rig.tip.y, floatY(l.x, l.z, l.dip), out) + Math.sin(out * Math.PI) * 6, lerp(l.rig.tip.z, l.z, out));
    l.rig.show(true, true, !fighting);
    if (r.avatar) {
      const s = stance.get(r.avatar.seed) ?? { up: 0, pull: 0, side: 0 };
      s.pull = damp(s.pull, fighting ? 0.3 + l.t * 0.6 : 0, 6, delta);
      stance.set(r.avatar.seed, s);
    }
    l.rig.update({ delta, hand, yaw, pitch: fighting ? 1.15 : 0.95, tension: fighting ? l.t : l.state === 'take' ? 0.25 : 0, slack: fighting ? 0 : 1 });
    if (fighting && ++otherSlot < 4) under(1 + otherSlot, 'shadow', l.x, l.z, 3.5, 0.9, yaw + 1);
    for (const by of l.helpers) stand(state.remotePlayers.get(by)?.avatar, 'haul');
  }
  while (++otherSlot < 4) under(1 + otherSlot, '');
}

const floatY = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ dip) =>
  WATER_Y + 0.12 + Math.sin(env.shaderTime * 1.7 + x) * 0.07 + Math.sin(env.shaderTime * 1.1 + z) * 0.06 - dip * 1.5;

// -- What rises --

/** Rises this client has already drawn the last ring of. @type {Map<number, number>} */
const rung = new Map();
let nextLook = 0;
/** @type {import('../../shared/lake.js').Rise[]} */
let rises = [];
function updateRises(/** @type {number} */ delta) {
  if ((nextLook -= delta) < 0) {
    nextLook = 0.25;
    const ms = serverNow();
    const now = pin ? skyAt(ms, pin) : { ...skyAt(ms), night: env.clockNight, rain: weather.rain };
    rises = risesAt(ms, now);
    for (const r of rises) {
      const due = rung.get(r.id) ?? 0;
      if (r.age < due) continue;
      const gap = r.sort === 'deep' ? 3.4 : r.sort === 'glow' ? 2.8 : 1.3;
      rung.set(r.id, r.age + gap * (0.6 + Math.random() * 0.8));
      const near = r.sort === 'small' ? 2.6 : 1;
      const at = { x: r.x + (Math.random() - 0.5) * near * 2, z: r.z + (Math.random() - 0.5) * near * 2 };
      if (r.sort === 'deep') { ripple(at, 11, 0.7, 3.6); ripple(at, 7, 0.5, 2.8); } else if (r.sort === 'small') ripple(at, 3 + Math.random() * 1.5, 0.85, 1.7);
      else ripple(at, 4, 0.22, 2.6);
    }
    if (rung.size > 40) for (const id of rung.keys()) { rung.delete(id); if (rung.size < 20) break; }
  }
  for (let i = 0; i < 4; i++) {
    const r = rises.filter((o) => o.sort === 'glow')[i];
    const slot = LIVE - 5 + i;
    if (!r) { under(slot, ''); continue; }
    const t = env.shaderTime * 0.32 + r.id;
    const fade = Math.min(1, r.age / 4, Math.max(0, r.left) / 4);
    under(slot, 'light', r.x + Math.cos(t) * 2.6, r.z + Math.sin(t * 0.83) * 2.6, 3.4, fade * (0.35 + env.night * 0.9), -t + Math.PI * 0.5);
  }
}

// -- The elder --

/** @type {{ fish: ReturnType<typeof createFish>, t: number, x: number, z: number } | null} */
let elder = null;
function surfaceElder(/** @type {number} */ x, /** @type {number} */ z) {
  if (elder) return;
  const fish = createFish('halfling', 3);
  fish.mesh.scale.set(30, 27, 30);
  fish.mesh.material.userData.fish.uWire.value = 0.35;
  fish.mesh.frustumCulled = false;
  state.scene?.add(fish.mesh);
  elder = { fish, t: 0, x: lerp(x, LAKE.x, 0.55), z: lerp(z, LAKE.z, 0.55) };
  playSfx('elder', { position: { x, y: 0, z } });
  shakeCamera(0.3);
}
function updateElder(/** @type {number} */ delta) {
  if (!elder) return;
  const e = elder;
  e.t += delta;
  const rise = THREE.MathUtils.smoothstep(e.t, 0, 4) * (1 - THREE.MathUtils.smoothstep(e.t, 8.5, 13));
  const { mesh } = e.fish;
  mesh.position.set(e.x, WATER_Y - 12 + rise * 11.5, e.z);
  const facing = Math.atan2(body.pos.x - e.x, body.pos.z - e.z);
  // Side on, so there's an eye to look at you with.
  mesh.rotation.set(0, facing + 0.5, Math.sin(e.t * 0.5) * 0.05 + 0.12 * (1 - rise));
  e.fish.swim(delta, 0.05 + 0.1 * rise, 0.2);
  if (Math.random() < delta * 5 * rise) ripple({ x: e.x + (Math.random() - 0.5) * 22, z: e.z + (Math.random() - 0.5) * 16 }, 10, 0.7, 3);
  if (e.t > 13) { mesh.removeFromParent(); e.fish.dispose(); elder = null; }
}

// -- You --

function updateMine(/** @type {number} */ delta) {
  const { avatar } = state;
  const r = /** @type {Rig} */ (rig);
  rod.t += rod.mode === 'fight' ? 0 : delta;
  rod.nibbled += delta;
  rod.missed += delta;
  whip = damp(whip, 0, 7, delta);
  const moving = state.localPlayerMoving;
  const out = ['fly', 'wait', 'take', 'fight', 'back'].includes(rod.mode);

  if (carrying() || body.mode === 'swim' || body.mode === 'glide' || body.boarding || state.gameState !== 'EXPLORING') { dropRod(); return; }
  const fromLake = Math.hypot(body.pos.x - LAKE.x, body.pos.z - LAKE.z) - LAKE.r;
  if (fromLake > 40) { dropRod(); return; }
  if (out && rod.mode !== 'back' && Math.hypot(rod.to.x - body.pos.x, rod.to.z - body.pos.z) > CAST.LINE) reelIn();
  if (rod.mode === 'fight') updateFight(delta);

  // Turn to the water.
  if (rod.mode === 'wind') rod.yaw = aim();
  else if (out && rod.mode !== 'back') rod.yaw = Math.atan2(rod.to.x - body.pos.x, rod.to.z - body.pos.z);
  else if (rod.mode !== 'throw') rod.yaw = body.heading;
  if (!moving && rod.mode !== 'ready') {
    const off = Math.atan2(Math.sin(rod.yaw - body.heading), Math.cos(rod.yaw - body.heading));
    body.heading += off * (1 - Math.exp(-delta * 9));
  }

  // The view steps aside, and back again before the next cast.
  if (rod.mode === 'fight') {
    const want = rod.yaw + Math.PI + SWING + 0.45 * clamp(1 - fight.d / 28, 0, 1) + fight.lean * 0.22;
    const off = Math.atan2(Math.sin(want - state.orbitAngle), Math.cos(want - state.orbitAngle));
    state.orbitAngle += off * (1 - Math.exp(-delta * 3));
    state.lastLookAt = performance.now();
    rod.swing = rod.swingGoal = SWING;
  } else if (rod.swing !== rod.swingGoal) {
    const next = Math.abs(rod.swing - rod.swingGoal) < 0.002 ? rod.swingGoal : damp(rod.swing, rod.swingGoal, rod.mode === 'wind' ? 9 : 2.2, delta);
    state.orbitAngle += next - rod.swing;
    rod.swing = next;
  }

  if (rod.mode === 'wind') {
    if (moving && body.vel.lengthSq() > 900) { rod.mode = 'ready'; return; }
    rod.wound = 1 - (1 - Math.min(1, rod.t / WIND_UP)) ** 1.7;
    if (!pressing()) let_go();
  }
  if (rod.mode === 'throw' && rod.t > 0.13) throwLine();
  if (rod.mode === 'fly') {
    const k = Math.min(1, rod.t / rod.flight);
    r.end.lerpVectors(rod.from, rod.to, 1 - (1 - k) ** 1.5);
    r.end.y += Math.sin(k * Math.PI) * (4 + rod.wound * 7);
    if (k >= 1) splashdown();
  } else if (rod.mode === 'back') {
    const k = Math.min(1, rod.t / 0.7);
    r.end.lerpVectors(rod.from, v.copy(r.tip).setY(r.tip.y - 2.2), k * k * (3 - 2 * k));
    r.end.y += Math.sin(k * Math.PI) * 2;
    if (k >= 1) { rod.mode = 'ready'; rod.t = 0; }
  } else if (rod.mode === 'wait' || rod.mode === 'take' || rod.mode === 'fight') {
    rod.dip = damp(rod.dip, rod.dipGoal, rod.mode === 'take' ? 9 : 5, delta);
    r.end.set(rod.to.x, floatY(rod.to.x, rod.to.z, rod.dip), rod.to.z);
  } else r.end.copy(r.tip).setY(r.tip.y - 2.2 - Math.sin(env.shaderTime * 2) * 0.05);

  under(LIVE - 1, rod.mode === 'wait' && env.night > 0.1 ? 'lamp' : '', rod.to.x, rod.to.z, 3.2, 0.5 * (1 - rod.dip * 0.6));
  if (rod.mode !== 'fight') { under(0, ''); under(1, ''); }

  const fighting = rod.mode === 'fight';
  if (!moving) stand(avatar, 'rod');
  const s = avatar ? stance.get(avatar.seed) ?? { up: 0, pull: 0, side: 0 } : { up: 0, pull: 0, side: 0 };
  if (avatar) stance.set(avatar.seed, s);
  const windUp = rod.mode === 'wind' ? rod.wound : 0;
  s.up = damp(s.up, windUp, rod.mode === 'throw' ? 26 : 9, delta);
  s.pull = damp(s.pull, fighting ? 0.25 + fight.reel * 0.4 + fight.tension * 0.35 : 0, 8, delta);
  s.side = damp(s.side, fighting ? -fight.lean : 0, 8, delta);

  const node = handOf(avatar);
  if (node) { node.updateWorldMatrix(true, false); node.getWorldPosition(hand); } else hand.copy(body.pos).setY(body.pos.y + 5);
  const goalPitch = rod.mode === 'wind' ? lerp(1.1, 2.15, windUp) : rod.mode === 'throw' ? 0.62 : fighting ? 1.02 + fight.reel * 0.24 : rod.mode === 'ready' ? (moving ? 1.25 : 1.05) : rod.mode === 'fly' ? 0.7 : 0.85 + whip * 0.55;
  const last = pitch;
  pitch = damp(pitch, goalPitch, rod.mode === 'throw' ? 22 : 9, delta);
  r.show(true, true, !fighting);
  r.update({
    delta, hand, pitch, yaw: fighting ? rod.yaw + fight.lean * 0.75 : out || rod.mode === 'wind' || rod.mode === 'throw' ? rod.yaw : body.heading,
    tension: fighting ? fight.tension : rod.mode === 'take' ? 0.2 : 0.02, slack: fighting ? 0 : rod.mode === 'fly' ? 0.15 : 1,
    whip: delta > 0 ? clamp((last - pitch) / delta, -14, 14) : 0,
  });
}
let pitch = 1;

// -- Wiring --

const waterside = { x: 0, y: 0, z: 0 };
/** @type {{ id: string, r: import('../state.js').RemotePlayerRecord } | null} */
let needy = null;

export function initRod() {
  createSurface();
  listen();
  const { rod: geometry } = rodGeometry();
  rack = new THREE.InstancedMesh(geometry, patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 })), 2);
  rack.name = 'rods';
  rack.castShadow = true;
  const m = new THREE.Object3D();
  [[-0.42, 0.13], [0.42, -0.16]].forEach(([dx, roll], i) => {
    m.position.set(RACK.x + dx, RACK.y + 0.72, RACK.z + 0.5);
    m.rotation.set(0.36, 0, roll, 'YXZ');
    m.updateMatrix();
    rack.setMatrixAt(i, m.matrix);
  });
  rack.computeBoundingSphere();
  state.scene?.add(rack);

  addInteractable({
    position: RACK, radius: 6.5,
    label: () => (rod.mode === 'off' ? 'Take the rod' : 'Put it back'),
    enabled: () => !carrying() && !lineOut(),
    onInteract: () => (rod.mode === 'off' ? takeRod() : dropRod()),
  });
  const quiet = () => (matchMedia('(pointer: coarse)').matches ? false : null);
  addInteractable({
    get position() { return waterside; }, radius: 14,
    label: () => {
      if (rod.mode === 'fight') return landed < 2 || quiet() === false ? 'Pull' : '';
      if (rod.mode === 'take') return landed < 1 || quiet() === false ? 'Now' : '';
      if (rod.mode === 'ready' || rod.mode === 'wind') return casts < 2 || quiet() === false ? 'Cast' : '';
      return quiet() === false ? 'Reel in' : '';
    },
    enabled: () => rod.mode !== 'off' && (lineOut() || (body.mode === 'ground' && isNearWater())),
    onInteract: () => { if (holding.prompt || performance.now() - promptAt < 500) return; press('key'); holding.key = eDown; if (!eDown) release(); },
  });
  addInteractable({
    get position() { return body.pos; }, radius: 1, // before anything else in reach: it won't wait
    label: () => (helping ? '' : 'Take hold'),
    enabled: () => !hasRod() && !carrying() && !helping && !!needy,
    onInteract: () => {
      if (!needy) return;
      helping = needy.id;
      sendNet({ type: 'line_help', id: helping, on: true });
    },
  });

  // On a phone the prompt itself is the button you hold.
  document.getElementById('interact-prompt')?.addEventListener('pointerdown', () => {
    if (rod.mode === 'off' || nearRack()) return;
    promptAt = performance.now();
    press('prompt');
  });
  window.addEventListener('pointerup', () => {
    if (holding.prompt) promptAt = performance.now();
    if (holding.pointer && rod.mode === 'wait' && holding.moved < STILL_PX && rod.nibbled < SPOOK) strike();
    holding.prompt = holding.pointer = false;
    holding.still = -1;
    release();
  });
  window.addEventListener('blur', () => { eDown = holding.key = holding.pointer = holding.prompt = false; });
  const canvas = state.renderer?.domElement;
  canvas?.addEventListener('pointerdown', (e) => {
    if (rod.mode === 'off' || state.gameState !== 'EXPLORING') return;
    holding.still = 0;
    holding.moved = 0;
    holding.x = e.clientX;
    holding.y = e.clientY;
    if (rod.mode === 'take' || rod.mode === 'fight') press('pointer');
    else holding.pointer = rod.mode === 'wait';
  });
  window.addEventListener('pointermove', (e) => {
    if (rod.mode === 'off') return;
    holding.moved = Math.max(holding.moved, Math.hypot(e.clientX - holding.x, e.clientY - holding.y));
    if (rod.mode === 'fight' && e.buttons) fight.leanGoal = clamp(fight.leanGoal - (e.movementX / Math.min(innerWidth, 900)) * 5, -1, 1);
  });
  // Before anything else hears it, so that a press is already a hold.
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !isTyping(e.target)) eDown = true; }, true);
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyE') eDown = false; }, true);
}
let promptAt = -1e4;
let eDown = false;
const nearRack = () => !lineOut() && Math.hypot(RACK.x - body.pos.x, RACK.z - body.pos.z) < 6.5;

export function updateRod(/** @type {number} */ delta) {
  const d = Math.hypot(body.pos.x - LAKE.x, body.pos.z - LAKE.z);
  const near = d < 330;
  if (near !== shown) { shown = near; rack.visible = near; }
  if (!near && !hasRod()) return;
  waterside.x = body.pos.x + Math.sin(rod.yaw) * 5;
  waterside.y = body.pos.y;
  waterside.z = body.pos.z + Math.cos(rod.yaw) * 5;
  holding.key &&= eDown;
  if (holding.still >= 0 && rod.mode === 'ready' && state.isPointerDown) {
    if (holding.moved > STILL_PX) holding.still = -1;
    else if ((holding.still += delta) > STILL && isNearWater()) { holding.pointer = true; holding.still = -1; wind(); }
  }
  updateRises(delta);
  updateOthers(delta);
  updateElder(delta);
  needy = hasRod() ? null : struggling();
  if (helping) {
    const r = state.remotePlayers.get(helping);
    if (!r || state.localPlayerMoving || others.get(helping)?.state !== 'fight') letGoOf();
    else {
      body.heading = Math.atan2(r.group.position.x - body.pos.x, r.group.position.z - body.pos.z);
      stand(state.avatar, 'haul');
    }
  }
  if (hasRod()) updateMine(delta);
  updateSurface(delta);
}
/** For play tests. */
export const debugRod = { rod, fight, others, holding, elder: surfaceElder };
