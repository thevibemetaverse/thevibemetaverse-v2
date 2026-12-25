import { findProfileByPid } from '../profiles.js';
import { PAY, SEAM, START, seamAt } from '../../public/shared/tokens.js';

/**
 * Everyone's tokens, kept on their profile (`ext.tokens`). Prices and pay are in public/shared/tokens.js.
 *
 * Client → server: seam {id}   one bit worked loose
 * Server → client: welcome.tokens {n, seams: {id: [left, ms until it's whole]}} · tokens {n, d}   what you have, what changed
 *                  seam {id, left, back}
 */
export function register(hub) {
  /** When each person last got something loose. @type {WeakMap<object, number>} */
  const worked = new WeakMap();
  /** Nothing is written down until something changes, so people who only look in leave nothing behind. */
  const of = (profile) => profile.ext.tokens?.n ?? START;
  /** @param {import('../profiles.js').Profile} profile @param {number} d */
  function add(profile, d) {
    if (!d) return;
    profile.ext.tokens ??= { n: START, seams: {} };
    profile.ext.tokens.n = Math.max(0, of(profile) + d);
    hub.saveProfiles();
    for (const c of hub.clients.values()) if (c.profile === profile) hub.send(c, { type: 'tokens', n: of(profile), d });
  }
  hub.tokens = {
    of, add,
    /** Whoever it is, here or not. */
    addTo(pid, d) {
      const p = findProfileByPid(pid) ?? [...hub.clients.values()].find((c) => c.profile.pid === pid)?.profile;
      if (p) add(p, d);
    },
  };

  /** Bits still in a seam for this person; it grows back whole. */
  const left = (seams, id, t) => (seams?.[id] && t - seams[id][1] < SEAM.BACK_MS ? seams[id][0] : SEAM.PIECES);

  hub.onJoin((client, welcome) => {
    const t = hub.now();
    const mine = client.profile.ext.tokens?.seams ?? {};
    const seams = {};
    for (const [id, [n, at]] of Object.entries(mine)) {
      if (t - at < SEAM.BACK_MS) seams[id] = [n, at + SEAM.BACK_MS - t];
      else delete mine[id];
    }
    welcome.tokens = { n: of(client.profile), seams };
  });

  hub.on('seam', (client, msg) => {
    const s = seamAt(msg.id);
    const t = hub.now();
    const { profile } = client;
    if (!s || Math.hypot(client.x - s.x, client.z - s.z) > SEAM.REACH + 6) return;
    // By person, not by window: two tabs work no faster than one.
    if (t - (worked.get(profile) ?? 0) < SEAM.WORK_MS - 250) return;
    const n = left(profile.ext.tokens?.seams, s.id, t);
    if (n <= 0) return void hub.send(client, { type: 'seam', id: s.id, left: 0, back: profile.ext.tokens.seams[s.id][1] + SEAM.BACK_MS - t });
    worked.set(profile, t);
    let company = 0;
    for (const p of new Set([...hub.clients.values()].map((c) => c.profile))) {
      if (p === profile || t - (worked.get(p) ?? 0) > SEAM.COMPANY_MS) continue;
      if ([...hub.clients.values()].some((c) => c.profile === p && Math.hypot(c.x - client.x, c.z - client.z) < SEAM.COMPANY)) company++;
    }
    profile.ext.tokens ??= { n: START, seams: {} };
    profile.ext.tokens.seams ??= {};
    profile.ext.tokens.seams[s.id] = [n - 1, t];
    add(profile, SEAM.WORTH + Math.min(SEAM.COMPANY_MAX, company));
    hub.send(client, { type: 'seam', id: s.id, left: n - 1, back: SEAM.BACK_MS });
  }, { perSecond: 2, burst: 3 });
  /** Things worth paying for that other features see happen. */
  hub.tokens.pay = (client, what) => add(client.profile, PAY[what] ?? 0);
}
