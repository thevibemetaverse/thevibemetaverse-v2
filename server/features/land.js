import {
  BIOME, BIOME_MAX, BURIED, LINK_REACH, LOTS, SEED_BIOMES, SIGNAL_SECONDS, TILE, inGreen, lampOf, lampTiles, lotAt, regionAt, signalTiles, tileKey, tileOf,
} from '../../public/shared/land.js';
import { publicName } from '../names.js';
import { findProfileByPid } from '../profiles.js';

/**
 * Land: which tiles have loaded, who holds which lot, whose name is on which lamp.
 *
 * Client → server: lamp_light · signal {on} · signal_done {biome?}
 * Server → client: welcome.land {tiles, own, lots, mine, lit, moved?} · land {tiles, x, z, by, pid} · lot {lot} · lot_free {i}
 *
 * A newcomer is lent the nearest free lot straight away; it becomes theirs when they light its lamp. Nothing built on it
 * and nobody back for a month, and it goes to the next person. Whoever it was finds a lit lamp all the same when they
 * return: on the same lot if it's still free, or on another.
 *
 * Anyone can grow the world: arms out at the edge of loaded ground loads a little more of it, and people
 * linked by the fingertips load far more. You may build on ground you loaded.
 */

const REACH = 34;
/** A signal reaches this far past where you stand, tiles. */
const EDGE_REACH = 3;
/** Further than this and it isn't beside anyone; two streets. */
const BESIDE = 700;
const SIGNAL_REST_MS = 6_000;
/** Signals stop here, which keeps the save, and what a newcomer downloads, small. Lamps go on loading their streets. */
const MAX_TILES = 20_000;

const DAY_MS = 86_400_000;
/** Away this long with nothing built, and the lot is free again. */
const AWAY_MS = 30 * DAY_MS;
const SWEEP_MS = DAY_MS / 4;

/** @typedef {{ i: number, owner: string, name: string, at: number }} Lot */

export function register(hub) {
  const store = hub.openStore('land', {
    /** "tx,tz" → biome. */
    tiles: /** @type {Record<string, number>} */ ({}),
    /** "tx,tz" → pid of whoever loaded it, for ground beyond the streets. */
    owners: /** @type {Record<string, string>} */ ({}),
    /** lot number → who lit its lamp. */
    lots: /** @type {Record<string, Lot>} */ ({}),
  });
  const { tiles, owners, lots } = store.data;
  /** Lots lent to people who haven't lit their lamp yet: lot number → client. @type {Map<number, any>} */
  const lent = new Map();

  // A stricter filter also clears up what an older one let through.
  for (const lot of Object.values(lots)) if (publicName(lot.name, 20) === null) lot.name = 'Someone';

  const lotOf = (pid) => Object.values(lots).find((l) => l.owner === pid);
  const freeLot = () => LOTS.findIndex((l) => !BURIED.has(l.i) && !lots[l.i] && !lent.has(l.i));
  /** All tiles as [tx, tz, biome, …], ready for the next newcomer. */
  const flat = Object.entries(tiles).flatMap(([key, biome]) => [...key.split(',').map(Number), biome]);
  let count = flat.length / 3;

  /** Load tiles that aren't loaded yet and tell everyone. @param {Array<[number, number, number]>} list */
  function load(list, { x, z, by, pid = '' }) {
    if (pid && count + list.length > MAX_TILES) return;
    const fresh = list.filter(([tx, tz, biome]) =>
      biome >= 1 && biome <= BIOME_MAX && !tiles[tileKey(tx, tz)] && !inGreen((tx + 0.5) * TILE, (tz + 0.5) * TILE));
    if (!fresh.length) return;
    for (const [tx, tz, biome] of fresh) {
      tiles[tileKey(tx, tz)] = biome;
      flat.push(tx, tz, biome);
      count++;
      if (pid) owners[tileKey(tx, tz)] = pid;
    }
    store.save();
    hub.broadcast({ type: 'land', tiles: fresh.flat(), x, z, by, pid });
  }

  /** Give `pid` lot `i` for good. */
  function settle(i, pid, name) {
    lots[i] = { i, owner: pid, name, at: Date.now() };
    store.save();
    hub.broadcast({ type: 'lot', lot: lots[i] });
    hub.quests?.show(i, pid);
    return lots[i];
  }

  /**
   * Take back the lots of people who lit the lamp, built nothing and never came back. Anything uncertain is left alone:
   * an owner we have no record of (their save may be damaged, not gone), or a lot with any sign of a house on it.
   */
  function sweep() {
    const here = new Set([...hub.clients.values()].map((c) => c.profile.pid));
    const before = Date.now() - AWAY_MS;
    let freed = 0;
    for (const { i, owner, at } of Object.values(lots)) {
      const profile = findProfileByPid(owner);
      if (!profile || here.has(owner) || !(profile.lastSeen < before) || at > before || !hub.builds.untouched(i)) continue;
      hub.builds.clear(i);
      profile.ext.hadLot = i;
      delete lots[i];
      hub.broadcast({ type: 'lot_free', i });
      hub.broadcast({ type: 'street', lot: i, s: null });
      freed++;
    }
    if (!freed) return;
    console.log(`[land] ${freed} empty lots are free again`);
    store.save();
    hub.saveProfiles();
  }

  /** Somebody whose lot was taken back is here again. @returns {boolean} whether it's a different one now */
  function comeBack(client) {
    const { profile } = client;
    const had = profile.ext.hadLot;
    if (!Number.isInteger(had)) return false;
    if (lotOf(profile.pid)) {
      delete profile.ext.hadLot; // their old house got here first
      return false;
    }
    const i = LOTS[had] && !lots[had] && !lent.has(had) ? had : freeLot();
    if (i < 0) return false; // the world is full; try again next time
    delete profile.ext.hadLot;
    settle(i, profile.pid, client.name || profile.name || 'Someone');
    load(lampTiles(i), { x: LOTS[i].x, z: LOTS[i].z, by: '' });
    hub.saveProfiles();
    return i !== had;
  }

  const loaded = (tx, tz) => Boolean(tiles[tileKey(tx, tz)]) || inGreen((tx + 0.5) * TILE, (tz + 0.5) * TILE)
    || Boolean(regionAt((tx + 0.5) * TILE, (tz + 0.5) * TILE));

  /** Everyone reachable from `client` through touching fingertips, arms out long enough. */
  function chain(client) {
    const ready = Date.now() - SIGNAL_SECONDS * 1000;
    const linked = new Set([client]);
    for (const a of linked) {
      for (const b of hub.clients.values()) {
        if (b.signalAt && b.signalAt <= ready && Math.hypot(a.x - b.x, a.z - b.z) < LINK_REACH) linked.add(b);
      }
    }
    return [...linked];
  }

  /** The nearest unloaded tiles that touch loaded ground, growing outward from (x, z). */
  function edgeTiles(x, z, count) {
    const cx = tileOf(x);
    const cz = tileOf(z);
    const out = new Set();
    const open = [];
    const consider = (tx, tz) => {
      const key = tileKey(tx, tz);
      if (out.has(key) || loaded(tx, tz) || open.some((o) => o.key === key)) return;
      open.push({ key, tx, tz, d: Math.hypot((tx + 0.5) * TILE - x, (tz + 0.5) * TILE - z) });
    };
    for (let a = -EDGE_REACH; a <= EDGE_REACH; a++) {
      for (let b = -EDGE_REACH; b <= EDGE_REACH; b++) {
        const tx = cx + a;
        const tz = cz + b;
        if (loaded(tx - 1, tz) || loaded(tx + 1, tz) || loaded(tx, tz - 1) || loaded(tx, tz + 1)) consider(tx, tz);
      }
    }
    const picked = [];
    while (open.length && picked.length < count) {
      open.sort((p, q) => q.d - p.d);
      const { key, tx, tz } = open.pop();
      out.add(key);
      picked.push([tx, tz]);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) consider(tx + dx, tz + dz);
    }
    return picked;
  }

  /** Whether `pid` may build at (x, z): their own lot, or ground they loaded themselves that is nobody's lot, now or later. */
  function mayBuild(pid, x, z) {
    const on = lotAt(x, z);
    if (on >= 0) return lots[on]?.owner === pid;
    return owners[tileKey(tileOf(x), tileOf(z))] === pid;
  }

  /** Someone following a friend is lent the free lot nearest to theirs, unless they already have one. */
  function lendBeside(client, host) {
    if (lotOf(client.profile.pid) || !LOTS[host]) return client.lot;
    const far = (i) => Math.hypot(LOTS[i].x - LOTS[host].x, LOTS[i].z - LOTS[host].z);
    let best = -1;
    for (const { i } of LOTS) if (!BURIED.has(i) && !lots[i] && !(lent.has(i) && lent.get(i) !== client) && far(i) < BESIDE && (best < 0 || far(i) < far(best))) best = i;
    if (best < 0 || best === client.lot) return client.lot;
    if (lent.get(client.lot) === client) lent.delete(client.lot);
    lent.set(best, client);
    client.lot = best;
    return best;
  }

  /** Other features ask who owns what through here. */
  hub.land = { chain, mayBuild, lotOf, lots, load, settle, freeLot, lendBeside, homeOf: (client) => client.lot ?? -1 };

  hub.on('lamp_light', (client) => {
    const i = client.lot;
    if (i === undefined || i < 0 || lots[i]) return;
    const lamp = lampOf(i);
    if (Math.hypot(client.x - lamp.x, client.z - lamp.z) > REACH) return;
    lent.delete(i);
    // Guests with storage blocked are strangers again next visit, so the lot stays free; the light still counts.
    if (findProfileByPid(client.profile.pid)) {
      client.profile.ext.keep = true;
      settle(i, client.profile.pid, client.name);
    }
    load(lampTiles(i), { x: lamp.x, z: lamp.z, by: client.id });
  }, { perSecond: 1, burst: 3 });

  hub.on('signal', (client, msg) => {
    client.signalAt = msg.on === true ? Date.now() : 0;
  }, { perSecond: 4, burst: 10 });

  hub.on('signal_done', (client, msg) => {
    const now = Date.now();
    if (!client.signalAt || now - client.signalAt < SIGNAL_SECONDS * 1000) return;
    // Nobody grows the world before their own street exists.
    if (!lotOf(client.profile.pid) || now < (client.signalRest ?? 0)) return;
    const people = chain(client);
    for (const c of people) c.signalRest = now + SIGNAL_REST_MS;
    const { x, z } = client;
    const picked = edgeTiles(x, z, signalTiles(people.length));
    const biome = SEED_BIOMES.includes(msg.biome) ? msg.biome : BIOME.GREEN;
    // Everyone in the chain ends up with land of their own.
    const shares = people.map((c) => ({ pid: c.profile.pid, list: [] }));
    picked.forEach(([tx, tz], n) => shares[n % shares.length].list.push([tx, tz, biome]));
    for (const { pid, list } of shares) if (list.length) load(list, { x, z, by: client.id, pid });
  }, { perSecond: 1, burst: 3 });

  hub.onJoin((client, welcome) => {
    const moved = comeBack(client);
    const own = lotOf(client.profile.pid);
    client.lot = own ? own.i : freeLot();
    if (!own && client.lot >= 0) lent.set(client.lot, client);
    welcome.land = { tiles: flat, own: Object.keys(owners).filter((k) => owners[k] === client.profile.pid), lots: Object.values(lots), mine: client.lot, lit: Boolean(own), ...(moved && { moved }) };
  });
  hub.onLeave((client) => {
    if (lent.get(client.lot) === client) lent.delete(client.lot);
  });

  let nextSweep = 0;
  hub.every(2_000, () => {
    if (Date.now() >= nextSweep) {
      nextSweep = Date.now() + SWEEP_MS;
      sweep();
    }
    for (const client of hub.clients.values()) {
      const lot = lots[client.lot];
      if (!lot || lot.owner !== client.profile.pid || lot.name === client.name) continue;
      lot.name = client.name;
      store.save();
      hub.broadcast({ type: 'lot', lot });
    }
  });
}
