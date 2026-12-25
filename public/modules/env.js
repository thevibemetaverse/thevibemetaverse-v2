// @ts-check
import * as THREE from 'three';
import { DAY_LENGTH_MS } from './constants.js';
import { serverNow } from './net.js';
import { eveningAhead, isDay } from '../shared/evening.js';

/**
 * Shared time of day, derived from the server clock so everyone sees the same sky.
 * Read-only for everyone except updateEnv().
 *
 * phase: 0 sunrise · 0.25 noon · 0.5 sunset · 0.75 midnight (nights are shortened)
 */
export const env = {
  phase: 0.15,
  /** 0 in full daylight, 1 in deep night. */
  night: 0,
  /** The same by the shared clock, for what isn't only looked at: panels, fish, storms. */
  clockNight: 0,
  /** Peaks at 1 around sunrise and sunset. */
  golden: 0,
  /** Unit vector toward the sun (below the horizon at night). */
  sunDir: new THREE.Vector3(0.5, 0.7, 0.3).normalize(),
  /** Unit vector toward the moon. */
  moonDir: new THREE.Vector3(0, -1, 0),
  /** Seconds, wrapped at 1000 so it stays precise as a GLSL float. */
  shaderTime: 0,
  /** 0 on loaded ground, 1 out where nothing has loaded. Set by land.js. */
  unloaded: 0,
  /** 0 in the open world, 1 deep in Neon Ward, where it is always 3 a.m. Set by regions/neon-ward-skyline.js. */
  gloom: 0,
  /** 1 while the opening picture holds: flat noon light from behind the camera. Set by opening.js. */
  staged: 0,
};

/** Fraction of the cycle that is daytime. */
const DAY_SHARE = 0.64;
let debugPhase = Number.parseFloat(new URLSearchParams(location.search).get('time') ?? '');
/** Pin the time of day, or let it run again with NaN. For screenshots and film. @param {number} phase */
export const setPhase = (phase) => { debugPhase = phase; };

/** One player's own evening: when it began, on both clocks. NaN when there's none. */
const evening = { at: NaN, from: 0 };
/** Let evening come early, for this player only; it gives way by itself. Returns whether it was light enough to. */
export function bringEvening() {
  if (env.staged > 0 || env.gloom > 0.5 || !isDay(clockPhase)) return false;
  evening.at = performance.now();
  evening.from = clockPhase;
  return true;
}
let clockPhase = 0.15;

const nightAt = (/** @type {number} */ h) => 1 - THREE.MathUtils.smoothstep(h, -0.22, 0.12);
function placeSun(/** @type {number} */ phase) {
  const a = phase * Math.PI * 2;
  // At noon the sun stands in the south, behind anyone facing the landmarks. Toward the horizon it swings north,
  // so sunrise and sunset happen behind them.
  // It never climbs far above 45 degrees: light that rakes across the ground is what gives it shape.
  env.sunDir.set(Math.cos(a) * 0.85, Math.sin(a) * 0.62, 0.62 - 1.25 * Math.cos(a) ** 2).normalize();
  env.moonDir.set(-Math.cos(a) * 0.85, -Math.sin(a) * 0.45, -0.75).normalize();
}

/** Call once per frame before anything that reads `env`. */
export function updateEnv() {
  const t = serverNow();
  const raw = Number.isFinite(debugPhase) ? debugPhase : (t % DAY_LENGTH_MS) / DAY_LENGTH_MS;
  // ?time= pins the phase directly; the live cycle stretches day and compresses night.
  env.phase = Number.isFinite(debugPhase)
    ? debugPhase % 1
    : raw < DAY_SHARE
      ? (raw / DAY_SHARE) * 0.5
      : 0.5 + ((raw - DAY_SHARE) / (1 - DAY_SHARE)) * 0.5;

  clockPhase = env.phase;
  placeSun(clockPhase);
  env.clockNight = Math.max(nightAt(env.sunDir.y), env.gloom);
  if (!Number.isNaN(evening.at)) {
    const ahead = eveningAhead(clockPhase, evening.from, (performance.now() - evening.at) / 1000);
    if (ahead > 0) placeSun(env.phase = clockPhase + ahead);
    else if (performance.now() > evening.at + 1000) evening.at = NaN;
  }
  if (env.staged > 0) {
    env.phase = 0.2;
    env.sunDir.set(0.42, 0.72, 0.55).normalize();
  }
  const h = env.sunDir.y;
  env.night = nightAt(h);
  env.golden = Math.exp(-((h / 0.2) ** 2)) * (1 - env.gloom);
  env.night = Math.max(env.night, env.gloom);
  env.shaderTime = (performance.now() / 1000) % 1000;
}
