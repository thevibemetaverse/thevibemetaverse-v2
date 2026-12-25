// @ts-check
/**
 * Juno's run, agreed on by browser and server: from the chalk on her corner, up over the roofs, past the lamp by the
 * sofa, and down the canal to the last lamp, which is dead until somebody brings it a light. World coordinates.
 */
import { WARD } from './ward.js';

const at = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => ({ x: WARD.x + x, y, z: WARD.z + z });
export const START = Object.freeze({ ...at(73, 0, 3), nx: -0.711, nz: -0.703, half: 9 });
/** The lamp on an extension lead. Pass close and some of it comes with you. */
export const FLAME = Object.freeze({ ...at(58.6, 110.5, 104.4), reach: 15 });
export const LAST = Object.freeze({ ...at(-436, 0, 19), reach: 11 });

/** Same as the ghost on the dry track: `{ time, path: [x,y,z, …] }`, one sample every STEP seconds. */
export const STEP = 0.1;
export const LONGEST = 180;
/** Nobody does it in less. */
export const SHORTEST = 14;
/** Rows of chalk. */
export const ROWS = 7;
export const GHOSTS = 3;
