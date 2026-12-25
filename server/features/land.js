import { BIOME_MAX, LOTS, TILE, inGreen, lampOf, lampTiles, tileKey } from '../../public/shared/land.js';
import { findProfileByPid } from '../profiles.js';

/**
 * Land: which tiles have loaded, who holds which lot, whose name is on which lamp.
 *
 * Client → server: lamp_light
 * Server → client: welcome.land {tiles, lots, mine, lit} · land {tiles, x, z, by} · lot {lot}
 *
 * A newcomer is lent the nearest free lot straight away; it becomes theirs when they light its lamp.
 */

const REACH = 34;

/** @typedef {{ i: number, owner: string, name: string, at: number }} Lot */

export function register(hub) {
  const store = hub.openStore('land', {
    /** "tx,tz" → biome. */
    tiles: /** @type {Record<string, number>} */ ({}),
    /** lot number → who lit its lamp. */
    lots: /** @type {Record<string, Lot>} */ ({}),
  });
  const { tiles, lots } = store.data;
  /** Lots lent to people who haven't lit their lamp yet: lot number → client. @type {Map<number, any>} */
  const lent = new Map();

  const lotOf = (pid) => Object.values(lots).find((l) => l.owner === pid);
  const freeLot = () => LOTS.findIndex((l) => !lots[l.i] && !lent.has(l.i));
  const flat = () => Object.entries(tiles).flatMap(([key, biome]) => [...key.split(',').map(Number), biome]);

  /** Load tiles that aren't loaded yet and tell everyone. @param {Array<[number, number, number]>} list */
  function load(list, { x, z, by }) {
    const fresh = list.filter(([tx, tz, biome]) =>
      biome >= 1 && biome <= BIOME_MAX && !tiles[tileKey(tx, tz)] && !inGreen((tx + 0.5) * TILE, (tz + 0.5) * TILE));
    for (const [tx, tz, biome] of fresh) tiles[tileKey(tx, tz)] = biome;
    if (!fresh.length) return;
    store.save();
    hub.broadcast({ type: 'land', tiles: fresh.flat(), x, z, by });
  }

  /** Give `pid` lot `i` for good. */
  function settle(i, pid, name) {
    lots[i] = { i, owner: pid, name, at: Date.now() };
    store.save();
    hub.broadcast({ type: 'lot', lot: lots[i] });
    return lots[i];
  }

  /** Other features ask who owns what through here. */
  hub.land = { lotOf, lots, load, settle, freeLot, homeOf: (client) => client.lot ?? -1 };

  hub.on('lamp_light', (client) => {
    const i = client.lot;
    if (i === undefined || i < 0 || lots[i]) return;
    const lamp = lampOf(i);
    if (Math.hypot(client.x - lamp.x, client.z - lamp.z) > REACH) return;
    lent.delete(i);
    // Guests with storage blocked are strangers again next visit, so the lot stays free; the light still counts.
    if (findProfileByPid(client.profile.pid)) settle(i, client.profile.pid, client.name);
    load(lampTiles(i), { x: lamp.x, z: lamp.z, by: client.id });
  }, { perSecond: 1, burst: 3 });

  hub.onJoin((client, welcome) => {
    const own = lotOf(client.profile.pid);
    client.lot = own ? own.i : freeLot();
    if (!own && client.lot >= 0) lent.set(client.lot, client);
    welcome.land = { tiles: flat(), lots: Object.values(lots), mine: client.lot, lit: Boolean(own) };
  });
  hub.onLeave((client) => {
    if (lent.get(client.lot) === client) lent.delete(client.lot);
  });

  hub.every(2_000, () => {
    for (const client of hub.clients.values()) {
      const lot = lots[client.lot];
      if (!lot || lot.owner !== client.profile.pid || lot.name === client.name) continue;
      lot.name = client.name;
      store.save();
      hub.broadcast({ type: 'lot', lot });
    }
  });
}
