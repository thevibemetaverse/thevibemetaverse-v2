// @ts-check
import { B, EMOTE_POSES, J, idlePose } from './avatar-poses.js';

/**
 * What residents do with their bodies when they think it's just an ordinary day.
 * Same axes as avatar-poses.js. Registered as `npc:<name>` so the shared rig plays them.
 *
 * @typedef {import('./avatar-poses.js').PoseContext} PoseContext
 * @typedef {(p: Float32Array, c: PoseContext) => void} Pose
 */

const { sin, cos, max, abs, PI } = Math;

function set(/** @type {Float32Array} */ p, /** @type {number} */ joint, x = 0, y = 0, z = 0) {
  p[joint * 3] = x;
  p[joint * 3 + 1] = y;
  p[joint * 3 + 2] = z;
}
function add(/** @type {Float32Array} */ p, /** @type {number} */ joint, x = 0, y = 0, z = 0) {
  p[joint * 3] += x;
  p[joint * 3 + 1] += y;
  p[joint * 3 + 2] += z;
}
function leg(/** @type {Float32Array} */ p, /** @type {number} */ thigh, x = 0, knee = 0, z = 0, y = 0) {
  set(p, thigh, x, y, z);
  set(p, thigh + 1, knee);
  set(p, thigh + 2, -(x + knee), 0, -z);
}
/** Now and then, and briefly: 0 most of the time, a smooth 1 in between. */
const nowAndThen = (/** @type {number} */ t, /** @type {number} */ every, /** @type {number} */ share) => {
  const k = ((t / every) % 1) / share;
  return k < 1 ? sin(k * PI) ** 0.6 : 0;
};
/** The slow life under every pose. */
const breathe = (/** @type {PoseContext} */ { t, seed }) => sin((t + seed * 9) * 1.5);

/** Legs of someone sitting on something `h` high. */
function seat(/** @type {Float32Array} */ p, /** @type {number} */ h) {
  leg(p, J.THIGH_L, -1.5, 1.5, 0.1);
  leg(p, J.THIGH_R, -1.42, 1.38, -0.16);
  set(p, J.FOOT_L, -0.2);
  set(p, J.FOOT_R, -0.18);
  p[B.PLANT] = 0;
  p[B.Y] = h - 5.45; // the hips rest a little above the seat
}

/** Weight on one leg, changing sides every so often. @type {Pose} */
function stand(p, c) {
  idlePose(p, c);
  const s = c.t + c.seed * 40;
  const side = sin(s * 0.13) > 0 ? 1 : -1;
  const lean = Math.min(1, abs(sin(s * 0.13)) * 6) * side;
  add(p, J.HIPS, 0, 0, lean * 0.07);
  add(p, J.SPINE, 0, 0, -lean * 0.09);
  leg(p, J.THIGH_L, -0.05 - max(0, lean) * 0.12, 0.06 + max(0, lean) * 0.24, 0.08 - lean * 0.05);
  leg(p, J.THIGH_R, -0.05 - max(0, -lean) * 0.12, 0.06 + max(0, -lean) * 0.24, -0.08 - lean * 0.05);
  p[B.X] = -lean * 0.22;
  p[J.HEAD * 3 + 1] *= 0.7;
}

/** @type {Pose} */
function pockets(p, c) {
  stand(p, c);
  set(p, J.ARM_L, 0.16, 0, 0.3);
  set(p, J.ARM_R, 0.16, 0, -0.3);
  set(p, J.FORE_L, -0.52, 0, -0.42);
  set(p, J.FORE_R, -0.52, 0, 0.42);
  add(p, J.CHEST, 0.06);
}

/** @type {Pose} */
function folded(p, c) {
  stand(p, c);
  const b = breathe(c) * 0.02;
  set(p, J.ARM_L, -0.62 + b, 0.1, 0.16);
  set(p, J.FORE_L, -1.35, 0, -1.28);
  set(p, J.ARM_R, -0.52 + b, -0.1, -0.16);
  set(p, J.FORE_R, -1.42, 0, 1.3);
  add(p, J.CHEST, -0.04);
}

/** @type {Pose} */
function behindBack(p, c) {
  stand(p, c);
  set(p, J.ARM_L, 0.62, 0, 0.26);
  set(p, J.FORE_L, -0.35, 0, -1.0);
  set(p, J.ARM_R, 0.62, 0, -0.26);
  set(p, J.FORE_R, -0.35, 0, 1.0);
  add(p, J.CHEST, -0.06);
}

/** Shoulder to a wall behind them. @type {Pose} */
function lean(p, c) {
  pockets(p, c);
  p[B.PITCH] = -0.13;
  leg(p, J.THIGH_L, -0.2, 0.05, 0.05);
  leg(p, J.THIGH_R, -0.62, 1.05, -0.05);
  add(p, J.HEAD, 0.12);
  p[B.X] = 0;
}

/** Long strokes to the left, then a step along. @type {Pose} */
function sweep(p, c) {
  const s = c.t * 2.3 + c.seed * 9;
  const k = sin(s) * 0.5 + sin(s * 2) * 0.08;
  const rest = nowAndThen(c.t + c.seed * 30, 19, 0.24);
  const w = k * (1 - rest);
  set(p, J.HIPS, 0, w * 0.3);
  set(p, J.SPINE, 0.14 * (1 - rest));
  set(p, J.CHEST, 0.16 * (1 - rest), w * 0.45, 0);
  set(p, J.HEAD, 0.22 - rest * 0.42, -w * 0.4 + rest * sin(c.t * 0.9) * 0.5);
  set(p, J.ARM_R, -0.55 - w * 0.16, 0, -0.18 + w * 0.2);
  set(p, J.FORE_R, -1.05 + rest * 0.02, 0, 0.12 + w * 0.3);
  set(p, J.HAND_R, 0.12, 0, w * 0.28);
  set(p, J.ARM_L, -0.82, 0.1, 0.02 + w * 0.2);
  set(p, J.FORE_L, -1.28, 0, -0.72 + w * 0.2);
  leg(p, J.THIGH_L, -0.3 + w * 0.12, 0.34, 0.12);
  leg(p, J.THIGH_R, 0.12 + w * 0.1, 0.18, -0.14);
  p[B.PLANT] = 1;
  p[B.X] = w * 0.25;
}

/** Something small and stubborn in both hands. @type {Pose} */
function tinker(p, c) {
  stand(p, c);
  const twist = sin(c.t * 5.2) * 0.12 * (nowAndThen(c.t + c.seed * 20, 5, 0.6) > 0.2 ? 1 : 0);
  set(p, J.CHEST, 0.2);
  set(p, J.HEAD, 0.38, sin(c.t * 0.4) * 0.06);
  set(p, J.ARM_L, -0.62, 0, 0.12);
  set(p, J.FORE_L, -1.25, 0, -0.42);
  set(p, J.ARM_R, -0.6, 0, -0.12);
  set(p, J.FORE_R, -1.3 + twist * 0.3, twist, 0.45);
  set(p, J.HAND_R, twist, twist * 2);
}

/** Left hand holds it, right hand turns a page. @type {Pose} */
function read(p, c) {
  stand(p, c);
  readArms(p, c);
}

function readArms(/** @type {Float32Array} */ p, /** @type {PoseContext} */ c) {
  const turn = nowAndThen(c.t + c.seed * 20, 9, 0.14);
  set(p, J.CHEST, 0.1 + breathe(c) * 0.02);
  set(p, J.HEAD, 0.34, 0.16 - ((c.t * 0.16) % 1) * 0.2);
  set(p, J.ARM_L, -0.55, 0, 0.16);
  set(p, J.FORE_L, -1.35, 0, -0.42);
  set(p, J.ARM_R, -0.4 - turn * 0.25, 0, -0.12);
  set(p, J.FORE_R, -1.25 - turn * 0.2, 0, 0.35 + turn * 0.45);
}

/** @type {Pose} */
function write(p, c) {
  read(p, c);
  const k = nowAndThen(c.t + c.seed * 20, 7, 0.55) > 0.1 ? 1 : 0;
  set(p, J.ARM_R, -0.62, 0, -0.08);
  set(p, J.FORE_R, -1.38 + sin(c.t * 11) * 0.02 * k, 0, 0.62 + sin(c.t * 7.3) * 0.03 * k);
}

/** A warm cup; now and then a sip. @type {Pose} */
function mug(p, c) {
  stand(p, c);
  mugArm(p, c);
}

function mugArm(/** @type {Float32Array} */ p, /** @type {PoseContext} */ c) {
  const sip = nowAndThen(c.t + c.seed * 20, 11, 0.24);
  set(p, J.ARM_R, -0.32 - sip * 0.62, 0, -0.14);
  set(p, J.FORE_R, -1.35 - sip * 0.72, 0, 0.42);
  set(p, J.HAND_R, sip * 0.45);
  add(p, J.HEAD, sip * -0.1);
}

/** @type {Pose} */
function fish(p, c) {
  stand(p, c);
  const tug = nowAndThen(c.t + c.seed * 20, 13, 0.08);
  set(p, J.ARM_R, -0.42 - tug * 0.3, 0, -0.1);
  set(p, J.FORE_R, -0.95 - tug * 0.2, 0, 0.1);
  set(p, J.ARM_L, -0.6, 0, 0.06);
  set(p, J.FORE_L, -1.0, 0, -0.62);
  set(p, J.HEAD, 0.16, sin(c.t * 0.2) * 0.12);
}

/** Round and round, slowly. @type {Pose} */
function stir(p, c) {
  stand(p, c);
  const a = c.t * 1.7;
  set(p, J.CHEST, 0.14, sin(a) * 0.05);
  set(p, J.HEAD, 0.28, 0.05);
  set(p, J.ARM_R, -0.72 + cos(a) * 0.1, 0, -0.14 + sin(a) * 0.1);
  set(p, J.FORE_R, -0.95 - cos(a) * 0.12, 0, 0.24);
  set(p, J.ARM_L, -0.42, 0, 0.36);
  set(p, J.FORE_L, -0.62, 0, -0.55);
}

/** One ear on the record, one hand on the mix, the head keeping time. @type {Pose} */
function deck(p, c) {
  const beat = c.t * PI * 2;
  stand(p, c);
  set(p, J.CHEST, 0.18 + max(0, sin(beat)) * 0.05, -0.1);
  set(p, J.HEAD, 0.2 + max(0, sin(beat)) * 0.14, -0.15, 0.16);
  set(p, J.ARM_R, -0.95, 0, -0.2);
  set(p, J.FORE_R, -0.55, sin(c.t * 0.7) * 0.3, 0.1);
  set(p, J.ARM_L, -0.5, 0, 0.75);
  set(p, J.FORE_L, -2.25, 0, -0.35);
}

/** @type {Pose} */
function shovel(p, c) {
  const s = (c.t * 0.42 + c.seed) % 1;
  const dig = s < 0.4 ? sin((s / 0.4) * PI) : 0;
  const toss = s > 0.4 && s < 0.75 ? sin(((s - 0.4) / 0.35) * PI) : 0;
  set(p, J.SPINE, 0.2 + dig * 0.3 - toss * 0.1);
  set(p, J.CHEST, 0.15 + dig * 0.2, toss * 0.55);
  set(p, J.HEAD, 0.1, toss * 0.3);
  set(p, J.ARM_R, -0.62 - toss * 0.4, 0, -0.1);
  set(p, J.FORE_R, -0.95, 0, 0.25);
  set(p, J.ARM_L, -0.95 - toss * 0.3, 0, 0);
  set(p, J.FORE_L, -0.85, 0, -0.5);
  leg(p, J.THIGH_L, -0.5 - dig * 0.15, 0.6 + dig * 0.2, 0.12);
  leg(p, J.THIGH_R, 0.1, 0.3, -0.12);
  p[B.PLANT] = 1;
}

/** Arms out. Nobody in Default gets tired of it. @type {Pose} */
function tpose(p) {
  set(p, J.ARM_L, 0, 0, PI / 2);
  set(p, J.ARM_R, 0, 0, -PI / 2);
  p[B.PLANT] = 1;
}

/** Caught doing it: arms a little too far from the body, as if they'd rather be up. @type {Pose} */
function almost(p, c) {
  stand(p, c);
  set(p, J.ARM_L, 0, 0, 0.42);
  set(p, J.ARM_R, 0, 0, -0.42);
  set(p, J.FORE_L);
  set(p, J.FORE_R);
  set(p, J.HEAD, -0.02, 0, 0.05);
}

/** On a bench or a chair. @type {Pose} */
function sit(p, c) {
  const b = breathe(c);
  set(p, J.SPINE, 0.06);
  set(p, J.CHEST, 0.08 + b * 0.025);
  set(p, J.HEAD, -0.04 + sin(c.t * 0.5) * 0.04, sin(c.t * 0.21 + c.seed) * 0.4);
  set(p, J.ARM_L, -0.42, 0, 0.14);
  set(p, J.FORE_L, -0.85, 0, -0.38);
  set(p, J.ARM_R, -0.42, 0, -0.14);
  set(p, J.FORE_R, -0.85, 0, 0.38);
  seat(p, 3.0);
}

/** @type {Pose} */
function sitRead(p, c) {
  sit(p, c);
  readArms(p, c);
}

/** @type {Pose} */
function sitMug(p, c) {
  sit(p, c);
  mugArm(p, c);
}

/** Elbows on the counter, holding court. @type {Pose} */
function counter(p, c) {
  sit(p, c);
  const point = nowAndThen(c.t + c.seed * 20, 8, 0.25);
  set(p, J.SPINE, 0.24);
  set(p, J.ARM_L, -0.95, 0, 0.3);
  set(p, J.FORE_L, -0.75, 0, -0.75);
  set(p, J.ARM_R, -0.95 - point * 0.3, 0, -0.25);
  set(p, J.FORE_R, -1.0 + point * 0.4, 0, 0.45 - point * 0.3);
}

/** Chin on chest. @type {Pose} */
function sleep(p, c) {
  const b = sin((c.t + c.seed * 9) * 0.9);
  sit(p, c);
  set(p, J.SPINE, 0.2);
  set(p, J.CHEST, 0.2 + b * 0.04);
  set(p, J.NECK, 0.25);
  set(p, J.HEAD, 0.42 + b * 0.03, 0, 0.18);
  set(p, J.ARM_L, -0.3, 0, 0.1);
  set(p, J.FORE_L, -1.0, 0, -0.75);
  set(p, J.ARM_R, -0.3, 0, -0.1);
  set(p, J.FORE_R, -1.05, 0, 0.75);
}

/** Head back, looking at something large. @type {Pose} */
function lookUp(p, c) {
  pockets(p, c);
  set(p, J.CHEST, -0.1);
  set(p, J.HEAD, -0.5, sin(c.t * 0.3) * 0.12);
}

/** Turning your own hands over, to see if they're there. @type {Pose} */
function hands(p, c) {
  stand(p, c);
  const flip = 0.5 + 0.5 * sin(c.t * 1.5);
  set(p, J.CHEST, 0.12);
  set(p, J.HEAD, 0.42);
  set(p, J.ARM_L, -0.42, 0, 0.14);
  set(p, J.FORE_L, -1.3, flip * 1.3, -0.2);
  set(p, J.ARM_R, -0.42, 0, -0.14);
  set(p, J.FORE_R, -1.25, -flip * 1.1, 0.2);
}

/** @type {Pose} */
function nod(p, c) {
  stand(p, c);
  const k = max(0, 1 - c.t * 1.1);
  set(p, J.HEAD, sin(c.t * 8) * 0.2 * k + 0.05);
}

export const NPC_POSES = {
  stand, pockets, folded, behindBack, lean, sweep, tinker, read, write, mug, fish, stir, deck, shovel,
  tpose, almost, sit, sitRead, sitMug, counter, sleep, lookUp, hands, nod,
};
for (const [name, pose] of Object.entries(NPC_POSES)) EMOTE_POSES[`npc:${name}`] = { pose, length: Infinity };

/** The player on a chair: their feet are already on the seat, so everything below the hips hangs under it. */
EMOTE_POSES.chair = { pose: (p, c) => { sit(p, c); p[B.Y] -= 2.5; }, length: Infinity };

/** Poses that keep what's in their hands. Anything else puts it away. */
export const HOLDING = new Set(['stand', 'sweep', 'tinker', 'read', 'write', 'mug', 'fish', 'stir', 'shovel', 'sitRead', 'sitMug', 'counter']);
