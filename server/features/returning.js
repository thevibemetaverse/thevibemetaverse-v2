import { LOTS, lampTiles } from '../../public/shared/land.js';
import { MAX_WIRES, encodeBuild } from '../../public/shared/pieces.js';
import { decodeGrid } from '../../public/shared/plots-codec.js';
import { rebuild } from '../old-homes.js';
import { findProfileByPid } from '../profiles.js';

/**
 * Someone who had a home in the first version comes back to find it standing on a real lot, with the lamp lit and the
 * same friends welcome. It happens once, the first time they return, before the world is described to them.
 *
 * The old save is only ever read. What says "done" is a line in the new lot's own file, written together with the
 * house, so a crash at any point means it simply happens again, and a deleted house stays deleted.
 *
 * Server → client: welcome.returned true, that one time
 */
export function register(hub) {
  const plots = hub.openStore('plots', { plots: [] });

  // Nobody with a home waiting is a passing visitor, however long they stay away.
  for (const plot of plots.data.plots) {
    const profile = plot?.owner && findProfileByPid(plot.owner);
    if (profile) profile.ext.keep = true;
  }

  /** The old home, on its plot or packed away because its owner was gone too long. */
  function oldHome(profile) {
    const plot = plots.data.plots.find((p) => p?.owner === profile.pid);
    if (plot?.blocks) return { blocks: plot.blocks, by: Array.isArray(plot.by) ? plot.by : [], hearts: Number(plot.hearts) || 0 };
    const stash = profile.ext.plots?.stash;
    return typeof stash === 'string' && stash ? { blocks: stash, by: [], hearts: 0 } : null;
  }

  function comeHome(client) {
    const { profile } = client;
    // Guests whose browser keeps nothing can't own anything.
    if (findProfileByPid(profile.pid) !== profile) return false;
    const old = oldHome(profile);
    if (!old || !decodeGrid(old.blocks).some(Boolean)) return false;
    const own = hub.land.lotOf(profile.pid);
    const i = own ? own.i : hub.land.freeLot();
    if (i < 0 || !LOTS[i]) return false; // the world is full; try again next time
    const s = hub.builds.site(i);
    if (own && (s.store.data.old || s.structure.count)) return false;

    const { pieces, wires } = rebuild(old.blocks);
    if (!pieces.some(Boolean)) return false;
    profile.ext.keep = true;
    if (!own) hub.land.settle(i, profile.pid, client.name || profile.name || 'Someone');
    hub.land.load(lampTiles(i), { x: LOTS[i].x, z: LOTS[i].z, by: '' });
    /** @type {Record<string, string>} */
    const crew = {};
    for (const f of old.by.slice(0, 12)) if (typeof f?.pid === 'string' && /^[0-9a-f]{10}$/.test(f.pid)) crew[f.pid] = String(f.name ?? '').slice(0, 20) || 'Someone';
    hub.builds.furnish(i, { pieces, wires: wires.slice(0, MAX_WIRES), crew });
    Object.assign(s.store.data, { v: 1, build: encodeBuild(pieces), wires, crew, old: { at: Date.now(), hearts: old.hearts } });
    // Land first: a house whose lot isn't written down yet could be lent to somebody else.
    hub.openStore('land', {}).flushSync();
    s.store.flushSync();
    hub.saveProfiles();
    return true;
  }

  hub.onJoin((client, welcome) => {
    try {
      if (comeHome(client)) welcome.returned = true;
    } catch (err) {
      // Never keep someone out over their old house. The original is still there for next time.
      console.error('[returning] an old home could not be moved:', err);
    }
  });
}
