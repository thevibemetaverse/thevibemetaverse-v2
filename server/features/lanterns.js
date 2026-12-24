import { cleanMessage } from './clean-message.js';

/**
 * Wish lanterns: short notes that drift over the plaza and the lake for a week.
 * Only the wish is stored; every client derives the same flight path from its id and birth time.
 */

const STAND = { x: -20, z: 60 };
const STAND_REACH = 30;
const MAX_LANTERNS = 150;
const LIFETIME_MS = 7 * 86_400_000;
const COOLDOWN_MS = 10 * 60_000;
const WISH_MAX_CHARS = 80;
const COLORS = 5;
const MAX_HEARTS = 500;
/** This many separate people reporting a wish takes it down. */
const REPORTS_TO_REMOVE = 3;

const HOUSE_NAME = 'The Vibe Metaverse';
const HOUSE_WISHES = [
  'May your next hello turn into a friend',
  'I hope you stay for one more sunset',
  'To whoever is flying past: nice glide',
  'May the wind always catch you',
  'Be the person who waves first',
  'For everyone awake at 3am. You are in good company',
  'I hope something small goes really well for you today',
  'May your fish be enormous and your stories bigger',
  'Call the person you just thought of',
  'Look up more often. That is where the whale is',
  'May you find the thing you stopped looking for',
  'Leave a light on for someone',
];

export function register(hub) {
  const store = hub.openStore('lanterns', { nextId: 1, list: [] });
  const wishes = () => store.data.list;

  /** What `client` sees. `lit`: they already lit this one. */
  const publicWish = (w, pid) => ({
    id: w.id, text: w.text, name: w.name, pid: w.pid, color: w.color, t: w.t, hearts: w.by.length, lit: w.by.includes(pid),
  });

  function add({ text, name, pid, color, t }) {
    const wish = { id: store.data.nextId++, text, name, pid, color, t, by: [], reports: [] };
    wishes().push(wish);
    if (wishes().length > MAX_LANTERNS) wishes().splice(0, wishes().length - MAX_LANTERNS);
    store.save();
    return wish;
  }

  /** Our own notes, signed as such, whenever the sky would otherwise be empty. */
  function seedWhenEmpty() {
    if (wishes().length) return;
    const now = Date.now();
    HOUSE_WISHES.forEach((text, i) => {
      add({ text, name: HOUSE_NAME, pid: '', color: i % COLORS, t: now - (i + 1) * 60_000 });
    });
  }

  function expire() {
    const cutoff = Date.now() - LIFETIME_MS;
    const gone = wishes().filter((w) => w.t < cutoff);
    if (gone.length) {
      store.data.list = wishes().filter((w) => w.t >= cutoff);
      store.save();
      hub.broadcast({ type: 'lantern_gone', ids: gone.map((w) => w.id) });
    }
    if (wishes().length) return;
    seedWhenEmpty();
    for (const w of wishes()) hub.broadcast({ type: 'lantern_new', lantern: publicWish(w, '') });
  }

  expire();
  hub.every(10 * 60_000, expire);

  const lastWish = (client) => hub.ext(client, 'lanterns', { last: 0 });
  const findWish = (id) => (Number.isInteger(id) ? wishes().find((w) => w.id === id) : undefined);

  hub.onJoin((client, welcome) => {
    welcome.lanterns = wishes().map((w) => publicWish(w, client.profile.pid));
    welcome.nextWishAt = lastWish(client).last + COOLDOWN_MS;
  });

  hub.on('lantern_release', (client, msg) => {
    const text = cleanMessage(msg.text, WISH_MAX_CHARS);
    if (!text || !Number.isInteger(msg.color) || msg.color < 0 || msg.color >= COLORS) return;
    if (Math.hypot(client.x - STAND.x, client.z - STAND.z) > STAND_REACH) return;
    const mine = lastWish(client);
    const now = Date.now();
    if (now - mine.last < COOLDOWN_MS) {
      hub.send(client, { type: 'lantern_wait', nextWishAt: mine.last + COOLDOWN_MS });
      return;
    }
    mine.last = now;
    hub.saveProfiles();
    const wish = add({ text, name: client.name || 'Someone', pid: client.profile.pid, color: msg.color, t: now });
    hub.broadcast({
      type: 'lantern_new',
      lantern: publicWish(wish, ''),
      by: client.id,
      from: [client.x, client.y, client.z].map((n) => +n.toFixed(1)),
    });
    hub.send(client, { type: 'lantern_wait', nextWishAt: now + COOLDOWN_MS, sent: true });
  }, { perSecond: 0.5, burst: 3 });

  hub.on('lantern_light', (client, msg) => {
    const wish = findWish(msg.id);
    const { pid } = client.profile;
    if (!wish || wish.pid === pid || wish.by.includes(pid) || wish.by.length >= MAX_HEARTS) return;
    wish.by.push(pid);
    store.save();
    hub.broadcast({ type: 'lantern_hearts', id: wish.id, hearts: wish.by.length, by: client.id });
  }, { perSecond: 2, burst: 6 });

  hub.on('lantern_report', (client, msg) => {
    const wish = findWish(msg.id);
    const { pid } = client.profile;
    if (!wish?.pid || wish.pid === pid || wish.reports.includes(pid)) return;
    wish.reports.push(pid);
    if (wish.reports.length >= REPORTS_TO_REMOVE) {
      store.data.list = wishes().filter((w) => w !== wish);
      hub.broadcast({ type: 'lantern_gone', ids: [wish.id] });
    }
    store.save();
    hub.send(client, { type: 'report_received' });
  }, { perSecond: 0.2, burst: 3 });
}
