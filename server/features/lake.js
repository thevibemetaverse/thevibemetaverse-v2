import { CAST, ELDER, KINDS, LAKE, TAKE_MS, breathes, isWater, riseAt, risesAt, rollKind, skyAt } from '../../public/shared/lake.js';

/**
 * The lake, and what comes out of it. The server decides what is on a line and when it bites, and keeps every thing
 * that was carried off: in someone's hands, on the ground, or in someone's house.
 *
 * Client → server: line_cast {x, z} · line_strike · line_at {x, z, t} · line_land · line_in · line_help {id, on}
 *                  things_ask · thing_take {id} · thing_put {id, x, y, z, r} · thing_let {id, x, z} · thing_give {id, to} · thing_load {id}
 * Server → client: lake {sky} · line {id, x, z} (no x: it's out of the water) · line_nibble {id} · line_take {id} · line_left {id}
 *                  line_fight {id, pull, size} · line_at {id, x, z, t} · line_help {by, id, on} · elder {id, x, z}
 *                  things {list} · thing {…} · thing_gone {id, how, x, z}
 */

const NEAR = 420;
const WAIT_MS = [6_000, 17_000];
/** In the middle of a rise, somebody's already hungry. */
const RISE_WAIT_MS = [1_800, 4_500];
/** Two people on the bank keep each other quiet. */
const COMPANY = 0.65;
const COMPANY_REACH = 26;
/** Striking this soon after a nibble pulls it out of its mouth. */
const SPOOK_MS = 1_100;
const LATE_MS = 450;
const FIGHT_MIN_MS = 1_200;
const FIGHT_MAX_MS = 150_000;
const HELP_REACH = 16;
const ELDER_ODDS = 0.035;
const ELDER_ODDS_TOGETHER = 0.13;

const REACH = 18;
/** Fish out of water, and things nobody carried home. */
const GASP_MS = 70_000;
const LEFT_MS = 15 * 60_000;
const MAX_HOME = 40;
const MAX_THINGS = 4_000;
/** Holds the sky still: `LAKE_SKY='night rain'`. For tests and film. */
const PIN = process.env.LAKE_SKY ?? '';

const between = ([a, b]) => a + Math.random() * (b - a);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const at1 = (v) => Math.round(v * 10) / 10;

/**
 * @typedef {{ x: number, z: number, state: 'wait' | 'take' | 'fight', kind: string, size: number, seed: number, nibbles: number[], takeAt: number, endAt: number, foughtAt: number, due: number, nibbledAt: number, helpers: Set<string>, helped: number }} Line
 * @typedef {{ id: number, k: string, s: number, v: number, by: string, x: number, y: number, z: number, r: number, own: string, at: number, on?: number }} Thing own: whose home it's in, '' for nobody's; on: it finished loading, or two halves became one
 */

export function register(hub) {
  const store = hub.openStore('things', { next: 1, list: /** @type {Record<string, Thing>} */ ({}) });
  const { list } = store.data;
  /** thing id → client id */
  const held = new Map();
  /** @type {Map<string, Line>} */
  const lines = new Map();

  const sky = () => skyAt(hub.now(), PIN);
  const handsOf = (id) => [...held].find(([, by]) => by === id)?.[0];
  /** Tell everyone close enough to care. */
  function near(x, z, msg) {
    for (const c of hub.clients.values()) if (Math.hypot(c.x - x, c.z - z) < NEAR) hub.send(c, msg);
  }

  // -- Lines --

  const anglers = (client) => [...lines.keys()].filter((id) => {
    const c = id === client.id ? null : hub.clients.get(id);
    return c && Math.hypot(c.x - client.x, c.z - client.z) < COMPANY_REACH;
  }).length;

  /** Decide what comes next to a line already in the water. */
  function bait(client, line) {
    const t = hub.now();
    const now = sky();
    const rise = riseAt(line.x, line.z, risesAt(t, now));
    const depth = 1 - Math.hypot(line.x - LAKE.x, line.z - LAKE.z) / LAKE.r;
    const company = anglers(client) > 0;
    const old = rise?.sort === 'deep' && Math.random() < (company ? ELDER_ODDS_TOGETHER : ELDER_ODDS);
    line.kind = old ? ELDER : rollKind(now, rise?.sort ?? '', depth);
    line.size = at1(0.82 + Math.random() ** 2 * 0.5);
    line.seed = Math.floor(Math.random() * 1e6);
    line.state = 'wait';
    line.nibbledAt = 0;
    line.helpers.clear();
    line.helped = 0;
    line.due = 0;
    const wait = between(rise ? RISE_WAIT_MS : WAIT_MS) * (company ? COMPANY : 1);
    line.takeAt = t + wait;
    // The slow ones only lean on it. Small ones pick.
    const n = line.kind === ELDER ? 0 : 1 + Math.floor(Math.random() * 3);
    line.nibbles = Array.from({ length: n }, (_, i) => line.takeAt - (n - i) * (750 + Math.random() * 650)).filter((v) => v > t + 600);
  }

  function out(client) {
    if (lines.delete(client.id)) near(client.x, client.z, { type: 'line', id: client.id });
  }

  hub.on('line_cast', (client, { x, z }) => {
    if (!num(x) || !num(z) || !isWater(x, z, 0) || handsOf(client.id)) return;
    if (Math.hypot(x - client.x, z - client.z) > CAST.MAX + 8) return;
    const line = /** @type {any} */ ({ x: at1(x), z: at1(z), helpers: new Set() });
    lines.set(client.id, line);
    bait(client, line);
    near(x, z, { type: 'line', id: client.id, x: line.x, z: line.z });
  }, { perSecond: 1, burst: 4 });

  hub.on('line_in', out, { perSecond: 2, burst: 5 });

  hub.on('line_strike', (client) => {
    const line = lines.get(client.id);
    if (!line) return;
    const t = hub.now();
    if (line.state === 'wait' && t - line.nibbledAt < SPOOK_MS) {
      bait(client, line);
      near(line.x, line.z, { type: 'line_left', id: client.id });
    }
    if (line.state !== 'take' || t > line.endAt + LATE_MS) return;
    line.state = 'fight';
    line.foughtAt = t;
    const { pull = 1, size = 14 } = KINDS[line.kind] ?? {};
    near(line.x, line.z, { type: 'line_fight', id: client.id, pull, size: size * line.size, old: line.kind === ELDER });
  }, { perSecond: 3, burst: 6 });

  /** Where the fish has got to and how hard the rod bends (0..1), for whoever is watching. */
  hub.on('line_at', (client, { x, z, t }) => {
    const line = lines.get(client.id);
    if (line?.state !== 'fight' || !num(x) || !num(z) || Math.hypot(x - client.x, z - client.z) > CAST.LINE + 20) return;
    line.x = at1(x);
    line.z = at1(z);
    for (const id of line.helpers) {
      const c = hub.clients.get(id);
      if (!c || Math.hypot(c.x - client.x, c.z - client.z) > HELP_REACH) help(id, client.id, false);
    }
    if (line.helpers.size) line.helped++;
    near(line.x, line.z, { type: 'line_at', id: client.id, x: line.x, z: line.z, t: num(t) ? Math.round(Math.min(1, Math.max(0, t)) * 100) / 100 : 0 });
  }, { perSecond: 7, burst: 10 });

  function help(by, id, on) {
    const line = lines.get(id);
    if (!line || (on ? line.helpers.has(by) || line.helpers.size > 5 : !line.helpers.delete(by))) return;
    if (on) line.helpers.add(by);
    near(line.x, line.z, { type: 'line_help', by, id, on });
  }
  /** Hands round the waist of whoever is losing. */
  hub.on('line_help', (client, { id, on }) => {
    const other = typeof id === 'string' ? hub.clients.get(id) : null;
    if (!other || other === client) return;
    if (on === true && (lines.get(id)?.state !== 'fight' || Math.hypot(other.x - client.x, other.z - client.z) > HELP_REACH)) return;
    help(client.id, id, on === true);
  }, { perSecond: 4, burst: 8 });

  hub.on('line_land', (client) => {
    const line = lines.get(client.id);
    if (line?.state !== 'fight') return;
    if (line.kind === ELDER && line.helped < 6) return; // not alone
    line.due = Math.max(hub.now(), line.foughtAt + FIGHT_MIN_MS + (KINDS[line.kind]?.pull ?? 1.5) * 1_500);
  }, { perSecond: 2, burst: 4 });

  function land(client, line) {
    lines.delete(client.id);
    const worth = line.kind === ELDER ? 'ELDER' : (KINDS[line.kind]?.pull ?? 0) > 0.55 ? 'FIGHTER' : 'CATCH';
    for (const id of new Set([client.id, ...line.helpers])) {
      const c = hub.clients.get(id);
      if (c) hub.tokens.pay(c, worth);
    }
    if (line.kind === ELDER) return near(line.x, line.z, { type: 'elder', id: client.id, x: line.x, z: line.z });
    const id = store.data.next++;
    const thing = { id, k: line.kind, s: line.size, v: line.seed, by: client.name || '', x: at1(client.x), y: at1(client.y), z: at1(client.z), r: 0, own: '', at: hub.now() };
    // The other half of a photograph is usually in the lake at the same time.
    if (line.kind === 'photo') {
      const other = Object.values(list).find((o) => o.k === 'photo' && !o.on && !Object.values(list).some((p) => p !== o && p.k === 'photo' && p.v >> 1 === o.v >> 1));
      if (other) thing.v = other.v ^ 1;
    }
    list[id] = thing;
    held.set(id, client.id);
    trim();
    store.save();
    near(client.x, client.z, { type: 'line', id: client.id });
    near(client.x, client.z, { type: 'thing', ...seen(thing), caught: 1 });
  }

  hub.every(120, () => {
    const t = hub.now();
    for (const [id, line] of lines) {
      const client = hub.clients.get(id);
      if (!client || Math.hypot(line.x - client.x, line.z - client.z) > CAST.LINE + 24) {
        lines.delete(id);
        if (client) near(client.x, client.z, { type: 'line', id });
        continue;
      }
      if (line.state === 'wait') {
        if (line.nibbles.length && t >= line.nibbles[0]) {
          line.nibbles.shift();
          line.nibbledAt = t;
          near(line.x, line.z, { type: 'line_nibble', id });
        }
        if (t < line.takeAt) continue;
        line.state = 'take';
        line.endAt = t + TAKE_MS;
        near(line.x, line.z, { type: 'line_take', id });
      } else if (line.state === 'take') {
        if (t <= line.endAt + LATE_MS) continue;
        bait(client, line);
        near(line.x, line.z, { type: 'line_left', id });
      } else if (line.due && t >= line.due) land(client, line);
      else if (t - line.foughtAt > FIGHT_MAX_MS) out(client);
    }
  });

  // -- Things --

  const seen = (thing) => ({ ...thing, at: undefined, held: held.get(thing.id) ?? '' });
  const tell = (thing) => near(thing.x, thing.z, { type: 'thing', ...seen(thing) });

  function gone(thing, how, x = thing.x, z = thing.z) {
    delete list[thing.id];
    held.delete(thing.id);
    store.save();
    near(x, z, { type: 'thing_gone', id: thing.id, how, x: at1(x), z: at1(z) });
  }

  /** Forget the oldest things nobody took home, if there are ever too many. */
  function trim() {
    const all = Object.values(list);
    if (all.length <= MAX_THINGS) return;
    const oldest = all.filter((o) => !o.own && !held.has(o.id)).sort((a, b) => a.at - b.at)[0];
    if (oldest) gone(oldest, 'left');
  }

  /** The thing this client is holding, if `id` is it. */
  const mine = (client, id) => (Number.isInteger(id) && held.get(id) === client.id ? list[id] : undefined);
  const close = (client, x, z, y = client.y) => Math.hypot(x - client.x, z - client.z) < REACH && Math.abs(y - client.y) < REACH;

  function put(client, thing, x, y, z, r) {
    held.delete(thing.id);
    const { pid } = client.profile;
    Object.assign(thing, { x: at1(x), y: at1(y), z: at1(z), r: Math.round(r * 100) / 100, at: hub.now(), own: '' });
    if (hub.land?.mayBuild(pid, x, z) && Object.values(list).filter((o) => o.own === pid).length < MAX_HOME) thing.own = pid;
    // Two halves, side by side.
    if (thing.k === 'photo' && !thing.on) {
      const half = Object.values(list).find((o) => o.k === 'photo' && !o.on && o.v === (thing.v ^ 1) && !held.has(o.id) && Math.hypot(o.x - x, o.z - z) < 9 && Math.abs(o.y - y) < 6);
      if (half) {
        thing.on = 1;
        thing.by = [half.by, thing.by].filter(Boolean).join(' + ').slice(0, 48);
        gone(half, 'joined', x, z);
      }
    }
    store.save();
    tell(thing);
  }

  hub.on('things_ask', (client) => {
    hub.send(client, { type: 'lake', sky: PIN });
    const all = Object.values(list).filter((o) => Math.hypot(o.x - client.x, o.z - client.z) < NEAR).slice(0, 400);
    // Messages stay small enough for a slow phone.
    for (let i = 0; i < all.length; i += 60) hub.send(client, { type: 'things', list: all.slice(i, i + 60).map(seen) });
    for (const [id, l] of lines) if (Math.hypot(l.x - client.x, l.z - client.z) < NEAR) hub.send(client, { type: 'line', id, x: l.x, z: l.z });
  }, { perSecond: 0.5, burst: 6 });

  hub.on('thing_take', (client, { id }) => {
    const thing = Number.isInteger(id) ? list[id] : undefined;
    if (!thing) return void hub.send(client, { type: 'thing_gone', id, how: 'left' });
    if (held.has(id) || handsOf(client.id) || !close(client, thing.x, thing.z, thing.y) || (thing.own && thing.own !== client.profile.pid)) {
      hub.send(client, { type: 'thing', ...seen(thing) });
      return;
    }
    out(client);
    held.set(id, client.id);
    thing.own = '';
    thing.at = hub.now();
    store.save();
    tell(thing);
  }, { perSecond: 3, burst: 6 });

  hub.on('thing_put', (client, { id, x, y, z, r }) => {
    const thing = mine(client, id);
    if (!thing) return;
    if (![x, y, z, r].every(num) || !close(client, x, z, y)) return put(client, thing, client.x, client.y, client.z, 0);
    put(client, thing, x, y, z, r % 7);
  }, { perSecond: 3, burst: 6 });

  /** Back into the water. */
  hub.on('thing_let', (client, { id, x, z }) => {
    const thing = mine(client, id);
    if (!thing || !num(x) || !num(z) || !isWater(x, z, -6) || Math.hypot(x - client.x, z - client.z) > 26) return;
    gone(thing, 'let', x, z);
  }, { perSecond: 3, burst: 6 });

  hub.on('thing_give', (client, { id, to }) => {
    const thing = mine(client, id);
    const other = typeof to === 'string' ? hub.clients.get(to) : null;
    if (!thing || !other || other === client || handsOf(to) || lines.has(to) || Math.hypot(other.x - client.x, other.z - client.z) > REACH) return;
    held.set(id, to);
    Object.assign(thing, { x: at1(other.x), y: at1(other.y), z: at1(other.z), at: hub.now() });
    tell(thing);
  }, { perSecond: 2, burst: 4 });

  /** Arms out, with something unfinished: it finishes. */
  hub.on('thing_load', (client, { id }) => {
    const thing = Number.isInteger(id) ? list[id] : undefined;
    if (!thing || thing.on || !['halfling', 'outline'].includes(thing.k)) return;
    if (held.get(id) !== client.id && (held.has(id) || !close(client, thing.x, thing.z, thing.y))) return;
    if (!client.signalAt) return;
    thing.on = 1;
    store.save();
    tell(thing);
  }, { perSecond: 1, burst: 3 });

  hub.every(1_000, () => {
    const t = hub.now();
    for (const thing of Object.values(list)) {
      const by = held.get(thing.id);
      if (by !== undefined) {
        const c = hub.clients.get(by);
        if (c) Object.assign(thing, { x: at1(c.x), y: at1(c.y), z: at1(c.z) });
      } else if (!thing.own && t - thing.at > (breathes(thing.k) ? GASP_MS : LEFT_MS)) gone(thing, breathes(thing.k) ? 'gasp' : 'left');
    }
  });

  hub.onLeave((client) => {
    out(client);
    for (const [id, line] of lines) if (line.helpers.has(client.id)) help(client.id, id, false);
    const id = handsOf(client.id);
    if (id !== undefined && list[id]) put(client, list[id], client.x, client.y, client.z, 0);
  });
}
