import { mkdirSync } from 'fs';
import { beforeFlush } from '../store.js';
import { join } from 'path';
import {
  GUEST, MAX_COMPONENTS, MAX_PIECES, MAX_WIRES, PIECES, Structure, TINTS, WIRE_REACH, decodeBuild, encodeBuild, inTheWay, isComponent, onLot, quantize, shapeOf, validPiece,
} from '../../public/shared/pieces.js';
import { scorePower } from '../../public/shared/power.js';
import { LOTS, lampOf } from '../../public/shared/land.js';
import { priceOf, rateOf, roomIn } from '../../public/shared/tokens.js';
import { findProfileByPid } from '../profiles.js';
import { itemsFor } from '../../public/shared/unlocks.js';

/**
 * What people have built. One save per lot: DATA_DIR/lots/<n>.json.
 *
 * Client → server
 *   piece_add {lot, k, ps: [[t, m, x16, y16, z16, turn, tint]], s?: [slot]} · piece_del {lot, ids} · piece_paint {lot, id, m, tint}
 *   wire_add {lot, a, b, slack} · wire_del {lot, i} · door {lot, id, open} · crew_add {id} · crew_del {pid}
 * Server → client
 *   shapes {list: [[lot, shape, lit]]}   far away: heights and how many windows are lit
 *   build {lot, build, wires, crew, doors, guests: [[pid, name, [slot]]]} · build_far {lot}   coming near, going away
 *   piece_add {lot, k, by, ids, ps, guest?: [pid, name]} · piece_del {lot, by, ids, fell} · piece_no {k, why} · … the others echo as sent
 *
 * Pieces cost tokens and give them all back when they go, to whoever paid. The first piece of your own house needs an
 * account. Racks with power make tokens for the lot's owner: rack_take {lot} → racks {lot, n, rate, room}
 *
 * The owner of a lot builds there, on it and on ground they loaded. Crew they let in may change anything on the lot.
 * Anyone else may open the doors and add: a few pieces each, clear of the doors and the lamp, and take back only their
 * own, as long as nothing of anyone else's comes down with it. The owner and crew can take any of it away.
 */

const NEAR = 420;
const FORGET = 620;
const FAR = 1600;
/** Hands reach this far from where you stand. */
const REACH = 130;
const DOOR_REACH = 30;
const CREW_REACH = 60;
const MAX_BATCH = 24;
const MAX_CREW = 12;
const SHAPES_PER_TICK = 24;
/** After refusing an edit the browser has already drawn, send the house again, at most this often. */
const AGAIN_MS = 2000;
const MAX_GUESTS = 200;

const ints = (list, n) => Array.isArray(list) && list.length === n && list.every(Number.isInteger);
const toPiece = (a) => (ints(a, 7) ? { t: a[0], m: a[1], x: a[2] / 16, y: a[3] / 16, z: a[4] / 16, turn: a[5], tint: a[6] } : null);
const toWire = (p) => [p.t, p.m, Math.round(p.x * 16), Math.round(p.y * 16), Math.round(p.z * 16), p.turn, p.tint];

export function register(hub) {
  try {
    mkdirSync(join(process.env.DATA_DIR || join(process.cwd(), 'data'), 'lots'), { recursive: true });
  } catch { /* read-only disk: store.js already says so */ }

  /** What a build looks like from far away, so nobody has to open its save to draw a skyline. */
  const index = hub.openStore('lot-shapes', { shapes: /** @type {Record<string, { shape: string, lit: number }>} */ ({}) });

  /**
   * @typedef {{ store: any, structure: Structure, wires: Array<number[] | null>, crew: Record<string, string>,
   *   doors: Set<number>, guests: Map<string, { name: string, used: number }>, by: Map<number, string>, paid: Map<number, string>, stale: boolean, components: number }} Site
   */
  /** @type {Map<number, Site>} */
  const sites = new Map();

  /** @param {number} n */
  function site(n) {
    let s = sites.get(n);
    if (s) return s;
    const store = hub.openStore(`lots/${n}`, { v: 1, build: '', wires: [], crew: {} });
    const structure = new Structure(decodeBuild(store.data.build));
    const wires = (Array.isArray(store.data.wires) ? store.data.wires : []).slice(0, MAX_WIRES)
      .map((w) => (ints(w, 3) && structure.pieces[w[0]] && structure.pieces[w[1]] ? w : null));
    /** Slot → the guest who put it there. What they have used up doesn't come back when the owner clears it away. */
    const by = new Map();
    const guests = new Map();
    for (const [pid, g] of Object.entries(store.data.guests ?? {})) {
      const ids = Array.isArray(g?.ids) ? g.ids.filter((i) => Number.isInteger(i) && structure.pieces[i]) : [];
      for (const i of ids) by.set(i, pid);
      guests.set(pid, { name: String(g?.name ?? ''), used: Math.max(ids.length, Number.isInteger(g?.used) ? g.used : 0) });
    }
    /** Slot → who paid for it, when that isn't the owner. */
    const paid = new Map();
    for (const [pid, ids] of Object.entries(store.data.paid ?? {})) if (Array.isArray(ids)) for (const i of ids) if (structure.pieces[i]) paid.set(i, pid);
    s = {
      store, structure, wires, crew: store.data.crew ?? {}, doors: new Set(), guests, by, paid, stale: false,
      components: structure.pieces.filter((p) => p && isComponent(p.t)).length,
    };
    sites.set(n, s);
    return s;
  }

  /** [pid, name, slots] of everyone who has added something. */
  function guestList(s) {
    const slots = new Map([...s.guests.keys()].map((pid) => [pid, []]));
    for (const [i, pid] of s.by) slots.get(pid)?.push(i);
    return [...slots].map(([pid, ids]) => [pid, s.guests.get(pid).name, ids]);
  }

  /** What the racks have made up to now. */
  function racks(s) {
    const r = s.store.data.racks ?? { n: 0, rate: 0, room: 0, at: hub.now() };
    const t = hub.now();
    return { n: Math.max(r.n, Math.min(r.room, r.n + (r.rate * Math.max(0, t - r.at)) / 60_000)), rate: r.rate, room: r.room, at: t };
  }
  function tellRacks(n) {
    const { n: made, rate, room } = racks(site(n));
    for (const c of hub.clients.values()) if (c.profile.pid === ownerOf(n)) hub.send(c, { type: 'racks', lot: n, n: made, rate, room });
  }

  /** Written out a few seconds later; encoding the whole build on every click would be a waste. */
  const touch = (s) => { s.stale = true; };
  function settleSaves() {
    for (const [n, s] of sites) {
      if (!s.stale) continue;
      s.stale = false;
      while (s.wires.length && !s.wires.at(-1)) s.wires.pop();
      Object.assign(s.store.data, { v: 1, build: encodeBuild(s.structure.pieces), wires: s.wires, crew: s.crew, guests: Object.fromEntries(guestList(s).map(([pid, name, ids]) => [pid, { name, used: s.guests.get(pid).used, ids }])) });
      const paid = {};
      for (const [i, pid] of s.paid) (paid[pid] ??= []).push(i);
      s.store.data.paid = paid;
      const at = { wires: s.wires.filter(Boolean) };
      const night = s.structure.count ? scorePower(s.structure, [], { night: true, ...at }) : null;
      const count = s.structure.pieces.filter((p) => p && PIECES[p.t].key === 'server').length;
      // Half the time it's night, and panels sleep.
      const rate = count && night ? (rateOf(night) + rateOf(scorePower(s.structure, [], at))) / 2 : 0;
      if (count || s.store.data.racks) {
        s.store.data.racks = { ...racks(s), rate, room: roomIn(count) };
        tellRacks(n);
      }
      s.store.save();
      if (night) {
        const { lights } = night;
        const next = { shape: shapeOf(s.structure.pieces), lit: Math.min(1, Math.round(lights * 12.5) / 100) };
        const was = index.data.shapes[n];
        // The same object means nothing anyone could see from there has changed.
        if (was?.shape !== next.shape || was.lit !== next.lit) index.data.shapes[n] = next;
      } else delete index.data.shapes[n];
      index.save();
    }
  }

  /** @param {any} msg */
  const lotNumber = (msg) => (Number.isInteger(msg.lot) && LOTS[msg.lot] ? msg.lot : -1);
  const ownerOf = (n) => hub.land.lots[n]?.owner;
  /** 'owner', 'crew', 'guest' for anyone standing near somebody's house, or ''. */
  function role(client, n) {
    const { pid } = client.profile;
    const owner = ownerOf(n);
    if (!owner) return '';
    if (owner === pid) return 'owner';
    return Object.hasOwn(site(n).crew, pid) ? 'crew' : client.builds?.has(n) ? 'guest' : '';
  }
  const tell = (n, msg) => { for (const c of hub.clients.values()) if (c.builds?.has(n)) hub.send(c, { lot: n, ...msg }); };
  const within = (client, n, p, reach) => Math.hypot(LOTS[n].x + p.x - client.x, LOTS[n].z + p.z - client.z) <= reach;

  /** Whether this person may change these pieces. Guests: their own, if nothing of anyone else's comes down with them. */
  const mayChange = (client, n, s, ids) => role(client, n) !== 'guest'
    || (ids.every((i) => s.by.get(i) === client.profile.pid) && s.structure.falls(ids).every((i) => s.by.get(i) === client.profile.pid));
  /** A guest's cables join their own things: nobody loads somebody else's generator. */
  const mayWire = (client, n, s, [a, b]) => role(client, n) !== 'guest' || (s.by.get(a) === client.profile.pid && s.by.get(b) === client.profile.pid);
  /** They have already drawn it: show them how it really stands. */
  const again = (client, n) => { client.again ??= n; };

  /** Some things have to be given to you first. Once somebody has one, their crew can move it about. */
  const given = (client, owner, t, tint) => itemsFor(PIECES[t], tint)
    .every((item) => hub.quests.has(client.profile, item) || (owner && hub.quests.has(findProfileByPid(owner) ?? client.profile, item)));

  hub.on('piece_add', (client, msg) => {
    const k = Number.isInteger(msg.k) ? msg.k : 0;
    const no = (why) => hub.send(client, { type: 'piece_no', k, why });
    const n = lotNumber(msg);
    const who = n < 0 ? '' : role(client, n);
    if (!who) return no('lot');
    if (!Array.isArray(msg.ps) || !msg.ps.length || msg.ps.length > MAX_BATCH) return no('shape');
    const s = site(n);
    const owner = ownerOf(n);
    const { pid } = client.profile;
    if (who === 'owner' && !s.structure.count && !hub.hasAccount(client)) return no('account');
    let purse = hub.tokens.of(client.profile);
    const had = purse;
    const guest = who === 'guest' ? s.guests.get(pid) ?? { name: client.name, used: 0 } : null;
    if (guest && !s.guests.has(pid) && s.guests.size >= MAX_GUESTS) {
      // Make room by forgetting someone who has nothing standing here.
      const gone = guestList(s).find(([, , slots]) => !slots.length);
      if (!gone) return no('guest');
      s.guests.delete(gone[0]);
    }
    const lamp = { x: lampOf(n).x - LOTS[n].x, z: lampOf(n).z - LOTS[n].z };
    const ids = [];
    const ps = [];
    let why = 'support';
    msg.ps.forEach((a, i) => {
      const raw = toPiece(a);
      if (!validPiece(raw)) { why = 'shape'; return; }
      const p = quantize(raw);
      if (s.structure.count >= MAX_PIECES || (isComponent(p.t) && s.components >= MAX_COMPONENTS)) { why = 'full'; return; }
      if (!given(client, owner, p.t, p.tint)) { why = 'locked'; return; }
      if (!hub.land.mayBuild(owner, LOTS[n].x + p.x, LOTS[n].z + p.z)) { why = 'lot'; return; }
      if (!within(client, n, p, REACH)) { why = 'far'; return; }
      if (who !== 'owner' && !onLot(p)) { why = 'lot'; return; }
      if (guest) {
        if (guest.used >= GUEST.pieces || s.by.size >= GUEST.all) { why = 'guest'; return; }
        if (isComponent(p.t) && [...s.by].filter(([i, q]) => q === pid && isComponent(s.structure.pieces[i].t)).length >= GUEST.parts) { why = 'guest'; return; }
        if (inTheWay(s.structure, p, lamp)) { why = 'way'; return; }
      }
      if (s.structure.taken(p)) { why = 'taken'; return; }
      if (!s.structure.test(p)) return;
      const price = priceOf(p.t, p.m);
      if (price > purse) { why = 'tokens'; return; }
      // The browser has already drawn it in a slot of its own choosing; keep that when it's free.
      const want = Array.isArray(msg.s) ? msg.s[i] : undefined;
      const slot = Number.isInteger(want) && want >= 0 && want < Math.min(MAX_PIECES, s.structure.pieces.length + 64) && !s.structure.pieces[want] ? want : undefined;
      const id = s.structure.add(p, slot);
      purse -= price;
      if (who !== 'owner') s.paid.set(id, pid);
      if (isComponent(p.t)) s.components++;
      if (guest) {
        guest.used++;
        guest.name = client.name;
        s.guests.set(pid, guest);
        s.by.set(id, pid);
      }
      ids.push(id);
      ps.push(toWire(p));
    });
    if (!ids.length) return no(why);
    touch(s);
    hub.tokens.add(client.profile, purse - had); // ahead of the pieces, so the number never jumps back
    tell(n, { type: 'piece_add', k, by: client.id, ids, ps, ...(guest && { guest: [pid, guest.name] }) });
  }, { perSecond: 14, burst: 40 });

  /** Pieces out, whatever stood on them down, and their cables gone. */
  function take(s, ids, pid = '', owner = '') {
    const count = (list) => { for (const i of list) if (s.structure.pieces[i] && isComponent(s.structure.pieces[i].t)) s.components--; };
    count(ids);
    const before = s.structure.pieces.slice();
    const fell = s.structure.remove(ids);
    for (const i of fell) if (isComponent(before[i].t)) s.components--;
    /** Everything goes back to whoever paid. @type {Map<string, number>} */
    const back = new Map();
    for (const i of [...ids, ...fell]) {
      const payer = s.paid.get(i) ?? owner;
      if (payer && before[i]) back.set(payer, (back.get(payer) ?? 0) + priceOf(before[i].t, before[i].m));
      s.paid.delete(i);
      const guest = s.by.get(i) === pid && s.guests.get(pid);
      if (guest) guest.used--;
      s.by.delete(i);
      s.doors.delete(i);
    }
    s.wires.forEach((w, i) => { if (w && !(s.structure.pieces[w[0]] && s.structure.pieces[w[1]])) s.wires[i] = null; });
    for (const [who, n] of back) hub.tokens.addTo(who, n);
    return fell;
  }

  hub.on('piece_del', (client, msg) => {
    const n = lotNumber(msg);
    const who = n < 0 ? '' : role(client, n);
    if (!who || !Array.isArray(msg.ids) || msg.ids.length > MAX_BATCH) return;
    const s = site(n);
    const there = [...new Set(msg.ids)].filter((i) => Number.isInteger(i) && s.structure.pieces[i]);
    const ids = there.filter((i) => within(client, n, s.structure.pieces[i], REACH));
    if (!there.length) return;
    if (ids.length < there.length) again(client, n);
    if (!ids.length) return;
    if (!mayChange(client, n, s, ids)) {
      again(client, n);
      return;
    }
    const fell = take(s, ids, client.profile.pid, ownerOf(n));
    touch(s);
    tell(n, { type: 'piece_del', by: client.id, ids, fell });
  }, { perSecond: 10, burst: 30 });

  hub.on('piece_paint', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || !role(client, n) || !Number.isInteger(msg.id)) return;
    const s = site(n);
    const p = s.structure.pieces[msg.id];
    if (!p || !within(client, n, p, REACH) || !PIECES[p.t].mats.includes(msg.m) || !Number.isInteger(msg.tint) || msg.tint < 0 || msg.tint >= TINTS.length) return;
    if (role(client, n) === 'guest' && s.by.get(msg.id) !== client.profile.pid) {
      again(client, n);
      return;
    }
    // A new material can be weaker than the old one; only colour changes are always safe.
    if (msg.m !== p.m || !given(client, ownerOf(n), 0, msg.tint)) return;
    p.tint = msg.tint;
    touch(s);
    tell(n, { type: 'piece_paint', by: client.id, id: msg.id, m: p.m, tint: p.tint });
  }, { perSecond: 10, burst: 30 });

  hub.on('wire_add', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || !role(client, n) || ![msg.a, msg.b, msg.slack].every(Number.isInteger) || msg.a === msg.b) return;
    const s = site(n);
    const a = s.structure.pieces[msg.a];
    const b = s.structure.pieces[msg.b];
    if (!mayWire(client, n, s, [msg.a, msg.b])) return;
    if (!a || !b || !isComponent(a.t) || !isComponent(b.t) || !within(client, n, b, REACH)) return;
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > WIRE_REACH) return;
    if (s.wires.some((w) => w && ((w[0] === msg.a && w[1] === msg.b) || (w[0] === msg.b && w[1] === msg.a)))) return;
    let i = s.wires.indexOf(null);
    if (i < 0) i = s.wires.length;
    if (i >= MAX_WIRES) return;
    const w = [msg.a, msg.b, Math.max(0, Math.min(12, msg.slack))];
    s.wires[i] = w;
    touch(s);
    tell(n, { type: 'wire_add', by: client.id, i, w });
  }, { perSecond: 5, burst: 20 });

  hub.on('wire_del', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || !role(client, n) || !Number.isInteger(msg.i)) return;
    const s = site(n);
    if (!s.wires[msg.i] || !mayWire(client, n, s, s.wires[msg.i])) return;
    s.wires[msg.i] = null;
    touch(s);
    tell(n, { type: 'wire_del', by: client.id, i: msg.i });
  }, { perSecond: 5, burst: 20 });

  hub.on('door', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || !client.builds?.has(n) || !Number.isInteger(msg.id)) return;
    const s = site(n);
    const p = s.structure.pieces[msg.id];
    if (!p || !PIECES[p.t].door || !within(client, n, p, DOOR_REACH)) return;
    const open = msg.open === true;
    if (open) s.doors.add(msg.id);
    else s.doors.delete(msg.id);
    tell(n, { type: 'door', id: msg.id, open });
  }, { perSecond: 4, burst: 10 });

  /** Empty the racks. Only whoever lives there, and only from close by. */
  hub.on('rack_take', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || role(client, n) !== 'owner') return;
    const s = site(n);
    if (!s.structure.pieces.some((p) => p && PIECES[p.t].key === 'server' && within(client, n, p, DOOR_REACH))) return;
    const r = racks(s);
    const whole = Math.floor(r.n);
    if (whole < 1) return;
    s.store.data.racks = { ...r, n: r.n - whole };
    s.store.save();
    hub.tokens.add(client.profile, whole);
    tellRacks(n);
  }, { perSecond: 1, burst: 3 });

  hub.on('crew_add', (client, msg) => {
    const own = hub.land.lotOf(client.profile.pid);
    const other = [...hub.clients.values()].find((c) => c.id === msg.id);
    if (!own || !other || other === client || Math.hypot(other.x - client.x, other.z - client.z) > CREW_REACH) return;
    const s = site(own.i);
    if (Object.keys(s.crew).length >= MAX_CREW) return;
    s.crew[other.profile.pid] = other.name;
    other.profile.ext.keep = true; // a key to somebody's house is never handed on
    hub.saveProfiles();
    touch(s);
    tell(own.i, { type: 'crew', crew: Object.entries(s.crew) });
  }, { perSecond: 1, burst: 4 });

  hub.on('crew_del', (client, msg) => {
    const own = hub.land.lotOf(client.profile.pid);
    if (!own || typeof msg.pid !== 'string') return;
    const s = site(own.i);
    if (!Object.hasOwn(s.crew, msg.pid)) return;
    delete s.crew[msg.pid];
    touch(s);
    tell(own.i, { type: 'crew', crew: Object.entries(s.crew) });
  }, { perSecond: 1, burst: 4 });

  hub.onJoin((client) => {
    /** Lots whose pieces this client has. @type {Set<number>} */
    client.builds = new Set();
    /** Lots whose shape this client has, and which version. @type {Map<number, any>} */
    client.shapes = new Map();
  });

  // Owned lots only, nearest first, one whole build a tick each: a street fills in as you walk down it.
  hub.every(300, () => {
    for (const client of hub.clients.values()) {
      if (!client.builds) continue;
      if (client.again !== undefined && Date.now() - (client.againAt ?? 0) > AGAIN_MS) {
        client.builds.delete(client.again);
        client.again = undefined;
        client.againAt = Date.now();
      }
      const near = [];
      for (const key of Object.keys(hub.land.lots)) {
        const n = Number(key);
        const lamp = lampOf(n);
        const d = Math.min(Math.hypot(LOTS[n].x - client.x, LOTS[n].z - client.z), Math.hypot(lamp.x - client.x, lamp.z - client.z));
        const own = ownerOf(n) === client.profile.pid;
        if (client.builds.has(n)) {
          if (d > FORGET && !own) {
            client.builds.delete(n);
            const shape = index.data.shapes[n];
            if (shape && client.shapes.get(n) !== shape) {
              client.shapes.set(n, shape);
              hub.send(client, { type: 'shapes', list: [[n, shape.shape, shape.lit]] });
            }
            hub.send(client, { type: 'build_far', lot: n });
          }
        } else if (d < NEAR || own) near.push([d, n]);
      }
      if (!near.length) continue;
      const [, n] = near.sort((a, b) => a[0] - b[0])[0];
      const s = site(n);
      client.builds.add(n);
      if (s.store.data.racks && ownerOf(n) === client.profile.pid) tellRacks(n);
      hub.send(client, {
        type: 'build', lot: n, build: encodeBuild(s.structure.pieces), wires: s.wires, doors: [...s.doors],
        guests: guestList(s).filter(([pid, , ids]) => ids.length && (role(client, n) !== 'guest' || pid === client.profile.pid)),
        crew: ownerOf(n) === client.profile.pid || Object.hasOwn(s.crew, client.profile.pid) ? Object.entries(s.crew) : [],
      });
    }
  });

  let round = 0;
  hub.every(2_000, () => {
    settleSaves();
    round++;
    const { shapes } = index.data;
    for (const client of hub.clients.values()) {
      if (!client.shapes) continue;
      const list = [];
      for (const [key, shape] of Object.entries(shapes)) {
        const n = Number(key);
        // Whoever has the pieces has no use for the shape until they walk away.
        // A distant house going up is news every ten seconds, not every two.
        if (round % 5 && client.shapes.has(n)) continue;
        if (!LOTS[n] || client.builds.has(n) || client.shapes.get(n) === shape || Math.hypot(LOTS[n].x - client.x, LOTS[n].z - client.z) > FAR) continue;
        client.shapes.set(n, shape);
        list.push([n, shape.shape, shape.lit]);
        if (list.length >= SHAPES_PER_TICK) break;
      }
      if (list.length) hub.send(client, { type: 'shapes', list });
    }
  });
  // Nothing built in the last two seconds is lost to a deploy.
  beforeFlush(settleSaves);

  /** Put a finished house on an empty lot. */
  function furnish(n, { pieces, wires, crew }) {
    const s = site(n);
    s.structure = new Structure(pieces);
    Object.assign(s, { wires: [...wires], crew, components: pieces.filter((p) => p && isComponent(p.t)).length });
    s.by.clear();
    s.guests.clear();
    s.paid.clear();
    touch(s);
  }

  /** For other features: what stands on a lot. */
  /** Whether nobody ever put anything up here that's worth keeping, by every record there is of it. */
  const untouched = (n) => {
    const s = site(n);
    return !s.structure.count && !s.store.data.old && !s.store.data.racks && !index.data.shapes[n];
  };
  /** Ready for somebody new: no keys to it and no guests left behind. */
  function clear(n) {
    const s = site(n);
    for (const key of ['guests', 'paid']) delete s.store.data[key];
    Object.assign(s.store.data, { v: 1, build: '', wires: [], crew: {} });
    s.store.save();
    sites.delete(n);
    for (const c of hub.clients.values()) if (c.builds?.delete(n)) hub.send(c, { type: 'build_far', lot: n });
  }

  hub.builds = { site, furnish, take, touch, tell, role, untouched, clear };
}
