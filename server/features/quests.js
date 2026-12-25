import {
  LOST, LOST_PAY, NEAR, QUEST, QUEST_PAY, choose, finish, fresh, isPocket, known, letThem, pocket, step, stepOf, stepPlace, streetOf, tidy, whereIs,
} from '../../public/shared/quests.js';
import { LOTS, REGIONS, lampOf } from '../../public/shared/land.js';
import { LAMP as NIGHT_LAMP } from '../../public/shared/night.js';
import { findProfileByPid } from '../profiles.js';

/**
 * What each player was asked, what they answered, and what it gave them (`ext.quests`). The rules are in
 * public/shared/quests.js; the browser runs them first and this has the last word.
 *
 * Client → server: pocket {id} · choose {q, a} · step {q, n} · finish {q} · let {q, sample} · lost {i} · been {id} · tape
 *                  each of the first six with `k`, a running number
 * Server → client: welcome.quests {mine, streets: {lot: Street}} · quests {mine, k} · street {lot, s} · tape {id}
 */
const TAPE_REACH = 260;
const TAPE_REST_MS = 9_000;

export function register(hub) {
  /** Tidied once per profile, so the rules can trust it. @type {WeakSet<object>} */
  const seen = new WeakSet();
  /** @param {import('../profiles.js').Profile} profile @returns {import('../../public/shared/quests.js').Mine} */
  function of(profile) {
    if (!profile.ext.quests) return fresh();
    if (!seen.has(profile)) {
      profile.ext.quests = tidy(profile.ext.quests);
      seen.add(profile);
    }
    return profile.ext.quests;
  }
  /** Other features ask what somebody has been given. */
  hub.quests = {
    has: (profile, item) => of(profile).have.includes(item),
    /** A street begins with its lamp; what its owner chose before that shows from then on. */
    show(i, pid) {
      const owner = findProfileByPid(pid);
      const s = owner && streetOf(of(owner));
      if (s) hub.broadcast({ type: 'street', lot: i, s });
    },
  };

  /** The story's own flags and the ones that come from here. */
  const knows = (client) => {
    const flags = new Set([...(client.profile.ext.story?.flags ?? []), ...known(of(client.profile))]);
    return (id) => flags.has(id);
  };
  const within = (client, at, r) => !!at && Math.hypot(client.x - at.x, client.z - at.z) <= r;
  /** Near enough to be talking. When the dark comes they're all out at the lamp. */
  const with_ = (client, who) => {
    const at = whereIs(who, client.lot);
    return within(client, at, (at?.r ?? 0) + NEAR) || within(client, NIGHT_LAMP, 90);
  };

  /** One change, by the rules. @param {(m: import('../../public/shared/quests.js').Mine, client: any, msg: any) => boolean} change */
  function rule(type, change) {
    hub.on(type, (client, msg) => {
      const { profile } = client;
      const mine = of(profile);
      const before = JSON.stringify(streetOf(mine));
      const ok = change(mine, client, msg);
      if (ok) {
        profile.ext.quests = mine;
        seen.add(profile);
        hub.saveProfiles();
        const now = streetOf(mine);
        const lot = hub.land.lotOf(profile.pid);
        if (lot && JSON.stringify(now) !== before) hub.broadcast({ type: 'street', lot: lot.i, s: now });
      }
      hub.send(client, { type: 'quests', mine, k: Number.isInteger(msg.k) ? msg.k : 0 });
    }, { perSecond: 5, burst: 20 });
  }

  rule('pocket', (m, client, { id }) => {
    if (!isPocket(id) || !LOTS[client.lot] || !within(client, lampOf(client.lot), 60)) return false;
    return pocket(m, id);
  });
  rule('choose', (m, client, { q, a }) => typeof q === 'string' && Object.hasOwn(QUEST, q) && with_(client, QUEST[q].who) && choose(m, q, a, knows(client)));
  rule('step', (m, client, { q, n }) => {
    const s = typeof q === 'string' ? stepOf(m, q) : undefined;
    if (!s) return false;
    if (s.kind === 'flag') return knows(client)(s.flag) && step(m, q, n);
    if (s.kind === 'talk') return with_(client, s.who) && step(m, q, n);
    return within(client, stepPlace(s, client.lot), NEAR) && step(m, q, n);
  });
  rule('finish', (m, client, { q }) => {
    if (typeof q !== 'string' || !Object.hasOwn(QUEST, q) || !with_(client, QUEST[q].who) || !finish(m, q)) return false;
    hub.tokens.add(client.profile, QUEST_PAY);
    return true;
  });
  // The sample works from anywhere. Without one you have to go and ask Tam.
  rule('let', (m, client, { q, sample }) => typeof q === 'string' && (sample === true || with_(client, 'tam')) && letThem(m, q, sample === true));
  rule('lost', (m, client, { i }) => {
    if (!Number.isInteger(i) || !LOST[i] || m.lost.includes(i) || !within(client, LOST[i], NEAR)) return false;
    m.lost.push(i);
    hub.tokens.add(client.profile, LOST_PAY);
    return true;
  });
  rule('been', (m, client, { id }) => {
    if (typeof id !== 'string' || !Object.hasOwn(REGIONS, id) || m.been.includes(id) || !within(client, REGIONS[id], REGIONS[id].r + NEAR)) return false;
    m.been.push(id);
    return true;
  });

  /** When each person last pressed play. @type {WeakMap<object, number>} */
  const played = new WeakMap();
  hub.on('tape', (client) => {
    const t = hub.now();
    if (of(client.profile).pocket !== 'tape' || t - (played.get(client.profile) ?? 0) < TAPE_REST_MS) return;
    played.set(client.profile, t);
    for (const c of hub.clients.values()) if (c !== client && within(c, client, TAPE_REACH)) hub.send(c, { type: 'tape', id: client.id });
  }, { perSecond: 1, burst: 3 });

  hub.onJoin((client, welcome) => {
    /** @type {Record<string, import('../../public/shared/quests.js').Street>} */
    const streets = {};
    for (const lot of Object.values(hub.land.lots)) {
      const owner = findProfileByPid(lot.owner);
      const s = owner?.ext.quests && streetOf(of(owner));
      if (s) streets[lot.i] = s;
    }
    welcome.quests = { mine: of(client.profile), streets };
  });
}
