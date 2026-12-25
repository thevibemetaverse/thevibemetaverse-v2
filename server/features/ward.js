import { BOWL, BOWL_MAX, BROTHS, CLUB, RAMEN, TOPPINGS, canAdd } from '../../public/shared/ward.js';

/**
 * Neon Ward, the parts people must agree on: how close the club is to its next drop, and what is
 * cooking behind the counter in the market. Nothing here is saved.
 */

// -- Club --
/** What one held beat adds. Together counts for more than the sum. */
const HIT = 0.01;
const TOGETHER = 0.25;
const TOGETHER_MS = 1_300;
const FADE_PER_S = 0.006;
/** Builds start on a phrase, never in the middle of one. */
const PHRASE_BARS = 4;

// -- Ramen --
const TICK_MS = 250;
const EAT_MS = 5_000;
const CLOSE_MS = 9_000;
const FIRST_GUEST_MS = 2_500;
const GAP_MS = [8_500, 3_600];
const PATIENCE_MS = [34_000, 21_000];

const inClub = (c) => c.x > CLUB.minX && c.x < CLUB.maxX && c.z > CLUB.minZ && c.z < CLUB.maxZ && c.y < CLUB.maxY;
const atCounter = (c) => Math.hypot(c.x - RAMEN.x, c.z - RAMEN.z) < RAMEN.reach && c.y < 14;
const slot = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : -1);

export function register(hub) {
  const club = { e: 0, buildAt: 0 };
  /** @type {Map<string, number>} client id → last held beat */
  const hits = new Map();
  let told = JSON.stringify({ e: 0, buildAt: 0 });
  const now = () => Date.now();

  /** After a build starts the room plays it out, drop and all, before it listens again. */
  const busyUntil = () => (club.buildAt ? club.buildAt + (CLUB.BUILD_BARS + CLUB.DROP_BARS + CLUB.REST_BARS) * CLUB.BAR_MS : 0);
  const clubState = () => ({ e: Math.round(club.e * 50) / 50, buildAt: club.buildAt });
  function tellClub() {
    const s = JSON.stringify(clubState());
    if (s === told) return;
    told = s;
    hub.broadcast({ type: 'club', ...clubState() });
  }

  hub.on('club_hit', (client) => {
    const t = now();
    // A beat is half a second: nobody holds two in less than that.
    if (!inClub(client) || t < busyUntil() || t - (hits.get(client.id) ?? 0) < 380) return;
    hits.set(client.id, t);
    let others = -1;
    for (const at of hits.values()) if (t - at < TOGETHER_MS) others++;
    club.e = Math.min(1, club.e + HIT * (1 + TOGETHER * Math.min(others, 12)));
    if (club.e < 1) return;
    const phrase = PHRASE_BARS * CLUB.BAR_MS;
    club.buildAt = (Math.floor(t / phrase) + 1) * phrase;
    club.e = 0;
    tellClub();
  }, { perSecond: 2.5, burst: 4 });

  hub.every(500, () => {
    if (club.e > 0) club.e = Math.max(0, club.e - FADE_PER_S * 0.5);
    tellClub();
  });

  // -- Ramen --

  /** @type {{ phase: 'idle' | 'open' | 'closed', start: number, seats: ({ want: number, since: number, till: number, face: number, eating: boolean } | null)[], shelf: number[], served: number, came: number }} */
  let r;
  /** @type {Map<string, number>} cook id → what they hold */
  const cooks = new Map();
  let nextGuest = 0;
  let closeAt = 0;
  const reset = () => {
    r = { phase: 'idle', start: 0, seats: Array(RAMEN.SEATS).fill(null), shelf: Array(RAMEN.SHELF).fill(0), served: 0, came: 0 };
    cooks.clear();
  };
  reset();
  const ramenState = () => ({ ...r, cooks: Object.fromEntries(cooks) });
  const tellRamen = () => hub.broadcast({ type: 'ramen', ...ramenState() });

  function order() {
    let want = BOWL.EMPTY | BOWL.NOODLES | BROTHS[Math.floor(Math.random() * 2)];
    // The first two are easy on whoever just put the apron on.
    if (r.came >= 2 || Math.random() < 0.3) want |= TOPPINGS[Math.floor(Math.random() * TOPPINGS.length)];
    return want;
  }

  function close(t) {
    r.phase = 'closed';
    closeAt = t + CLOSE_MS;
    tellRamen();
  }

  hub.every(TICK_MS, () => {
    if (r.phase === 'idle') return;
    const t = now();
    if (r.phase === 'closed') {
      if (t > closeAt) {
        reset();
        tellRamen();
      }
      return;
    }
    let changed = false;
    // Someone who wanders off, or was moved, has left the job.
    for (const id of cooks.keys()) {
      const c = hub.clients.get(id);
      if (c && atCounter(c)) continue;
      cooks.delete(id);
      changed = true;
    }
    if (!cooks.size) return void close(t);
    r.seats.forEach((s, i) => {
      if (s && t > s.till) {
        r.seats[i] = null;
        changed = true;
      }
    });
    const free = r.seats.flatMap((s, i) => (s ? [] : [i]));
    const k = r.came / RAMEN.GUESTS;
    if (r.came < RAMEN.GUESTS && t > nextGuest && free.length) {
      const i = free[Math.floor(Math.random() * free.length)];
      r.seats[i] = { want: order(), since: t, till: t + PATIENCE_MS[0] + (PATIENCE_MS[1] - PATIENCE_MS[0]) * k, face: Math.floor(Math.random() * 1000), eating: false };
      r.came++;
      nextGuest = t + (GAP_MS[0] + (GAP_MS[1] - GAP_MS[0]) * k) / (1 + 0.35 * (cooks.size - 1));
      changed = true;
    }
    if (t - r.start > RAMEN.ROUND_MS || (r.came >= RAMEN.GUESTS && r.seats.every((s) => !s))) return void close(t);
    if (changed) tellRamen();
  });

  hub.on('ramen_in', (client) => {
    if (!atCounter(client) || r.phase === 'closed' || cooks.has(client.id) || cooks.size >= RAMEN.MAX_COOKS) return;
    const t = now();
    if (r.phase === 'idle') {
      r.phase = 'open';
      r.start = t;
      nextGuest = t + FIRST_GUEST_MS;
    }
    cooks.set(client.id, 0);
    tellRamen();
  }, { perSecond: 1, burst: 3 });

  hub.on('ramen_out', (client) => {
    if (cooks.delete(client.id)) tellRamen();
  }, { perSecond: 1, burst: 3 });

  const cooking = (client) => r.phase === 'open' && cooks.has(client.id) && atCounter(client);

  hub.on('ramen_add', (client, msg) => {
    const { part } = msg;
    if (!cooking(client) || !Number.isInteger(part) || part < 1 || part > BOWL_MAX || (part & (part - 1)) !== 0) return;
    const held = /** @type {number} */ (cooks.get(client.id));
    if (part === BOWL.EMPTY ? held : !canAdd(held, part)) return;
    cooks.set(client.id, held | part);
    tellRamen();
  }, { perSecond: 6, burst: 8 });

  /** Tip it away and start again. */
  hub.on('ramen_tip', (client) => {
    if (!cooking(client) || !cooks.get(client.id)) return;
    cooks.set(client.id, 0);
    tellRamen();
  }, { perSecond: 3, burst: 4 });

  /** Swap hands with the shelf: put down, pick up, or trade. */
  hub.on('ramen_shelf', (client, msg) => {
    const i = slot(msg.slot, RAMEN.SHELF);
    if (!cooking(client) || i < 0) return;
    const held = /** @type {number} */ (cooks.get(client.id));
    if (!held && !r.shelf[i]) return;
    cooks.set(client.id, r.shelf[i]);
    r.shelf[i] = held;
    tellRamen();
  }, { perSecond: 4, burst: 6 });

  hub.on('ramen_serve', (client, msg) => {
    const i = slot(msg.seat, RAMEN.SEATS);
    const s = i < 0 ? null : r.seats[i];
    if (!cooking(client) || !s || s.eating || !cooks.get(client.id)) return;
    if (cooks.get(client.id) !== s.want) return void hub.broadcast({ type: 'ramen_no', seat: i });
    cooks.set(client.id, 0);
    s.eating = true;
    s.till = now() + EAT_MS;
    r.served++;
    hub.tokens.pay(client, 'BOWL');
    if (cooks.size > 1) hub.tokens.pay(client, 'BOWL_TOGETHER');
    tellRamen();
  }, { perSecond: 4, burst: 6 });

  hub.onLeave((client) => {
    hits.delete(client.id);
    if (cooks.delete(client.id)) tellRamen();
  });
  // The Ward's code arrives long after the welcome did, so it asks.
  hub.on('ward_state', (client) => {
    hub.send(client, { type: 'club', ...clubState() });
    hub.send(client, { type: 'ramen', ...ramenState() });
  }, { perSecond: 0.5, burst: 3 });
  hub.onJoin((client, welcome) => {
    welcome.ward = { club: clubState(), ramen: ramenState() };
  });
}
