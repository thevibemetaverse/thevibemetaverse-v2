// @ts-check
import { buffer, finish, hiss, sing, strike } from './audio-synth.js';

/**
 * Recipes for every one-shot sound. All pitched material is D major pentatonic
 * (D E F# A B) so effects land as notes over the score, never against it.
 *
 * @typedef {Object} SfxRecipe
 * @property {number} seconds
 * @property {(out: Float32Array) => void} make
 * @property {number} [gain] - playback level (recipes are loudness-matched first)
 * @property {number} [send] - reverb amount
 * @property {number} [range] - distance at which it has faded to nothing
 * @property {number} [jitter] - random pitch spread, for things that repeat a lot
 */

const KALIMBA = [[1, 1, 1], [2.0, 0.16, 0.6], [5.4, 0.12, 0.12], [8.9, 0.05, 0.06]];
const GLASS = [[1, 1, 1], [2.01, 0.35, 0.7], [3.02, 0.12, 0.45], [5.43, 0.08, 0.2]];
const MARIMBA = [[1, 1, 1], [3.93, 0.22, 0.25], [9.6, 0.05, 0.1]];
const FELT = [[1, 1, 1], [2.002, 0.42, 0.7], [3.006, 0.18, 0.5], [4.012, 0.08, 0.35], [5.02, 0.04, 0.25]];

/** Roll a chord or run: notes spaced evenly in time. */
function run(out, notes, { gap, partials, decay, at = 0, gain = 1 }) {
  notes.forEach((f, i) => strike(out, { f, at: at + i * gap, gain, decay, partials }));
}

/** Rising sine blips: water closing over something. */
function bubbles(out, { at, count, low, high, gain }) {
  for (let i = 0; i < count; i++) {
    const f = low + (high - low) * ((i * 0.618) % 1);
    sing(out, { f, to: f * 1.7, glide: 0.05, at: at + i * 0.043, gain: gain * (1 - i / (count * 1.4)), attack: 0.004, decay: 0.022 });
  }
}

function crackle(out, { at, seconds, count, gain }) {
  for (let i = 0; i < count; i++) {
    const p = (i * 0.754877) % 1;
    hiss(out, { f: 2200 + 2600 * ((i * 0.569) % 1), q: 2.5, at: at + seconds * p * p, gain: gain * (1 - p), attack: 0.001, decay: 0.006 });
  }
}

/** @type {Record<string, SfxRecipe>} */
export const SFX = {
  // -- Movement --
  jump: {
    seconds: 0.4, gain: 0.32, send: 0.08, jitter: 0.02,
    make(o) {
      sing(o, { f: 'A4', to: 'D5', glide: 0.09, attack: 0.008, decay: 0.05, harmonics: [1, 0.12] });
      hiss(o, { f: 500, to: 1100, q: 0.8, gain: 0.12, attack: 0.02, decay: 0.04 });
    },
  },
  doublejump: {
    seconds: 0.7, gain: 0.36, send: 0.25, jitter: 0.02,
    make(o) {
      sing(o, { f: 'D5', to: 'F#5', glide: 0.06, attack: 0.006, decay: 0.045, harmonics: [1, 0.1] });
      sing(o, { f: 'F#5', to: 'A5', glide: 0.06, at: 0.075, attack: 0.006, decay: 0.07, harmonics: [1, 0.1] });
      strike(o, { f: 'A6', at: 0.09, gain: 0.16, decay: 0.12, partials: GLASS });
    },
  },
  land: {
    seconds: 0.4, gain: 0.5, send: 0.04, jitter: 0.06,
    make(o) {
      sing(o, { f: 128, to: 58, glide: 0.09, attack: 0.004, decay: 0.05 });
      hiss(o, { f: 480, to: 200, mode: 'low', gain: 0.35, decay: 0.035 });
    },
  },
  step: {
    seconds: 0.16, gain: 0.09, jitter: 0.16, range: 90,
    make(o) {
      hiss(o, { f: 700, to: 420, q: 0.7, attack: 0.008, decay: 0.022 });
      sing(o, { f: 120, to: 80, glide: 0.05, gain: 0.25, decay: 0.02 });
    },
  },
  glide: {
    seconds: 1.3, gain: 0.3, send: 0.35,
    make(o) {
      hiss(o, { f: 260, to: 1050, q: 0.9, attack: 0.16, decay: 0.16, sweep: 0.5 });
      sing(o, { f: 'D4', gain: 0.18, attack: 0.18, decay: 0.2 });
      sing(o, { f: 'A4', gain: 0.16, attack: 0.24, decay: 0.2 });
      sing(o, { f: 'E5', gain: 0.07, attack: 0.3, decay: 0.18 });
    },
  },
  board: {
    seconds: 1, gain: 0.34, send: 0.2,
    make(o) {
      sing(o, { f: 'D3', to: 'D4', glide: 0.22, attack: 0.02, hold: 0.08, decay: 0.12, harmonics: [1, 0.5, 0.28, 0.16, 0.08], vibrato: 0.18, vibratoHz: 11 });
      strike(o, { f: 'A5', at: 0.16, gain: 0.35, decay: 0.16, partials: GLASS });
    },
  },
  bounce: {
    seconds: 0.8, gain: 0.45, send: 0.12, jitter: 0.03,
    make(o) {
      sing(o, { f: 'D3', to: 'D4', glide: 0.12, attack: 0.004, decay: 0.13, vibrato: 0.9, vibratoHz: 17, harmonics: [1, 0.22, 0.08] });
      strike(o, { f: 'D4', gain: 0.5, decay: 0.1, partials: MARIMBA });
    },
  },
  whale: {
    seconds: 7, gain: 0.44, send: 0.9, range: 420,
    make(o) {
      const throat = [1, 0.55, 0.34, 0.2, 0.12, 0.06];
      sing(o, { f: 'A2', to: 'D3', glide: 1.3, attack: 0.5, hold: 0.9, decay: 0.42, vibrato: 0.12, vibratoHz: 3.1, harmonics: throat });
      sing(o, { f: 'F#3', to: 'B2', glide: 1.8, at: 2.3, gain: 0.8, attack: 0.6, hold: 1, decay: 0.45, vibrato: 0.16, vibratoHz: 2.6, harmonics: throat });
      sing(o, { f: 'A4', to: 'D5', glide: 1.2, at: 2.7, gain: 0.13, attack: 0.5, hold: 0.7, decay: 0.4, vibrato: 0.2, vibratoHz: 4 });
      sing(o, { f: 'D2', at: 0.2, gain: 0.5, attack: 0.9, hold: 2.8, decay: 0.45 });
    },
  },

  // -- Collecting and progress --
  dust: {
    seconds: 0.6, gain: 0.24, send: 0.3, range: 120,
    make(o) {
      strike(o, { f: 'D6', decay: 0.085, partials: GLASS });
      strike(o, { f: 'A6', at: 0.045, gain: 0.45, decay: 0.09, partials: GLASS });
    },
  },
  ring: {
    seconds: 1.1, gain: 0.42, send: 0.4,
    make(o) {
      strike(o, { f: 'A5', decay: 0.16, partials: GLASS });
      strike(o, { f: 'D6', at: 0.07, decay: 0.2, partials: GLASS });
      strike(o, { f: 'D5', gain: 0.4, decay: 0.12, partials: KALIMBA });
      hiss(o, { f: 900, to: 3600, q: 0.8, gain: 0.08, attack: 0.05, decay: 0.07 });
    },
  },
  countdown: {
    seconds: 0.5, gain: 0.45, send: 0.12,
    make(o) {
      strike(o, { f: 'A4', decay: 0.09, partials: MARIMBA });
      strike(o, { f: 'A5', gain: 0.22, decay: 0.05, partials: GLASS });
    },
  },
  reward: {
    seconds: 1.3, gain: 0.36, send: 0.35,
    make(o) {
      run(o, ['D5', 'A5', 'D6'], { gap: 0.075, partials: GLASS, decay: 0.2 });
      strike(o, { f: 'D4', gain: 0.4, decay: 0.2, partials: KALIMBA });
    },
  },
  levelup: {
    seconds: 2.8, gain: 0.46, send: 0.5,
    make(o) {
      run(o, ['D4', 'F#4', 'A4', 'D5', 'F#5', 'A5'], { gap: 0.085, partials: KALIMBA, decay: 0.32 });
      run(o, ['B5', 'D6', 'A6'], { at: 0.52, gap: 0.09, gain: 0.55, partials: GLASS, decay: 0.42 });
      for (const f of ['D3', 'A3', 'F#4']) sing(o, { f, at: 0.4, gain: 0.16, attack: 0.3, hold: 0.3, decay: 0.3, harmonics: [1, 0.4, 0.15] });
    },
  },
  star: {
    seconds: 2.4, gain: 0.26, send: 0.8,
    make(o) {
      run(o, ['A6', 'F#6', 'E6', 'D6', 'B5', 'A5'], { gap: 0.07, partials: GLASS, decay: 0.26 });
    },
  },
  claim: {
    seconds: 2.4, gain: 0.45, send: 0.4,
    make(o) {
      run(o, ['D3', 'A3', 'D4', 'F#4', 'A4'], { gap: 0.055, partials: FELT, decay: 0.55 });
      strike(o, { f: 'D6', at: 0.36, gain: 0.3, decay: 0.4, partials: GLASS });
    },
  },

  // -- Building and tools --
  place: {
    seconds: 0.35, gain: 0.42, send: 0.06, jitter: 0.03,
    make(o) {
      strike(o, { f: 'D4', decay: 0.055, partials: MARIMBA });
      hiss(o, { f: 900, q: 1, gain: 0.25, decay: 0.012 });
    },
  },
  remove: {
    seconds: 0.35, gain: 0.36, send: 0.06, jitter: 0.03,
    make(o) {
      sing(o, { f: 'D4', to: 'A4', glide: 0.07, attack: 0.01, decay: 0.028, harmonics: [1, 0.2] });
      hiss(o, { f: 700, to: 1800, q: 0.8, gain: 0.14, attack: 0.03, decay: 0.025 });
    },
  },
  door: {
    seconds: 0.7, gain: 0.34, send: 0.1, jitter: 0.05,
    make(o) {
      hiss(o, { f: 2400, q: 2, gain: 0.3, decay: 0.01 });
      sing(o, { f: 170, to: 215, glide: 0.24, at: 0.04, attack: 0.09, gain: 0.16, decay: 0.1, harmonics: [1, 0.5, 0.3] });
      sing(o, { f: 96, to: 70, glide: 0.06, at: 0.3, attack: 0.005, gain: 0.7, decay: 0.05 });
    },
  },
  shutter: {
    seconds: 0.32, gain: 0.4, send: 0.03,
    make(o) {
      hiss(o, { f: 2100, q: 1.4, decay: 0.01 });
      strike(o, { f: 620, gain: 0.35, decay: 0.012 });
      hiss(o, { f: 1500, q: 1.4, at: 0.085, gain: 0.8, decay: 0.014 });
      strike(o, { f: 430, at: 0.085, gain: 0.35, decay: 0.014 });
    },
  },

  // -- People --
  chat: {
    seconds: 0.25, gain: 0.26, send: 0.08, range: 140, jitter: 0.03,
    make(o) {
      sing(o, { f: 'F#5', to: 'B5', glide: 0.04, attack: 0.006, decay: 0.028 });
    },
  },
  emote: {
    seconds: 0.6, gain: 0.3, send: 0.15, range: 140,
    make(o) {
      strike(o, { f: 'F#5', decay: 0.06, partials: KALIMBA });
      strike(o, { f: 'A5', at: 0.08, decay: 0.09, partials: KALIMBA });
    },
  },
  highfive: {
    seconds: 0.9, gain: 0.55, send: 0.3, range: 160,
    make(o) {
      for (const [at, gain] of [[0, 0.7], [0.009, 0.6], [0.019, 1]]) hiss(o, { f: 1350, q: 0.9, at, gain, decay: at > 0.01 ? 0.045 : 0.006 });
      strike(o, { f: 'A5', at: 0.03, gain: 0.28, decay: 0.14, partials: GLASS });
      strike(o, { f: 'D6', at: 0.09, gain: 0.24, decay: 0.16, partials: GLASS });
    },
  },
  heart: {
    seconds: 1, gain: 0.4, send: 0.25, range: 140,
    make(o) {
      sing(o, { f: 82, to: 58, glide: 0.08, decay: 0.05, gain: 1.1 });
      sing(o, { f: 74, to: 52, glide: 0.08, at: 0.17, decay: 0.06, gain: 0.9 });
      strike(o, { f: 'F#5', at: 0.17, gain: 0.32, decay: 0.16, partials: KALIMBA });
      strike(o, { f: 'A5', at: 0.25, gain: 0.26, decay: 0.18, partials: KALIMBA });
    },
  },
  join: {
    seconds: 1.4, gain: 0.26, send: 0.45,
    make(o) {
      run(o, ['A4', 'D5', 'F#5'], { gap: 0.11, partials: KALIMBA, decay: 0.22 });
    },
  },
  lantern: {
    seconds: 2.6, gain: 0.34, send: 0.7, range: 160,
    make(o) {
      hiss(o, { f: 240, to: 900, q: 0.7, gain: 0.5, attack: 0.12, decay: 0.12 });
      strike(o, { f: 'A5', at: 0.18, gain: 0.5, attack: 0.02, decay: 0.42, partials: GLASS });
      strike(o, { f: 'E6', at: 0.38, gain: 0.3, attack: 0.02, decay: 0.42, partials: GLASS });
      sing(o, { f: 'D4', at: 0.1, gain: 0.22, attack: 0.3, hold: 0.2, decay: 0.28 });
    },
  },
  echo: {
    seconds: 2.4, gain: 0.3, send: 0.8, range: 160,
    make(o) {
      ['D5', 'B4', 'D5', 'B4', 'D5'].forEach((f, i) => {
        sing(o, { f, at: i * 0.24, gain: 0.62 ** i, attack: 0.03, decay: 0.1, vibrato: 0.15, vibratoHz: 6, harmonics: [1, 0.15] });
      });
    },
  },
  firework: {
    seconds: 2.4, gain: 0.6, send: 0.5, range: 420, jitter: 0.08,
    make(o) {
      sing(o, { f: 96, to: 38, glide: 0.25, attack: 0.004, decay: 0.16, gain: 1.2 });
      hiss(o, { f: 1500, to: 170, mode: 'low', gain: 0.55, decay: 0.2, sweep: 0.5 });
      crackle(o, { at: 0.35, seconds: 1.4, count: 46, gain: 0.42 });
    },
  },

  // -- Fishing --
  cast: {
    seconds: 0.9, gain: 0.34, send: 0.1, range: 120,
    make(o) {
      hiss(o, { f: 420, to: 2300, q: 1.3, attack: 0.09, decay: 0.05, sweep: 0.2 });
      for (let i = 0; i < 9; i++) hiss(o, { f: 1900, q: 3, at: 0.2 + i * (0.034 + i * 0.004), gain: 0.32 * (1 - i / 10), decay: 0.005 });
    },
  },
  splash: {
    seconds: 1, gain: 0.42, send: 0.2, range: 170, jitter: 0.08,
    make(o) {
      hiss(o, { f: 1300, to: 420, q: 0.7, attack: 0.006, decay: 0.1 });
      sing(o, { f: 190, to: 90, glide: 0.09, gain: 0.45, decay: 0.05 });
      bubbles(o, { at: 0.09, count: 8, low: 330, high: 900, gain: 0.32 });
    },
  },
  nibble: {
    seconds: 0.25, gain: 0.3, send: 0.12, jitter: 0.08,
    make(o) {
      bubbles(o, { at: 0, count: 2, low: 420, high: 640, gain: 1 });
    },
  },
  bite: {
    seconds: 0.8, gain: 0.55, send: 0.18,
    make(o) {
      sing(o, { f: 230, to: 105, glide: 0.08, gain: 0.8, decay: 0.06 });
      strike(o, { f: 'D6', at: 0.02, gain: 0.7, decay: 0.08, partials: KALIMBA });
      strike(o, { f: 'D6', at: 0.13, gain: 0.7, decay: 0.12, partials: KALIMBA });
      bubbles(o, { at: 0.05, count: 4, low: 300, high: 700, gain: 0.3 });
    },
  },
  reel: {
    seconds: 0.09, gain: 0.13, jitter: 0.05,
    make(o) {
      hiss(o, { f: 2100, q: 3, decay: 0.006 });
      strike(o, { f: 'D6', gain: 0.12, decay: 0.008 });
    },
  },
  snap: {
    seconds: 0.7, gain: 0.4, send: 0.15,
    make(o) {
      hiss(o, { f: 2600, to: 900, q: 1.2, decay: 0.02 });
      sing(o, { f: 'A4', to: 'D4', glide: 0.2, attack: 0.004, decay: 0.11, vibrato: 0.7, vibratoHz: 21, harmonics: [1, 0.3] });
    },
  },
  catch: {
    seconds: 2.2, gain: 0.48, send: 0.4,
    make(o) {
      run(o, ['D4', 'A4', 'D5', 'F#5', 'A5'], { gap: 0.062, partials: KALIMBA, decay: 0.3 });
      strike(o, { f: 'D6', at: 0.36, gain: 0.75, decay: 0.42, partials: GLASS });
      strike(o, { f: 'A5', at: 0.36, gain: 0.4, decay: 0.42, partials: GLASS });
    },
  },

  // -- Interface --
  click: {
    seconds: 0.09, gain: 0.2,
    make(o) {
      sing(o, { f: 'D6', to: 'B5', glide: 0.03, attack: 0.002, decay: 0.012 });
    },
  },
  error: {
    seconds: 0.5, gain: 0.32, send: 0.05,
    make(o) {
      strike(o, { f: 'F#4', decay: 0.055, partials: MARIMBA });
      strike(o, { f: 'D4', at: 0.11, decay: 0.08, partials: MARIMBA });
    },
  },

  // -- Wildlife (ambience) --
  owl: {
    seconds: 2, gain: 0.16, send: 0.8, range: 300,
    make(o) {
      for (const [at, hold] of [[0, 0.1], [0.42, 0.05], [0.62, 0.32]]) {
        sing(o, { f: 392, to: 370, glide: 0.2, at, attack: 0.06, hold, decay: 0.05, harmonics: [1, 0.08, 0.05] });
      }
    },
  },
  bird1: {
    seconds: 1.1, gain: 0.1, send: 0.5, range: 260, jitter: 0.08,
    make(o) {
      for (let i = 0; i < 4; i++) sing(o, { f: 3100, to: 2350, glide: 0.07, at: i * 0.17, gain: 1 - i * 0.12, attack: 0.012, decay: 0.025 });
    },
  },
  bird2: {
    seconds: 1.4, gain: 0.09, send: 0.5, range: 260, jitter: 0.08,
    make(o) {
      sing(o, { f: 2350, to: 2640, glide: 0.1, attack: 0.03, hold: 0.09, decay: 0.03 });
      sing(o, { f: 1980, to: 1760, glide: 0.2, at: 0.27, attack: 0.03, hold: 0.16, decay: 0.05, vibrato: 0.35, vibratoHz: 24 });
    },
  },
  bird3: {
    seconds: 1.3, gain: 0.075, send: 0.5, range: 260, jitter: 0.08,
    make(o) {
      for (let i = 0; i < 9; i++) sing(o, { f: 3520 - i * 60, to: 2960, glide: 0.035, at: i * 0.075, gain: 0.5 + 0.5 * Math.sin((i / 9) * Math.PI), attack: 0.008, decay: 0.014 });
    },
  },
};

/** @param {string} name @returns {Float32Array} */
export function renderSfx(name) {
  const recipe = SFX[name];
  const out = buffer(recipe.seconds);
  recipe.make(out);
  return finish(out);
}
