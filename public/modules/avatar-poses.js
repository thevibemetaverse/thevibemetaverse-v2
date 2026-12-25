// @ts-check
/**
 * Procedural poses, written once and played by every humanoid avatar.
 *
 * A pose is a flat array of joint rotations relative to a neutral stance (arms
 * and legs hanging straight down), in avatar axes: +X left, +Y up, +Z forward.
 * So −X swings a limb forward, +Z lifts the left arm sideways. avatar-rig.js
 * maps that onto each skeleton's own bones.
 */

export const J = Object.freeze({
  HIPS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4,
  ARM_L: 5, FORE_L: 6, HAND_L: 7, ARM_R: 8, FORE_R: 9, HAND_R: 10,
  THIGH_L: 11, SHIN_L: 12, FOOT_L: 13, THIGH_R: 14, SHIN_R: 15, FOOT_R: 16,
});
export const JOINT_COUNT = 17;

/** Whole-body channels, stored after the joints. */
const BODY = JOINT_COUNT * 3;
export const B = Object.freeze({
  PITCH: BODY, YAW: BODY + 1, ROLL: BODY + 2,
  X: BODY + 3, Y: BODY + 4, Z: BODY + 5,
  /** Height the whole-body rotation turns around. */
  PIVOT: BODY + 6,
  /** 1 lowers the hips so bent legs keep their feet on the ground. */
  PLANT: BODY + 7,
});
export const POSE_SIZE = BODY + 8;

/**
 * @typedef {Object} PoseContext
 * @property {number} t - seconds, drives idle motion
 * @property {number} phase - gait phase in radians
 * @property {number} speed - horizontal units/s
 * @property {number} vy
 * @property {number} turn - signed turn rate, rad/s (left positive)
 * @property {number} [gripSpread] - arm angle that puts the hands on the glider's handles
 * @property {number} seed - per-avatar offset so a crowd doesn't move in unison
 */

const { sin, cos, max, min, abs, PI } = Math;
const clamp01 = (/** @type {number} */ v) => max(0, min(1, v));
const ease = (/** @type {number} */ v) => { const c = clamp01(v); return c * c * (3 - 2 * c); };
/** 0→1→0 envelope over a one-shot emote. */
const envelope = (/** @type {number} */ t, /** @type {number} */ len, inT = 0.22, outT = 0.3) =>
  min(ease(t / inT), ease((len - t) / outT));

/** @param {Float32Array} p @param {number} joint */
function set(p, joint, x = 0, y = 0, z = 0) {
  const i = joint * 3;
  p[i] = x;
  p[i + 1] = y;
  p[i + 2] = z;
}

/** Same motion on both sides: pass the left joint, the right one (3 later) is mirrored. */
function both(/** @type {Float32Array} */ p, /** @type {number} */ left, x = 0, y = 0, z = 0) {
  set(p, left, x, y, z);
  set(p, left + 3, x, -y, -z);
}

/** Bend one leg and keep its sole level. */
function leg(/** @type {Float32Array} */ p, /** @type {number} */ thigh, x = 0, knee = 0, z = 0) {
  set(p, thigh, x, 0, z);
  set(p, thigh + 1, knee);
  set(p, thigh + 2, -(x + knee), 0, -z);
}

/** @typedef {(p: Float32Array, c: PoseContext) => void} Pose */

/** @type {Pose} */
export function idlePose(p, { t, seed }) {
  const s = t + seed * 9;
  const breath = sin(s * 1.7);
  // Two slow waves that rarely line up read as looking around, not as a loop.
  const look = sin(s * 0.31) * sin(s * 0.47 + 1);
  set(p, J.HIPS, 0, look * 0.1, sin(s * 0.5) * 0.025);
  set(p, J.SPINE, 0.01 + breath * 0.012);
  set(p, J.CHEST, 0.02 + breath * 0.028, look * 0.12);
  set(p, J.HEAD, -0.03 + sin(s * 0.8) * 0.04, look * 0.55, sin(s * 0.4) * 0.04);
  set(p, J.ARM_L, 0.06 + sin(s * 0.9) * 0.04, 0, 0.17 + breath * 0.02);
  set(p, J.ARM_R, 0.02 + sin(s * 0.9 + 0.6) * 0.04, 0, -0.17 - breath * 0.02);
  both(p, J.FORE_L, -0.24 - breath * 0.02);
  leg(p, J.THIGH_L, -0.05, 0.07, 0.07);
  leg(p, J.THIGH_R, 0.03, 0.05, -0.07);
  p[B.X] = sin(s * 0.5) * 0.06;
  p[B.PLANT] = 1;
}

/** An easy stroll: long legs, loose arms, always one foot down. @type {Pose} */
export function walkPose(p, { phase }) {
  const s = sin(phase);
  const c = cos(phase);
  set(p, J.HIPS, 0, s * 0.1, c * 0.04);
  set(p, J.CHEST, 0.04, -s * 0.13, -c * 0.03);
  set(p, J.HEAD, -0.03, s * 0.05);
  set(p, J.ARM_L, s * 0.42 + 0.04, 0, 0.13);
  set(p, J.FORE_L, -0.28 + min(0, s) * 0.3);
  set(p, J.ARM_R, -s * 0.42 + 0.04, 0, -0.13);
  set(p, J.FORE_R, -0.28 + min(0, -s) * 0.3);
  leg(p, J.THIGH_L, -0.08 - s * 0.46, 0.12 + max(0, c) * 0.75);
  leg(p, J.THIGH_R, -0.08 + s * 0.46, 0.12 + max(0, -c) * 0.75);
  p[J.FOOT_L * 3] *= 0.6; // toes push off behind and lift in front
  p[J.FOOT_R * 3] *= 0.6;
  p[B.PLANT] = 1;
}

/** @type {Pose} */
export function runPose(p, { phase, speed }) {
  const effort = clamp01((speed - 24) / 32);
  const swing = 0.75 + effort * 0.35;
  const s = sin(phase);
  const c = cos(phase);
  set(p, J.HIPS, 0, s * 0.12, c * 0.05);
  set(p, J.CHEST, 0.14 + effort * 0.12, -s * 0.24);
  set(p, J.HEAD, -0.1 - effort * 0.1, s * 0.1);
  const elbow = -1.15 - effort * 0.35;
  set(p, J.ARM_L, s * swing + 0.1, 0, 0.18);
  set(p, J.FORE_L, elbow + s * 0.25);
  set(p, J.ARM_R, -s * swing + 0.1, 0, -0.18);
  set(p, J.FORE_R, elbow - s * 0.25);
  set(p, J.THIGH_L, -0.25 - s * swing);
  set(p, J.SHIN_L, 0.35 + max(0, c) * 1.25);
  set(p, J.FOOT_L, -0.1 - s * 0.35);
  set(p, J.THIGH_R, -0.25 + s * swing);
  set(p, J.SHIN_R, 0.35 + max(0, -c) * 1.25);
  set(p, J.FOOT_R, -0.1 + s * 0.35);
  p[B.Y] = abs(c) * (0.35 + effort * 0.35);
}

/**
 * The Metaverse Explorer's signature: legs do the running, arms stay in a stiff T.
 * It's an old joke from the game and people love it, so don't "fix" it. Layer over a finished pose.
 * @param {Float32Array} p
 */
export function holdTPose(p) {
  both(p, J.ARM_L, 0, 0, PI / 2);
  both(p, J.FORE_L);
  both(p, J.HAND_L);
  // Undo the hips' sway, so the arms stay dead level while the legs go.
  p[J.CHEST * 3 + 1] = -p[J.HIPS * 3 + 1] - p[J.SPINE * 3 + 1];
  p[J.CHEST * 3 + 2] = -p[J.HIPS * 3 + 2] - p[J.SPINE * 3 + 2];
}

/** Chest out in front, arms straight out behind, as if they'd only slow you down. Layer over a run. @param {Float32Array} p */
export function holdArmsBack(p) {
  const bob = p[J.CHEST * 3 + 1];
  set(p, J.SPINE, 0.3);
  set(p, J.CHEST, 0.36, bob * 0.3);
  set(p, J.HEAD, -0.62);
  set(p, J.ARM_L, 0.98, 0, 0.2);
  set(p, J.ARM_R, 0.98, 0, -0.2);
  both(p, J.FORE_L, 0.06);
  both(p, J.HAND_L, 0.12);
}

/** @type {Pose} */
export function jumpPose(p) {
  set(p, J.SPINE, -0.06);
  set(p, J.CHEST, -0.12, 0.12);
  set(p, J.HEAD, -0.28);
  set(p, J.ARM_R, -2.75, 0, -0.2);
  set(p, J.FORE_R, -0.25);
  set(p, J.ARM_L, 0.55, 0, 0.55);
  set(p, J.FORE_L, -0.6);
  set(p, J.THIGH_R, 0.3, 0, -0.08);
  set(p, J.SHIN_R, 0.65);
  set(p, J.FOOT_R, 0.6);
  set(p, J.THIGH_L, -1.25, 0, 0.1);
  set(p, J.SHIN_L, 1.55);
  set(p, J.FOOT_L, 0.35);
}

/** @type {Pose} */
export function fallPose(p, { t, vy }) {
  const flail = clamp01((-vy - 25) / 60);
  const flutter = sin(t * 15) * (0.05 + flail * 0.16);
  set(p, J.CHEST, 0.12 + flail * 0.12);
  set(p, J.HEAD, 0.12);
  set(p, J.ARM_L, -0.15, 0, 1.75 + flail * 0.55 + flutter);
  set(p, J.ARM_R, -0.15, 0, -1.75 - flail * 0.55 + flutter);
  both(p, J.FORE_L, -0.35, 0, 0.35);
  leg(p, J.THIGH_L, -0.7, 0.95, 0.14);
  leg(p, J.THIGH_R, -0.2, 0.6, -0.14);
  set(p, J.FOOT_L, 0.35);
  set(p, J.FOOT_R, 0.45);
}

/** @type {Pose} */
export function glidePose(p, { t, vy, speed, turn, gripSpread = 0.35 }) {
  const dive = clamp01((-vy - 10) / 22);
  const climb = clamp01(vy / 14);
  const sway = sin(t * 1.9) * 0.07;
  both(p, J.ARM_L, -PI + 0.06, 0, gripSpread);
  both(p, J.FORE_L, -0.06);
  set(p, J.CHEST, 0.05);
  set(p, J.HEAD, 0.18 - climb * 0.25, clampTurn(turn) * 0.35);
  const trail = 0.15 + clamp01(speed / 90) * 0.35 + dive * 0.25;
  set(p, J.THIGH_L, trail + sway, 0, 0.05);
  set(p, J.THIGH_R, trail * 0.6 - sway, 0, -0.05);
  set(p, J.SHIN_L, 0.35 + dive * 0.2);
  set(p, J.SHIN_R, 0.65 + sway);
  both(p, J.FOOT_L, 0.55);
  p[B.PITCH] = 0.16 + dive * 0.7 - climb * 0.4;
  p[B.ROLL] = -clampTurn(turn) * 0.62;
  p[B.PIVOT] = 13;
}

const clampTurn = (/** @type {number} */ turn) => max(-1, min(1, turn / 1.9));

/** @type {Pose} */
export function boardPose(p, { t, speed, turn, vy }) {
  const pace = clamp01(speed / 85);
  const carve = max(-1, min(1, (turn / 2.4) * pace));
  const air = clamp01(abs(vy) / 40);
  const crouch = 0.42 + pace * 0.24 + abs(carve) * 0.2 + air * 0.25;
  // Side-on stance: hips turn away from travel, head and shoulders turn back to it.
  set(p, J.HIPS, 0, -1.2);
  set(p, J.SPINE, crouch * 0.35, 0.18);
  set(p, J.CHEST, crouch * 0.4, 0.25, carve * 0.15);
  set(p, J.HEAD, -crouch * 0.45, 0.72);
  const bob = sin(t * 2.2) * 0.05;
  set(p, J.ARM_L, -0.35, 0, 1.05 + bob + carve * 0.35 + air * 0.4);
  set(p, J.ARM_R, 0.15, 0, -1.0 + bob + carve * 0.35 - air * 0.4);
  set(p, J.FORE_L, -0.35, 0, 0.1);
  set(p, J.FORE_R, -0.5, 0, -0.1);
  leg(p, J.THIGH_L, -crouch, crouch * 1.75, 0.36);
  leg(p, J.THIGH_R, -crouch, crouch * 1.75, -0.36);
  p[B.ROLL] = -carve * 0.42;
  p[B.PLANT] = 1;
}

/** @type {Pose} */
export function swimPose(p, { t, phase, speed }) {
  const go = clamp01((speed - 3) / 9);
  if (go < 0.5) {
    const s = sin(t * 3.4);
    set(p, J.CHEST, 0.1);
    set(p, J.HEAD, -0.12);
    set(p, J.ARM_L, -0.75 + s * 0.12, 0, 1.0 + s * 0.28);
    set(p, J.ARM_R, -0.75 + s * 0.12, 0, -1.0 - s * 0.28);
    both(p, J.FORE_L, -0.55, 0, -0.2);
    const k = sin(t * 4.2);
    leg(p, J.THIGH_L, -0.3 + k * 0.32, 0.6 - k * 0.2, 0.12);
    leg(p, J.THIGH_R, -0.3 - k * 0.32, 0.6 + k * 0.2, -0.12);
    both(p, J.FOOT_L, 0.6);
    p[B.PITCH] = 0.12;
    p[B.Y] = sin(t * 1.8) * 0.25;
    p[B.PIVOT] = 6;
    return;
  }
  // Breaststroke: reach, sweep wide, tuck; the legs kick as the arms reach.
  const cycle = 0.5 - 0.5 * cos(phase * 0.55);
  const kick = 0.5 + 0.5 * cos(phase * 0.55 + 0.7);
  both(p, J.ARM_L, -2.95 + cycle * 1.35, 0, 0.12 + sin(cycle * PI) * 1.15);
  both(p, J.FORE_L, -0.1 - cycle * 1.3);
  set(p, J.CHEST, -0.12 - cycle * 0.18);
  set(p, J.NECK, -0.35);
  set(p, J.HEAD, -0.75 - cycle * 0.15);
  both(p, J.THIGH_L, 0.1 - (1 - kick) * 0.75, 0, 0.1 + (1 - kick) * 0.55);
  both(p, J.SHIN_L, 0.1 + (1 - kick) * 1.5);
  both(p, J.FOOT_L, 0.9);
  p[B.PITCH] = 1.32 - cycle * 0.12;
  p[B.Y] = cycle * 0.5 - 0.35;
  p[B.PIVOT] = 6.7;
}

/** @type {Pose} */
export function sitPose(p, { t, seed }) {
  const s = t + seed * 9;
  const breath = sin(s * 1.6);
  set(p, J.SPINE, 0.06);
  set(p, J.CHEST, 0.08 + breath * 0.03);
  set(p, J.HEAD, -0.05 + sin(s * 0.7) * 0.05, sin(s * 0.33) * 0.35, sin(s * 0.9) * 0.05);
  both(p, J.ARM_L, -0.62, 0, 0.32);
  both(p, J.FORE_L, -0.75, 0, -0.45);
  // Cross-legged: thighs out and twisted, so the knees fold the shins inward.
  set(p, J.THIGH_L, -2.59, 0.93, 1.26);
  set(p, J.THIGH_R, -2.48, -0.93, -1.26); // a little higher, so this shin rests on the other
  both(p, J.SHIN_L, 2.45);
  both(p, J.FOOT_L, 1.26);
  p[B.PLANT] = 1;
  p[B.Y] = -0.15; // feet lie on their sides, so the ankles rest lower than when standing
  p[B.ROLL] = sin(s * 0.9) * 0.025;
  p[B.PIVOT] = 0;
}

// -- Emotes --

/** Beats per second for the dance; matches 120 bpm music. */
const DANCE_BPS = 2;

/** @type {Pose} */
function dancePose(p, { t }) {
  const beat = t * DANCE_BPS;
  const bounce = abs(sin(beat * PI));
  const sway = sin(beat * PI);
  const bar = Math.floor(beat / 8) % 3;
  set(p, J.HIPS, 0, sway * 0.22, sway * 0.14);
  set(p, J.CHEST, 0.06 + bounce * 0.08, -sway * 0.3, -sway * 0.16);
  set(p, J.HEAD, 0.12 - bounce * 0.24, sway * 0.12, sway * 0.12);
  if (bar === 0) {
    // Fists rolling at the chest.
    both(p, J.ARM_L, -0.75 + sin(beat * PI * 2) * 0.22, 0, 0.35);
    set(p, J.FORE_L, -1.55 + sin(beat * PI * 2) * 0.4, 0, -0.35);
    set(p, J.FORE_R, -1.55 - sin(beat * PI * 2) * 0.4, 0, 0.35);
  } else if (bar === 1) {
    // Hands up, waving with the hips.
    set(p, J.ARM_L, -0.2, 0, 2.55 + sway * 0.4);
    set(p, J.ARM_R, -0.2, 0, -2.55 + sway * 0.4);
    set(p, J.FORE_L, 0, 0, 0.25 + sway * 0.35);
    set(p, J.FORE_R, 0, 0, -0.25 + sway * 0.35);
  } else {
    // One up, one down, swapping sides each beat.
    const k = ease(0.5 + sway);
    set(p, J.ARM_L, -0.3, 0, 0.7 + k * 2);
    set(p, J.ARM_R, -0.3, 0, -0.7 - (1 - k) * 2);
    set(p, J.FORE_L, -0.9 + k * 0.7);
    set(p, J.FORE_R, -0.2 - k * 0.7);
  }
  const lift = max(0, sway) * 0.75;
  const lift2 = max(0, -sway) * 0.75;
  leg(p, J.THIGH_L, -0.22 - lift, 0.45 + lift * 1.5, 0.14);
  leg(p, J.THIGH_R, -0.22 - lift2, 0.45 + lift2 * 1.5, -0.14);
  p[B.X] = sway * 0.55;
  p[B.YAW] = sin(beat * PI * 0.25) * 0.45;
  p[B.Y] = bounce * 0.35;
  p[B.PLANT] = 1;
}

/** @type {Pose} */
function wavePose(p, c) {
  idlePose(p, c);
  const e = envelope(c.t, 2.4);
  set(p, J.CHEST, 0, 0, e * 0.08);
  set(p, J.HEAD, -0.06, 0, -e * 0.16);
  set(p, J.ARM_R, -0.25 * e, 0, -0.17 - e * 2.25);
  set(p, J.FORE_R, -0.2, 0, e * (-0.25 + sin(c.t * 11) * 0.5));
}

/** @type {Pose} */
function clapPose(p, c) {
  idlePose(p, c);
  const e = envelope(c.t, 2.6);
  const open = 0.5 + 0.5 * cos(c.t * 21);
  both(p, J.ARM_L, -1.05 * e, 0, 0.17 - e * (0.3 - open * 0.3));
  both(p, J.FORE_L, -0.24 - e * 0.85, 0, -e * (0.42 - open * 0.3));
  set(p, J.CHEST, 0.05, 0, sin(c.t * 5.2) * 0.05 * e);
  set(p, J.HEAD, -0.1, 0, sin(c.t * 5.2) * 0.1 * e);
  p[B.Y] = abs(sin(c.t * 5.2)) * 0.45 * e;
}

const FLIP_CROUCH = 0.2;
const FLIP_AIR = 0.62;

/** @type {Pose} */
function flipPose(p, c) {
  const { t } = c;
  const air = clamp01((t - FLIP_CROUCH) / FLIP_AIR);
  const landed = t > FLIP_CROUCH + FLIP_AIR;
  if (t < FLIP_CROUCH || landed) {
    const k = landed ? 1 - ease((t - FLIP_CROUCH - FLIP_AIR) / 0.3) : ease(t / FLIP_CROUCH);
    set(p, J.CHEST, 0.45 * k);
    both(p, J.ARM_L, 0.9 * k, 0, 0.3);
    leg(p, J.THIGH_L, -0.85 * k, 1.5 * k, 0.1);
    leg(p, J.THIGH_R, -0.85 * k, 1.5 * k, -0.1);
    p[B.PLANT] = 1;
    return;
  }
  tuckPose(p, air);
}

/** Knees to chest at mid-rotation, opening up again to land. @param {number} air 0..1 */
export function tuckPose(/** @type {Float32Array} */ p, air) {
  const tuck = sin(air * PI);
  set(p, J.CHEST, 0.5 * tuck);
  set(p, J.HEAD, 0.35 * tuck);
  both(p, J.ARM_L, -2.4 + tuck * 1.4, 0, 0.25);
  both(p, J.FORE_L, -0.9 * tuck);
  both(p, J.THIGH_L, -1.9 * tuck, 0, 0.1);
  both(p, J.SHIN_L, 2.1 * tuck);
}

/** Exact (unsmoothed) backflip arc: whole-body pitch and lift at time t. */
export function flipArc(/** @type {number} */ t) {
  const air = clamp01((t - FLIP_CROUCH) / FLIP_AIR);
  return { pitch: -2 * PI * ease(air), lift: sin(air * PI) * 6.5 };
}

/** @type {Pose} */
function laughPose(p, c) {
  idlePose(p, c);
  const e = envelope(c.t, 2.8);
  const shake = sin(c.t * 26) * e;
  const rock = 0.5 + 0.5 * sin(c.t * 2.6 - 1.2);
  set(p, J.SPINE, e * (0.42 * rock - 0.14));
  set(p, J.CHEST, e * (0.42 * rock - 0.12) + shake * 0.05);
  set(p, J.HEAD, e * (0.2 - 0.85 * (1 - rock)) + shake * 0.07, 0, shake * 0.05);
  both(p, J.ARM_L, -0.35 * e, 0, 0.17 + e * 0.3);
  both(p, J.FORE_L, -0.24 - e * 1.2, 0, -e * 1.05);
  leg(p, J.THIGH_L, -0.25 * e, 0.45 * e, 0.12);
  leg(p, J.THIGH_R, -0.25 * e, 0.45 * e, -0.12);
  p[B.Y] = abs(shake) * 0.12;
}

/** @type {Pose} */
function bowPose(p, c) {
  idlePose(p, c);
  const e = envelope(c.t, 2.3, 0.45, 0.5);
  set(p, J.HIPS, e * 0.35);
  set(p, J.SPINE, e * 0.4);
  set(p, J.CHEST, e * 0.35);
  set(p, J.HEAD, e * 0.25);
  set(p, J.ARM_R, -0.75 * e, 0, -0.17 + e * 0.35);
  set(p, J.FORE_R, -0.24 - e * 1.35, 0, e * 0.7);
  set(p, J.ARM_L, 0.7 * e, 0, 0.17 + e * 0.75);
  // Hips tip forward, legs stay put: one foot slides back.
  set(p, J.THIGH_L, -0.35 * e - 0.12 * e, 0, 0.06);
  set(p, J.THIGH_R, -0.35 * e + 0.32 * e, 0, -0.06);
  set(p, J.SHIN_R, 0.2 * e);
  p[B.Z] = -0.7 * e;
}

/** @type {Pose} */
function pointPose(p, c) {
  idlePose(p, c);
  const e = envelope(c.t, 2.2, 0.16, 0.3);
  set(p, J.HIPS, 0, e * 0.2);
  set(p, J.CHEST, 0.08 * e, e * 0.32);
  set(p, J.HEAD, -0.05, -e * 0.45);
  set(p, J.ARM_R, -1.62 * e, 0, -0.17 + e * 0.1);
  set(p, J.FORE_R, -0.24 + e * 0.2);
  set(p, J.ARM_L, 0.35 * e, 0, 0.17 + e * 0.75);
  set(p, J.FORE_L, -0.24 - e * 0.5, 0, -e * 1.4);
  leg(p, J.THIGH_L, -0.05 - 0.35 * e, 0.07 + 0.4 * e, 0.1);
  leg(p, J.THIGH_R, 0.03 + 0.3 * e, 0.05, -0.1);
}

const ramp = (/** @type {number} */ t, /** @type {number} */ from, /** @type {number} */ to) => {
  const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return k * k * (3 - 2 * k);
};

/** @type {Pose} */
function broadcastPose(p, c) {
  const wind = 1 - ramp(c.t, 0, 0.16);
  const out = ramp(c.t, 0.1, 0.24);
  const over = Math.exp(-Math.max(0, c.t - 0.24) * 9) * Math.sin(Math.max(0, c.t - 0.24) * 26) * out;
  const hum = Math.sin(c.t * 43) * 0.006 * Math.min(1, c.t);
  both(p, J.ARM_L, 0, 0, (PI / 2) * out - wind * 0.12 + over * 0.12 + hum);
  both(p, J.FORE_L, 0, 0, -wind * 0.5);
  both(p, J.HAND_L);
  set(p, J.CHEST, -0.07 * out + 0.12 * wind);
  set(p, J.HEAD, -0.13 * out + 0.1 * wind);
  both(p, J.THIGH_L, -0.16 * wind, 0, 0.05 * out);
  both(p, J.SHIN_L, 0.3 * wind);
}

/** Arm's length: one hand out toward whoever is holding the camera, head tipped, pleased with the view. @type {Pose} */
function selfiePose(p, c) {
  idlePose(p, c);
  set(p, J.CHEST, 0.02, -0.16, 0.03);
  set(p, J.HEAD, -0.05, -0.1 + sin(c.t * 0.5) * 0.05, -0.2 + sin(c.t * 0.7) * 0.025);
  set(p, J.ARM_L, -1.12, 0.1, 0.62);
  set(p, J.FORE_L, -0.12, 0, 0);
}

/** @type {Record<string, { pose: Pose, length: number }>} length in seconds; Infinity loops until cancelled. */
export const EMOTE_POSES = {
  wave: { pose: wavePose, length: 2.4 },
  dance: { pose: dancePose, length: Infinity },
  clap: { pose: clapPose, length: 2.6 },
  sit: { pose: sitPose, length: Infinity },
  flip: { pose: flipPose, length: 1.15 },
  laugh: { pose: laughPose, length: 2.8 },
  bow: { pose: bowPose, length: 2.3 },
  point: { pose: pointPose, length: 2.2 },
  /** Signal mast: a breath in, arms snap out, chest up, and it holds. */
  selfie: { pose: selfiePose, length: Infinity },
  broadcast: { pose: broadcastPose, length: Infinity },
};
