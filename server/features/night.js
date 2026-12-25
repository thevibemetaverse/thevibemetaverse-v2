import {
  FAR, LAMP, NEAR, REACH, REST_EVERY, SEALED_R, START_R, TOUCH, TWO_SIDES, dayOf, edgeSpeed, holeAt, linkedPush, neighborsOut, nextNight, nightOf, pickAngle,
} from '../../public/shared/night.js';
import { PAY } from '../../public/shared/tokens.js';
import { intInRange } from '../sanitize.js';

/**
 * Hold back the dark. Once a night, if somebody is at the lamp on the Green, holes open in the ground around it and
 * grow toward it. Arms out near an edge push it back. The server runs all of it; browsers only draw it.
 *
 * Client → server: night_ask {before?} · night_came {pid}   I followed this person's call for help
 * Server → client: welcome.night, night {streak, best, on, from, to, people, helpers, scar, by}
 *                  by: the names on the lamp, whoever held the latest night that was held; the last one may be a number: that many more
 *                  dark {h: [[x, z, r, speed]]}   five times a second, to whoever is near enough to see it
 *                  night_end {row, streak, best, before, together, you, paid, named}   named: your name went on the lamp
 *                  nights {rows, more, top}       newest first
 */

const TICK_MS = 200;
const SEE = 900;
/** Still one of the people looking after it, once they've started. */
const STAY = 260;
/** Someone who hasn't moved or raised their arms for this long isn't counted. */
const AWAKE_MS = 180_000;
/** Too late to start tonight. */
const LATE_MS = 60_000;
/** With nobody left, it goes away this soon and the night doesn't count. */
const ALONE_MS = 10_000;
/** Between one hole closing and the next opening. */
const REST_MS = 4_000;
const ROWS_KEPT = 1_000;
const NAMES_KEPT = 40;
const PEOPLE_KEPT = 1_000;
/** Names there's room for on the lamp. */
const ON_LAMP = 6;
const PAGE = 20;
const TOP = 10;
/** Seconds of holding that count as having helped. */
const HELPED = 5;
/** Share of a lost night one person brings back in a second. */
const MEND = 0.02;

/** @typedef {{ id: number, n: number, at: number, held: boolean, secs: number, count: number, by: [string, string, number][] }} Row by: pid, name, seconds of holding, most first */

export function register(hub) {
  const store = hub.openStore('night', {
    /** Nights held in a row, by everybody together. */
    streak: 0,
    best: 0,
    /** The last day whose night is settled. */
    day: -1,
    /** What the last lost night left bare, 1 to 0. */
    scar: 0,
    rows: /** @type {Row[]} */ ([]),
    /** pid → nights held, seconds of holding in all. */
    people: /** @type {Record<string, { name: string, nights: number, secs: number, at: number }>} */ ({}),
  });
  const { data } = store;

  /** @typedef {{ angle: number, x: number, z: number, r: number, speed: number }} Hole */
  /** @type {null | { day: number, n: number, began: number, to: number, holes: Hole[], restUntil: number, last: number[], people: number, helpers: number, most: Set<string>, emptySince: number, held: Map<string, { name: string, secs: number, host: string }> }} */
  let fight = null;
  let last = hub.now();
  let told = '';

  // -- Who's here --

  /** @type {WeakMap<object, { x: number, z: number, at: number }>} */
  const seen = new WeakMap();
  function awake(c, t) {
    const s = seen.get(c);
    if (!s || c.signalAt || Math.hypot(c.x - s.x, c.z - s.z) > 1) seen.set(c, { x: c.x, z: c.z, at: t });
    return t - /** @type {any} */ (seen.get(c)).at < AWAKE_MS;
  }
  const fromLamp = (c) => Math.hypot(c.x - LAMP.x, c.z - LAMP.z);

  /** One entry for each person at it, however many windows they have open. */
  function defenders(t) {
    const out = new Map();
    for (const c of hub.clients.values()) {
      const { pid } = c.profile;
      const d = fromLamp(c);
      const close = awake(c, t) && (d < NEAR || (fight?.most.has(pid) && d < STAY));
      if (close) out.set(pid, c);
    }
    return out;
  }

  /** People pushing at a hole, or at anything round a point, in groups of linked arms. */
  function pushing(near) {
    const done = new Set();
    let push = 0;
    /** @type {any[]} */
    const people = [];
    for (const c of hub.clients.values()) {
      if (!c.signalAt || done.has(c) || !near(c)) continue;
      const group = hub.land.chain(c).filter((o) => near(o) && !done.has(o));
      // chain() counts whoever asks, ready or not.
      const ready = group.filter((o) => hub.now() - o.signalAt > 1_400);
      for (const o of group) done.add(o);
      // By person, not by window.
      push += linkedPush(new Set(ready.map((o) => o.profile.pid)).size);
      people.push(...ready);
    }
    return { push, people };
  }

  // -- Telling people --

  function publicState() {
    const { from, to } = fight ? { from: fight.began, to: fight.to } : nextNight(settled(hub.now()));
    return { streak: data.streak, best: data.best, on: Boolean(fight), from, to, people: fight?.people ?? 0, helpers: fight?.helpers ?? 0, scar: Math.ceil(data.scar * 50) / 50, by: onLamp() };
  }
  /** The latest held night's names. */
  function onLamp() {
    const row = data.rows.findLast((r) => r.held);
    if (!row) return [];
    const names = row.by.slice(0, ON_LAMP).map(([, name]) => name);
    return row.count > names.length ? [...names, row.count - names.length] : names;
  }
  /** Once tonight is over, "next" means tomorrow. */
  const settled = (t) => (data.day >= dayOf(t) ? nightOf(dayOf(t)).to : t);

  function tell() {
    const now = publicState();
    const s = JSON.stringify(now);
    if (s === told) return;
    told = s;
    hub.broadcast({ type: 'night', ...now });
  }

  const holes = () => (fight?.holes ?? []).map((h) => [h.x, h.z, h.r, h.speed].map((v) => Math.round(v * 10) / 10));
  function showDark() {
    const h = holes();
    for (const c of hub.clients.values()) if (fromLamp(c) < SEE) hub.send(c, { type: 'dark', h });
  }

  // -- The night --

  function begin(t, day) {
    data.scar = 0;
    fight = {
      day, n: data.streak + 1, began: t, to: nightOf(day).to, holes: [], restUntil: t + 1_500, last: [],
      people: 1, helpers: 0, most: new Set(), emptySince: 0, held: new Map(),
    };
  }

  function openHoles(t) {
    if (!fight || t < fight.restUntil) return;
    const want = fight.people >= TWO_SIDES ? 2 : 1;
    if (fight.holes.length >= want) return;
    const angle = pickAngle([...fight.holes.map((h) => h.angle), ...fight.last.slice(-1)]);
    fight.last.push(angle);
    fight.holes.push({ angle, ...holeAt(angle), r: START_R, speed: 0 });
    // The second side opens a little after the first.
    fight.restUntil = t + REST_MS;
  }

  function step(t, dt) {
    if (!fight) return;
    const f = fight;
    const here = defenders(t);
    for (const pid of here.keys()) f.most.add(pid);
    if (here.size) f.emptySince = 0;
    else if (!f.emptySince) f.emptySince = t;
    else if (t - f.emptySince > ALONE_MS) return callOff();
    f.people = Math.max(1, here.size);
    f.helpers = neighborsOut(f.people);
    if (t >= f.to) return finish(t, true);
    openHoles(t);
    for (const h of [...f.holes]) {
      const { push, people } = pushing((c) => c.y < 60 && Math.abs(Math.hypot(c.x - h.x, c.z - h.z) - h.r) < REACH && Math.hypot(c.x - h.x, c.z - h.z) > h.r - 4);
      for (const c of new Map(people.map((p) => [p.profile.pid, p])).values()) {
        const { pid } = c.profile;
        f.most.add(pid);
        const was = f.held.get(pid) ?? { name: '', secs: 0, host: '' };
        f.held.set(pid, { name: c.name || was.name, secs: was.secs + dt / 1000, host: c.nightHost ?? was.host });
      }
      h.speed = edgeSpeed({ n: f.n, people: f.people / f.holes.length, push, helpers: f.helpers, since: (t - f.began) / 1000 });
      h.r += h.speed * (dt / 1000);
      if (h.r < SEALED_R) {
        f.holes.splice(f.holes.indexOf(h), 1);
        f.restUntil = t + REST_MS;
      } else if (h.r > FAR - TOUCH) return finish(t, false);
    }
  }

  /** Everybody left: it never happened. */
  function callOff() {
    data.day = /** @type {any} */ (fight).day;
    fight = null;
    store.save();
    showDark();
  }

  function finish(t, held) {
    const f = /** @type {NonNullable<typeof fight>} */ (fight);
    const before = data.streak;
    const helped = [...f.held].filter(([, p]) => p.secs >= HELPED).sort((a, b) => b[1].secs - a[1].secs);
    // Nobody lifted an arm: the dark may win, but it can't be said that anybody held it.
    if (held && !helped.length) return callOff();
    if (held) data.streak = f.n;
    // Alone, you can only win: one person having a bad night doesn't undo what everybody did.
    else if (f.held.size > 1) data.streak = Math.floor(before / REST_EVERY) * REST_EVERY;
    data.best = Math.max(data.best, data.streak);
    data.day = f.day;
    data.scar = held ? 0 : 1;
    /** @type {Row} */
    const row = {
      id: (data.rows.at(-1)?.id ?? 0) + 1, n: f.n, at: t, held, secs: Math.round((t - f.began) / 1000), count: helped.length,
      by: helped.slice(0, NAMES_KEPT).map(([pid, p]) => [pid, p.name || 'Someone', Math.round(p.secs)]),
    };
    data.rows.push(row);
    if (data.rows.length > ROWS_KEPT) data.rows.splice(0, data.rows.length - ROWS_KEPT);
    for (const [pid, p] of helped) {
      const sum = Object.hasOwn(data.people, pid) ? data.people[pid] : (data.people[pid] = { name: '', nights: 0, secs: 0, at: 0 });
      Object.assign(sum, { name: p.name || sum.name || 'Someone', nights: sum.nights + (held ? 1 : 0), secs: sum.secs + Math.round(p.secs), at: t });
    }
    const all = Object.keys(data.people);
    if (all.length > PEOPLE_KEPT) {
      all.sort((a, b) => data.people[a].nights - data.people[b].nights || data.people[a].at - data.people[b].at);
      for (const pid of all.slice(0, all.length - PEOPLE_KEPT)) delete data.people[pid];
    }
    // Whoever called somebody who came and helped, and whoever came.
    const paid = new Map(helped.map(([pid]) => [pid, held ? PAY.NIGHT : PAY.NIGHT_LOST]));
    for (const [pid, p] of helped) {
      if (!p.host || p.host === pid || !paid.has(p.host)) continue;
      for (const who of [pid, p.host]) paid.set(who, Math.min(PAY.NIGHT * 5, (paid.get(who) ?? 0) + PAY.NIGHT_CALLED));
    }
    for (const [pid, d] of paid) hub.tokens.addTo(pid, d);
    fight = null;
    store.save();
    const { by, ...short } = row;
    for (const c of hub.clients.values()) {
      const { pid } = c.profile;
      if (!f.most.has(pid) && fromLamp(c) > SEE) continue;
      hub.send(c, { type: 'night_end', row: short, streak: data.streak, best: data.best, before, together: f.held.size > 1, you: Math.round(f.held.get(pid)?.secs ?? 0), paid: paid.get(pid) ?? 0, named: held && helped.slice(0, ON_LAMP).some(([id]) => id === pid) });
    }
    showDark();
  }

  /** By day: arms out round the lamp bring back what was lost. */
  function mend(dt) {
    if (!data.scar) return;
    const { push } = pushing((c) => fromLamp(c) < NEAR * 2);
    if (!push) return;
    data.scar = Math.max(0, data.scar - push * MEND * (dt / 1000));
    store.save();
  }

  hub.every(TICK_MS, () => {
    const t = hub.now();
    const dt = Math.min(1_000, Math.max(0, t - last));
    last = t;
    if (fight) {
      step(t, dt);
      if (fight) showDark();
    } else {
      const day = dayOf(t);
      const { from, to } = nightOf(day);
      if (data.day < day && t >= from && t < to - LATE_MS) {
        if (defenders(t).size) begin(t, day);
      } else mend(dt);
    }
    tell();
  });

  hub.onJoin((client, welcome) => {
    welcome.night = { ...publicState(), h: holes() };
  });

  hub.on('night_came', (client, msg) => {
    if (typeof msg.pid === 'string' && /^[0-9a-f]{10}$/.test(msg.pid) && msg.pid !== client.profile.pid) client.nightHost = msg.pid;
  }, { perSecond: 1, burst: 2 });

  hub.on('night_ask', (client, msg) => {
    const before = intInRange(msg.before, 1, Number.MAX_SAFE_INTEGER) ?? Infinity;
    const older = data.rows.filter((r) => r.id < before);
    const top = Object.entries(data.people).sort((a, b) => b[1].nights - a[1].nights || b[1].secs - a[1].secs).slice(0, TOP);
    hub.send(client, {
      type: 'nights', rows: older.slice(-PAGE).reverse(), more: older.length > PAGE, before: before === Infinity ? 0 : before,
      top: top.map(([pid, p]) => [pid, p.name, p.nights, p.secs]),
    });
  }, { perSecond: 1, burst: 5 });
}
