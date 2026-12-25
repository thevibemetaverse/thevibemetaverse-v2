// @ts-check
/**
 * Messages people leave on the ground for whoever comes next, and the last steps they took before writing them.
 * Both sides need the limits and the way steps are packed.
 *
 * @typedef {{ x: number, y: number, z: number, ry: number, flags: number, moving: boolean, emote: string }} Step
 */

export const NOTE_CHARS = 80;
export const NOTES_EACH = 10;
/** Two marks are never closer than this. */
export const NOTE_GAP = 7;
/** Close enough to read one. */
export const NOTE_REACH = 9;
/** From here on, you see its writer arrive; the server hands the words over a little further out. */
export const GHOST_REACH = 40;
export const NOTE_ASK_REACH = 70;
/** Marks are lit this far off. */
export const NOTE_SEEN = 380;
export const NOTE_DAYS = 30;
/** Every thank-you keeps a message up this much longer, to a limit. */
export const THANKS_DAYS = 7;
export const NOTE_DAYS_MOST = 90;

/** Time between two steps, and how many are kept: twelve seconds of doing something. */
export const STEP_MS = 200;
export const MAX_STEPS = 60;
/** Steps further from the message than this are left out: it's how they came to it, not where they've been. */
export const TRAIL_REACH = 100;

/** Position in this list is what's saved, so only ever add to the end. */
const EMOTES = ['', 'wave', 'dance', 'clap', 'sit', 'flip', 'laugh', 'bow', 'point', 'broadcast', 'chair', 'rest'];
const STEP_BYTES = 9;
/** Sixteenths of a unit. */
const FINE = 16;
const MOVING = 128;
const TURN = Math.PI * 2;

/** @param {Step[]} steps @param {{ x: number, y: number, z: number }} at @returns {string} */
export function packSteps(steps, at) {
  const bytes = new DataView(new ArrayBuffer(steps.length * STEP_BYTES));
  const near = (/** @type {number} */ v) => Math.max(-32768, Math.min(32767, Math.round(v * FINE)));
  steps.forEach((s, i) => {
    const o = i * STEP_BYTES;
    bytes.setInt16(o, near(s.x - at.x));
    bytes.setInt16(o + 2, near(s.y - at.y));
    bytes.setInt16(o + 4, near(s.z - at.z));
    bytes.setUint8(o + 6, Math.round((((s.ry % TURN) + TURN) % TURN) / TURN * 256) & 255);
    bytes.setUint8(o + 7, (s.flags & 127) | (s.moving ? MOVING : 0));
    bytes.setUint8(o + 8, Math.max(0, EMOTES.indexOf(s.emote)));
  });
  return btoa(String.fromCharCode(...new Uint8Array(bytes.buffer)));
}

/** @param {string} packed @param {{ x: number, y: number, z: number }} at @returns {Step[]} */
export function unpackSteps(packed, at) {
  const bytes = new DataView(Uint8Array.from(atob(packed), (c) => c.charCodeAt(0)).buffer);
  return Array.from({ length: Math.floor(bytes.byteLength / STEP_BYTES) }, (_, i) => {
    const o = i * STEP_BYTES;
    const how = bytes.getUint8(o + 7);
    return {
      x: at.x + bytes.getInt16(o) / FINE, y: at.y + bytes.getInt16(o + 2) / FINE, z: at.z + bytes.getInt16(o + 4) / FINE,
      ry: bytes.getUint8(o + 6) / 256 * TURN, flags: how & 127, moving: (how & MOVING) !== 0, emote: EMOTES[bytes.getUint8(o + 8)] ?? '',
    };
  });
}

/** The end of a walk: everything after the last time they were far from where they stopped. @param {Step[]} steps @param {{ x: number, z: number }} at */
export function lastSteps(steps, at) {
  const far = steps.findLastIndex((s) => Math.hypot(s.x - at.x, s.z - at.z) > TRAIL_REACH);
  return steps.slice(far + 1).slice(-MAX_STEPS);
}
