// @ts-check
import { CAST, HEAD } from '../modules/npc-cast.js';
import { QUESTS } from './quests.js';

/**
 * The story's flags, agreed on by browser and server. Most are raised by reading a line of dialogue, so the script in
 * npc-cast.js is the list; the rest are things a player does.
 */
const DEEDS = [
  'lamp_lit', 'mika_lit', 'oz_lit', 'first_evening',
  'tam_gift', 'chair_back',
  'default_copy',
  'lake_letter', 'last_lamp',
  'end_open', 'end_finish', 'end_ask',
  ...QUESTS.flatMap((q) => q.sets ?? []),
];

/** @type {ReadonlySet<string>} */
export const FLAGS = new Set([
  ...DEEDS,
  ...Object.values(CAST).flatMap((p) => p.talk.flatMap((t) => t.sets ?? [])),
  ...Object.values(HEAD).flatMap((/** @type {any} */ list) => list.flatMap((/** @type {any} */ t) => t.sets ?? [])),
]);

/** Three ways it can end. One each, for good. */
export const ENDINGS = Object.freeze(['end_open', 'end_finish', 'end_ask']);

/** What has to be true first. Asking him what he wants takes having met what he kept, and having heard him hope to be surprised, and having surprised him once. */
const NEEDS = /** @type {Record<string, string[]>} */ ({
  end_open: ['head_asked'],
  end_finish: ['head_asked'],
  end_ask: ['head_asked', 'head_fifth', 'head_run', 'odile_truth'],
  chair_back: ['tam_gift'],
});

/** Whether `id` may be raised now. @param {string} id @param {(flag: string) => boolean} has */
export function mayRaise(id, has) {
  if (!FLAGS.has(id) || has(id)) return false;
  if (ENDINGS.includes(id) && ENDINGS.some(has)) return false;
  return (NEEDS[id] ?? []).every(has);
}
