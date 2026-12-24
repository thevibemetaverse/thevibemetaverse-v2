// @ts-check
import { onNet, sendNet } from './net.js';
import { emit } from './bus.js';

/**
 * Who you follow and who you've muted. Friends live on the server (by public id);
 * mutes stay in this browser. Emits `relations` whenever either changes.
 *
 * @typedef {{ pid: string, name: string, mutual: boolean, level: number, lastSeen: number }} Friend
 */

const MUTED_KEY = 'vibe:muted';
const MAX_MUTED = 500;

/** @type {Map<string, Friend>} */
export const friends = new Map();
/** People who added you and are waiting. @type {Map<string, { pid: string, name: string }>} */
export const asks = new Map();

const muted = loadMuted();

function loadMuted() {
  try {
    const list = JSON.parse(localStorage.getItem(MUTED_KEY) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((p) => typeof p === 'string') : []);
  } catch {
    return new Set();
  }
}

/** @param {string} pid */
export const isMuted = (pid) => muted.has(pid);

/** @param {string} pid @param {boolean} on */
export function setMuted(pid, on) {
  if (!pid) return;
  if (on) muted.add(pid);
  else muted.delete(pid);
  try {
    localStorage.setItem(MUTED_KEY, JSON.stringify([...muted].slice(-MAX_MUTED)));
  } catch {
    /* storage blocked: the mute lasts for this visit */
  }
  emit('relations');
}

/** @param {string} pid @param {boolean} on */
export function setFriend(pid, on) {
  return sendNet({ type: 'friend', pid, on });
}

/** @param {{ friends?: Friend[], asks?: Array<{ pid: string, name: string }> }} msg */
function replaceAll(msg) {
  friends.clear();
  asks.clear();
  for (const f of msg.friends ?? []) friends.set(f.pid, f);
  for (const a of msg.asks ?? []) asks.set(a.pid, a);
  emit('relations');
}

export function initRelations() {
  onNet('welcome', replaceAll);
  onNet('friends', replaceAll);
}
