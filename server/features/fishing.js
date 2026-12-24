import { FISH, NEW_SPECIES_BONUS, RARITIES, fishById, rollFish } from '../../public/shared/fish.js';
import { utcDay } from '../../public/shared/daily.js';
import { ISLAND_RADIUS, ZONES } from '../../public/modules/constants.js';

/**
 * Fishing referee. The browser says when it cast, hooked and landed; the server
 * decides what was on the line, when it bit, and whether the timing holds up.
 */

const MAX_CAST_DIST = 45;
const WAIT_MS = [3_000, 9_000];
/** How long a bite lasts, by how hard the fish pulls. */
const biteWindowMs = (pull) => 2_300 - 800 * pull;
/** Slack for network delay and dropped frames. */
const LATE_MS = 1_200;
const EARLY_MS = 250;
const FIGHT_LIMIT_MS = 90_000;
const BOARD_SIZE = 10;

/**
 * @typedef {{ fish: import('../../public/shared/fish.js').Fish, size: number, biteAt: number, windowMs: number, hookedAt: number }} Line
 */

/** 'lake', 'sea' or null when the bobber would land on grass. */
function waterAt(x, z) {
  const { LAKE } = ZONES;
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) return 'lake';
  return Math.hypot(x, z) > ISLAND_RADIUS - 14 ? 'sea' : null;
}

export function register(hub) {
  const board = hub.openStore('fishing', { day: 0, top: [] });
  /** @type {Map<string, Line>} */
  const lines = new Map();

  const logOf = (client) => hub.ext(client, 'fish', { log: {} }).log;

  function todaysBoard() {
    const today = utcDay(hub.now());
    if (board.data.day !== today) {
      board.data.day = today;
      board.data.top = [];
    }
    return board.data.top;
  }

  /** One entry per person: their biggest today. @returns {number} place, 1-based, or 0 */
  function enterBoard(client, fish, size) {
    const top = todaysBoard();
    const { pid } = client.profile;
    const mine = top.findIndex((e) => e.pid === pid);
    if (mine >= 0 && top[mine].size >= size) return 0;
    if (mine >= 0) top.splice(mine, 1);
    top.push({ pid, name: client.name || 'Someone', fish: fish.id, size });
    top.sort((a, b) => b.size - a.size);
    top.length = Math.min(top.length, BOARD_SIZE);
    board.save();
    return top.findIndex((e) => e.pid === pid) + 1;
  }

  function reelIn(client) {
    if (lines.delete(client.id)) hub.broadcast({ type: 'fish_line', id: client.id }, client);
  }

  hub.onJoin((client, welcome) => {
    welcome.fish = { log: logOf(client), board: todaysBoard() };
  });
  hub.onLeave((client) => lines.delete(client.id));

  hub.on('fish_cast', (client, msg) => {
    const { x, z } = msg;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (Math.hypot(x - client.x, z - client.z) > MAX_CAST_DIST) return;
    const water = waterAt(x, z);
    if (!water) return;
    const now = hub.now();
    const wait = WAIT_MS[0] + Math.random() * (WAIT_MS[1] - WAIT_MS[0]);
    const { fish, size } = rollFish(water, now);
    const windowMs = biteWindowMs(RARITIES[fish.rarity].pull);
    lines.set(client.id, { fish, size, biteAt: now + wait, windowMs, hookedAt: 0 });
    hub.send(client, { type: 'fish_cast', wait: Math.round(wait), window: Math.round(windowMs) });
    hub.broadcast({ type: 'fish_line', id: client.id, x, z }, client);
  }, { perSecond: 1, burst: 4 });

  hub.on('fish_hook', (client) => {
    const line = lines.get(client.id);
    if (!line || line.hookedAt) return;
    const now = hub.now();
    if (now < line.biteAt - EARLY_MS || now > line.biteAt + line.windowMs + LATE_MS) {
      hub.send(client, { type: 'fish_away' });
      reelIn(client);
      return;
    }
    line.hookedAt = now;
    const { reel, pull } = RARITIES[line.fish.rarity];
    hub.send(client, { type: 'fish_fight', reel, pull });
  }, { perSecond: 2, burst: 4 });

  hub.on('fish_land', (client) => {
    const line = lines.get(client.id);
    if (!line?.hookedAt) return;
    const { fish, size } = line;
    const tier = RARITIES[fish.rarity];
    const fought = hub.now() - line.hookedAt;
    reelIn(client);
    if (fought < tier.reel * 850 || fought > FIGHT_LIMIT_MS) {
      hub.send(client, { type: 'fish_away' });
      return;
    }

    const log = logOf(client);
    const entry = Object.hasOwn(log, fish.id) ? log[fish.id] : { n: 0, best: 0 };
    const isNew = entry.n === 0;
    const isBest = !isNew && size > entry.best;
    log[fish.id] = { n: entry.n + 1, best: Math.max(entry.best, size) };
    const place = enterBoard(client, fish, size);
    const dust = tier.dust + (isNew ? NEW_SPECIES_BONUS.dust : 0);
    const xp = tier.xp + (isNew ? NEW_SPECIES_BONUS.xp : 0);

    hub.send(client, {
      type: 'fish_caught', fish: fish.id, size, isNew, isBest, place, dust, xp,
      n: log[fish.id].n, best: log[fish.id].best, found: Object.keys(log).filter(fishById).length, of: FISH.length,
      board: todaysBoard(),
    });
    hub.broadcast({ type: 'fish_show', id: client.id, fish: fish.id, size }, client);
    if (fish.rarity === 'legendary') {
      hub.broadcast({ type: 'fish_legend', name: client.name || 'Someone', fish: fish.id, size }, client);
    }
    hub.grant(client, { dust, xp, reason: `Caught: ${fish.name}` });
  }, { perSecond: 1, burst: 2 });

  hub.on('fish_stop', reelIn, { perSecond: 2, burst: 5 });

  hub.on('fish_board', (client) => {
    hub.send(client, { type: 'fish_board', board: todaysBoard() });
  }, { perSecond: 1, burst: 4 });
}
