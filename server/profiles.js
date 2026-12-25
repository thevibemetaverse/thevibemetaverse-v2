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

const store = openStore('profiles', {
  profiles: /** @type {Record<string, Profile>} */ ({}),
  /** Browsers signed in to an account: token hash → profile key. */
  links: /** @type {Record<string, string>} */ ({}),
});

// One damaged entry shouldn't cost anyone else theirs.
for (const [key, p] of Object.entries(store.data.profiles)) {
  if (!p || typeof p !== 'object' || !/^[0-9a-f]{64}$/.test(key)) {
    delete store.data.profiles[key];
    continue;
  }
  const now = Date.now();
  const number = (v, other) => (Number.isFinite(v) ? v : other);
  Object.assign(p, {
    pid: key.slice(0, 10), name: typeof p.name === 'string' ? p.name : '', dust: number(p.dust, 0), xp: number(p.xp, 0),
    createdAt: number(p.createdAt, now), lastSeen: number(p.lastSeen, now), ext: p.ext && typeof p.ext === 'object' && !Array.isArray(p.ext) ? p.ext : {},
  });
  // Whoever has a home from before is kept for good, however long they stay away.
  if (p.ext.plots?.stash) p.ext.keep = true;
}

const TOKEN_RE = /^[a-zA-Z0-9_-]{16,64}$/;

/** XP needed to *reach* level n is 60·(n-1)·n. Keep in sync with levelForXp in public/modules/net.js. */
export function levelForXp(xp) {
  return Math.floor((1 + Math.sqrt(1 + xp / 15)) / 2);
}

const hashToken = (/** @type {string} */ token) => createHash('sha256').update(token).digest('hex');

/** Which profile a browser's token opens, or '' for a token we can't store. @param {unknown} token */
export function tokenKey(token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return '';
  const key = hashToken(token);
  return store.data.links[key] ?? key;
}

/** Make this browser's token open another profile. Its own profile stays, for when it signs out. */
export function linkToken(/** @type {string} */ token, /** @type {string} */ key) {
  const own = hashToken(token);
  if (own === key) delete store.data.links[own];
  else store.data.links[own] = key;
  store.save();
}

/** @returns {boolean} whether it was linked */
export function unlinkToken(/** @type {string} */ token) {
  const own = hashToken(token);
  if (!store.data.links[own]) return false;
  delete store.data.links[own];
  store.save();
  return true;
}

/**
 * @param {unknown} token
 * @returns {Profile} persistent when the token is valid, otherwise a throwaway guest
 */
export function profileForToken(token) {
  const valid = typeof token === 'string' && TOKEN_RE.test(token);
  const now = Date.now();
  const seed = valid ? /** @type {string} */ (token) : `guest-${now}-${Math.random()}`;
  const key = tokenKey(token) || hashToken(seed);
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

/** Drop long-idle drive-by visitors so the file doesn't grow forever. `ext.keep` marks anyone with a home or an account. */
export function pruneProfiles(maxIdleMs = 30 * 86_400_000) {
  const now = Date.now();
  for (const [key, p] of Object.entries(store.data.profiles)) {
    if (!p.ext.keep && p.xp < DRIVE_BY_XP && now - p.lastSeen > maxIdleMs) delete store.data.profiles[key];
  }
  store.save();
}
