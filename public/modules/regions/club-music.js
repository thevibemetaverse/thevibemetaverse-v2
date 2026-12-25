// @ts-check
/**
 * What plays in the club: written as sixteenths on the world's clock, so everyone hears the same bar.
 * Layers come in as the room warms up. Nothing here is a recording.
 */
import { RATE, buffer, finish, hiss, sing, strike } from '../audio-synth.js';

const m2hz = (/** @type {number} */ m) => 440 * 2 ** ((m - 69) / 12);

/** One saw-ish note through a closing low-pass, the way a small synth does it. */
function pluck(/** @type {number} */ note, seconds, { open = 1800, close = 160, q = 0.8, decay = 0.16, detune = 0.004, sub = 0 } = {}) {
  const out = buffer(seconds);
  const f = m2hz(note);
  let a = 0, b = 0, low = 0, band = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    a = (a + f / RATE) % 1;
    b = (b + (f * (1 + detune)) / RATE) % 1;
    const saw = a + b - 1 + Math.sin(t * f * Math.PI) * sub;
    const cut = close + (open - close) * Math.exp(-t / decay);
    const k = Math.min(0.9, 2 * Math.sin((Math.PI * cut) / RATE));
    low += k * band;
    const high = saw - low - (1.42 - q) * band;
    band += k * high;
    out[i] = low * Math.min(1, t / 0.003) * Math.min(1, (seconds - t) / 0.02);
  }
  return out;
}

const mix = (/** @type {Float32Array[]} */ ...parts) => {
  const out = new Float32Array(Math.max(...parts.map((p) => p.length)));
  for (const p of parts) for (let i = 0; i < p.length; i++) out[i] += p[i];
  return out;
};

// D minor, never in a hurry.
const ROOTS = [38, 38, 34, 36]; // D, D, B flat, C
const CHORDS = [[62, 65, 69, 76], [62, 65, 69, 72], [58, 65, 69, 74], [60, 64, 67, 74]];
const BASS = [0, -1, 0, 1, -1, 0, 12, -1, 0, -1, 0, 0, -1, 7, -1, 10]; // −1 rests; sidechain does the rest
const LEAD = [12, -1, -1, 15, -1, -1, 10, -1, 12, -1, 7, -1, 3, -1, 5, -1, 12, -1, -1, 15, -1, 17, -1, -1, 19, -1, 15, -1, 12, -1, 10, -1];

/** @type {[string, () => Float32Array][]} */
const VOICES = [
  ['kick', () => {
    const o = buffer(0.42);
    sing(o, { f: 185, to: 47, glide: 0.055, hold: 0.09, decay: 0.09, attack: 0.001, harmonics: [1, 0.12] });
    hiss(o, { f: 3000, to: 500, sweep: 0.012, gain: 0.35, decay: 0.006, attack: 0.0005 });
    for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * 1.9);
    return finish(o, 0.42, 0.95);
  }],
  ['hat', () => { const o = buffer(0.09); hiss(o, { f: 9200, mode: 'high', gain: 0.8, decay: 0.018, attack: 0.0005 }); return finish(o, 0.12, 0.6); }],
  ['open', () => { const o = buffer(0.3); hiss(o, { f: 7800, mode: 'high', gain: 0.8, decay: 0.075, attack: 0.001 }); return finish(o, 0.13, 0.6); }],
  ['clap', () => {
    const o = buffer(0.36);
    for (const at of [0, 0.011, 0.023]) hiss(o, { f: 1500, q: 1.4, at, gain: 0.8, decay: 0.007, attack: 0.0005 });
    hiss(o, { f: 1350, q: 1.1, at: 0.03, gain: 0.9, decay: 0.07, attack: 0.001 });
    return finish(o, 0.2, 0.8);
  }],
  ['rim', () => { const o = buffer(0.12); strike(o, { f: 820, decay: 0.012, partials: [[1, 1, 1], [1.7, 0.6, 0.7], [2.9, 0.3, 0.5]] }); return finish(o, 0.14, 0.7); }],
  ['shaker', () => { const o = buffer(0.12); hiss(o, { f: 5600, q: 0.9, gain: 0.7, decay: 0.022, attack: 0.016 }); return finish(o, 0.07, 0.4); }],
  ['bass', () => finish(pluck(38, 0.26, { open: 620, close: 90, q: 0.9, decay: 0.07, sub: 1.1 }), 0.3, 0.9)],
  ['bassOpen', () => finish(pluck(38, 0.26, { open: 2600, close: 120, q: 1.15, decay: 0.09, sub: 0.9 }), 0.3, 0.9)],
  ['lead', () => finish(pluck(62, 0.36, { open: 5200, close: 420, q: 1.12, decay: 0.1, detune: 0.007 }), 0.2, 0.8)],
  ['riser', () => {
    const o = buffer(16);
    hiss(o, { f: 300, to: 7000, sweep: 16, q: 1.2, gain: 0.5, attack: 15.2, hold: 0.7, decay: 0.03 });
    return finish(o, 0.12, 0.6);
  }],
  ['boom', () => {
    const o = buffer(5);
    sing(o, { f: 82, to: 29, glide: 1.4, hold: 0.5, decay: 1.1, attack: 0.002, harmonics: [1, 0.2] });
    hiss(o, { f: 2600, to: 300, sweep: 2, gain: 0.5, decay: 0.7, attack: 0.002 });
    return finish(o, 0.34, 0.95);
  }],
  ...CHORDS.map((c, i) => /** @type {[string, () => Float32Array]} */ ([`stab${i}`, () => finish(mix(...c.map((n) => pluck(n, 0.5, { open: 2600, close: 260, decay: 0.12, detune: 0.009, q: 0.5 }))), 0.18, 0.8)])),
  ...CHORDS.map((c, i) => /** @type {[string, () => Float32Array]} */ ([`pad${i}`, () => {
    const o = buffer(9);
    c.forEach((n, k) => { for (const d of [0.997, 1.003]) sing(o, { f: m2hz(n) * d, attack: 1.6, hold: 5, decay: 0.45, gain: 0.3, vibrato: 0.06, vibratoHz: 0.21 + k * 0.07, harmonics: [1, 0.45, 0.3, 0.12, 0.08] }); });
    return finish(o, 0.14, 0.6);
  }])),
];

/**
 * @typedef {{ e: number, buildAt: number }} Room
 * @param {BaseAudioContext} ctx @param {AudioNode} out @param {AudioNode} wet
 */
export function createClubMusic(ctx, out, wet) {
  /** @type {Map<string, AudioBuffer>} */
  const sounds = new Map();
  const pending = [...VOICES];

  // Out of the speakers, then through whatever stands between you and them.
  const wall = ctx.createBiquadFilter();
  wall.type = 'lowpass';
  wall.frequency.value = 120;
  wall.Q.value = 0.4;
  const level = ctx.createGain();
  level.gain.value = 0;
  wall.connect(level).connect(out);
  const room = ctx.createGain();
  room.gain.value = 0;
  level.connect(room).connect(wet);

  const drums = ctx.createGain();
  drums.connect(wall);
  // The build thins everything from below; the drop gives it back.
  const thin = ctx.createBiquadFilter();
  thin.type = 'highpass';
  thin.frequency.value = 20;
  thin.connect(wall);
  const duck = ctx.createGain();
  duck.connect(thin);
  const echo = ctx.createDelay(1);
  echo.delayTime.value = 0.375;
  const again = ctx.createGain();
  again.gain.value = 0.42;
  const dull = ctx.createBiquadFilter();
  dull.type = 'bandpass';
  dull.frequency.value = 1400;
  dull.Q.value = 0.5;
  echo.connect(dull).connect(again).connect(echo);
  again.connect(duck);

  function hit(/** @type {string} */ name, /** @type {number} */ when, gain = 1, { rate = 1, send = 0, to = /** @type {AudioNode} */ (duck) } = {}) {
    const b = sounds.get(name);
    if (!b || gain <= 0.005) return;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(to);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s).connect(echo);
    }
    src.onended = () => g.disconnect();
    src.start(when);
  }

  return {
    level: level.gain, wall: wall.frequency, room: room.gain,
    /** Render one instrument. @returns {boolean} whether there was one left */
    prepareNext() {
      const next = pending.shift();
      if (!next) return false;
      const data = next[1]();
      const b = ctx.createBuffer(1, data.length, RATE);
      b.copyToChannel(/** @type {any} */ (data), 0);
      sounds.set(next[0], b);
      return true;
    },
    /**
     * Play sixteenth number `step` (counted from the epoch) at context time `when`.
     * @param {number} step @param {number} when @param {{ e: number, build: number, drop: number }} room
     *   build: bars into the build or −1 · drop: bars into the drop or −1
     */
    step(step, when, { e, build, drop }) {
      const s = ((step % 16) + 16) % 16;
      const bar = Math.floor(step / 16);
      const chord = Math.floor(bar / 2) % 4;
      const lift = drop >= 0 ? 1 : e;
      const phrase = bar % 8;
      const building = build >= 0;
      const hush = building && build >= 7 && s >= 8; // half a bar of nothing

      if (building && s === 0) {
        if (build === 0) hit('riser', when, 0.8, { to: drums });
        thin.frequency.cancelScheduledValues(when);
        thin.frequency.setTargetAtTime(20 + 60 * 1.45 ** build * 1.6, when, 0.8);
      }
      if (drop === 0 && s === 0) {
        thin.frequency.cancelScheduledValues(when);
        thin.frequency.setValueAtTime(20, when);
        hit('boom', when, 1, { to: drums });
      }
      if (!building && s === 0 && drop !== 0) thin.frequency.setTargetAtTime(20, when, 0.1);

      // Kick. The bar before the drop has none; every eighth bar loses its last one.
      const kick = !hush && (building ? build < 6 && s % 4 === 0 : s % 4 === 0 && !(phrase === 7 && s === 12 && drop < 0));
      if (kick) {
        hit('kick', when, building ? 0.8 - build * 0.08 : 0.95, { to: drums });
        duck.gain.cancelScheduledValues(when);
        duck.gain.setValueAtTime(0.22, when);
        duck.gain.linearRampToValueAtTime(1, when + 0.19);
      }
      if (hush) return;
      if (s % 4 === 2) hit('open', when, 0.34 + 0.26 * lift, { to: drums });
      if (lift > 0.12) hit('shaker', when, (s % 2 ? 0.5 : 0.28) * lift, { to: drums });
      if (lift > 0.35 && s % 2 === 1) hit('hat', when, 0.22 * lift, { to: drums });
      if (s === 4 || s === 12) hit('clap', when, drop >= 0 ? 0.62 : 0.2 + 0.4 * e, { to: drums });
      if ([3, 6, 11, 14].includes(s) && (bar % 2 || lift > 0.5)) hit('rim', when, 0.3, { send: 0.3 });
      if (building) {
        // Roll, doubling as it goes.
        const every = build < 3 ? 4 : build < 5 ? 2 : 1;
        if (s % every === 0) hit('clap', when, 0.16 + build * 0.05, { rate: 1 + build * 0.05, to: drums });
      }

      const n = BASS[s];
      if (n >= 0 && !(building && build > 3)) {
        const rate = 2 ** ((ROOTS[chord] + n - 38) / 12);
        hit(drop >= 0 ? 'bassOpen' : 'bass', when, drop >= 0 ? 0.9 : 0.72, { rate });
      }
      if (step % 32 === 0) hit(`pad${chord}`, when, 0.32 + 0.3 * lift, { send: 0.1, rate: 1 });
      const stabs = drop >= 0 ? [0, 3, 6, 10, 13] : e > 0.55 ? [3, 6, 11] : e > 0.22 ? [6] : phrase > 3 ? [11] : [];
      if (stabs.includes(s)) hit(`stab${chord}`, when, 0.26 + 0.3 * lift, { send: 0.45 });
      const l = LEAD[step % 32 < 0 ? (step % 32) + 32 : step % 32];
      if (l >= 0 && (drop >= 4 || (building && build > 1) || (e > 0.75 && phrase > 3))) {
        hit('lead', when, building ? 0.1 + build * 0.035 : 0.3, { rate: 2 ** (l / 12), send: 0.4 });
      }
    },
  };
}
