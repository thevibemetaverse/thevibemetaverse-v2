import { randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { linkToken, profileForToken, tokenKey, unlinkOthers, unlinkToken } from '../profiles.js';
import { cleanPublicText } from '../sanitize.js';

/**
 * Accounts: a name and a password that open your home from any browser. Nobody needs one to look round, play or help
 * somebody else build; the first piece of your own house asks for it (builds.js). Passwords are stored as salted scrypt hashes, never logged.
 *
 * Client → server: account_make {name, pass} · account_open {name, pass} · account_pass {pass, next} · account_end
 * Server → client: welcome.account (name or '') · account {ok, name, why?, moved?, called?}
 *                  moved: this browser is someone else now, who goes by `called`, so reload.
 */

const derive = promisify(scrypt);
const KEY_BYTES = 32;
const COST = { N: 16384, r: 8, p: 1 }; // 16 MB each, so never more than a couple at once
const MAX_AT_ONCE = 2;
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,18}[\p{L}\p{N}]$/u;
const PASS_MIN = 8;
const PASS_MAX = 128;
/** Wrong guesses against one name before it stops answering for a while. */
const MAX_MISSES = 8;
const MISS_WINDOW_MS = 15 * 60_000;
/** New accounts, from everyone together. They are kept for good, so nobody gets to make them by the thousand. */
const NEW_PER_SECOND = 2;
const NEW_AT_ONCE = 60;

/** @typedef {{ name: string, salt: string, hash: string, key: string, at: number }} Account */

export function register(hub) {
  const store = hub.openStore('accounts', { accounts: /** @type {Record<string, Account>} */ ({}) });
  const { accounts } = store.data;
  /** @type {Map<string, { n: number, since: number }>} */
  const misses = new Map();
  /** Names being made right now and who is making them, so nobody takes one, or two, at the same instant. @type {Set<string>} */
  const making = new Set();
  let busy = 0;
  let room = NEW_AT_ONCE;
  hub.every(1000, () => { room = Math.min(NEW_AT_ONCE, room + NEW_PER_SECOND); });

  const idOf = (/** @type {string} */ name) => name.normalize('NFKC').toLowerCase();
  const accountOf = (client) => Object.values(accounts).find((a) => a.key === client.profileKey);
  const goodPass = (p) => typeof p === 'string' && p.length >= PASS_MIN && p.length <= PASS_MAX;
  const reply = (client, body) => hub.send(client, { type: 'account', ...body });

  async function hashOf(pass, salt) {
    busy++;
    try {
      return /** @type {Buffer} */ (await derive(pass.normalize('NFKC'), Buffer.from(salt, 'hex'), KEY_BYTES, COST));
    } finally {
      busy--;
    }
  }

  const matches = async (pass, account) => timingSafeEqual(await hashOf(pass, account.salt), Buffer.from(account.hash, 'hex'));

  /** Run an account request; anything unexpected becomes a plain refusal. */
  const guarded = (work) => (client, msg) => {
    if (busy >= MAX_AT_ONCE) return reply(client, { ok: false, why: 'busy' });
    work(client, msg).catch((err) => {
      console.error('[accounts]', err.message);
      reply(client, { ok: false, why: 'busy' });
    });
  };

  hub.on('account_make', guarded(async (client, msg) => {
    const name = cleanPublicText(msg.name, 20);
    if (!tokenKey(client.token)) return reply(client, { ok: false, why: 'storage' });
    if (accountOf(client) || making.has(client.profileKey)) return reply(client, { ok: false, why: 'have' });
    if (!NAME_RE.test(name)) return reply(client, { ok: false, why: 'name' });
    if (!goodPass(msg.pass)) return reply(client, { ok: false, why: 'pass' });
    const id = idOf(name);
    if (Object.hasOwn(accounts, id) || making.has(id)) return reply(client, { ok: false, why: 'taken' });
    if (room < 1) return reply(client, { ok: false, why: 'busy' });
    room--;
    making.add(id).add(client.profileKey);
    try {
      const salt = randomBytes(16).toString('hex');
      const hash = (await hashOf(msg.pass, salt)).toString('hex');
      accounts[id] = { name, salt, hash, key: client.profileKey, at: Date.now() };
    } finally {
      making.delete(id);
      making.delete(client.profileKey);
    }
    client.profile.ext.keep = true;
    hub.saveProfiles();
    store.save();
    reply(client, { ok: true, name });
  }), { perSecond: 0.2, burst: 4 });

  hub.on('account_open', guarded(async (client, msg) => {
    if (!tokenKey(client.token)) return reply(client, { ok: false, why: 'storage' });
    const id = idOf(cleanPublicText(msg.name, 20));
    if (!goodPass(msg.pass)) return reply(client, { ok: false, why: 'wrong' });
    const now = Date.now();
    const miss = misses.get(id);
    if (miss && now - miss.since > MISS_WINDOW_MS) misses.delete(id);
    else if (miss && miss.n >= MAX_MISSES) return reply(client, { ok: false, why: 'wait' });
    const account = Object.hasOwn(accounts, id) ? accounts[id] : null;
    // Unknown names take as long as known ones, so the answer gives nothing away.
    const ok = account ? await matches(msg.pass, account) : (await hashOf(msg.pass, '00'.repeat(16)), false);
    if (!ok || !account) {
      const m = misses.get(id) ?? { n: 0, since: now };
      m.n++;
      misses.set(id, m);
      return reply(client, { ok: false, why: 'wrong' });
    }
    misses.delete(id);
    linkToken(client.token, account.key);
    reply(client, { ok: true, name: account.name, moved: true, called: profileForToken(client.token).name });
  }), { perSecond: 0.3, burst: 5 });

  hub.on('account_pass', guarded(async (client, msg) => {
    const account = accountOf(client);
    if (!account || !goodPass(msg.pass) || !(await matches(msg.pass, account))) return reply(client, { ok: false, why: 'wrong' });
    if (!goodPass(msg.next)) return reply(client, { ok: false, why: 'pass' });
    const salt = randomBytes(16).toString('hex');
    account.hash = (await hashOf(msg.next, salt)).toString('hex');
    account.salt = salt;
    store.save();
    // Whoever knew the old one is out, on every other browser it was used from.
    unlinkOthers(account.key, client.token);
    reply(client, { ok: true, name: account.name });
  }), { perSecond: 0.1, burst: 3 });

  /** Sign out of a browser that was signed in. The one the account was made on stays itself. */
  hub.on('account_end', (client) => {
    if (unlinkToken(client.token)) reply(client, { ok: true, name: '', moved: true, called: profileForToken(client.token).name });
    else reply(client, { ok: false, why: 'home' });
  }, { perSecond: 0.5, burst: 3 });

  /** Whether this person has one. */
  hub.hasAccount = (client) => !!accountOf(client);

  hub.onJoin((client, welcome) => { welcome.account = accountOf(client)?.name ?? ''; });
  hub.every(MISS_WINDOW_MS, () => {
    const now = Date.now();
    for (const [id, m] of misses) if (now - m.since > MISS_WINDOW_MS) misses.delete(id);
  });
}
