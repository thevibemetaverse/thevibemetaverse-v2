import { createHash } from 'crypto';
import { publicName } from './names.js';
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
    pid: key.slice(0, 10), name: typeof p.name === 'string' ? publicName(p.name, 20) ?? '' : '', dust: number(p.dust, 0), xp: number(p.xp, 0),
    createdAt: number(p.createdAt, now), lastSeen: number(p.lastSeen, now), ext: p.ext && typeof p.ext === 'object' && !Array.isArray(p.ext) ? p.ext : {},
  });
  // Whoever has a home from before is kept for good, however long they stay away.
  if (p.ext.plots?.stash) p.ext.keep = true;
}

/** Public id → profile key. */
const keyOfPid = new Map(Object.entries(store.data.profiles).map(([key, p]) => [p.pid, key]));

/** People who only looked in are forgotten oldest first past this many, so a script can't fill the disk with them. */
const MAX_PASSERSBY = Number(process.env.MAX_PASSERSBY) || 20_000;
/** An account can be open in this many browsers; the one signed in longest ago gives way. */
const MAX_LINKS = 20;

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
  else {
    const others = Object.keys(store.data.links).filter((t) => store.data.links[t] === key && t !== own);
    for (const t of others.slice(0, Math.max(0, others.length - MAX_LINKS + 1))) delete store.data.links[t];
    store.data.links[own] = key;
  }
  store.save();
}

/** Sign every browser out of an account except this one. */
export function unlinkOthers(/** @type {string} */ key, /** @type {string} */ token) {
  const own = hashToken(token);
  for (const [t, k] of Object.entries(store.data.links)) if (k === key && t !== own) delete store.data.links[t];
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
  const now = Date.now();
  let key = tokenKey(token);
  if (key && store.data.profiles[key]) return store.data.profiles[key];
  // A public id is short enough to search for a token that shares it. Whoever turns up with one is nobody.
  const valid = key !== '' && !keyOfPid.has(key.slice(0, 10));
  if (!valid) key = hashToken(`guest-${now}-${Math.random()}`);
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
  if (valid) {
    store.data.profiles[key] = profile;
    keyOfPid.set(profile.pid, key);
    if (++arrivals >= MAX_PASSERSBY / 20) thinOut();
  }
  return profile;
}

export function saveProfiles() {
  store.save();
}

/** @returns {Profile | undefined} */
export function findProfileByPid(pid) {
  const key = keyOfPid.get(pid);
  return key ? store.data.profiles[key] : undefined;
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
    if (isPasserby(p) && now - p.lastSeen > maxIdleMs) forget(key);
  }
  store.save();
}

/** @type {() => Set<Profile>} */
let whoIsHere = () => new Set();
/** Tell this file who is connected, so nobody is forgotten while they play. */
export function knowWhoIsHere(/** @type {() => Set<Profile>} */ fn) { whoIsHere = fn; }

let arrivals = Object.keys(store.data.profiles).length;
const isPasserby = (/** @type {Profile} */ p) => !p.ext.keep && p.xp < DRIVE_BY_XP;

function forget(/** @type {string} */ key) {
  keyOfPid.delete(store.data.profiles[key].pid);
  delete store.data.profiles[key];
}

function thinOut() {
  arrivals = 0;
  const here = whoIsHere();
  const passersby = Object.entries(store.data.profiles).filter(([, p]) => isPasserby(p) && !here.has(p));
  passersby.sort((a, b) => a[1].lastSeen - b[1].lastSeen);
  for (const [key] of passersby.slice(0, Math.max(0, passersby.length - MAX_PASSERSBY))) forget(key);
}
