import { createWhalePose, nearWhale, whalePose, whaleVisit } from '../../public/shared/whale-path.js';
import {
  FIREWORK_BOX, FIREWORK_COST, STAR_COUNT, STAR_DUST, STAR_GOAL_MIN_CATCH, STAR_GOAL_REWARD, STAR_XP,
  starField, starGoal, starShower,
} from '../../public/shared/events.js';
import { intInRange } from '../sanitize.js';

const WHALE_RIDE_S = 20;
const WHALE_REWARD = { dust: 40, xp: 40, reason: 'Rode the sky whale' };
const BELL_COOLDOWN_MS = 8_000;

/** Horizontal reach for a catch: pickup radius plus how far a hoverboard travels between state updates. */
const STAR_REACH = 24;
/** Clock skew allowed between a star landing on screen and landing here. */
const LANDING_GRACE_S = 0.6;
const PROGRESS_INTERVAL_MS = 400;

const FIREWORK_REACH = 16;
const FIREWORK_COOLDOWN_MS = 2_500;

/** The sky whale, star showers and plaza fireworks. All timing derives from the shared clock. */
export function register(hub) {
  registerWhale(hub);
  registerStars(hub);
  registerFireworks(hub);
}

function registerWhale(hub) {
  const pose = createWhalePose();
  /** Seconds each player has spent aboard during the current visit. @type {Map<string, number>} */
  const aboard = new Map();
  let visitIndex = -1;
  let lastBellAt = 0;

  hub.every(1000, () => {
    const visit = whaleVisit(hub.now());
    if (visit.index !== visitIndex) {
      visitIndex = visit.index;
      aboard.clear();
    }
    if (!visit.active) return;
    whalePose(visit.s, visit.index, pose);
    for (const client of hub.clients.values()) {
      if (!nearWhale(pose, client.x, client.y, client.z)) continue;
      const { pid } = client.profile;
      const seconds = (aboard.get(pid) ?? 0) + 1;
      aboard.set(pid, seconds);
      if (seconds < WHALE_RIDE_S) continue;
      const ext = hub.ext(client, 'events', {});
      if (ext.whaleVisit === visit.index) continue;
      ext.whaleVisit = visit.index;
      ext.whaleRides = (ext.whaleRides ?? 0) + 1;
      hub.grant(client, WHALE_REWARD);
    }
  });

  hub.on('whale_bell', (client) => {
    const now = hub.now();
    const visit = whaleVisit(now);
    if (!visit.active || now - lastBellAt < BELL_COOLDOWN_MS) return;
    whalePose(visit.s, visit.index, pose);
    if (!nearWhale(pose, client.x, client.y, client.z)) return;
    lastBellAt = now;
    hub.broadcast({ type: 'whale_bell' });
  }, { perSecond: 1, burst: 2 });
}

function registerStars(hub) {
  /**
   * The shower currently running (or the most recent one).
   * caught is keyed by pid so reconnecting can't re-catch a star.
   */
  const shower = {
    index: -1,
    stars: /** @type {import('../../public/shared/events.js').FallenStar[]} */ ([]),
    goal: 0,
    total: 0,
    caught: /** @type {Map<string, Set<number>>} */ (new Map()),
    paid: /** @type {Set<string>} */ (new Set()),
    progressDirty: false,
  };

  /** Rolls over to the shower that is running now, if one is. */
  function current() {
    const now = starShower(hub.now());
    if (now.active && now.index !== shower.index) {
      shower.index = now.index;
      shower.stars = starField(now.index);
      shower.goal = starGoal(hub.clients.size);
      shower.total = 0;
      shower.caught.clear();
      shower.paid.clear();
      shower.progressDirty = true;
    }
    return now;
  }

  function progress() {
    return { index: shower.index, n: shower.total, goal: shower.goal };
  }

  function payGoalShare(client) {
    const { pid } = client.profile;
    if (shower.total < shower.goal || shower.paid.has(pid)) return;
    if ((shower.caught.get(pid)?.size ?? 0) < STAR_GOAL_MIN_CATCH) return;
    shower.paid.add(pid);
    hub.grant(client, { dust: STAR_GOAL_REWARD, xp: STAR_GOAL_REWARD, reason: 'Star shower goal' });
  }

  hub.onJoin((client, welcome) => {
    if (!current().active) return;
    welcome.starShower = { ...progress(), mine: [...(shower.caught.get(client.profile.pid) ?? [])] };
  });

  hub.on('star', (client, msg) => {
    const now = current();
    const i = intInRange(msg.i, 0, STAR_COUNT - 1);
    if (!now.active || msg.index !== now.index || i === null) return;
    const star = shower.stars[i];
    if (!star || now.s < star.landS - LANDING_GRACE_S) return;
    if (Math.hypot(client.x - star.x, client.z - star.z) > STAR_REACH) return;

    const { pid } = client.profile;
    let mine = shower.caught.get(pid);
    if (!mine) shower.caught.set(pid, (mine = new Set()));
    if (!mine.has(i)) {
      mine.add(i);
      shower.total += 1;
      shower.progressDirty = true;
      hub.grant(client, { dust: STAR_DUST, xp: STAR_XP, reason: 'Caught a star' });
      if (shower.total === shower.goal) {
        hub.broadcast({ type: 'star_finale', ...progress() });
        for (const c of hub.clients.values()) payGoalShare(c);
      } else {
        payGoalShare(client);
      }
    }
    hub.send(client, { type: 'star_caught', index: shower.index, i, mine: mine.size });
  }, { perSecond: 6, burst: 10 });

  hub.every(PROGRESS_INTERVAL_MS, () => {
    current();
    if (!shower.progressDirty) return;
    shower.progressDirty = false;
    hub.broadcast({ type: 'star_progress', ...progress() });
  });
}

function registerFireworks(hub) {
  /** @type {WeakMap<object, number>} */
  const lastLaunch = new WeakMap();

  hub.on('firework', (client) => {
    const now = hub.now();
    if (now - (lastLaunch.get(client) ?? 0) < FIREWORK_COOLDOWN_MS) return;
    if (Math.hypot(client.x - FIREWORK_BOX.x, client.z - FIREWORK_BOX.z) > FIREWORK_REACH) return;
    if (!hub.spend(client, FIREWORK_COST)) {
      hub.send(client, { type: 'firework_denied' });
      return;
    }
    lastLaunch.set(client, now);
    hub.broadcast({ type: 'firework', id: client.id, seed: Math.floor(Math.random() * 1e6) });
  }, { perSecond: 1, burst: 3 });
}
