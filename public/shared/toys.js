// @ts-check
/** Three things to mess about with, agreed on by browser and server. */
import { WARD } from './ward.js';

// -- A ball that isn't finished. Every touch before it lands gives it another side. --

export const BALL = Object.freeze({ x: -110, z: 205, r: 4.4, leash: 42, sides: 20, gravity: 34, sunSeconds: 45, sunHeight: 30 });
/** @typedef {{ x: number, y: number, z: number, vx: number, vy: number, vz: number }} Moving */

/** Both ends run the same few sums, so the ball is in the same place for everyone. @param {Moving} b @returns {boolean} it hit the grass */
export function stepBall(b, /** @type {number} */ dt) {
  b.vy -= BALL.gravity * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  let landed = false;
  if (b.y <= BALL.r) {
    b.y = BALL.r;
    landed = b.vy < -6;
    b.vy = landed ? -b.vy * 0.58 : 0;
  }
  const drag = Math.exp(-(b.y <= BALL.r + 0.05 ? 0.9 : 0.12) * dt);
  b.vx *= drag;
  b.vz *= drag;
  // It never gets away from the lawn: past the edge of it, it's leaning on a wind.
  const dx = b.x - BALL.x;
  const dz = b.z - BALL.z;
  const out = Math.hypot(dx, dz);
  if (out > BALL.leash) {
    const n = (b.vx * dx + b.vz * dz) / out;
    const push = (n > 0 ? n * 1.7 : 0) + (out - BALL.leash) * dt * 4;
    b.vx -= (dx / out) * push;
    b.vz -= (dz / out) * push;
  }
  return landed;
}
export const ballRests = (/** @type {Moving} */ b) => b.y <= BALL.r + 0.05 && Math.hypot(b.vx, b.vz) < 0.4 && Math.abs(b.vy) < 1;

/** Somebody ran into it, or got their head under it. @param {Moving} b @param {{ x: number, y: number, z: number }} p feet @param {{ x: number, y: number, z: number }} v */
export function kickBall(b, p, v) {
  const dx = b.x - p.x;
  const dz = b.z - p.z;
  const d = Math.hypot(dx, dz) || 1;
  const run = Math.hypot(v.x, v.z);
  if (b.y > p.y + 7) {
    b.vx = v.x * 0.3 + dx * 1.3;
    b.vz = v.z * 0.3 + dz * 1.3;
    b.vy = 42 + Math.max(0, v.y) * 0.3;
  } else {
    const go = 6 + run * 0.62;
    b.vx = (dx / d) * go;
    b.vz = (dz / d) * go;
    b.vy = 16 + run * 0.42;
  }
}

// -- A plank over a cable drum, with a fridge on one end. --

/** Ends are +1 (east, nobody's) and -1 (the fridge's). */
export const PLANK = Object.freeze({ x: WARD.x - 28, z: WARD.z + 50, half: 17, pivot: 3.1, wide: 2.6, seat: 14, gravity: 70, hardest: 125 });
/** How fast the other end throws you. */
export const thrown = (/** @type {number} */ landing) => (landing < 20 ? 24 : Math.min(PLANK.hardest, landing * 0.95 + 18));

// -- A row of front doors, one short. --

const DOORS_AT = { r: 305, from: 0.95, to: 1.736 };
export const DOORS = Object.freeze({ count: 37, gap: 25, step: 0.21, reach: 6.5, openSeconds: 16, height: 10, width: 5.6 });
// Along the east rim of the Green, where the grass stops.
/** Where door `i` stands; `turn` faces along the row. */
export function doorAt(/** @type {number} */ i) {
  const a = DOORS_AT.from + ((DOORS_AT.to - DOORS_AT.from) * i) / (DOORS.count - 1);
  return { x: Math.sin(a) * DOORS_AT.r, z: Math.cos(a) * DOORS_AT.r, turn: Math.atan2(Math.cos(a), -Math.sin(a)) };
}
