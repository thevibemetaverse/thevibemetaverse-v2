import { FLAME, GHOSTS, LAST, LONGEST, ROWS, SHORTEST, START, STEP } from '../../public/shared/run.js';

/**
 * Juno's run. The server keeps the clock and writes down where you were, so a ghost is always somebody's real run.
 * Kept per person: only the last one.
 *
 * Client → server: run_ask · run_go
 * Server → client: runs {list, ghosts, at} · run_on {id} · run_lit {id} · run_done {id, pid, name, time} · run_off {id}
 */

const NEAR = 700;
const MAX_KEPT = 400;
/** Quicker than anything on foot or wing, in units a second, and room for a late packet. */
const FASTEST = 125;
const SLACK = 14;

export function register(hub) {
  const store = hub.openStore('runs', { at: 0, runs: /** @type {Record<string, { name: string, time: number, at: number, path: number[] }>} */ ({}) });
  const { runs } = store.data;
  /** @type {Map<string, { from: number, path: number[], lit: boolean, x: number, y: number, z: number, seen: number }>} */
  const going = new Map();
  const near = (c, msg) => { for (const o of hub.clients.values()) if (Math.hypot(o.x - c.x, o.z - c.z) < NEAR) hub.send(o, msg); };
  const row = ([pid, r]) => ({ pid, name: r.name, time: r.time });

  hub.on('run_ask', (client) => {
    const { pid } = client.profile;
    const all = Object.entries(runs).sort((a, b) => b[1].at - a[1].at);
    const friends = new Set((client.profile.ext.social?.friends ?? []).map((f) => f.pid));
    const rank = ([id]) => (id === pid ? 0 : friends.has(id) ? 1 : 2);
    const ghosts = [...all].sort((a, b) => rank(a) - rank(b)).slice(0, GHOSTS);
    hub.send(client, { type: 'runs', at: store.data.at, list: all.slice(0, ROWS).map(row), ghosts: ghosts.map((e) => ({ ...row(e), path: e[1].path })) });
  }, { perSecond: 0.3, burst: 4 });

  hub.on('run_go', (client) => {
    if (Math.hypot(client.x - START.x, client.z - START.z) > START.half + SLACK || client.y > 10) return;
    going.set(client.id, { from: hub.now(), path: [], lit: false, x: client.x, y: client.y, z: client.z, seen: hub.now() });
    near(client, { type: 'run_on', id: client.id });
  }, { perSecond: 1, burst: 3 });

  function off(id) {
    const client = hub.clients.get(id);
    if (going.delete(id) && client) near(client, { type: 'run_off', id });
  }

  hub.every(STEP * 500, () => {
    const t = hub.now();
    for (const [id, run] of going) {
      const c = hub.clients.get(id);
      if (!c) { going.delete(id); continue; }
      const time = (t - run.from) / 1000;
      const moved = Math.hypot(c.x - run.x, c.y - run.y, c.z - run.z);
      if (moved > 0) {
        if (moved > ((t - run.seen) / 1000) * FASTEST + SLACK) { off(id); continue; }
        Object.assign(run, { x: c.x, y: c.y, z: c.z, seen: t });
      }
      while (run.path.length / 3 <= time / STEP) for (const v of [c.x, c.y, c.z]) run.path.push(Math.round(v * 10) / 10);
      if (time > LONGEST) { off(id); continue; }
      if (!run.lit && Math.hypot(c.x - FLAME.x, c.z - FLAME.z) < FLAME.reach && Math.abs(c.y - FLAME.y) < 16) {
        run.lit = true;
        near(c, { type: 'run_lit', id });
      }
      if (!run.lit || time < SHORTEST || c.y > 16 || Math.hypot(c.x - LAST.x, c.z - LAST.z) > LAST.reach) continue;
      going.delete(id);
      const { pid } = c.profile;
      hub.tokens.pay(c, 'RUN');
      if (runs[pid] && time < runs[pid].time) hub.tokens.pay(c, 'RUN_BEST');
      runs[pid] = { name: c.name || '', time: Math.round(time * 100) / 100, at: t, path: run.path };
      store.data.at = t;
      const all = Object.entries(runs);
      if (all.length > MAX_KEPT) delete runs[all.sort((a, b) => a[1].at - b[1].at)[0][0]];
      store.save();
      near(c, { type: 'run_done', id, ...row([pid, runs[pid]]) });
    }
  });
  hub.onLeave((client) => going.delete(client.id));
}
