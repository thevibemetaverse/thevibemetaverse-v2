// @ts-check
import { emit } from './bus.js';
import { onNet } from './net.js';
import { questsForDay } from '../shared/daily.js';

/**
 * The player's progress as the server last described it. Everyone reads it; only messages
 * from the server write it. Announces changes with the `progress` bus event.
 */
export const progress = {
  /** False until the first welcome; before that nothing here means anything. */
  ready: false,
  day: 0,
  /** @type {string[]} */
  owned: [],
  /** @type {Record<string, string>} slot → item id */
  equipped: {},
  onboarding: 0,
  streak: { count: 0, best: 0, saverReadyIn: 0 },
  /** @type {{ n: number, claimed: boolean }[]} */
  quests: [],
  chest: false,
};

/** Today's quests joined with how far along they are. */
export function todaysQuests() {
  return questsForDay(progress.day).map((quest, index) => {
    const { n = 0, claimed = false } = progress.quests[index] ?? {};
    return { ...quest, index, n, claimed, done: n >= quest.goal };
  });
}

/** Rewards waiting in the journal, chest included. */
export function claimable() {
  const quests = todaysQuests();
  const chest = !progress.chest && quests.every((q) => q.claimed);
  return quests.filter((q) => q.done && !q.claimed).length + (chest ? 1 : 0);
}

const FIELDS = /** @type {const} */ (['day', 'owned', 'equipped', 'onboarding', 'streak', 'quests', 'chest']);

/** @param {Record<string, any>} msg */
function apply(msg) {
  for (const key of FIELDS) if (msg[key] !== undefined) /** @type {any} */ (progress)[key] = msg[key];
  progress.ready = true;
  emit('progress', progress);
}

export function initProgressState() {
  onNet('welcome', (msg) => msg.progress && apply(msg.progress));
  onNet('progress', apply);
  onNet('quests', apply);
}
