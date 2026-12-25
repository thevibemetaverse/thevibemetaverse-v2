// @ts-check
import { state } from './state.js';
import { on } from './bus.js';
import { env } from './env.js';
import { addDockButton, onKey, toast } from './ui.js';
import { MOVE_FLAGS, serverNow } from './net.js';
import { coastDistance } from './terrain.js';
import { STEP_MS } from './beat.js';
import { RATE, degreeToMidi, hash, reverbTail } from './audio-synth.js';
import { SFX, renderSfx } from './audio-sfx.js';
import { createMusic } from './audio-music.js';
import {
  AUDIO_FULL_VOLUME_DIST,
  AUDIO_LOOKAHEAD_S,
  AUDIO_MASTER_VOLUME,
  AUDIO_MAX_VOICES,
  PULSE_AUDIBLE_DIST,
  ZONES,
} from './constants.js';

/**
 * Sound: synthesised effects, the generative score and nature ambience.
 * Nothing exists until the first user gesture, then everything is rendered in
 * idle time. `playSfx` is safe to call from anywhere at any time.
 */

const MUTE_KEY = 'vibe:muted';
const MIX_INTERVAL_S = 0.12;
/** The same sound twice within this window is one event reported twice. */
const REPEAT_GUARD_S = 0.045;
const MAX_VOICES_PER_SOUND = 5;

const ICON_ON = '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';

/**
 * @typedef {Object} Engine
 * @property {AudioContext} ctx
 * @property {GainNode} master
 * @property {GainNode} dry - effects bus
 * @property {GainNode} wet - reverb input
 * @property {ReturnType<typeof createMusic>} music
 * @property {Record<'wind' | 'surf' | 'lap' | 'crickets', GainNode>} beds
 * @property {BiquadFilterNode} windTone
 */

/** @type {Engine | null} */
let engine = null;
/** For places that bring their own sound. */
export const getAudio = () => engine;
let muted = false;
/** @type {HTMLButtonElement | null} */
let muteButton = null;

/** @type {Map<string, AudioBuffer>} */
const sfxBuffers = new Map();
/** @type {Map<string, { last: number, playing: number }>} */
const usage = new Map();
let voices = 0;

let clockOffset = NaN; // context time = server seconds − clockOffset
let nextStep = 0;
let mixIn = 0;
let nextWildlife = 0;
let strideLeft = 0;
let glideTime = 0;

// -- Graph --

/** Where other modules plug in sounds that go on and on; null until the first gesture. */
export const audioBus = () => (engine ? { ctx: engine.ctx, out: engine.dry } : null);

/** Shared by the live engine and offline level checks. @param {BaseAudioContext} ctx */
export function buildGraph(ctx) {
  const master = ctx.createGain();
  // Chrome's compressor adds make-up gain; `trim` takes it back out.
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.knee.value = 10;
  glue.ratio.value = 5;
  glue.attack.value = 0.004;
  glue.release.value = 0.18;
  const trim = ctx.createGain();
  trim.gain.value = 0.62;
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = softClip();
  master.connect(glue).connect(trim).connect(ceiling).connect(ctx.destination);

  const wet = ctx.createGain();
  const hall = ctx.createConvolver();
  const tail = ctx.createBuffer(2, Math.floor(3.4 * ctx.sampleRate), ctx.sampleRate);
  tail.copyToChannel(/** @type {any} */ (reverbTail(3.4, ctx.sampleRate, 1)), 0);
  tail.copyToChannel(/** @type {any} */ (reverbTail(3.4, ctx.sampleRate, 2)), 1);
  hall.buffer = tail;
  const wetLevel = ctx.createGain();
  wetLevel.gain.value = 0.9;
  wet.connect(hall).connect(wetLevel).connect(master);

  const dry = ctx.createGain();
  dry.connect(master);
  const score = ctx.createGain();
  score.gain.value = 0.8;
  score.connect(master);
  return { master, dry, wet, music: createMusic(ctx, score, wet) };
}

/** Transparent up to −4 dB, then rounds off instead of clipping. */
function softClip() {
  const curve = new Float32Array(2049);
  const knee = 0.63;
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 1024 - 1) * 1.6;
    const a = Math.abs(x);
    const y = a < knee ? a : knee + (0.97 - knee) * Math.tanh((a - knee) / (0.97 - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

function noiseLoop(/** @type {AudioContext} */ ctx) {
  const seconds = 7;
  const b = ctx.createBuffer(1, seconds * RATE, RATE);
  const d = b.getChannelData(0);
  let pink = 0;
  for (let i = 0; i < d.length; i++) {
    pink += 0.12 * (hash(i, 40) * 2 - 1 - pink);
    d[i] = pink * 2.2;
  }
  // Cross-fade the seam so the loop has no audible join.
  const fade = RATE;
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    d[i] = d[i] * Math.sqrt(k) + d[d.length - fade + i] * Math.sqrt(1 - k);
  }
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.loop = true;
  src.loopEnd = seconds - 1;
  return src;
}

/** Two crickets with their own tempo, a little apart. */
function cricketLoop(/** @type {AudioContext} */ ctx) {
  const seconds = 6;
  const b = ctx.createBuffer(2, seconds * RATE, RATE);
  for (const [channel, hz, chirps, offset] of [[0, 4180, 9, 0.12], [1, 4460, 7, 0.4]]) {
    const d = b.getChannelData(channel);
    const every = seconds / chirps;
    for (let c = 0; c < chirps; c++) {
      for (let p = 0; p < 4; p++) {
        const start = Math.floor((c * every + (offset * every) / 2 + p * 0.034) * RATE);
        const n = Math.floor(0.024 * RATE);
        for (let i = 0; i < n && start + i < d.length; i++) {
          d[start + i] += Math.sin((2 * Math.PI * hz * i) / RATE) * Math.sin((Math.PI * i) / n) ** 2 * 0.5;
        }
      }
    }
  }
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.loop = true;
  return src;
}

/** @param {AudioContext} ctx @param {AudioNode} out */
function buildBeds(ctx, out) {
  const noise = noiseLoop(ctx);
  const bed = (/** @type {AudioNode} */ source, /** @type {BiquadFilterType | null} */ type, hz = 0, q = 0.7) => {
    const g = ctx.createGain();
    g.gain.value = 0;
    if (!type) {
      source.connect(g).connect(out);
      return { gain: g, filter: null };
    }
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    source.connect(f).connect(g).connect(out);
    return { gain: g, filter: f };
  };
  const wind = bed(noise, 'bandpass', 420, 0.6);
  const surf = bed(noise, 'lowpass', 900);
  const lap = bed(noise, 'bandpass', 760, 1.3);
  const night = cricketLoop(ctx);
  const crickets = bed(night, null);
  noise.start();
  night.start();
  return {
    beds: { wind: wind.gain, surf: surf.gain, lap: lap.gain, crickets: crickets.gain },
    windTone: /** @type {BiquadFilterNode} */ (wind.filter),
  };
}

// -- Lifecycle --

const GESTURES = ['pointerup', 'touchend', 'keydown', 'click'];

function start() {
  if (muted) return;
  if (!engine) {
    const Ctx = window.AudioContext ?? /** @type {any} */ (window).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx({ latencyHint: 'interactive' });
    const graph = buildGraph(ctx);
    graph.master.gain.value = 0;
    engine = { ctx, ...graph, ...buildBeds(ctx, graph.dry) };
    renderInIdleTime();
  }
  wake();
}

function wake() {
  if (!engine || muted || document.hidden) return;
  const { ctx, master } = engine;
  ctx.resume().then(() => {
    if (ctx.state !== 'running') return;
    for (const g of GESTURES) window.removeEventListener(g, start);
    clockOffset = NaN;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(AUDIO_MASTER_VOLUME, ctx.currentTime, 0.35);
  }, () => {});
}

function sleep() {
  if (!engine) return;
  const { ctx, master } = engine;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
  setTimeout(() => {
    if (muted || document.hidden) ctx.suspend();
  }, 250);
}

/** Render instruments and effects one at a time so no frame pays for more than one. */
function renderInIdleTime() {
  const idle = window.requestIdleCallback ?? ((/** @type {() => void} */ cb) => setTimeout(cb, 40));
  const pending = Object.keys(SFX);
  const next = () => {
    if (!engine) return;
    if (!engine.music.prepareNext()) {
      const name = pending.shift();
      if (!name) return;
      sfxBuffer(name);
    }
    idle(next, { timeout: 500 });
  };
  idle(next, { timeout: 500 });
}

function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '');
  } catch {
    /* storage blocked */
  }
  if (muted) sleep();
  else start();
  showMuteState();
  toast(muted ? 'Sound off' : 'Sound on', { ms: 1200 });
}

function showMuteState() {
  if (!muteButton) return;
  const icon = muteButton.querySelector('svg');
  if (icon) icon.outerHTML = muted ? ICON_OFF : ICON_ON; // author-supplied SVG
  muteButton.setAttribute('aria-pressed', String(muted));
}

// -- Effects --

/** @param {string} name */
function sfxBuffer(name) {
  let b = sfxBuffers.get(name);
  if (!b && engine) {
    const data = renderSfx(name);
    b = engine.ctx.createBuffer(1, data.length, RATE);
    b.copyToChannel(/** @type {any} */ (data), 0);
    sfxBuffers.set(name, b);
  }
  return b;
}

/** Where a world position sits relative to the camera: 0–1 level and −1–1 pan. */
const placed = { level: 1, pan: 0, far: 0 };
function place(/** @type {{ x: number, y: number, z: number }} */ p, /** @type {number} */ range) {
  const cam = state.camera;
  if (!cam) return placed;
  const e = cam.matrixWorld.elements;
  const dx = p.x - e[12];
  const dy = p.y - e[13];
  const dz = p.z - e[14];
  const d = Math.hypot(dx, dy, dz);
  const beyond = Math.max(0, d - AUDIO_FULL_VOLUME_DIST);
  placed.far = Math.min(1, beyond / range);
  placed.level = (1 - placed.far) ** 2.2;
  const side = d > 1 ? (dx * e[0] + dy * e[1] + dz * e[2]) / d : 0;
  placed.pan = side * 0.8 * Math.min(1, d / AUDIO_FULL_VOLUME_DIST);
  return placed;
}

/**
 * Play a one-shot. Unknown names, a muted game or no user gesture yet: silently nothing.
 * @param {string} name - a key of SFX in audio-sfx.js
 * @param {{ position?: { x: number, y: number, z: number }, volume?: number, pitch?: number }} [opts]
 *   position: world space (omit for interface sounds); pitch: playback-rate multiplier
 */
export function playSfx(name, { position, volume = 1, pitch = 1 } = {}) {
  if (!engine || engine.ctx.state !== 'running' || !Object.hasOwn(SFX, name)) return;
  const { ctx, dry, wet } = engine;
  const recipe = SFX[name];
  const now = ctx.currentTime;

  let used = usage.get(name);
  if (!used) usage.set(name, (used = { last: -1, playing: 0 }));
  if (now - used.last < REPEAT_GUARD_S || used.playing >= MAX_VOICES_PER_SOUND || voices >= AUDIO_MAX_VOICES) return;

  let level = (recipe.gain ?? 0.3) * volume;
  let pan = 0;
  let far = 0;
  if (position) {
    const spot = place(position, recipe.range ?? 200);
    level *= spot.level;
    pan = spot.pan;
    far = spot.far;
  }
  if (!(level > 0.002)) return;
  const b = sfxBuffer(name);
  if (!b) return;
  used.last = now;
  used.playing++;
  voices++;

  const src = ctx.createBufferSource();
  src.buffer = b;
  src.playbackRate.value = pitch * (1 + (Math.random() - 0.5) * 2 * (recipe.jitter ?? 0));
  const gain = ctx.createGain();
  gain.gain.value = level;
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  src.connect(gain).connect(panner).connect(dry);
  // Distance reads as "more room, less source".
  const send = (recipe.send ?? 0) + far * 0.35;
  if (send > 0) {
    const sendGain = ctx.createGain();
    sendGain.gain.value = send;
    panner.connect(sendGain).connect(wet);
  }
  const entry = used;
  src.onended = () => {
    entry.playing--;
    voices--;
    panner.disconnect();
  };
  src.start();
}

/**
 * One soft piano note (used by the walk-on keys at the Pulse).
 * @param {number} degree - pentatonic step, 0 = D4, 5 = D5
 * @param {{ x: number, y: number, z: number }} position
 */
export function playKey(degree, position) {
  if (!engine || engine.ctx.state !== 'running') return;
  const spot = place(position, 170);
  if (spot.level < 0.01) return;
  engine.music.note(degreeToMidi(degree), { gain: 0.8 * spot.level, pan: spot.pan });
}

// -- Per frame --

/** Schedule every sixteenth that falls inside the look-ahead window. */
function runSequencer(/** @type {Engine} */ { ctx, music }) {
  const latency = ctx.outputLatency || ctx.baseLatency || 0;
  const offset = serverNow() / 1000 - ctx.currentTime - latency;
  // currentTime advances in blocks; smooth it, but follow real clock corrections.
  if (!(Math.abs(offset - clockOffset) < 0.06)) {
    clockOffset = offset;
    nextStep = Math.ceil((serverNow() + 60) / STEP_MS);
  } else {
    clockOffset += (offset - clockOffset) * 0.03;
  }
  const horizon = ctx.currentTime + AUDIO_LOOKAHEAD_S;
  for (let guard = 0; guard < 16; guard++) {
    const when = (nextStep * STEP_MS) / 1000 - clockOffset;
    if (when > horizon) break;
    // After a long stall, skip what was missed instead of playing it all at once.
    if (when > ctx.currentTime) music.step(nextStep, when);
    nextStep++;
  }
}

const smooth = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function updateMix(/** @type {Engine} */ { ctx, music, beds, windTone }) {
  const p = /** @type {import('three').Group} */ (state.player).position;
  const { PULSE, LAKE } = ZONES;
  const t = ctx.currentTime;
  const set = (/** @type {AudioParam} */ param, /** @type {number} */ v, glide = 0.35) => param.setTargetAtTime(v, t, glide);

  const toPulse = Math.hypot(p.x - PULSE.x, p.y * 0.8, p.z - PULSE.z);
  const near = 1 - smooth(toPulse, PULSE.r * 0.9, PULSE_AUDIBLE_DIST);
  const height = smooth(p.y, 25, 150);
  music.setMix({ pulse: near, island: (1 - smooth(near, 0.12, 0.75)) * (1 - env.gloom), night: env.night, golden: env.golden, height });

  const outside = 1 - near * 0.85;
  const low = 1 - smooth(p.y, 12, 70);
  const speed = state.playerVel.length() + (state.localPlayerMoving && state.grounded ? 12 : 0);
  const rush = smooth(speed, 25, 110);
  const gust = 0.75 + 0.25 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 1);
  set(beds.wind.gain, (0.022 + 0.11 * height + 0.2 * rush) * gust * outside);
  set(windTone.frequency, 330 + 260 * height + 900 * rush);

  // Swell: a slow, asymmetric breath — quick rush in, long hiss out.
  const swell = 0.35 + 0.65 * Math.max(0, Math.sin(t * 0.62 + Math.sin(t * 0.17) * 1.4)) ** 1.6;
  set(beds.surf.gain, smooth(coastDistance(p.x, p.z), -95, 0) * low * 0.17 * swell, 0.5);
  const toLake = Math.hypot(p.x - LAKE.x, p.z - LAKE.z) - LAKE.r;
  const ripple = 0.5 + 0.5 * Math.sin(t * 2.3 + Math.sin(t * 0.9) * 2);
  set(beds.lap.gain, (1 - smooth(toLake, -10, 36)) * low * 0.05 * ripple, 0.22);
  set(beds.crickets.gain, smooth(env.night, 0.45, 0.95) * low * 0.018 * outside * (1 - env.gloom) * (1 - smooth(coastDistance(p.x, p.z), -20, 10)), 1);
}

const perch = { x: 0, y: 0, z: 0 };
function updateWildlife(/** @type {number} */ now) {
  if (now < nextWildlife) return;
  nextWildlife = now + 2.5 + Math.random() * 6;
  const p = /** @type {import('three').Group} */ (state.player).position;
  if (p.y > 60 || coastDistance(p.x, p.z) > -10) return;
  const a = Math.random() * Math.PI * 2;
  const d = 45 + Math.random() * 90;
  perch.x = p.x + Math.cos(a) * d;
  perch.y = p.y + 18;
  perch.z = p.z + Math.sin(a) * d;
  if (env.night < 0.35) playSfx(`bird${1 + Math.floor(Math.random() * 3)}`, { position: perch });
  else if (env.night > 0.8 && Math.random() < 0.18) playSfx('owl', { position: perch });
}

function updateFootsteps(/** @type {number} */ delta) {
  if (!state.localPlayerMoving || !state.grounded || state.moveFlags & (MOVE_FLAGS.BOARDING | MOVE_FLAGS.SWIMMING)) {
    strideLeft = 0.12;
    return;
  }
  strideLeft -= delta;
  if (strideLeft > 0) return;
  strideLeft = state.moveFlags & MOVE_FLAGS.SPRINTING ? 0.24 : 0.33;
  playSfx('step');
}

/** @param {number} delta */
export function updateAudio(delta) {
  if (!engine || engine.ctx.state !== 'running' || !state.player) return;
  const now = engine.ctx.currentTime;
  mixIn -= delta;
  if (mixIn <= 0) {
    mixIn = MIX_INTERVAL_S;
    updateMix(engine);
  }
  runSequencer(engine);
  updateWildlife(now);
  updateFootsteps(delta);
}

// -- Events --

function wireEvents() {
  on('local:jump', () => playSfx('jump'));
  on('local:doublejump', () => playSfx('doublejump'));
  on('local:glide', (e) => {
    const t = performance.now();
    if (e?.on !== false && t - glideTime > 600) playSfx('glide');
    glideTime = t;
  });
  on('local:board', (e) => playSfx('board', { pitch: e?.on === false ? 0.667 : 1 }));
  on('local:launch', () => playSfx('bounce'));
  on('local:land', (e) => {
    const impact = Math.min(1, Math.abs(e?.impact ?? 20) / 70);
    if (impact > 0.12) playSfx('land', { volume: 0.35 + impact * 0.9, pitch: 1.15 - impact * 0.3 });
  });
  on('reward', (r) => {
    if (r.levelUp) playSfx('levelup');
    // Small change (a mote, a caught star) already made its own sound.
    else if (r.dust >= 10) playSfx('reward');
  });
  on('emote', (e) => {
    const at = e?.target === 'local' ? state.player?.position : e?.target?.group?.position;
    playSfx('emote', { position: at });
  });
  on('remote:add', (r) => {
    // Everyone already here is announced at once on arrival; only greet newcomers.
    if (state.clock.elapsedTime > 12) playSfx('join', { position: r.group?.position, volume: 0.8 });
  });
  on('event:start', (e) => {
    if (e?.id === 'whale') playSfx('whale', { volume: 0.8 });
    else if (e?.id === 'stars') playSfx('star');
  });
  on('panel', () => playSfx('click'));
}

export function initAudio() {
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    /* storage blocked */
  }
  muteButton = addDockButton({ id: 'mute', icon: ICON_ON, label: 'Sound', key: 'M', onClick: toggleMute });
  showMuteState();
  onKey('KeyM', toggleMute);
  wireEvents();
  for (const g of GESTURES) window.addEventListener(g, start, { passive: true });
  document.addEventListener('visibilitychange', () => (document.hidden ? sleep() : wake()));
}
