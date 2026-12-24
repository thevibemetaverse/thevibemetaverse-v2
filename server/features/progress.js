import { levelForXp } from '../profiles.js';
import { intInRange } from '../sanitize.js';
import { ITEMS, isSlot, itemById } from '../../public/shared/catalog.js';
import {
  CHEST_DUST, METRES_PER_UNIT, SAVER_RECHARGE_DAYS, questsForDay, streakReward, utcDay,
} from '../../public/shared/daily.js';
import { MOTES, MOTE_GROUND_MAX_Y, MOTE_REACH, MOTE_RESPAWN_MS } from '../../public/shared/motes.js';
import { ZONES } from '../../public/modules/constants.js';

/**
 * Progression: stardust pickups, daily quests, streaks, cosmetics and the first-run checklist.
 * The server watches the world itself wherever it can (distance, height, places, company) and
 * only takes the client's word for small, capped things (`quest_hint`).
 */

const TICK_MS = 1_000;
/** Faster than anything in the game moves; a bigger step is a teleport and earns nothing. */
const MAX_SPEED = 160;
const COMPANY_RADIUS = 30;
const HIGH_PLACE_Y = 30;
/** Two landings closer than this are the same high place. */
const HIGH_PLACE_CELL = 36;
/** Quest places are remembered per day; far more than any quest needs. */
const MAX_PLACES = 16;
const MAX_UNPAID = 12;
const ONBOARDING_STEPS = 6;
const ONBOARDING_DUST = 25;
/** Let the welcome settle before the first reward pops up. */
const ARRIVAL_DELAY_MS = 4_000;
/**
 * Nothing is paid until a visitor has taken a few steps. Profiles that never earned
 * anything get pruned, so a tab that was only glanced at must not count as earning.
 */
const FIRST_STEPS = 4;
const SPAWN_SETTLE_MS = 1_500;

/** Mirrors MOVE_FLAGS in public/modules/net.js. */
const FLAG = { AIRBORNE: 1, GLIDING: 2, BOARDING: 8, SWIMMING: 16 };

/**
 * @typedef {Object} Daily
 * @property {number} day
 * @property {{ n: number, claimed: boolean }[]} quests
 * @property {boolean} chest
 * @property {string[]} places - zones and high places already counted today
 *
 * @typedef {Object} Progress
 * @property {string[]} owned
 * @property {Record<string, string>} equipped - slot → item id
 * @property {number} onboarding - steps finished; ONBOARDING_STEPS means never show it again
 * @property {{ day: number, count: number, best: number, saverDay: number }} streak
 * @property {Daily} daily
 * @property {Record<string, number>} motes - mote index → when it was picked up
 * @property {{ reason: string, dust: number }[]} unpaid - day rewards waiting for the owner to take a few steps
 */

/** @type {Progress} */
const DEFAULTS = {
  owned: [],
  equipped: {},
  onboarding: 0,
  streak: { day: 0, count: 0, best: 0, saverDay: -SAVER_RECHARGE_DAYS },
  daily: { day: 0, quests: [], chest: false, places: [] },
  motes: {},
  unpaid: [],
};

function inZone(client, zone) {
  if (zone.r) return Math.hypot(client.x - zone.x, client.z - zone.z) <= zone.r;
  return Math.abs(client.x - zone.x) <= zone.halfX && Math.abs(client.z - zone.z) <= zone.halfZ;
}

/** Record a place; returns how many of its kind have been seen today. */
function addPlace(daily, kind, name) {
  const key = `${kind}:${name}`;
  if (!daily.places.includes(key) && daily.places.length < MAX_PLACES) daily.places.push(key);
  return daily.places.filter((p) => p.startsWith(`${kind}:`)).length;
}

/**
 * What the server can see for itself, once per tick. Each returns the quest's new count.
 * @type {Record<string, (o: { n: number, client: any, metres: number, seconds: number, daily: Daily, company: boolean }) => number>}
 */
const OBSERVERS = {
  travel: ({ n, metres }) => n + metres,
  board: ({ n, metres, client }) => n + (client.flags & FLAG.BOARDING ? metres : 0),
  glide: ({ n, seconds, client }) => n + (client.flags & FLAG.GLIDING ? seconds : 0),
  swim: ({ n, seconds, client }) => n + (client.flags & FLAG.SWIMMING ? seconds : 0),
  altitude: ({ n, client }) => Math.max(n, client.y * METRES_PER_UNIT),
  company: ({ n, seconds, client, company }) => n + (company || inZone(client, ZONES.PLAZA) ? seconds : 0),
  zones: ({ n, client, daily }) => {
    const zone = Object.keys(ZONES).find((name) => inZone(client, ZONES[name]));
    return zone ? addPlace(daily, 'zone', zone) : n;
  },
  landings: ({ n, client, daily }) => {
    if (client.y < HIGH_PLACE_Y || client.flags & (FLAG.AIRBORNE | FLAG.GLIDING)) return n;
    return addPlace(daily, 'high', `${Math.round(client.x / HIGH_PLACE_CELL)},${Math.round(client.z / HIGH_PLACE_CELL)}`);
  },
};

export function register(hub) {
  /**
   * Per-connection scratch.
   * @type {WeakMap<object, { x: number, y: number, z: number, home: { x: number, z: number } | null, at: number, joinedAt: number,
   *   due: Map<string, { dust: number, xp: number }>, questsDirty: boolean, saverUsed: boolean, active: boolean }>}
   */
  const sessions = new WeakMap();

  const progressOf = (client) => /** @type {Progress} */ (hub.ext(client, 'progress', DEFAULTS));

  /** Queue a payment; the tick pays it out, merged by reason, so pickups don't spam. */
  function owe(client, reason, dust, xp) {
    const { due } = sessions.get(client);
    const entry = due.get(reason) ?? { dust: 0, xp: 0 };
    entry.dust += dust;
    entry.xp += xp;
    due.set(reason, entry);
  }

  function own(progress, id) {
    if (!progress.owned.includes(id)) progress.owned.push(id);
  }

  // ── What the owner sees ─────────────────────────────────────

  function questView(progress) {
    return {
      quests: progress.daily.quests.map((q) => ({ n: Math.floor(q.n), claimed: q.claimed })),
      chest: progress.daily.chest,
    };
  }

  function snapshot(client) {
    const p = progressOf(client);
    const { day, count, best, saverDay } = p.streak;
    return {
      day: p.daily.day,
      owned: p.owned,
      equipped: p.equipped,
      onboarding: p.onboarding,
      streak: { count, best, saverReadyIn: Math.max(0, saverDay + SAVER_RECHARGE_DAYS - day) },
      ...questView(p),
    };
  }

  function changed(client, extra = {}) {
    hub.saveProfiles();
    hub.send(client, { type: 'progress', ...snapshot(client), ...extra });
  }

  // ── Days: streak + fresh quests ─────────────────────────────

  /** Survives a reload, unlike `due`: day rewards are only worked out once a day. */
  function setAside(progress, reason, dust) {
    if (progress.unpaid.length < MAX_UNPAID) progress.unpaid.push({ reason, dust });
  }

  /** A finished quest nobody claimed still pays when the day turns over. */
  function settleYesterday(progress) {
    const { daily } = progress;
    const quests = questsForDay(daily.day);
    daily.quests.forEach((q, i) => {
      if (!q.claimed && q.n >= quests[i].goal) setAside(progress, 'Yesterday’s quest', quests[i].dust);
    });
  }

  /** @returns {boolean} whether this was the first sight of a new UTC day */
  function visit(client) {
    const p = progressOf(client);
    const today = utcDay(hub.now());
    if (today <= p.daily.day) return false; // a clock that steps back must not re-pay a day

    settleYesterday(p);
    p.daily = { day: today, quests: questsForDay(today).map(() => ({ n: 0, claimed: false })), chest: false, places: [] };

    const { streak } = p;
    const gap = today - streak.day;
    const saverReady = today - streak.saverDay >= SAVER_RECHARGE_DAYS;
    const saved = streak.count > 0 && gap === 2 && saverReady;
    if (saved) streak.saverDay = today;
    streak.count = gap === 1 || saved ? streak.count + 1 : 1;
    streak.day = today;
    streak.best = Math.max(streak.best, streak.count);
    sessions.get(client).saverUsed = saved;

    setAside(p, `Day ${streak.count} here`, streakReward(streak.count));
    for (const item of ITEMS) if (item.streak && streak.count >= item.streak) own(p, item.id);
    hub.saveProfiles();
    return true;
  }

  hub.onJoin((client, welcome) => {
    const now = hub.now();
    sessions.set(client, {
      x: client.x, y: client.y, z: client.z, home: null, at: now, joinedAt: now, due: new Map(), questsDirty: false,
      saverUsed: false, active: false,
    });
    visit(client);
    const { motes } = progressOf(client);
    const waiting = {};
    for (const [i, at] of Object.entries(motes)) {
      const left = at + MOTE_RESPAWN_MS - now;
      if (left > 0) waiting[i] = left;
      else delete motes[i];
    }
    welcome.progress = { ...snapshot(client), motes: waiting, saverUsed: sessions.get(client).saverUsed };
  });

  // Leaving with unpaid pickups shouldn't lose them.
  hub.onLeave((client) => payOut(client));

  // ── Tick: watch quests, pay what's due ──────────────────────

  function hasCompany(client) {
    for (const other of hub.clients.values()) {
      if (other === client || other.profile === client.profile) continue;
      if (Math.hypot(other.x - client.x, other.y - client.y, other.z - client.z) < COMPANY_RADIUS) return true;
    }
    return false;
  }

  /** Set a quest's count. The client only hears about whole-percent steps and completions. */
  function advance(client, progress, i, quest, n) {
    const q = progress.daily.quests[i];
    const next = Math.min(quest.goal, n);
    if (next <= q.n) return;
    const step = Math.max(1, quest.goal / 50);
    if (Math.floor(next / step) !== Math.floor(q.n / step) || next === quest.goal) sessions.get(client).questsDirty = true;
    q.n = next;
  }

  function observe(client, now) {
    const s = sessions.get(client);
    const seconds = Math.min(2, (now - s.at) / 1000);
    const units = Math.hypot(client.x - s.x, client.y - s.y, client.z - s.z);
    // Everyone lands somewhere slightly different, so "home" is where their first report put them.
    if (!s.home) {
      if (now - s.joinedAt > SPAWN_SETTLE_MS) s.home = { x: client.x, z: client.z };
    } else s.active ||= Math.hypot(client.x - s.home.x, client.z - s.home.z) > FIRST_STEPS;
    const metres = units <= MAX_SPEED * seconds ? units * METRES_PER_UNIT : 0;
    s.x = client.x;
    s.y = client.y;
    s.z = client.z;
    s.at = now;

    const progress = progressOf(client);
    const company = hasCompany(client);
    questsForDay(progress.daily.day).forEach((quest, i) => {
      const watch = OBSERVERS[quest.id];
      const { n } = progress.daily.quests[i];
      if (watch && n < quest.goal) {
        advance(client, progress, i, quest, watch({ n, client, metres, seconds, daily: progress.daily, company }));
      }
    });
  }

  function payOut(client) {
    const { due, active } = sessions.get(client);
    if (!active) return;
    const progress = progressOf(client);
    for (const { reason, dust } of progress.unpaid.splice(0)) owe(client, reason, dust, dust);
    for (const [reason, { dust, xp }] of due) hub.grant(client, { dust, xp, reason });
    due.clear();
  }

  hub.every(TICK_MS, () => {
    const now = hub.now();
    for (const client of hub.clients.values()) {
      const s = sessions.get(client);
      if (visit(client)) changed(client, { saverUsed: s.saverUsed });
      observe(client, now);
      if (now - s.joinedAt >= ARRIVAL_DELAY_MS) payOut(client);
      if (s.questsDirty) {
        s.questsDirty = false;
        hub.saveProfiles();
        hub.send(client, { type: 'quests', ...questView(progressOf(client)) });
      }
    }
  });

  // ── Stardust ────────────────────────────────────────────────

  function canReach(client, mote) {
    if (Math.hypot(client.x - mote.x, client.z - mote.z) > MOTE_REACH) return false;
    if (mote.ground) return client.y <= MOTE_GROUND_MAX_Y;
    return Math.abs(client.y - mote.y) <= MOTE_REACH;
  }

  hub.on('dust', (client, msg) => {
    const id = intInRange(msg.id, 0, MOTES.length - 1);
    if (id === null) return;
    const progress = progressOf(client);
    const now = hub.now();
    if (now - (progress.motes[id] ?? -Infinity) < MOTE_RESPAWN_MS || !canReach(client, MOTES[id])) {
      hub.send(client, { type: 'dust_missed', id });
      return;
    }
    progress.motes[id] = now;
    owe(client, 'Stardust', 1, 1);
    const i = questsForDay(progress.daily.day).findIndex((q) => q.id === 'dust');
    if (i >= 0) advance(client, progress, i, questsForDay(progress.daily.day)[i], progress.daily.quests[i].n + 1);
  }, { perSecond: 15, burst: 30 });

  // ── Quests ──────────────────────────────────────────────────

  hub.on('quest_hint', (client, msg) => {
    const progress = progressOf(client);
    const quests = questsForDay(progress.daily.day);
    const i = quests.findIndex((q) => q.reported && q.id === msg.id);
    if (i >= 0) advance(client, progress, i, quests[i], progress.daily.quests[i].n + 1);
  }, { perSecond: 2, burst: 4 });

  hub.on('quest_claim', (client, msg) => {
    const progress = progressOf(client);
    const quests = questsForDay(progress.daily.day);
    const i = intInRange(msg.index, 0, quests.length - 1);
    if (i === null) return;
    const entry = progress.daily.quests[i];
    if (entry.claimed || entry.n < quests[i].goal) return;
    entry.claimed = true;
    hub.grant(client, { dust: quests[i].dust, xp: quests[i].dust, reason: 'Daily quest' });
    changed(client);
  });

  hub.on('chest_claim', (client) => {
    const progress = progressOf(client);
    if (progress.daily.chest || !progress.daily.quests.every((q) => q.claimed)) return;
    progress.daily.chest = true;
    hub.grant(client, { dust: CHEST_DUST, xp: CHEST_DUST, reason: 'All three quests' });
    changed(client);
  });

  // ── First run ───────────────────────────────────────────────

  hub.on('onboarding', (client, msg) => {
    const progress = progressOf(client);
    const step = intInRange(msg.step, 1, ONBOARDING_STEPS);
    if (step === null || step <= progress.onboarding) return;
    progress.onboarding = step;
    hub.saveProfiles();
    if (step === ONBOARDING_STEPS && msg.skipped !== true) {
      hub.grant(client, { dust: ONBOARDING_DUST, xp: ONBOARDING_DUST, reason: 'First steps' });
    }
  });

  // ── Cosmetics ───────────────────────────────────────────────

  hub.onDescribe((client, info) => {
    info.cosmetics = progressOf(client).equipped;
  });

  function equip(client, progress, slot, id) {
    if (id) progress.equipped[slot] = id;
    else delete progress.equipped[slot];
    hub.broadcast({ type: 'player_cosmetics', id: client.id, cosmetics: progress.equipped }, client);
  }

  hub.on('buy', (client, msg) => {
    const item = itemById(msg.id);
    if (!item) return;
    const progress = progressOf(client);
    let error = '';
    if (progress.owned.includes(item.id)) error = 'owned';
    else if (item.streak) error = 'streak';
    else if (item.level && levelForXp(client.profile.xp) < item.level) error = 'level';
    else if (!hub.spend(client, item.price)) error = 'dust';
    if (error) {
      hub.send(client, { type: 'buy_failed', id: item.id, error });
      return;
    }
    own(progress, item.id);
    equip(client, progress, item.slot, item.id);
    changed(client, { bought: item.id });
  });

  hub.on('equip', (client, msg) => {
    if (!isSlot(msg.slot)) return;
    const progress = progressOf(client);
    if (msg.id !== null) {
      const item = itemById(msg.id);
      if (item?.slot !== msg.slot || !progress.owned.includes(item.id)) return;
    }
    equip(client, progress, msg.slot, msg.id);
    changed(client);
  });
}
