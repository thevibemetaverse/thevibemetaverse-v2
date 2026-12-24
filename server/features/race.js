import { COUNTDOWN_MS, GATE, GHOST_FIELDS, GHOST_SCALE, GHOST_STEP_MS, MEDALS, RACE_MAX_MS, RACE_MIN_MS, RINGS, RING_RADIUS, START_REACH, medalFor } from '../../public/shared/race-course.js';
import { ECHOES, ECHO_REACH } from '../../public/shared/sky.js';
import { utcDay } from '../../public/shared/daily.js';
import { intInRange } from '../sanitize.js';

/**
 * Sky Race: the server runs the clock, checks every ring and records the winning lap itself,
 * so a ghost is always a lap somebody really flew. Also keeps score of hidden echoes.
 *
 * @typedef {{ pid: string, name: string, ms: number }} Entry
 * @typedef {Entry & { path: number[] }} Ghost - path: GHOST_FIELDS numbers per sample, delta-coded
 *
 * @typedef {Object} Run
 * @property {number} startedAt
 * @property {number} next - ring index expected next
 * @property {number} lastRingAt
 * @property {number[]} splits - ms from the start, one per ring passed
 * @property {number[]} path - absolute samples: x,y,z in 1/GHOST_SCALE units, movement flags
 */

const BOARD_SIZE = 10;
/** Positions arrive every 50 ms and players do 90 u/s, so a ring can look this far away. */
const RING_SLACK = 26;
/** Nothing in the game moves faster than this over a whole leg; a leg done quicker was teleported. */
const MAX_LEG_SPEED = 170;
/** A jump longer than this between two samples (units) voids the run. */
const MAX_SAMPLE_JUMP = 95;
const MAX_SAMPLES = Math.ceil(RACE_MAX_MS / GHOST_STEP_MS) + 20;

/** First medal of the day in each colour tops you up to `first`; every finish pays `again`. */
const REWARDS = {
  gold: { first: 45, again: 10 },
  silver: { first: 30, again: 7 },
  bronze: { first: 18, again: 5 },
};
const FINISH_REWARD = 3;
const RECORD_BONUS = 25;

const ECHO_REWARD = 25;
const ALL_ECHOES_BONUS = 250;
const ECHO_SLACK = 18;
/** Ground echoes float above terrain only the browser knows; hills are lower than this. */
const ECHO_GROUND_MAX_Y = 60;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Shortest believable time for each leg, from the ring before it. */
const LEG_MIN_MS = RINGS.map((ring, i) => {
  const from = i === 0 ? GATE : RINGS[i - 1];
  return (Math.max(0, distance(from, ring) - RING_RADIUS * 2) / MAX_LEG_SPEED) * 1000;
});

/** Insert or improve one player's row. Returns true when the board changed. */
function submit(board, entry) {
  const old = board.findIndex((e) => e.pid === entry.pid);
  if (old >= 0 && board[old].ms <= entry.ms) return false;
  if (old >= 0) board.splice(old, 1);
  const at = board.findIndex((e) => e.ms > entry.ms);
  board.splice(at < 0 ? board.length : at, 0, entry);
  board.length = Math.min(board.length, BOARD_SIZE);
  return board.includes(entry);
}

function deltaCode(path) {
  return path.map((v, i) => (i < GHOST_FIELDS ? v : v - path[i - GHOST_FIELDS]));
}

export function register(hub) {
  registerRace(hub);
  registerEchoes(hub);
}

function registerRace(hub) {
  const store = hub.openStore('race', {
    day: 0,
    /** @type {Entry[]} */ daily: [],
    /** @type {Entry[]} */ allTime: [],
    /** @type {{ daily: Ghost | null, allTime: Ghost | null }} */ ghosts: { daily: null, allTime: null },
  });
  /** @type {Map<import('../multiplayer-ws.js').Client, Run>} */
  const runs = new Map();

  function today() {
    const day = utcDay(hub.now());
    if (store.data.day !== day) {
      Object.assign(store.data, { day, daily: [] });
      store.data.ghosts.daily = null;
      store.save();
    }
    return day;
  }

  const boards = () => ({ daily: store.data.daily, allTime: store.data.allTime });
  const personal = (client) => hub.ext(client, 'race', { best: 0, splits: [], day: 0, medalDust: 0, finishes: 0 });

  hub.onJoin((client, welcome) => {
    today();
    const { best, splits } = personal(client);
    welcome.race = { ...boards(), best, splits };
  });
  hub.onLeave((client) => runs.delete(client));

  hub.on('race_ghost', (client) => {
    today();
    const { daily, allTime } = store.data.ghosts;
    const ghost = daily ?? allTime;
    hub.send(client, { type: 'race_ghost', ghost, today: ghost === daily });
  }, { perSecond: 0.5, burst: 4 });

  hub.on('race_start', (client) => {
    if (Math.hypot(client.x - GATE.x, client.z - GATE.z) > START_REACH + 12) return;
    const now = hub.now();
    runs.set(client, { startedAt: now, next: 0, lastRingAt: now, splits: [], path: [] });
  }, { perSecond: 1000 / COUNTDOWN_MS, burst: 2 });

  hub.on('race_quit', (client) => runs.delete(client));

  function drop(client, reason) {
    runs.delete(client);
    hub.send(client, { type: 'race_void', reason });
  }

  hub.on('race_ring', (client, msg) => {
    const run = runs.get(client);
    const i = intInRange(msg.i, 0, RINGS.length - 1);
    if (i === null) return;
    if (!run) return drop(client, 'no-run');
    const now = hub.now();
    const near = distance({ x: client.x, y: client.y + 5, z: client.z }, RINGS[i]) <= RING_RADIUS + RING_SLACK;
    if (i !== run.next || !near || now - run.lastRingAt < LEG_MIN_MS[i]) return drop(client, 'ring');
    run.next++;
    run.lastRingAt = now;
    run.splits.push(now - run.startedAt);
    if (run.next < RINGS.length) return;
    if (run.splits.at(-1) < RACE_MIN_MS) drop(client, 'time');
    else finish(client, run);
  }, { perSecond: 6, burst: 8 });

  function finish(client, run) {
    runs.delete(client);
    const day = today();
    const ms = run.splits.at(-1);
    const mine = personal(client);
    const previousBest = mine.best;
    const improved = !previousBest || ms < previousBest;
    if (improved) Object.assign(mine, { best: ms, splits: run.splits });
    mine.finishes++;

    const { daily, allTime, ghosts } = store.data;
    const entry = { pid: client.profile.pid, name: client.name || 'Someone', ms };
    const dailyChanged = submit(daily, entry);
    const allTimeChanged = submit(allTime, { ...entry });
    const dailyRecord = daily[0] === entry;
    const allTimeRecord = allTimeChanged && allTime[0].pid === entry.pid && allTime[0].ms === ms;
    if (dailyRecord) ghosts.daily = { ...entry, path: deltaCode(run.path) };
    if (allTimeRecord) ghosts.allTime = { ...entry, path: deltaCode(run.path) };
    store.save();

    const medal = medalFor(ms);
    hub.send(client, {
      type: 'race_result', ms, medal, improved, previousBest, splits: run.splits,
      place: daily.indexOf(entry) + 1, best: mine.best,
    });
    pay(client, mine, day, medal, dailyRecord && daily.length > 1);
    if (dailyChanged || allTimeChanged) hub.broadcast({ type: 'race_board', ...boards() });
    if (dailyRecord) hub.broadcast({ type: 'race_record', id: client.id, name: entry.name, ms, allTime: allTimeRecord });
  }

  /** @param {boolean} tookRecord - beat somebody else's or their own time for first place today */
  function pay(client, mine, day, medal, tookRecord) {
    if (mine.day !== day) Object.assign(mine, { day, medalDust: 0 });
    let dust = FINISH_REWARD;
    if (medal >= 0) {
      const { first, again } = REWARDS[MEDALS[medal].id];
      dust = Math.max(again, first - mine.medalDust);
      mine.medalDust = Math.max(mine.medalDust, first);
    }
    if (tookRecord && mine.recordDay !== day) {
      mine.recordDay = day;
      dust += RECORD_BONUS;
    }
    hub.saveProfiles();
    hub.grant(client, { dust, xp: dust, reason: medal >= 0 ? `Sky Race ${MEDALS[medal].id}` : 'Sky Race' });
  }

  hub.every(GHOST_STEP_MS, () => {
    const now = hub.now();
    for (const [client, run] of runs) {
      const { path } = run;
      const [x, y, z] = [client.x, client.y, client.z].map((v) => Math.round(v * GHOST_SCALE));
      const last = path.length - GHOST_FIELDS;
      if (last >= 0 && Math.hypot(x - path[last], y - path[last + 1], z - path[last + 2]) > MAX_SAMPLE_JUMP * GHOST_SCALE) {
        drop(client, 'jump');
      } else if (now - run.startedAt > RACE_MAX_MS || path.length >= MAX_SAMPLES * GHOST_FIELDS) {
        drop(client, 'time');
      } else {
        path.push(x, y, z, client.flags);
      }
    }
  });
}

function registerEchoes(hub) {
  const foundBy = (client) => hub.ext(client, 'echoes', { found: [] }).found;

  hub.onJoin((client, welcome) => {
    welcome.echoes = foundBy(client);
  });

  function canReach(client, echo) {
    const reach = ECHO_REACH + ECHO_SLACK;
    if (Math.hypot(client.x - echo.x, client.z - echo.z) > reach) return false;
    return echo.ground ? client.y <= ECHO_GROUND_MAX_Y : Math.abs(client.y + 5 - echo.y) <= reach;
  }

  hub.on('echo', (client, msg) => {
    const n = intInRange(msg.n, 0, ECHOES.length - 1);
    const found = foundBy(client);
    if (n === null || found.includes(n) || !canReach(client, ECHOES[n])) return;
    found.push(n);
    hub.saveProfiles();
    hub.send(client, { type: 'echo', n, found });
    hub.grant(client, { dust: ECHO_REWARD, xp: ECHO_REWARD, reason: 'Hidden echo' });
    if (found.length === ECHOES.length) {
      hub.grant(client, { dust: ALL_ECHOES_BONUS, xp: ALL_ECHOES_BONUS, reason: 'Every echo' });
    }
  }, { perSecond: 2, burst: 4 });
}
