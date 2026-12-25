import { hasBadWords, hasContact } from '../word-filter.js';
import { cleanMessage } from './clean-message.js';
import { HOUSE_NOTES, HOUSE_VERSION, houseSteps } from './notes-house.js';
import { lampOf, lotAt, segmentAt } from '../../public/shared/land.js';
import {
  MAX_STEPS, NOTES_EACH, NOTE_ASK_REACH, NOTE_CHARS, NOTE_DAYS, NOTE_DAYS_MOST, NOTE_GAP, NOTE_SEEN, STEP_MS, THANKS_DAYS,
  lastSteps, packSteps,
} from '../../public/shared/notes.js';

/**
 * Messages left on the ground, each with the last steps of whoever wrote it. The steps are the positions everyone already
 * reports, kept here for a few seconds, so nobody can hand in a walk they didn't take.
 *
 * Client → server: notes_ask · note_leave {text} · note_open {id} · note_thank {id} · note_report {id} · note_del {id} · notes_mine
 * Server → client: notes {list: [[id, x, y, z, ry, pid]]}   those nearby, whenever that changes; y null: on the ground
 *                  note {id, text, name, pid, t, thanks, thanked, may, tpose, steps}
 *                  note_left {id, first} · note_no {why, ms?} · note_thanks {id, thanks} · notes_mine {list}
 */

const DAY_MS = 86_400_000;
const MAX_NOTES = 2_000;
/** Nobody needs more marks than this around them. */
const MAX_SEEN = 80;
const COOLDOWN_MS = 30_000;
const NOTES_A_DAY = 20;
const MAX_THANKS = 500;
/** This many separate people reporting a message takes it down. */
const REPORTS_TO_REMOVE = 3;
/** Taken down by reports, kept here for whoever runs the place to read. */
const MAX_REMOVED = 200;
/** What's nearby is worked out again after this many units. */
const MOVED = 40;
/** Standing still is only worth this many steps; after an emote, long enough to see it. */
const STILL_STEPS = 5;
const EMOTE_STEPS = 18;
/** Nothing in the game moves this far between two steps, so they were put somewhere else. */
const JUMPED = 45;
/** In the air, gliding, on a board, swimming or riding: nothing to write on. */
const NOT_STANDING = 1 | 2 | 8 | 16 | 32;
/** Lamps and the ground under them are kept clear. The first is where the night is held. */
const NIGHT_LAMP = { x: 4, z: 138, r: 14 };
const LAMP_CLEAR = 9;

const round = (/** @type {number} */ v) => Math.round(v * 100) / 100;

export function register(hub) {
  const store = hub.openStore('notes', { nextId: 1, house: 0, list: [], removed: [] });
  const notes = () => store.data.list;
  /** Goes up whenever a message appears or goes. */
  let version = 1;

  function changed() {
    version++;
    store.save();
  }
  function drop(/** @type {(n: any) => boolean} */ gone) {
    const left = notes().filter((n) => !gone(n));
    if (left.length === notes().length) return;
    store.data.list = left;
    changed();
  }

  // A stricter filter also clears up what an older one let through.
  drop((n) => !n || typeof n.text !== 'string' || !Array.isArray(n.by) || !Array.isArray(n.reports) || (n.pid && (hasBadWords(n.text) || hasContact(n.text))));
  if (store.data.house !== HOUSE_VERSION) {
    drop((n) => !n.pid);
    for (const h of HOUSE_NOTES) {
      notes().push({
        id: store.data.nextId++, pid: '', name: 'The Vibe Metaverse', text: h.text, x: h.x, y: null, z: h.z, ry: h.ry,
        t: hub.now(), until: 0, by: [], reports: [], tpose: true, steps: packSteps(houseSteps(h), { x: h.x, y: 0, z: h.z }),
      });
    }
    store.data.house = HOUSE_VERSION;
    changed();
  }

  const expire = () => { const t = hub.now(); drop((n) => n.pid && n.until < t); };
  expire();
  hub.every(10 * 60_000, expire);

  // ── What everyone has just been doing ───────────────────────

  hub.every(STEP_MS, () => {
    for (const c of hub.clients.values()) {
      const steps = (c.steps ??= []);
      const last = steps.at(-1);
      const emote = c.emote?.at > (c.stepAt ?? 0) ? c.emote.id : '';
      c.stepAt = hub.now();
      const moved = last ? Math.hypot(c.x - last.x, c.y - last.y, c.z - last.z) : 0;
      if (moved > JUMPED) steps.length = 0;
      if (emote) c.still = STILL_STEPS - EMOTE_STEPS;
      else if (moved > 0.05 || (last && Math.abs(c.ry - last.ry) > 0.05)) c.still = 0;
      else if ((c.still = (c.still ?? 0) + 1) > STILL_STEPS) continue; // the walk before it matters more than the wait
      steps.push({ x: c.x, y: c.y, z: c.z, ry: c.ry, flags: c.flags, moving: c.moving, emote });
      if (steps.length > MAX_STEPS) steps.shift();
    }
  });

  // ── Who sees which marks ────────────────────────────────────

  /** Messages somebody reported stay out of their sight, whatever others think. */
  function near(client) {
    const { pid } = client.profile;
    return notes()
      .map((n) => ({ n, d: Math.hypot(n.x - client.x, n.z - client.z) }))
      .filter(({ n, d }) => d < NOTE_SEEN && !n.reports.includes(pid))
      .sort((a, b) => a.d - b.d).slice(0, MAX_SEEN).map(({ n }) => n);
  }
  function show(client) {
    const seen = client.notes;
    if (!seen || (seen.version === version && Math.hypot(client.x - seen.x, client.z - seen.z) < MOVED)) return;
    const list = near(client);
    const key = list.map((n) => n.id).sort((a, b) => a - b).join();
    Object.assign(seen, { version, x: client.x, z: client.z });
    if (key === seen.key) return;
    seen.key = key;
    hub.send(client, { type: 'notes', list: list.map((n) => [n.id, n.x, n.y, n.z, n.ry, n.pid]) });
  }
  hub.every(1_000, () => { for (const c of hub.clients.values()) show(c); });
  hub.on('notes_ask', (client) => {
    client.notes = { version: 0, x: 0, z: 0, key: null };
    show(client);
  }, { perSecond: 0.5, burst: 3 });

  // ── Leaving one ─────────────────────────────────────────────

  function refusal(client, text) {
    if (!text) return { why: 'empty' };
    if (hasContact(text)) return { why: 'link' };
    if (hasBadWords(text)) return { why: 'words' };
    if (client.flags & NOT_STANDING) return { why: 'standing' };
    const lot = segmentAt(client.x, client.z);
    const lamp = lot >= 0 ? lampOf(lot) : null;
    if (Math.hypot(client.x - NIGHT_LAMP.x, client.z - NIGHT_LAMP.z) < NIGHT_LAMP.r
      || (lamp && Math.hypot(client.x - lamp.x, client.z - lamp.z) < LAMP_CLEAR)) return { why: 'lamp' };
    if (notes().some((n) => Math.hypot(n.x - client.x, n.z - client.z) < NOTE_GAP && (n.y === null || Math.abs(n.y - client.y) < NOTE_GAP))) return { why: 'close' };
    const mine = hub.ext(client, 'notes', { last: 0, day: 0, count: 0 });
    const now = hub.now();
    if (now - mine.last < COOLDOWN_MS) return { why: 'wait', ms: COOLDOWN_MS - (now - mine.last) };
    if (mine.day === Math.floor(now / DAY_MS) && mine.count >= NOTES_A_DAY) return { why: 'day' };
    return null;
  }

  function makeRoom(pid) {
    const mine = notes().filter((n) => n.pid === pid);
    if (mine.length > NOTES_EACH) drop((n) => n === mine[0]);
    if (notes().length <= MAX_NOTES) return;
    const least = notes().slice(0, -1).filter((n) => n.pid).sort((a, b) => a.by.length - b.by.length || a.t - b.t)[0];
    drop((n) => n === least);
  }

  hub.on('note_leave', (client, msg) => {
    const text = cleanMessage(msg.text, NOTE_CHARS);
    const no = refusal(client, text);
    if (no) return hub.send(client, { type: 'note_no', ...no });
    const now = hub.now();
    const { pid } = client.profile;
    const mine = hub.ext(client, 'notes');
    const day = Math.floor(now / DAY_MS);
    Object.assign(mine, { last: now, day, count: mine.day === day ? mine.count + 1 : 1 });
    hub.saveProfiles();
    const at = { x: round(client.x), y: round(client.y), z: round(client.z) };
    const here = { ...at, ry: client.ry, flags: 0, moving: false, emote: '' };
    const name = client.name && !hasBadWords(client.name) && !hasContact(client.name) ? client.name : 'Someone';
    const note = {
      id: store.data.nextId++, pid, name, text, ...at, ry: round(client.ry), t: now, until: now + NOTE_DAYS * DAY_MS, by: [], reports: [],
      // The Explorer runs with its arms out, and so does the figure that shows how it got here.
      tpose: client.avatarUrl === '', steps: packSteps(lastSteps([...(client.steps ?? []), here], at), at),
    };
    notes().push(note);
    makeRoom(pid);
    changed();
    hub.send(client, { type: 'note_left', id: note.id });
    show(client);
  }, { perSecond: 0.5, burst: 4 });

  // ── Reading one ─────────────────────────────────────────────

  const find = (/** @type {any} */ id) => (Number.isInteger(id) ? notes().find((n) => n.id === id) : undefined);
  const reachable = (client, n) => Math.hypot(n.x - client.x, n.z - client.z) < NOTE_ASK_REACH;
  /** Yours, or lying on a lot that is yours or your crew's. */
  function mayClear(client, n) {
    if (!n.pid) return false;
    if (n.pid === client.profile.pid) return true;
    const lot = lotAt(n.x, n.z);
    return lot >= 0 && ['owner', 'crew'].includes(hub.builds.role(client, lot));
  }

  hub.on('note_open', (client, msg) => {
    const n = find(msg.id);
    if (!n || !reachable(client, n)) return;
    const { pid } = client.profile;
    hub.send(client, {
      type: 'note', id: n.id, text: n.text, name: n.name, pid: n.pid, t: n.t, thanks: n.by.length, thanked: n.by.includes(pid),
      may: mayClear(client, n), tpose: n.tpose, steps: n.steps,
    });
  }, { perSecond: 4, burst: 12 });

  hub.on('note_thank', (client, msg) => {
    const n = find(msg.id);
    const { pid } = client.profile;
    if (!n || !reachable(client, n) || n.pid === pid || n.by.includes(pid) || n.by.length >= MAX_THANKS) return;
    n.by.push(pid);
    n.until = Math.max(n.until, Math.min(n.until + THANKS_DAYS * DAY_MS, hub.now() + NOTE_DAYS_MOST * DAY_MS));
    store.save();
    hub.send(client, { type: 'note_thanks', id: n.id, thanks: n.by.length });
  }, { perSecond: 1, burst: 5 });

  hub.on('note_report', (client, msg) => {
    const n = find(msg.id);
    const { pid } = client.profile;
    if (!n?.pid || !reachable(client, n) || n.pid === pid || n.reports.includes(pid)) return;
    n.reports.push(pid);
    if (n.reports.length >= REPORTS_TO_REMOVE) {
      const { steps, ...rest } = n;
      store.data.removed = [...store.data.removed, { ...rest, at: hub.now() }].slice(-MAX_REMOVED);
      drop((o) => o === n);
    }
    changed();
    show(client);
  }, { perSecond: 0.3, burst: 4 });

  hub.on('note_del', (client, msg) => {
    const n = find(msg.id);
    if (!n || !mayClear(client, n)) return;
    drop((o) => o === n);
    show(client);
    sendMine(client);
  }, { perSecond: 2, burst: 12 });

  function sendMine(client) {
    const { pid } = client.profile;
    hub.send(client, {
      type: 'notes_mine',
      list: notes().filter((n) => n.pid === pid).reverse().map((n) => ({ id: n.id, text: n.text, t: n.t, until: n.until, thanks: n.by.length, x: n.x, y: n.y, z: n.z })),
    });
  }
  hub.on('notes_mine', sendMine, { perSecond: 1, burst: 4 });
}
