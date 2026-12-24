import { createHash } from 'crypto';
import { openStore } from './store.js';

/**
 * Login-free identity. The browser keeps a random secret token in localStorage;
 * we only ever store its hash. The first 10 hex chars of that hash are the
 * public id (`pid`) other players see — safe to share, useless for signing in.
 *
 * @typedef {Object} Profile
 * @property {string} pid
 * @property {string} name
 * @property {number} dust - stardust wallet (spendable)
 * @property {number} xp - lifetime xp (never decreases)
 * @property {number} createdAt
 * @property {number} lastSeen
 * @property {Record<string, any>} ext - per-feature data, keyed by feature name
 */

const store = openStore('profiles', { profiles: /** @type {Record<string, Profile>} */ ({}) });

const TOKEN_RE = /^[a-zA-Z0-9_-]{16,64}$/;

/** XP needed to *reach* level n is 60·(n-1)·n. Keep in sync with levelForXp in public/modules/net.js. */
export function levelForXp(xp) {
  return Math.floor((1 + Math.sqrt(1 + xp / 15)) / 2);
}

/**
 * @param {unknown} token
 * @returns {Profile} persistent when the token is valid, otherwise a throwaway guest
 */
export function profileForToken(token) {
  const valid = typeof token === 'string' && TOKEN_RE.test(token);
  const now = Date.now();
  const seed = valid ? /** @type {string} */ (token) : `guest-${now}-${Math.random()}`;
  const key = createHash('sha256').update(seed).digest('hex');
  const existing = valid ? store.data.profiles[key] : undefined;
  if (existing) return existing;
  /** @type {Profile} */
  const profile = {
    pid: key.slice(0, 10),
    name: '',
    dust: 0,
    xp: 0,
    createdAt: now,
    lastSeen: now,
    ext: {},
  };
  if (valid) store.data.profiles[key] = profile;
  return profile;
}

export function saveProfiles() {
  store.save();
}

/** @returns {Profile | undefined} */
export function findProfileByPid(pid) {
  return Object.values(store.data.profiles).find((p) => p.pid === pid);
}

export function allProfiles() {
  return Object.values(store.data.profiles);
}

/** What the owner sees about themselves. */
export function publicWallet(profile) {
  return {
    pid: profile.pid,
    dust: profile.dust,
    xp: profile.xp,
    level: levelForXp(profile.xp),
  };
}

/** Below this, someone only took a quick look around. */
const DRIVE_BY_XP = 60;

/** Drop long-idle drive-by visitors so the file doesn't grow forever. */
export function pruneProfiles(maxIdleMs = 30 * 86_400_000) {
  const now = Date.now();
  for (const [key, p] of Object.entries(store.data.profiles)) {
    if (p.xp < DRIVE_BY_XP && now - p.lastSeen > maxIdleMs) delete store.data.profiles[key];
  }
  store.save();
}
