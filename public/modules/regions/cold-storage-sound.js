// @ts-check
import { state } from '../state.js';

/**
 * Sound beds for whole regions, shared by Cold Storage and Chip Mesa. Nothing exists until the first key or
 * tap after arriving; it follows the game's own mute, and sleeps with the tab.
 */

const MUTE_KEY = 'vibe:muted';
const LEVEL = 0.5;

/** @type {AudioContext | null} */
let ctx = null;
/** @type {GainNode} */
let master;
/** @type {AudioBuffer} */
let noise;
let muted = false;
let sinceCheck = 1;

function readMute() {
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { muted = false; }
}

function start() {
  readMute();
  if (muted || document.hidden) return;
  if (!ctx) {
    const Ctx = window.AudioContext ?? /** @type {any} */ (window).webkitAudioContext;
    if (!Ctx) return;
    ctx = /** @type {AudioContext} */ (new Ctx());
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    noise = pinkNoise(ctx);
    for (const s of scapes) s.build();
  }
  void ctx.resume().catch(() => {});
}
for (const g of ['pointerup', 'touchend', 'keydown', 'click']) window.addEventListener(g, start, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) void ctx?.suspend(); else if (ctx) start(); });

function pinkNoise(/** @type {AudioContext} */ c) {
  const seconds = 9;
  const n = seconds * c.sampleRate;
  const b = c.createBuffer(1, n, c.sampleRate);
  const d = b.getChannelData(0);
  let low = 0;
  for (let i = 0; i < n; i++) {
    low += 0.13 * (Math.random() * 2 - 1 - low);
    d[i] = low * 2.3;
  }
  // Join the ends.
  const fade = c.sampleRate;
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    d[i] = d[i] * Math.sqrt(k) + d[n - fade + i] * Math.sqrt(1 - k);
  }
  return b;
}

/** @typedef {{ gain: AudioParam, tone: AudioParam | null, pan: AudioParam }} Bed */
/** @type {Set<{ build: () => void }>} */
const scapes = new Set();

/**
 * Describe the beds once; then call `set(name, level, tone?)` as often as you like.
 * @param {Record<string, { hz?: number, q?: number, type?: BiquadFilterType, tones?: [number, number][], wave?: OscillatorType }>} plan
 *   noise through a filter, or a stack of [hz, level] tones
 */
export function soundscape(plan) {
  /** @type {Map<string, Bed>} */
  const beds = new Map();
  const scape = {
    build() {
      if (!ctx || beds.size) return;
      for (const [name, p] of Object.entries(plan)) {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const pan = ctx.createStereoPanner();
        gain.connect(pan).connect(master);
        /** @type {AudioParam | null} */
        let tone = null;
        if (p.tones) {
          const soft = ctx.createBiquadFilter();
          soft.type = 'lowpass';
          soft.frequency.value = p.hz ?? 400;
          soft.connect(gain);
          tone = soft.frequency;
          for (const [hz, level] of p.tones) {
            const o = ctx.createOscillator();
            o.type = p.wave ?? 'sine';
            o.frequency.value = hz;
            const g = ctx.createGain();
            g.gain.value = level;
            o.connect(g).connect(soft);
            o.start();
          }
        } else {
          const src = ctx.createBufferSource();
          src.buffer = noise;
          src.loop = true;
          src.loopEnd = noise.duration - 1;
          const f = ctx.createBiquadFilter();
          f.type = p.type ?? 'bandpass';
          f.frequency.value = p.hz ?? 500;
          f.Q.value = p.q ?? 0.7;
          tone = f.frequency;
          src.connect(f).connect(gain);
          src.start(0, Math.random() * 6);
        }
        beds.set(name, { gain: gain.gain, tone, pan: pan.pan });
      }
    },
    /** @param {string} name @param {number} level @param {number} [tone] @param {number} [glide] @param {number} [pan] */
    set(name, level, tone, glide = 0.3, pan = 0) {
      const b = beds.get(name);
      if (!b || !ctx || ctx.state !== 'running') return;
      b.gain.setTargetAtTime(level, ctx.currentTime, glide);
      b.pan.setTargetAtTime(pan, ctx.currentTime, 0.2);
      if (tone && b.tone) b.tone.setTargetAtTime(tone, ctx.currentTime, glide);
    },
    /** A soft low knock, for hearts and heavy doors. */
    thump(level = 0.4, hz = 52) {
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(hz * 1.7, t);
      o.frequency.exponentialRampToValueAtTime(hz, t + 0.09);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + 0.55);
    },
    /** One plucked, glassy or brassy note. @param {number} hz @param {{ level?: number, length?: number, wave?: OscillatorType, delay?: number, pan?: number }} [o] */
    note(hz, { level = 0.12, length = 0.8, wave = 'triangle', delay = 0, pan = 0 } = {}) {
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const p = ctx.createStereoPanner();
      o.type = wave;
      o.frequency.value = hz;
      p.pan.value = pan;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0006, t + length);
      o.connect(g).connect(p).connect(master);
      o.start(t);
      o.stop(t + length + 0.05);
    },
    hush() { for (const name of beds.keys()) scape.set(name, 0); },
  };
  scapes.add(scape);
  scape.build();
  return scape;
}

export function updateSound(/** @type {number} */ delta) {
  if (!ctx) return;
  sinceCheck += delta;
  if (sinceCheck < 0.4) return;
  sinceCheck = 0;
  readMute();
  master.gain.setTargetAtTime(muted ? 0 : LEVEL, ctx.currentTime, 0.2);
  if (!muted && ctx.state === 'suspended' && !document.hidden && state.gameState) void ctx.resume().catch(() => {});
}
