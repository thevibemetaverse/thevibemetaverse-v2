// @ts-check
import { getAudio } from '../audio.js';
import { SFX } from '../audio-sfx.js';
import { hiss, sing, strike } from '../audio-synth.js';

/** What the lake sounds like up close, and a line under strain. */

Object.assign(SFX, {
  'rod-swish': { seconds: 0.5, gain: 0.3, send: 0.05, jitter: 0.05, make(o) { hiss(o, { f: 500, to: 2600, q: 1.6, attack: 0.11, decay: 0.05 }); hiss(o, { f: 3200, to: 5200, q: 4, at: 0.12, gain: 0.25, attack: 0.05, decay: 0.09 }); } },
  'line-out': { seconds: 0.9, gain: 0.12, send: 0.05, make(o) { for (let i = 0; i < 22; i++) hiss(o, { f: 2900 - i * 40, q: 5, at: i * i * 0.0016, gain: 0.5, attack: 0.001, decay: 0.006 }); } },
  plop: {
    seconds: 0.7, gain: 0.36, send: 0.2, range: 150, jitter: 0.06,
    make(o) { sing(o, { f: 240, to: 620, glide: 0.07, attack: 0.004, decay: 0.035 }); sing(o, { f: 420, to: 980, glide: 0.06, at: 0.075, gain: 0.4, attack: 0.004, decay: 0.025 }); hiss(o, { f: 1700, q: 0.9, gain: 0.22, decay: 0.035 }); },
  },
  tick: { seconds: 0.35, gain: 0.3, send: 0.15, range: 120, jitter: 0.08, make(o) { sing(o, { f: 520, to: 880, glide: 0.04, attack: 0.003, decay: 0.022 }); } },
  gulp: {
    seconds: 1.1, gain: 0.55, send: 0.25, range: 180,
    make(o) { sing(o, { f: 190, to: 74, glide: 0.16, attack: 0.006, decay: 0.1, harmonics: [1, 0.3] }); sing(o, { f: 130, to: 420, glide: 0.09, at: 0.15, gain: 0.5, attack: 0.01, decay: 0.05 }); hiss(o, { f: 900, to: 380, q: 0.8, gain: 0.35, attack: 0.02, decay: 0.09 }); },
  },
  thrash: {
    seconds: 1.3, gain: 0.42, send: 0.25, range: 200, jitter: 0.08,
    make(o) { for (const [at, g] of [[0, 1], [0.13, 0.7], [0.29, 0.85], [0.5, 0.35]]) { hiss(o, { f: 1300, to: 520, q: 0.7, at, gain: 0.6 * g, attack: 0.012, decay: 0.07 }); sing(o, { f: 150, to: 90, glide: 0.1, at, gain: 0.35 * g, attack: 0.006, decay: 0.05 }); } },
  },
  ratchet: { seconds: 0.08, gain: 0.15, jitter: 0.04, make(o) { strike(o, { f: 1850, decay: 0.004 }); hiss(o, { f: 3600, q: 3, gain: 0.6, attack: 0.0005, decay: 0.003 }); } },
  slipped: { seconds: 0.9, gain: 0.34, send: 0.2, make(o) { strike(o, { f: 196, decay: 0.09, partials: [[1, 1, 1], [2.02, 0.5, 0.5], [3.1, 0.3, 0.3]] }); hiss(o, { f: 2400, to: 700, q: 1.2, gain: 0.3, attack: 0.004, decay: 0.09 }); } },
  /** Something out of the water, dripping. */
  'out-of-water': { seconds: 2, gain: 0.36, send: 0.35, make(o) { hiss(o, { f: 900, to: 2300, q: 0.7, gain: 0.7, attack: 0.03, decay: 0.12 }); for (let i = 0; i < 9; i++) sing(o, { f: 700 + ((i * 331) % 600), to: 1300 + ((i * 217) % 500), glide: 0.03, at: 0.3 + i * i * 0.017 + i * 0.05, gain: 0.3 / (1 + i * 0.3), attack: 0.002, decay: 0.016 }); } },
  /** Four notes nobody has finished singing. */
  'birthday-hum': { seconds: 3.6, gain: 0.16, send: 0.6, make(o) { [['D4', 0], ['D4', 0.42], ['E4', 0.62], ['D4', 1.2]].forEach(([f, at]) => sing(o, { f, at: /** @type {number} */ (at), attack: 0.06, hold: 0.2, decay: 0.2, vibrato: 0.18, harmonics: [1, 0.35, 0.12] })); sing(o, { f: 'G4', at: 1.75, attack: 0.09, hold: 0.45, decay: 0.32, vibrato: 0.25, harmonics: [1, 0.35, 0.12] }); } },
  jingle: { seconds: 0.5, gain: 0.13, send: 0.2, range: 90, jitter: 0.07, make(o) { strike(o, { f: 2350, decay: 0.05, partials: [[1, 1, 1], [1.51, 0.6, 0.7], [2.4, 0.3, 0.5]] }); strike(o, { f: 2790, at: 0.07, gain: 0.6, decay: 0.05 }); } },
  /** It finishes. */
  completed: { seconds: 3, gain: 0.32, send: 0.6, make(o) { ['D4', 'A4', 'D5', 'F#5', 'A5'].forEach((f, i) => strike(o, { f, at: i * 0.16, gain: 0.8, decay: 0.42, partials: [[1, 1, 1], [2.01, 0.3, 0.6], [3.02, 0.1, 0.4]] })); } },
  /** From under everything. */
  elder: { seconds: 7, gain: 0.6, send: 0.8, range: 400, make(o) { sing(o, { f: 'D2', to: 'A1', glide: 3, attack: 1.2, hold: 1.4, decay: 0.8, vibrato: 0.2, vibratoHz: 1.7, harmonics: [1, 0.6, 0.35, 0.2, 0.1] }); sing(o, { f: 'A2', to: 'D3', glide: 2.4, at: 1.8, gain: 0.5, attack: 1, hold: 1, decay: 0.7, vibrato: 0.15, vibratoHz: 2.3, harmonics: [1, 0.4, 0.25] }); hiss(o, { f: 120, to: 420, q: 0.6, gain: 0.8, attack: 1.4, hold: 0.7, decay: 0.6 }); } },
});

/** @type {{ set: (tension: number, speed: number) => void } | null} */
let strain = null;
/** The rod creaking and the line singing, 0..1 each. Silent until sound is allowed. */
export function setStrain(/** @type {number} */ tension, /** @type {number} */ speed) {
  if (!strain) {
    const engine = getAudio();
    if (!engine || engine.ctx.state !== 'running' || tension < 0.05) return;
    strain = build(engine);
  }
  strain.set(tension, speed);
}

function build(/** @type {any} */ { ctx, dry }) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(dry);
  const tone = ctx.createOscillator();
  tone.type = 'triangle';
  const second = ctx.createOscillator();
  second.type = 'sine';
  // The creak: the tone let through a little at a time.
  const gate = ctx.createGain();
  gate.gain.value = 0.35;
  const creak = ctx.createOscillator();
  creak.type = 'sawtooth';
  creak.frequency.value = 17;
  const depth = ctx.createGain();
  depth.gain.value = 0.3;
  creak.connect(depth).connect(gate.gain);
  const body = ctx.createBiquadFilter();
  body.type = 'bandpass';
  body.frequency.value = 520;
  body.Q.value = 1.4;
  tone.connect(gate);
  second.connect(gate);
  gate.connect(body).connect(out);
  for (const o of [tone, second, creak]) o.start();
  return {
    set(/** @type {number} */ tension, /** @type {number} */ speed) {
      const t = ctx.currentTime;
      const v = Math.max(0, tension - 0.18);
      out.gain.setTargetAtTime(v * v * 0.2, t, 0.06);
      tone.frequency.setTargetAtTime(150 + tension * tension * 330, t, 0.08);
      second.frequency.setTargetAtTime(310 + tension * 520 + speed * 90, t, 0.08);
      creak.frequency.setTargetAtTime(9 + tension * 26, t, 0.1);
      body.frequency.setTargetAtTime(380 + tension * 900, t, 0.1);
    },
  };
}
