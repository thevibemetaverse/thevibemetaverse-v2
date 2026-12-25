// @ts-check
/** Where the Ward's people stand, once somebody writes them. World coordinates; `heading` as player yaw, 0 faces south (+z). */
import * as THREE from 'three';
import { CLUB } from '../../shared/ward.js';
import { UPPER, WARD } from './neon-ward-plan.js';

const at = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => new THREE.Vector3(WARD.x + x, y, WARD.z + z);

export const anchors = Object.freeze({
  /** On a crate round the side of the counter, apron off, not coming back in tonight. */
  cook: { position: at(-10, 0.1, 216), heading: 1.9 },
  /** Left of the red door. */
  door: { position: at(-29, UPPER, -152.6), heading: 0.35 },
  /** Behind the booth. */
  dj: { position: at(CLUB.floor.x - WARD.x, 4.3, -263.5), heading: 0 },
  /** Under the line at the mouth of the avenue, looking at a road with nothing on it. */
  racer: { position: at(80, 0.1, 6), heading: 1.57 },
});

/** Names npc-cast.js might use for the same person. */
const ROLES = { cook: ['cook'], door: ['door', 'doorPerson', 'bouncer', 'clubDoor'], dj: ['dj', 'DJ'], racer: ['racer'] };

/** @type {{ update?: (delta: number) => void }[]} */
const cast = [];

/** The people agent's files may not be here yet: then the anchors stay empty. @returns {Promise<string[]>} roles filled */
export async function initCast(/** @type {THREE.Group} */ root) {
  /** @type {any} */ let npc;
  /** @type {any} */ let list;
  try {
    [npc, list] = await Promise.all([import('../npc.js'), import('../npc-cast.js')]);
  } catch {
    return [];
  }
  const all = { ...list, ...(list.CAST ?? list.cast ?? list.default ?? {}) };
  const filled = [];
  for (const [role, names] of Object.entries(ROLES)) {
    const def = names.map((n) => all[n] ?? all[n.toUpperCase()]).find(Boolean);
    if (!def) continue;
    const who = npc.createNpc({ ...def, ...anchors[/** @type {keyof typeof anchors} */ (role)] });
    root.add(who.group);
    cast.push(who);
    filled.push(role);
  }
  return filled;
}

export function updateCast(/** @type {number} */ delta) {
  for (const who of cast) who.update?.(delta);
}
