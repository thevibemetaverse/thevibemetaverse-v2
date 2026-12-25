import { mkdirSync } from 'fs';
import { join } from 'path';
import {
  MAX_COMPONENTS, MAX_PIECES, MAX_WIRES, PIECES, Structure, TINTS, WIRE_REACH, decodeBuild, encodeBuild, isComponent, quantize, shapeOf, validPiece,
} from '../../public/shared/pieces.js';
import { scorePower } from '../../public/shared/power.js';
import { LOTS, lampOf } from '../../public/shared/land.js';

/**
 * What people have built. One save per lot: DATA_DIR/lots/<n>.json.
 *
 * Client → server
 *   piece_add {lot, k, ps: [[t, m, x16, y16, z16, turn, tint]], s?: [slot]} · piece_del {lot, ids} · piece_paint {lot, id, m, tint}
 *   wire_add {lot, a, b, slack} · wire_del {lot, i} · door {lot, id, open} · crew_add {id} · crew_del {pid}
 * Server → client
 *   shapes {list: [[lot, shape, lit]]}   far away: heights and how many windows are lit
 *   build {lot, build, wires, crew, doors, mine} · build_far {lot}   coming near, going away
 *   piece_add {lot, k, by, ids, ps} · piece_del {lot, by, ids, fell} · piece_no {k, why} · … the others echo as sent
 *
 * The owner of a lot builds there, on it and on ground they loaded. Crew they let in may add, and change or take
 * back only what they added themselves, as long as nothing of anyone else's comes down with it. Everyone else may open the doors.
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
   *   doors: Set<number>, by: Map<number, string>, ran: Map<number, string>, stale: boolean, components: number }} Site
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
    s = {
      store, structure, wires, crew: store.data.crew ?? {}, doors: new Set(), by: new Map(), ran: new Map(), stale: false,
      components: structure.pieces.filter((p) => p && isComponent(p.t)).length,
    };
    sites.set(n, s);
    return s;
  }

  /** Written out a few seconds later; encoding the whole build on every click would be a waste. */
  const touch = (s) => { s.stale = true; };
  function settleSaves() {
    for (const [n, s] of sites) {
      if (!s.stale) continue;
      s.stale = false;
      while (s.wires.length && !s.wires.at(-1)) s.wires.pop();
      Object.assign(s.store.data, { v: 1, build: encodeBuild(s.structure.pieces), wires: s.wires, crew: s.crew });
      s.store.save();
      if (s.structure.count) {
        const { lights } = scorePower(s.structure, [], { night: true, wires: s.wires.filter(Boolean) });
        index.data.shapes[n] = { shape: shapeOf(s.structure.pieces), lit: Math.min(1, Math.round(lights * 12.5) / 100) };
      } else delete index.data.shapes[n];
      index.save();
    }
  }

  /** @param {any} msg */
  const lotNumber = (msg) => (Number.isInteger(msg.lot) && LOTS[msg.lot] ? msg.lot : -1);
  const ownerOf = (n) => hub.land.lots[n]?.owner;
  /** 'owner', 'crew' or ''. */
  function role(client, n) {
    const { pid } = client.profile;
    const owner = ownerOf(n);
    if (!owner) return '';
    if (owner === pid) return 'owner';
    return sites.has(n) && Object.hasOwn(site(n).crew, pid) ? 'crew' : '';
  }
  const tell = (n, msg) => { for (const c of hub.clients.values()) if (c.builds?.has(n)) hub.send(c, { lot: n, ...msg }); };
  const within = (client, n, p, reach) => Math.hypot(LOTS[n].x + p.x - client.x, LOTS[n].z + p.z - client.z) <= reach;

  hub.on('piece_add', (client, msg) => {
    const k = Number.isInteger(msg.k) ? msg.k : 0;
    const no = (why) => hub.send(client, { type: 'piece_no', k, why });
    const n = lotNumber(msg);
    if (n < 0 || !role(client, n)) return no('lot');
    if (!Array.isArray(msg.ps) || !msg.ps.length || msg.ps.length > MAX_BATCH) return no('shape');
    const s = site(n);
    const owner = ownerOf(n);
    const ids = [];
    const ps = [];
    let why = 'support';
    msg.ps.forEach((a, i) => {
      const raw = toPiece(a);
      if (!validPiece(raw)) { why = 'shape'; return; }
      const p = quantize(raw);
      if (s.structure.count >= MAX_PIECES || (isComponent(p.t) && s.components >= MAX_COMPONENTS)) { why = 'full'; return; }
      if (!hub.land.mayBuild(owner, LOTS[n].x + p.x, LOTS[n].z + p.z)) { why = 'lot'; return; }
      if (!within(client, n, p, REACH)) { why = 'far'; return; }
      if (s.structure.taken(p)) { why = 'taken'; return; }
      if (!s.structure.test(p)) return;
      // The browser has already drawn it in a slot of its own choosing; keep that when it's free.
      const want = Array.isArray(msg.s) ? msg.s[i] : undefined;
      const slot = Number.isInteger(want) && want >= 0 && want < Math.min(MAX_PIECES, s.structure.pieces.length + 64) && !s.structure.pieces[want] ? want : undefined;
      const id = s.structure.add(p, slot);
      if (isComponent(p.t)) s.components++;
      s.by.set(id, client.profile.pid);
      ids.push(id);
      ps.push(toWire(p));
    });
    if (!ids.length) return no(why);
    touch(s);
    tell(n, { type: 'piece_add', k, by: client.id, ids, ps });
  }, { perSecond: 14, burst: 40 });

  /** Pieces out, whatever stood on them down, and their cables gone. */
  function take(s, ids) {
    const count = (list) => { for (const i of list) if (s.structure.pieces[i] && isComponent(s.structure.pieces[i].t)) s.components--; };
    count(ids);
    const before = s.structure.pieces.slice();
    const fell = s.structure.remove(ids);
    for (const i of fell) if (isComponent(before[i].t)) s.components--;
    for (const i of [...ids, ...fell]) {
      s.by.delete(i);
      s.doors.delete(i);
    }
    s.wires.forEach((w, i) => { if (w && !(s.structure.pieces[w[0]] && s.structure.pieces[w[1]])) s.wires[i] = null; });
    return fell;
  }

  hub.on('piece_del', (client, msg) => {
    const n = lotNumber(msg);
    const who = n < 0 ? '' : role(client, n);
    if (!who || !Array.isArray(msg.ids) || msg.ids.length > MAX_BATCH) return;
    const s = site(n);
    const ids = [...new Set(msg.ids)].filter((i) => Number.isInteger(i) && s.structure.pieces[i]
      && within(client, n, s.structure.pieces[i], REACH) && (who === 'owner' || s.by.get(i) === client.profile.pid));
    if (!ids.length) return;
    // Taking your own beam back must not bring the owner's roof down.
    if (who !== 'owner' && s.structure.falls(ids).some((i) => s.by.get(i) !== client.profile.pid)) return;
    const fell = take(s, ids);
    touch(s);
    tell(n, { type: 'piece_del', by: client.id, ids, fell });
  }, { perSecond: 10, burst: 30 });

  hub.on('piece_paint', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || !role(client, n) || !Number.isInteger(msg.id)) return;
    const s = site(n);
    const p = s.structure.pieces[msg.id];
    if (!p || !within(client, n, p, REACH) || !PIECES[p.t].mats.includes(msg.m) || !Number.isInteger(msg.tint) || msg.tint < 0 || msg.tint >= TINTS.length) return;
    if (role(client, n) !== 'owner' && s.by.get(msg.id) !== client.profile.pid) return;
    // A new material can be weaker than the old one; only colour changes are always safe.
    if (msg.m !== p.m) return;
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
    if (!a || !b || !isComponent(a.t) || !isComponent(b.t) || !within(client, n, b, REACH)) return;
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > WIRE_REACH) return;
    if (s.wires.some((w) => w && ((w[0] === msg.a && w[1] === msg.b) || (w[0] === msg.b && w[1] === msg.a)))) return;
    let i = s.wires.indexOf(null);
    if (i < 0) i = s.wires.length;
    if (i >= MAX_WIRES) return;
    const w = [msg.a, msg.b, Math.max(0, Math.min(12, msg.slack))];
    s.wires[i] = w;
    s.ran.set(i, client.profile.pid);
    touch(s);
    tell(n, { type: 'wire_add', by: client.id, i, w });
  }, { perSecond: 5, burst: 20 });

  hub.on('wire_del', (client, msg) => {
    const n = lotNumber(msg);
    if (n < 0 || !role(client, n) || !Number.isInteger(msg.i)) return;
    const s = site(n);
    if (!s.wires[msg.i] || (role(client, n) !== 'owner' && s.ran.get(msg.i) !== client.profile.pid)) return;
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

  hub.on('crew_add', (client, msg) => {
    const own = hub.land.lotOf(client.profile.pid);
    const other = [...hub.clients.values()].find((c) => c.id === msg.id);
    if (!own || !other || other === client || Math.hypot(other.x - client.x, other.z - client.z) > CREW_REACH) return;
    const s = site(own.i);
    if (Object.keys(s.crew).length >= MAX_CREW) return;
    s.crew[other.profile.pid] = other.name;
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
      const near = [];
      for (const key of Object.keys(hub.land.lots)) {
        const n = Number(key);
        const lamp = lampOf(n);
        const d = Math.min(Math.hypot(LOTS[n].x - client.x, LOTS[n].z - client.z), Math.hypot(lamp.x - client.x, lamp.z - client.z));
        const own = ownerOf(n) === client.profile.pid;
        if (client.builds.has(n)) {
          if (d > FORGET && !own) {
            client.builds.delete(n);
            hub.send(client, { type: 'build_far', lot: n });
          }
        } else if (d < NEAR || own) near.push([d, n]);
      }
      if (!near.length) continue;
      const [, n] = near.sort((a, b) => a[0] - b[0])[0];
      const s = site(n);
      client.builds.add(n);
      hub.send(client, {
        type: 'build', lot: n, build: encodeBuild(s.structure.pieces), wires: s.wires, doors: [...s.doors],
        mine: ownerOf(n) === client.profile.pid ? [] : [...s.by].filter(([, pid]) => pid === client.profile.pid).map(([i]) => i),
        crew: ownerOf(n) === client.profile.pid || Object.hasOwn(s.crew, client.profile.pid) ? Object.entries(s.crew) : [],
      });
    }
  });

  hub.every(2_000, () => {
    settleSaves();
    const { shapes } = index.data;
    for (const client of hub.clients.values()) {
      if (!client.shapes) continue;
      const list = [];
      for (const [key, shape] of Object.entries(shapes)) {
        const n = Number(key);
        if (!LOTS[n] || client.shapes.get(n) === shape || Math.hypot(LOTS[n].x - client.x, LOTS[n].z - client.z) > FAR) continue;
        client.shapes.set(n, shape);
        list.push([n, shape.shape, shape.lit]);
        if (list.length >= SHAPES_PER_TICK) break;
      }
      if (list.length) hub.send(client, { type: 'shapes', list });
    }
  });
  // Nothing built in the last two seconds is lost to a deploy.
  for (const signal of ['SIGTERM', 'SIGINT']) process.prependListener(signal, settleSaves);

  /** For other features: what stands on a lot. */
  hub.builds = { site, take, touch, tell, role };
}
