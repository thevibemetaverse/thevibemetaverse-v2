import { allProfiles, findProfileByPid, levelForXp } from '../profiles.js';
import { cleanMessage } from './clean-message.js';
import { register as registerLanterns } from './lanterns.js';

/** Chat, emote relay, friends, high fives, invites and reports. */

const CHAT_MAX_CHARS = 140;
const REPEAT_WINDOW_MS = 15_000;
const RECENT_CHAT = 200;
const REPORT_LINES = 5;
const EMOTES = new Set(['wave', 'dance', 'clap', 'sit', 'flip', 'laugh', 'bow', 'point', 'broadcast', 'chair', 'rest']);
const MAX_FRIENDS = 100;
const MAX_ASKS = 50;
const HIGHFIVE_REACH = 18;
const HIGHFIVE_DUST = 2;
const HIGHFIVES_PER_DAY = 10;
const INVITE_DUST = 50;
const INVITES_PER_DAY = 20;
/** Let the client finish handling `welcome` before paying for invites that landed while it was away. */
const OWED_DELAY_MS = 1_500;
const MAX_REPORTS = 500;
const DAY_MS = 86_400_000;
const PID_RE = /^[0-9a-f]{10}$/;

const today = () => new Date().toISOString().slice(0, 10);
const displayName = (profile) => profile.name || 'Someone';

/** Resets a `{ day, … }` counter when the date rolls over. */
function dailyCounter(owner, key, fresh) {
  if (owner[key]?.day !== today()) owner[key] = { day: today(), ...fresh() };
  return owner[key];
}

export function register(hub) {
  /** Profiles by public id, so friend lists don't scan the whole store. */
  const byPid = new Map(allProfiles().map((p) => [p.pid, p]));
  /** Connections whose profile was created by this very visit. */
  const newcomers = new WeakSet();
  /**
   * The last few minutes of chat, in memory only: catches repeats and gives reports context.
   * @type {Array<{ pid: string, text: string, at: number }>}
   */
  let recentChat = [];
  /** Friend requests already announced, so toggling a follow can't be used to nag. */
  const announcedAsks = new Set();
  const reports = hub.openStore('reports', { list: [] });

  const social = (client) => hub.ext(client, 'social', { friends: [], asks: [] });
  const isGuest = (client) => findProfileByPid(client.profile.pid) !== client.profile;

  function onlineClient(pid) {
    for (const c of hub.clients.values()) if (c.profile.pid === pid) return c;
    return null;
  }

  const follows = (profile, pid) => Boolean(profile?.ext.social?.friends.some((f) => f.pid === pid));

  // ── Chat, emotes ────────────────────────────────────────────

  hub.on('chat', (client, msg) => {
    const text = cleanMessage(msg.text, CHAT_MAX_CHARS);
    if (!text) return;
    const now = Date.now();
    const { pid } = client.profile;
    const key = text.toLowerCase();
    if (recentChat.some((l) => l.pid === pid && now - l.at < REPEAT_WINDOW_MS && l.text.toLowerCase() === key)) {
      hub.send(client, { type: 'chat_rejected', reason: 'repeat' });
      return;
    }
    recentChat = [...recentChat, { pid, text, at: now }].slice(-RECENT_CHAT);
    hub.broadcast({ type: 'chat', id: client.id, pid, name: client.name, text, t: now });
  }, { perSecond: 1, burst: 4 });

  hub.on('emote', (client, msg) => {
    if (!EMOTES.has(msg.id)) return;
    hub.broadcast({ type: 'emote', id: client.id, emote: msg.id }, client);
  }, { perSecond: 2, burst: 5 });

  // ── Friends ─────────────────────────────────────────────────

  /** What one player may know about the people they follow, and who is waiting for an answer. */
  function friendsPayload(client) {
    const mine = social(client);
    return {
      friends: mine.friends.map((f) => {
        const profile = byPid.get(f.pid);
        const mutual = follows(profile, client.profile.pid);
        return {
          pid: f.pid,
          name: profile?.name || f.name,
          mutual,
          level: levelForXp(profile?.xp ?? 0),
          lastSeen: mutual ? profile.lastSeen : 0,
        };
      }),
      asks: mine.asks.map((a) => ({ pid: a.pid, name: byPid.get(a.pid)?.name || a.name })),
    };
  }

  const sendFriends = (client) => hub.send(client, { type: 'friends', ...friendsPayload(client) });

  function follow(client, target) {
    const mine = social(client);
    const theirs = (target.ext.social ??= { friends: [], asks: [] });
    const { pid } = client.profile;
    if (follows(client.profile, target.pid) || mine.friends.length >= MAX_FRIENDS) return;
    mine.friends.push({ pid: target.pid, name: displayName(target) });
    mine.asks = mine.asks.filter((a) => a.pid !== target.pid);

    const mutual = follows(target, pid);
    if (!mutual && !theirs.asks.some((a) => a.pid === pid)) {
      theirs.asks = [...theirs.asks, { pid, name: displayName(client.profile) }].slice(-MAX_ASKS);
    }
    const online = onlineClient(target.pid);
    const askKey = `${pid}:${target.pid}`;
    if (online && !announcedAsks.has(askKey)) {
      announcedAsks.add(askKey);
      hub.send(online, { type: 'friend_added', pid, name: displayName(client.profile), mutual });
    }
  }

  function unfollow(client, target) {
    const mine = social(client);
    mine.friends = mine.friends.filter((f) => f.pid !== target.pid);
    const theirs = target.ext.social;
    if (theirs) theirs.asks = theirs.asks.filter((a) => a.pid !== client.profile.pid);
  }

  hub.on('friend', (client, msg) => {
    if (typeof msg.pid !== 'string' || !PID_RE.test(msg.pid) || msg.pid === client.profile.pid) return;
    const target = byPid.get(msg.pid);
    if (!target) return;
    if (msg.on === true) follow(client, target);
    else if (msg.on === false) unfollow(client, target);
    else return;
    hub.saveProfiles();
    sendFriends(client);
    const online = onlineClient(target.pid);
    if (online) sendFriends(online);
  }, { perSecond: 0.5, burst: 6 });

  hub.every(3_600_000, () => announcedAsks.clear());

  // ── High fives ──────────────────────────────────────────────

  /** Pays once per person per day, for the first few people. @returns {boolean} */
  function payHighFive(client, partner) {
    const day = dailyCounter(social(client), 'fives', () => ({ pids: [] }));
    if (day.pids.length >= HIGHFIVES_PER_DAY || day.pids.includes(partner.profile.pid)) return false;
    day.pids.push(partner.profile.pid);
    hub.grant(client, { dust: HIGHFIVE_DUST, reason: `High five with ${partner.name || 'a stranger'}` });
    return true;
  }

  hub.on('highfive', (client, msg) => {
    const other = typeof msg.id === 'string' ? hub.clients.get(msg.id) : null;
    if (!other || other.profile.pid === client.profile.pid) return;
    if (Math.hypot(other.x - client.x, other.y - client.y, other.z - client.z) > HIGHFIVE_REACH) return;
    payHighFive(client, other);
    payHighFive(other, client);
    hub.broadcast({ type: 'highfive', a: client.id, b: other.id });
  }, { perSecond: 0.5, burst: 3 });

  // ── Invites ─────────────────────────────────────────────────

  function creditInviter(profile) {
    const mine = (profile.ext.social ??= { friends: [], asks: [] });
    const day = dailyCounter(mine, 'invites', () => ({ n: 0 }));
    if (day.n >= INVITES_PER_DAY) return;
    day.n += 1;
    mine.owed = (mine.owed ?? 0) + 1;
    const online = onlineClient(profile.pid);
    if (online) settleInvites(online);
  }

  /** Invites can land while the inviter is away; they collect on their next visit. */
  function settleInvites(client) {
    const mine = social(client);
    const n = mine.owed ?? 0;
    if (!n) return;
    mine.owed = 0;
    hub.grant(client, { dust: INVITE_DUST * n, reason: 'Thanks for bringing a friend' });
  }

  hub.on('invited_by', (client, msg) => {
    const inviter = typeof msg.pid === 'string' && PID_RE.test(msg.pid) ? byPid.get(msg.pid) : null;
    if (!inviter) {
      hub.send(client, { type: 'invite_host', lot: -1 }); // so they aren't left waiting for nobody
      return;
    }
    const lot = hub.land.lotOf(msg.pid)?.i ?? -1;
    // Your own link, opened by yourself, is just the way home.
    if (msg.pid === client.profile.pid) {
      hub.send(client, { type: 'invite_host', pid: msg.pid, name: client.name, id: null, lot, mine: client.lot });
      return;
    }
    const theirs = social(client);
    const firstVisit = newcomers.has(client) && !theirs.invitedBy && !isGuest(client);
    if (firstVisit) {
      theirs.invitedBy = msg.pid;
      hub.grant(client, { dust: INVITE_DUST, reason: `A welcome gift from ${displayName(inviter)}` });
      creditInviter(inviter);
    }
    const host = onlineClient(msg.pid);
    const mine = hub.land.lendBeside(client, lot);
    hub.send(client, { type: 'invite_host', pid: msg.pid, name: displayName(inviter), id: host?.id ?? null, lot, mine });
    // Said once an hour for each visitor, however often the link is opened.
    const key = `with:${client.profile.pid}:${msg.pid}`;
    if (host && !announcedAsks.has(key)) {
      announcedAsks.add(key);
      hub.send(host, { type: 'invite_arrived', id: client.id, pid: client.profile.pid, name: client.name, lot });
    }
  }, { perSecond: 0.2, burst: 2 });

  // ── Reports ─────────────────────────────────────────────────

  hub.on('report', (client, msg) => {
    if (typeof msg.pid !== 'string' || !PID_RE.test(msg.pid) || msg.pid === client.profile.pid) return;
    const target = byPid.get(msg.pid);
    if (!target) return;
    const by = client.profile.pid;
    const now = Date.now();
    const already = reports.data.list.some((r) => r.by === by && r.pid === msg.pid && now - r.t < DAY_MS);
    if (!already) {
      const lines = recentChat.filter((l) => l.pid === msg.pid).slice(-REPORT_LINES).map((l) => l.text);
      reports.data.list.push({ t: now, by, pid: msg.pid, name: target.name, lines });
      if (reports.data.list.length > MAX_REPORTS) reports.data.list.splice(0, reports.data.list.length - MAX_REPORTS);
      reports.save();
    }
    hub.send(client, { type: 'report_received' });
  }, { perSecond: 0.2, burst: 3 });

  // ── Presence ────────────────────────────────────────────────

  hub.onJoin((client, welcome) => {
    const { profile } = client;
    if (profile.lastSeen === profile.createdAt) newcomers.add(client);
    byPid.set(profile.pid, profile);
    Object.assign(welcome, friendsPayload(client));
    setTimeout(() => {
      if (hub.clients.has(client.id)) settleInvites(client);
    }, OWED_DELAY_MS).unref();
  });

  hub.onLeave((client) => {
    if (isGuest(client)) byPid.delete(client.profile.pid);
  });

  registerLanterns(hub);
}
