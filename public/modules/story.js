// @ts-check
import { emit, on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { home } from './land.js';
import { env } from './env.js';
import { ENDINGS, mayRaise } from '../shared/story.js';

/**
 * Where a player is in the story: a set of flags, saved on their profile. Without storage or a server it still
 * works, for as long as the page is open.
 * Bus: `story:beat {id}` when a flag goes up · `story:ready` when the saved ones have arrived
 */

/** @type {Set<string>} */
const flags = new Set();
/** Raised while the server wasn't listening. @type {Set<string>} */
const unsent = new Set();

/** Things that are true because of something kept elsewhere: what's in your pocket, what you answered (quests.js). */
let also = (/** @type {string} */ _id) => false;
export function alsoTrue(/** @type {(id: string) => boolean} */ fn) { also = fn; }

export const flag = (/** @type {string} */ id) => flags.has(id) || also(id);

/** Raise a flag. Returns whether it was news. @param {string} id */
export function setFlag(id) {
  if (!mayRaise(id, flag)) return false;
  flags.add(id);
  if (!sendNet({ type: 'story', id })) unsent.add(id);
  emit('story:beat', { id });
  return true;
}
/** Same thing, for the parts of the story that happen rather than get said. */
export const beat = setFlag;

/** How it ended: '' until the choice is made. @returns {'' | 'open' | 'finish' | 'ask'} */
export const ending = () => /** @type {any} */ (ENDINGS.find(flag)?.slice(4) ?? '');

/** The choice in the room behind his eyes. @param {'open' | 'finish' | 'ask'} how */
export const choose = (how) => setFlag(`end_${how}`);

/** @param {{ needs?: string[], not?: string[], when?: 'day' | 'night' }} t */
export function holds({ needs = [], not = [], when }) {
  if (when && (when === 'night') !== env.night > 0.5) return false;
  return needs.every(flag) && !not.some(flag);
}

/** Lines heard this visit that raise no flag, so they don't repeat either. @type {WeakSet<object>} */
const heard = new WeakSet();

/**
 * What someone has to say now, or null when it's all been said.
 * @param {import('./npc-cast.js').Talk[]} talk
 */
export function nextTalk(talk) {
  return talk.find((t) => holds(t) && !heard.has(t) && (t.again || !(t.sets?.length && t.sets.every(flag)))) ?? null;
}

/** Call when its last line has been read. @param {import('./npc-cast.js').Talk} t */
export function finishTalk(t) {
  if (!t.again) heard.add(t);
  for (const id of t.sets ?? []) setFlag(id);
}

export function initStory() {
  onNet('welcome', ({ story }) => {
    for (const id of story?.flags ?? []) flags.add(id);
    for (const id of unsent) sendNet({ type: 'story', id });
    unsent.clear();
    emit('story:ready');
  });
  const lamp = () => { if (home.lit) setFlag('lamp_lit'); };
  on('land:ready', lamp);
  on('lamp:lit', () => setFlag('lamp_lit'));
}
