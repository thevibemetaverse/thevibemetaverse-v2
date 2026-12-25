// @ts-check
import { on, emit } from './bus.js';
import { onNet, sendNet } from './net.js';
import { home } from './land.js';
import { alsoTrue, flag, setFlag } from './story.js';
import { whisper } from './say.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { strike } from './audio-synth.js';
import { ITEMS } from '../shared/unlocks.js';
import * as rules from '../shared/quests.js';

/**
 * What people have asked you, what you said, and what you were given. The rules are in shared/quests.js: they run here
 * first, so a choice shows at once, and the server has the last word. What to do about it is quest-steps.js; how it looks
 * from the street is street.js; the notebook is notebook.js.
 * Bus: `quests` when any of it changes · `quests:given {items}` · `street {lot}` when somebody's street changes
 *
 * @typedef {{ lines: import('./npc-cast.js').Line[], answers?: { id: string, say: string }[], onAnswer?: (id: string) => Talk | null, onDone?: () => void }} Talk
 */

let mine = rules.fresh();
/** The server has said who you are, so an empty pocket really is empty. */
let known = false;
let k = 0;
/** @type {Map<number, import('../shared/quests.js').Street>} */
const streets = new Map();

export const quests = () => mine;
export const questsKnown = () => known;
/** Whether someone has given you this. A name in shared/unlocks.js. */
export const has = (/** @type {string} */ item) => mine.have.includes(item);
/** What shows on a street of who lives there. Yours before the server has heard. @returns {import('../shared/quests.js').Street} */
export const streetAt = (/** @type {number} */ lot) => (lot === home.lot ? rules.streetOf(mine) : streets.get(lot)) ?? {};

/** @param {string} type @param {Record<string, unknown>} payload @param {() => boolean} change */
function act(type, payload, change) {
  const before = mine.have.length;
  if (!change()) return false;
  sendNet({ type, ...payload, k: ++k });
  emit('quests');
  emit('street', { lot: home.lot });
  if (mine.have.length > before) given(mine.have.slice(before));
  return true;
}

SFX.given = {
  seconds: 1.8, gain: 0.26, send: 0.4, range: 120,
  make(o) {
    strike(o, { f: 'A3', gain: 0.4, decay: 0.9, attack: 0.02, partials: [[1, 1, 1], [2, 0.2, 0.6]] });
    strike(o, { f: 'E4', at: 0.14, gain: 0.34, decay: 1, attack: 0.02, partials: [[1, 1, 1], [2, 0.16, 0.6]] });
  },
};

const sentence = (/** @type {string[]} */ names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const lower = (/** @type {string} */ name) => (/^(Oz|Mika|Tam)\b/.test(name) ? name : name[0].toLowerCase() + name.slice(1));
/** Where to find things of each kind, said once a visit. */
const WHERE = { house: 'It’s with the building pieces, under Yours.', you: 'It’s with your clothes, in the menu.', paint: 'It’s with the other paints, under the brush.' };
const told = new Set();

function given(/** @type {string[]} */ items) {
  playSfx('given');
  whisper(`You have something new: ${sentence(items.map((id) => lower(ITEMS[id].name)))}.`);
  const kind = ITEMS[items[0]].for;
  if (!told.has(kind)) {
    told.add(kind);
    // One line waits at a time; this one can come after it.
    setTimeout(() => whisper(WHERE[kind]), 5200);
  }
  emit('quests:given', { items });
}

// ── Things you do ─────────────────────────────────────────────

export const takePocket = (/** @type {string} */ id) => act('pocket', { id }, () => rules.pocket(mine, id));
export const stepDone = (/** @type {string} */ q) => {
  const n = mine.log[q]?.n;
  return act('step', { q, n }, () => rules.step(mine, q, n));
};
export const useSample = (/** @type {string} */ q) => act('let', { q, sample: true }, () => rules.letThem(mine, q, true));
export const foundLost = (/** @type {number} */ i) => act('lost', { i }, () => !mine.lost.includes(i) && mine.lost.push(i) > 0);
export const beenTo = (/** @type {string} */ id) => act('been', { id }, () => !mine.been.includes(id) && mine.been.push(id) > 0);

/** Quests whose steps you can take now, including the ones you're putting right. */
export const underway = () => rules.QUESTS.filter((q) => rules.stepOf(mine, q.id));

/** Steps the story takes by itself. */
function follow() {
  for (const q of rules.QUESTS) {
    const step = rules.stepOf(mine, q.id);
    if (step?.kind === 'flag' && flag(step.flag)) stepDone(q.id);
  }
}

function answered(/** @type {string} */ q, /** @type {string} */ a) {
  if (!act('choose', { q, a }, () => rules.choose(mine, q, a, flag))) return false;
  if (mine.log[q].done) for (const id of rules.QUEST[q].sets ?? []) setFlag(id);
  follow();
  return true;
}

// ── What people say about it ──────────────────────────────────

/** Tam has been told no about these, this visit. @type {Set<string>} */
const declined = new Set();

/** The first thing about a quest this person has to say, before anything else. @param {string} who @returns {Talk | null} */
export function questTalk(who) {
  if (flag('end_finish')) return null;
  for (const q of underway()) {
    const step = rules.stepOf(mine, q.id);
    if (step?.kind === 'talk' && step.who === who) return { lines: step.lines, onDone: () => { stepDone(q.id); } };
  }
  const back = rules.QUESTS.find((q) => q.who === who && rules.ready(mine, q.id));
  if (back) {
    return {
      lines: rules.answerOf(back.id, mine.log[back.id].a)?.thanks ?? [],
      onDone: () => { if (act('finish', { q: back.id }, () => rules.finish(mine, back.id))) for (const id of back.sets ?? []) setFlag(id); },
    };
  }
  const next = rules.QUESTS.find((q) => q.who === who && rules.mayAsk(mine, q, flag));
  if (!next) return null;
  // Done before anyone asked: straight to what comes of it.
  if (next.skip && flag(next.skip.flag)) return answered(next.id, next.skip.answer) ? questTalk(who) : null;
  return {
    lines: next.ask,
    answers: next.answers.map(({ id, say }) => ({ id, say })),
    onAnswer: (id) => (answered(next.id, id) ? { lines: rules.answerOf(next.id, id)?.reply ?? [] } : null),
  };
}

/** After everything new: a word about what you've taken on, or Tam's idea of help. @param {string} who @returns {Talk | null} */
export function questSmallTalk(who) {
  if (flag('end_finish')) return null;
  if (who === 'tam') {
    const some = rules.open(mine).filter((q) => q.who !== 'tam' && rules.stepOf(mine, q.id) && !declined.has(q.id)).slice(0, 2);
    if (!some.length) return null;
    return {
      lines: ['You’ve got something on. You’ve got the walk.', 'I could have it done for you. It’s no trouble. It’s never any trouble.'],
      answers: [...some.map((q) => ({ id: q.id, say: `Yes. “${q.name}”.` })), { id: '', say: 'No. I’ll do it.' }],
      onAnswer: (id) => {
        if (!id) {
          for (const q of some) declined.add(q.id);
          return { lines: ['Right. Of course.', 'I like that, actually. I don’t know why I like that.'] };
        }
        if (!act('let', { q: id, sample: false }, () => rules.letThem(mine, id, false))) return null;
        for (const f of rules.QUEST[id].sets ?? []) setFlag(f);
        return { lines: ['Done! All done!', 'Sorry. It’s done. It was done before you’d finished saying it.', 'There’s a bit of gray on your street. That’s only where we leaned on it.'] };
      },
    };
  }
  const waiting = rules.open(mine).find((q) => q.who === who && rules.stepOf(mine, q.id));
  const line = waiting && rules.answerOf(waiting.id, mine.log[waiting.id].a)?.wait;
  return line ? { lines: [line] } : null;
}

export function initQuests() {
  const knows = () => new Set(rules.known(mine));
  let now = knows();
  on('quests', () => { now = knows(); });
  alsoTrue((id) => now.has(id));
  onNet('welcome', ({ quests: q }) => {
    if (!q) return;
    mine = rules.tidy(q.mine);
    known = true;
    streets.clear();
    for (const [lot, s] of Object.entries(q.streets ?? {})) streets.set(Number(lot), s);
    emit('quests');
    emit('street', { lot: -1 });
  });
  on('story:ready', () => {
    // The page closed between an answer and what came of it.
    for (const q of rules.QUESTS) if (mine.log[q.id]?.done) for (const id of q.sets ?? []) setFlag(id);
    follow();
  });
  on('story:beat', follow);
  onNet('quests', ({ mine: theirs, k: at }) => {
    if (at !== k) return; // there's newer on the way
    mine = rules.tidy(theirs);
    emit('quests');
    emit('street', { lot: home.lot });
  });
  onNet('street', ({ lot, s }) => {
    if (s) streets.set(lot, s);
    else streets.delete(lot);
    emit('street', { lot });
  });
}
