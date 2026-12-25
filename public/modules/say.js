// @ts-check
import { state } from './state.js';
import { isTyping } from './ui.js';
import { addInteractable } from './interact.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing } from './audio-synth.js';
import { CAST, VOICES } from './npc-cast.js';

/**
 * One line of dialogue at a time, at the bottom of the screen. E, a click or a tap moves it on. It never holds the
 * player: walk away and it fades, the way a conversation does.
 *
 * @typedef {import('./npc-cast.js').Line} Line
 * @typedef {Object} SayOptions
 * @property {() => void} [onDone] - after the last line
 * @property {() => void} [onLeave] - the player walked off, or someone else started talking
 * @property {(who: string, index: number) => void} [onLine]
 * @property {{ x: number, y?: number, z: number }} [at] - who is talking, live; walking away from it ends the conversation
 * @property {number} [reach] - how far away that is
 * @property {() => number} [face] - the way they're facing. With it, the camera frames the two of you (camera.js)
 * @property {boolean} [hush] - nobody says it: a line the world leaves for you, without a voice
 * @property {{ id: string, say: string }[]} [answers] - what you can say to the last line. Picking one ends the
 *   conversation; so does walking away, and then nothing was said
 * @property {(id: string) => void} [onAnswer]
 * @property {boolean} [auto] - lines move on by themselves, for things people say without being asked
 */

const REACH = 42;
/** Seconds between words appearing, before the speaker's own pace. */
const WORD = 0.115;
/** Reading time, for lines that move on by themselves. */
const HOLD = 1.7;
const HOLD_PER_LETTER = 0.047;

/** @type {{ who: string, lines: Line[], i: number, t: number, words: number[], spoken: number, length: number, o: SayOptions } | null} */
let now = null;
/** @type {{ who: string, lines: Line[], o: SayOptions } | null} */
let next = null;
/** @type {HTMLElement} */
let box;
/** @type {HTMLElement} */
let nameEl;
/** @type {HTMLElement} */
let textEl;
/** @type {HTMLElement} */
let answersEl;
/** The answers are up. */
let asking = false;
/** Which one E has moved to, for hands with no number keys; -1: none yet. */
let leaning = -1;

// -- A voice without words --

/** Two resonances per vowel, over a soft reed: a murmur from the next room. */
const VOWELS = [[640, 1150], [420, 1750], [360, 780], [520, 1450], [300, 2050]];
VOWELS.forEach(([low, high], v) => {
  SFX[`murmur${v}`] = {
    seconds: 0.34, gain: 0.085, send: 0.16, range: 70, jitter: 0.03,
    make(o) {
      const base = 147;
      const harmonics = Array.from({ length: 14 }, (_, h) => {
        const f = base * (h + 1);
        return (Math.exp(-(((f - low) / 130) ** 2)) + 0.45 * Math.exp(-(((f - high) / 210) ** 2)) + 0.12 / (h + 1)) / (1 + h * 0.12);
      });
      sing(o, { f: base, to: base * (v % 2 ? 0.94 : 1.05), glide: 0.15, attack: 0.028, hold: 0.035, decay: 0.038, vibrato: 0.12, vibratoHz: 6, harmonics });
      hiss(o, { f: high, q: 2, gain: 0.03, attack: 0.02, hold: 0.02, decay: 0.03 });
    },
  };
});

function murmur(/** @type {string} */ who, /** @type {number} */ word, /** @type {number} */ letters, /** @type {boolean} */ last) {
  const { pitch } = voiceOf(who);
  // People start a sentence up and let it down.
  const fall = 1.06 - 0.14 * (word / Math.max(1, (now?.words.length ?? 1) - 1));
  const at = now?.o.at;
  playSfx(`murmur${(letters * 7 + word * 3) % VOWELS.length}`, {
    position: at ? { x: at.x, y: (at.y ?? 0) + 8, z: at.z } : undefined,
    pitch: pitch * (last ? 0.86 : fall) * (1 + ((letters * 13) % 7 - 3) * 0.012), volume: last ? 0.8 : 1,
  });
}

const voiceOf = (/** @type {string} */ who) => (CAST[who] ?? VOICES[who])?.voice ?? { pitch: 1, pace: 1 };
const nameOf = (/** @type {string} */ who) => (CAST[who] ?? VOICES[who])?.name ?? who;

// -- The line --

export const speaking = () => now?.who ?? '';
/** Nobody is saying anything, and nothing is waiting to be said. */
export const idle = () => now === null && next === null;
/** Whoever the player is face to face with. @returns {SayOptions | null} */
export const partner = () => (now && !now.o.auto && now.o.at && now.o.face ? now.o : null);

/**
 * @param {string} who - an id in npc-cast.js, or any name
 * @param {Line[] | Line} lines
 * @param {SayOptions} [o]
 * @returns {() => void} stop
 */
export function say(who, lines, o = {}) {
  const talk = { who, lines: Array.isArray(lines) ? lines : [lines], o };
  if (now && o.auto) {
    next = talk; // wait for a pause
    return () => { if (next === talk) next = null; };
  }
  end(false);
  begin(talk);
  const mine = now;
  return () => { if (now === mine) end(false); };
}

/** One line nobody says, for things you'd want to know. It waits for a pause. @param {string} text */
export const whisper = (text) => say('', text, { auto: true, hush: true });

function begin(/** @type {{ who: string, lines: Line[], o: SayOptions }} */ talk) {
  now = { ...talk, i: -1, t: 0, words: [], spoken: 0, length: 0 };
  advance();
}

const lineAt = (/** @type {number} */ i) => {
  const line = /** @type {NonNullable<typeof now>} */ (now).lines[i];
  return typeof line === 'string' ? { who: /** @type {any} */ (now).who, text: line } : line;
};

/** Next line, or the end. */
function advance() {
  if (!now) return;
  if (++now.i >= now.lines.length) return end(true);
  const { who, text } = lineAt(now.i);
  const full = text.replaceAll('{name}', state.localPlayerName || 'you');
  now.t = 0;
  now.spoken = 0;
  now.length = full.length;
  now.o.onLine?.(who, now.i);
  const pace = WORD / voiceOf(who).pace;
  let at = 0.05;
  now.words = [];
  nameEl.textContent = nameOf(who);
  textEl.replaceChildren(...full.split(' ').flatMap((word) => {
    const span = document.createElement('span');
    span.textContent = word;
    span.style.animationDelay = `${at.toFixed(2)}s`;
    /** @type {NonNullable<typeof now>} */ (now).words.push(at);
    at += pace * (0.75 + Math.min(word.length, 9) * 0.07) + (/[.,:?!—…]”?$/.test(word) ? pace * 2.6 : 0);
    return [span, ' '];
  }));
  box.classList.toggle('is-asking', !now.o.auto);
  box.classList.add('is-on');
}

/** Everything has been said; now it's your turn. */
function ask() {
  const answers = now?.o.answers;
  if (asking || !answers) return;
  asking = true;
  leaning = -1;
  answersEl.replaceChildren(...answers.map(({ id, say: text }, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'say__answer';
    const key = document.createElement('kbd');
    key.textContent = String(i + 1);
    b.append(key, text);
    b.addEventListener('click', (e) => { e.stopPropagation(); answer(id); });
    return b;
  }));
  box.classList.add('has-answers');
}
function answer(/** @type {string} */ id) {
  const reply = now?.o.onAnswer;
  if (!asking || !now) return;
  // Not left, not finished: answered. Whoever asked carries on from here.
  now.o = { ...now.o, onLeave: undefined, onDone: () => reply?.(id) };
  end(true);
}
const last = () => !!now && now.i === now.lines.length - 1;

function end(/** @type {boolean} */ finished) {
  if (!now) return;
  const { onDone, onLeave } = now.o;
  now = null;
  asking = false;
  box.classList.remove('is-on', 'has-answers');
  (finished ? onDone : onLeave)?.();
  if (now || !next) return;
  const waiting = next;
  next = null;
  begin(waiting);
}

/** Show the rest of the line first; then the next one. */
function press() {
  if (!now) return;
  const done = now.words[now.words.length - 1] ?? 0;
  if (now.t < done) {
    now.t = done;
    now.spoken = now.words.length;
    for (const span of textEl.children) /** @type {HTMLElement} */ (span).style.animationDelay = '0s';
  } else if (asking) { // what you say is yours to pick: E only goes from one to the next
    leaning = (leaning + 1) % answersEl.children.length;
    [...answersEl.children].forEach((b, i) => b.classList.toggle('is-leaning', i === leaning));
  } else if (now.o.answers && last()) ask();
  else advance();
}

export function initSay() {
  box = document.createElement('div');
  box.id = 'say';
  box.setAttribute('role', 'status');
  nameEl = document.createElement('div');
  nameEl.className = 'say__name';
  textEl = document.createElement('p');
  textEl.className = 'say__text';
  const more = document.createElement('i');
  more.className = 'say__more';
  answersEl = document.createElement('div');
  answersEl.className = 'say__answers';
  box.append(nameEl, textEl, more, answersEl);
  box.addEventListener('click', press);
  document.body.appendChild(box);
  // Before anything else that listens for numbers (emotes do).
  window.addEventListener('keydown', (e) => {
    if (!asking || isTyping() || e.metaKey || e.ctrlKey || e.altKey) return;
    const pick = now?.o.answers?.[e.code === 'Enter' ? leaning : Number(/^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1]) - 1];
    if (!pick) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    answer(pick.id);
  }, true);
  // A gamepad's A is "that one" (input.js).
  window.addEventListener('pad:yes', (e) => {
    const pick = asking && now?.o.answers?.[leaning];
    if (!pick) return;
    e.preventDefault();
    answer(pick.id);
  });
  // While someone is talking to you, E means "go on", and no other prompt shows.
  const here = { x: 0, y: 0, z: 0 };
  addInteractable({
    get position() { return state.player?.position ?? here; },
    radius: 1, label: '', enabled: () => now !== null && !now.o.auto, onInteract: press,
  });
}

export function updateSay(/** @type {number} */ delta) {
  if (!now) return;
  now.t += delta;
  while (now && now.spoken < now.words.length && now.t >= now.words[now.spoken]) {
    const word = textEl.children[now.spoken]?.textContent ?? '';
    if (!now.o.hush) murmur(lineAt(now.i).who, now.spoken, word.length, now.spoken === now.words.length - 1);
    now.spoken++;
  }
  if (now.o.answers && last() && now.t > (now.words[now.words.length - 1] ?? 0) + 0.35) ask();
  const { at, reach = REACH, auto } = now.o;
  const p = state.player?.position;
  if (at && p && Math.hypot(at.x - p.x, at.z - p.z) > reach) return end(false);
  if (auto && !isTyping() && now.t > (now.words[now.words.length - 1] ?? 0) + HOLD + now.length * HOLD_PER_LETTER) advance();
}
