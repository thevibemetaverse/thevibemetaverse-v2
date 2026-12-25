import { PLOTS } from '../../public/modules/constants.js';
import {
  CELL_COUNT, PLOT_COUNT, countBlocks, decodeGrid, distanceToPlot, encodeGrid, isBlockValue,
} from '../../public/shared/plots-codec.js';
import { findProfileByPid } from '../profiles.js';
import { intInRange } from '../sanitize.js';
import { BUILDS, SHOW_HOMES } from './plots-builds.js';

/**
 * The neighborhood: who owns which plot, what is built on it, who loves it.
 *
 * Client → server: plot_claim {p} · plot_move {p} · plot_find · plot_edit {p, e:[cell, value, …]}
 *                  plot_reset {p, to} · plot_heart {p} · plot_invite {pid, on}
 * Server → client: welcome.plots · plot (one plot's public info) · plot_blocks {list:[[p, grid]], fx}
 *                  plot_edit {p, by, e, why?} · plot_loved · plot_found · plot_no {why}
 */

const DAY_MS = 86_400_000;
const AWAY_LIMIT_MS = 14 * DAY_MS;
/** A plot whose owner never placed a block frees up sooner. */
const UNTOUCHED_AWAY_LIMIT_MS = 3 * DAY_MS;
const HEART_DUST = 5;
/** Hearts past this still count, but stop paying, so alt accounts are not a money printer. */
const PAID_HEARTS_PER_DAY = 20;
const MAX_HEARTS_PER_DAY = 500;
const MAX_CELLS_PER_MESSAGE = 32;
const EDITS_PER_SECOND = 20;
const EDIT_BURST = 60;
/** Position reports lag a teleport or a hoverboard by a moment. */
const REACH_SLACK = 20;
const NAME_SYNC_MS = 2_000;

/**
 * @typedef {Object} Plot
 * @property {string | null} owner - pid
 * @property {string} name - owner's display name
 * @property {number} hearts
 * @property {Record<string, number>} lovers - visitor pid → day they last gave a heart
 * @property {{ day: number, n: number }} paid - hearts paid out today
 * @property {Array<{ pid: string, name: string }>} by - friends who may build
 * @property {string} show - build id while this is an unclaimed show home
 * @property {boolean} edited
 * @property {number} seen - when the owner was last here
 * @property {string} blocks - encoded grid
 */

const today = () => Math.floor(Date.now() / DAY_MS);

/** @returns {Plot} */
function emptyPlot() {
  return {
    owner: null, name: '', hearts: 0, lovers: {}, paid: { day: 0, n: 0 }, by: [], show: '', edited: false, seen: 0, blocks: '',
  };
}

function seedPlots() {
  return Array.from({ length: PLOT_COUNT }, (_, p) => {
    const plot = emptyPlot();
    if (SHOW_HOMES[p]) {
      plot.show = SHOW_HOMES[p];
      plot.blocks = encodeGrid(BUILDS[plot.show]());
    }
    return plot;
  });
}

export function register(hub) {
  const store = hub.openStore('plots', { plots: /** @type {Plot[]} */ ([]) });
  const saved = store.data.plots;
  if (saved.length !== PLOT_COUNT || saved.some((plot) => !plot || typeof plot !== 'object')) {
    // Whatever is damaged starts fresh; every plot that still makes sense keeps its place.
    const isPlot = (plot) => plot && typeof plot === 'object' && !Array.isArray(plot);
    store.data.plots = seedPlots().map((fresh, p) => (isPlot(saved[p]) ? { ...emptyPlot(), ...saved[p] } : fresh));
    store.save();
  }
  for (const plot of store.data.plots) {
    const fresh = emptyPlot();
    for (const key of Object.keys(fresh)) if (plot[key] == null || typeof plot[key] !== typeof fresh[key] && key !== 'owner') plot[key] = fresh[key];
    if (!Array.isArray(plot.by)) plot.by = [];
    if (typeof plot.owner !== 'string') plot.owner = null;
  }
  const { plots } = store.data;
  const grids = plots.map((plot) => decodeGrid(plot.blocks));
  const counts = grids.map(countBlocks);

  // ── Helpers ─────────────────────────────────────────────────

  const plotOf = (pid) => plots.findIndex((plot) => plot.owner === pid);
  const isOnline = (pid) => [...hub.clients.values()].some((c) => c.profile.pid === pid);
  const clientsOf = (pid) => [...hub.clients.values()].filter((c) => c.profile.pid === pid);
  const near = (client, p, reach) => distanceToPlot(p, client.x, client.z) <= reach + REACH_SLACK;
  const refuse = (client, why) => hub.send(client, { type: 'plot_no', why });
  const extOf = (profile) => (profile.ext.plots ??= { owed: 0, unseen: 0, stash: '' });

  const publicPlot = (p) => {
    const { owner, name, hearts, by, show } = plots[p];
    return { p, owner, name, hearts, by, show };
  };

  /** Persist plot `p` and tell everyone who owns it now. */
  function announce(p) {
    store.save();
    hub.broadcast({ type: 'plot', plot: publicPlot(p) });
  }

  function setGrid(p, grid) {
    grids[p] = grid;
    counts[p] = countBlocks(grid);
    plots[p].blocks = encodeGrid(grid);
    store.save();
    hub.broadcast({ type: 'plot_blocks', list: [[p, plots[p].blocks]], fx: true });
  }

  function vacate(p) {
    plots[p] = emptyPlot();
    setGrid(p, new Uint16Array(CELL_COUNT));
    announce(p);
  }

  // ── Claiming ────────────────────────────────────────────────

  /** Longest-gone owner past their limit, or -1. */
  function findAbandoned() {
    const now = Date.now();
    let best = -1;
    plots.forEach((plot, p) => {
      if (!plot.owner || isOnline(plot.owner)) return;
      if (now - plot.seen < (plot.edited ? AWAY_LIMIT_MS : UNTOUCHED_AWAY_LIMIT_MS)) return;
      if (best < 0 || plot.seen < plots[best].seen) best = p;
    });
    return best;
  }

  /** Free up an abandoned plot; its build waits in the owner's profile until they come back. */
  function reclaim(p) {
    const profile = plots[p].edited ? findProfileByPid(plots[p].owner) : undefined;
    if (profile) {
      extOf(profile).stash = plots[p].blocks;
      hub.saveProfiles();
    }
    vacate(p);
  }

  /** Prefer an empty lawn over a show home so the examples stay up as long as possible. */
  function findFree() {
    const lawn = plots.findIndex((plot) => !plot.owner && !plot.show);
    if (lawn >= 0) return lawn;
    const show = plots.findIndex((plot) => !plot.owner);
    if (show >= 0) return show;
    const abandoned = findAbandoned();
    if (abandoned >= 0) reclaim(abandoned);
    return abandoned;
  }

  hub.on('plot_find', (client) => hub.send(client, { type: 'plot_found', p: findFree() }), { perSecond: 0.5, burst: 3 });

  hub.on('plot_claim', (client, msg) => {
    const p = intInRange(msg.p, 0, PLOT_COUNT - 1);
    const { pid } = client.profile;
    if (p === null || !near(client, p, 0)) return;
    if (plots[p].owner) return refuse(client, 'taken');
    if (plotOf(pid) >= 0) return refuse(client, 'have_one');
    // Guests with storage blocked get a new identity every visit; a home would be lost instantly.
    if (!findProfileByPid(pid)) return refuse(client, 'guest');

    const ext = extOf(client.profile);
    const wasShowHome = plots[p].show !== '';
    plots[p] = { ...emptyPlot(), owner: pid, name: client.name, seen: Date.now(), blocks: plots[p].blocks };
    if (ext.stash) {
      plots[p].edited = true;
      setGrid(p, decodeGrid(ext.stash));
      ext.stash = '';
      hub.saveProfiles();
    } else {
      setGrid(p, wasShowHome ? grids[p] : BUILDS.starter(p));
    }
    announce(p);
  });

  hub.on('plot_move', (client, msg) => {
    const p = intInRange(msg.p, 0, PLOT_COUNT - 1);
    const from = plotOf(client.profile.pid);
    if (p === null || from < 0 || !near(client, p, 0)) return;
    if (plots[p].owner || plots[p].show) return refuse(client, 'taken');
    plots[p] = plots[from];
    const grid = grids[from];
    vacate(from);
    setGrid(p, grid);
    announce(p);
  }, { perSecond: 0.5, burst: 3 });

  // ── Building ────────────────────────────────────────────────

  const budgets = new WeakMap();
  function takeEdit(client) {
    const now = Date.now();
    const b = budgets.get(client) ?? { tokens: EDIT_BURST, at: now };
    b.tokens = Math.min(EDIT_BURST, b.tokens + ((now - b.at) / 1000) * EDITS_PER_SECOND);
    b.at = now;
    budgets.set(client, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  const mayBuild = (client, plot) =>
    plot.owner === client.profile.pid || plot.by.some((f) => f.pid === client.profile.pid);

  /**
   * Accepted cells are echoed to everyone, the sender included, so concurrent
   * builders settle on the server's order. Refused cells go back to the sender
   * with their true value.
   */
  hub.on('plot_edit', (client, msg) => {
    const p = intInRange(msg.p, 0, PLOT_COUNT - 1);
    const { e } = msg;
    if (p === null || !Array.isArray(e) || e.length % 2 || e.length > MAX_CELLS_PER_MESSAGE * 2) return;
    const plot = plots[p];
    const allowed = mayBuild(client, plot) && near(client, p, PLOTS.BUILD_REACH);
    const done = [];
    const refused = [];
    let why = allowed ? '' : 'not_yours';
    for (let k = 0; k < e.length; k += 2) {
      const cell = intInRange(e[k], 0, CELL_COUNT - 1);
      const value = e[k + 1];
      if (cell === null || !isBlockValue(value)) continue;
      const adds = value !== 0 && grids[p][cell] === 0;
      const full = adds && counts[p] >= PLOTS.MAX_BLOCKS;
      if (full) why = 'full';
      if (!allowed || full || !takeEdit(client)) {
        refused.push(cell, grids[p][cell]);
        continue;
      }
      counts[p] += (value !== 0) - (grids[p][cell] !== 0);
      grids[p][cell] = value;
      done.push(cell, value);
    }
    if (refused.length) hub.send(client, { type: 'plot_edit', p, by: client.id, e: refused, why });
    if (!done.length) return;
    plot.edited = true;
    plot.blocks = encodeGrid(grids[p]);
    store.save();
    hub.broadcast({ type: 'plot_edit', p, by: client.id, e: done });
  }, { perSecond: 15, burst: 30 });

  hub.on('plot_reset', (client, msg) => {
    const p = plotOf(client.profile.pid);
    if (p < 0 || typeof msg.to !== 'string') return;
    if (msg.to !== 'empty' && !Object.hasOwn(BUILDS, msg.to)) return;
    plots[p].edited = true;
    setGrid(p, msg.to === 'empty' ? new Uint16Array(CELL_COUNT) : BUILDS[msg.to](p));
  }, { perSecond: 0.5, burst: 4 });

  hub.on('plot_invite', (client, msg) => {
    const p = plotOf(client.profile.pid);
    if (p < 0 || typeof msg.pid !== 'string' || msg.pid === client.profile.pid) return;
    const plot = plots[p];
    const at = plot.by.findIndex((f) => f.pid === msg.pid);
    if (msg.on) {
      const [friend] = clientsOf(msg.pid);
      if (at >= 0 || !friend) return;
      if (plot.by.length >= PLOTS.MAX_BUILDERS) return refuse(client, 'crowded');
      plot.by.push({ pid: msg.pid, name: friend.name });
    } else {
      if (at < 0) return;
      plot.by.splice(at, 1);
    }
    announce(p);
  });

  // ── Hearts ──────────────────────────────────────────────────

  function payOwner(plot, fromName) {
    const day = today();
    if (plot.paid.day !== day) plot.paid = { day, n: 0 };
    const paid = plot.paid.n < PAID_HEARTS_PER_DAY;
    if (paid) plot.paid.n++;
    const [owner] = clientsOf(plot.owner);
    if (owner) {
      hub.send(owner, { type: 'plot_loved', n: 1, name: fromName });
      if (paid) hub.grant(owner, { dust: HEART_DUST, reason: 'heart' });
      return;
    }
    const profile = findProfileByPid(plot.owner);
    if (!profile) return;
    const ext = extOf(profile);
    ext.unseen++;
    if (paid) ext.owed += HEART_DUST;
    hub.saveProfiles();
  }

  hub.on('plot_heart', (client, msg) => {
    const p = intInRange(msg.p, 0, PLOT_COUNT - 1);
    if (p === null || !near(client, p, PLOTS.MAILBOX_RADIUS)) return;
    const plot = plots[p];
    const { pid } = client.profile;
    if (!plot.owner || plot.owner === pid) return;
    const day = today();
    if (plot.lovers[pid] === day) return refuse(client, 'hearted');
    for (const key of Object.keys(plot.lovers)) if (plot.lovers[key] !== day) delete plot.lovers[key];
    if (Object.keys(plot.lovers).length >= MAX_HEARTS_PER_DAY) return;
    plot.lovers[pid] = day;
    plot.hearts++;
    payOwner(plot, client.name);
    announce(p);
    hub.send(client, { type: 'plot_hearted', p });
  }, { perSecond: 2, burst: 5 });

  // ── Presence ────────────────────────────────────────────────

  function settleHearts(client) {
    const ext = client.profile.ext.plots;
    if (!ext?.unseen) return;
    const { unseen: n, owed: dust } = ext;
    ext.unseen = 0;
    ext.owed = 0;
    hub.saveProfiles();
    hub.send(client, { type: 'plot_loved', n, away: true });
    if (dust) hub.grant(client, { dust, reason: 'heart' });
  }

  hub.onJoin((client, welcome) => {
    const { pid } = client.profile;
    const day = today();
    welcome.plots = plots.map((_, p) => publicPlot(p));
    welcome.plotsHearted = plots.flatMap((plot, p) => (plot.lovers[pid] === day ? [p] : []));
    const mine = plotOf(pid);
    if (mine >= 0) {
      plots[mine].seen = Date.now();
      store.save();
    }
    // After `welcome` has gone out, so the world appears before the houses do.
    setImmediate(() => {
      hub.send(client, { type: 'plot_blocks', list: plots.flatMap((plot, p) => (plot.blocks ? [[p, plot.blocks]] : [])) });
      settleHearts(client);
    });
  });

  hub.onLeave((client) => {
    const mine = plotOf(client.profile.pid);
    if (mine < 0) return;
    plots[mine].seen = Date.now();
    store.save();
  });

  /** Renames arrive through the core `name` message, so signs catch up here. */
  hub.every(NAME_SYNC_MS, () => {
    for (const client of hub.clients.values()) {
      const p = plotOf(client.profile.pid);
      if (p < 0 || !client.profile.name || plots[p].name === client.profile.name) continue;
      plots[p].name = client.profile.name;
      announce(p);
    }
  });
}
