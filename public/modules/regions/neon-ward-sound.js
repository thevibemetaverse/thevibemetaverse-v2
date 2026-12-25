// @ts-check
/** What the Ward sounds like: rain close and far, transformers, a train overhead, and a bass line you could follow. */
import { state } from '../state.js';
import { serverNow } from '../net.js';
import { getAudio } from '../audio.js';
import { STEP_MS } from '../beat.js';
import { RATE, hash } from '../audio-synth.js';
import { CLUB } from '../../shared/ward.js';
import { UPPER, WARD } from './neon-ward-plan.js';
import { uniforms } from './neon-ward-glsl.js';
import { createClubMusic } from './club-music.js';
import { clubPhase } from './club.js';
import { radioAt } from './neon-ward-finds.js';
import { trainZ } from './neon-ward-train.js';

const LOOKAHEAD_S = 0.3;
/** @type {{ ctx: AudioContext, bus: GainNode, music: ReturnType<typeof createClubMusic>, rain: GainNode, drip: BiquadFilterNode, hum: GainNode, train: GainNode, trainTone: BiquadFilterNode } | null} */
let rig = null;
let offset = NaN;
let nextStep = 0;
let mixIn = 0;
let making = false;

function build() {
  const a = getAudio();
  if (!a || a.ctx.state !== 'running') return;
  const { ctx } = a;
  const bus = ctx.createGain();
  bus.connect(a.master);
  const len = 5 * RATE;
  const b = ctx.createBuffer(2, len, RATE);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let low = 0;
    for (let i = 0; i < len; i++) {
      low += 0.35 * (hash(i, 60 + c) * 2 - 1 - low);
      d[i] = low;
    }
    // Single drops, near enough to hear.
    for (let k = 0; k < 420; k++) {
      const at = Math.floor(hash(k, 70 + c) * (len - 900));
      const hz = 1600 + hash(k, 72) * 3600;
      const g = 0.1 + hash(k, 73) ** 3 * 0.7;
      for (let i = 0; i < 700; i++) d[at + i] += Math.sin((i * hz * 6.283) / RATE) * Math.exp(-i / 90) * g;
    }
    for (let i = 0; i < 4000; i++) d[i] = d[i] * (i / 4000) + d[len - 4000 + i] * (1 - i / 4000);
  }
  const loop = (/** @type {BiquadFilterType} */ type, hz = 0, q = 0.5) => {
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    src.loopEnd = 5 - 4000 / RATE;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(bus);
    src.start(0, hash(hz, 1) * 4);
    return { g, f };
  };
  const rain = loop('lowpass', 7000);
  const train = loop('lowpass', 180, 0.9);
  const hum = ctx.createGain();
  hum.gain.value = 0;
  for (const [hz, g] of [[100, 0.5], [200.4, 0.2], [300.2, 0.12]]) {
    const o = ctx.createOscillator();
    o.frequency.value = hz;
    const v = ctx.createGain();
    v.gain.value = g;
    o.connect(v).connect(hum);
    o.start();
  }
  hum.connect(bus);
  rig = { ctx, bus, music: createClubMusic(ctx, bus, a.wet), rain: rain.g, drip: rain.f, hum, train: train.g, trainTone: train.f };
  const next = () => { if (rig?.music.prepareNext()) setTimeout(next, 60); };
  setTimeout(next, 100);
}

const ease = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How the music reaches you: around corners, up a stairwell, through a floor. @returns {{ gain: number, hz: number, room: number }} */
export function heard(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  const lx = x - WARD.x;
  const lz = z - WARD.z;
  if (x > CLUB.minX && x < CLUB.maxX && z > CLUB.minZ && z < CLUB.maxZ && y < CLUB.maxY) return { gain: 0.62, hz: 17_000, room: 0.07 };
  // On the stair: from the hall's doorway up to the street.
  if (lx > -90 && lx < -10 && lz > -172 && lz < -156 && y < 40) {
    const up = Math.min(1, Math.max(0, y) / UPPER) * 0.75 + ease(lx, -72, -14) * 0.25;
    return { gain: 0.56 - 0.22 * up, hz: 9000 * 0.055 ** up, room: 0.16 };
  }
  // Out on Upper Row, the door is the loudest thing. Everywhere else it is a pulse in the pavement.
  const door = Math.hypot(lx + 20, (y - UPPER) * 1.2, lz + 154);
  const above = Math.hypot(lx + 100, Math.max(0, y) * 0.8, lz + 221);
  const near = 1 - ease(door, 6, 190);
  const under = 1 - ease(above, 30, 330);
  return { gain: 0.3 * near ** 1.6 + 0.2 * under ** 1.5, hz: 95 + 420 * near ** 3, room: 0.02 };
}

export function updateSound(/** @type {number} */ delta) {
  if (!rig) {
    if (!making && getAudio()?.ctx.state === 'running') {
      making = true;
      build();
    }
    return;
  }
  const { ctx, music } = rig;
  const p = state.player?.position;
  if (ctx.state !== 'running' || !p) return;
  const t = ctx.currentTime;
  mixIn -= delta;
  const h = heard(p.x, p.y, p.z);
  // A small radio, tuned to the only thing on.
  const r = radioAt();
  const close = r ? 0.34 * (1 - ease(Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z), 5, 46)) : 0;
  if (close > h.gain) Object.assign(h, { gain: close, hz: Math.max(h.hz, 2300), room: 0.03 });
  if (mixIn <= 0) {
    mixIn = 0.1;
    const set = (/** @type {AudioParam} */ a, /** @type {number} */ v, glide = 0.18) => a.setTargetAtTime(v, t, glide);
    const inside = (h.hz > 2400 && close < h.gain) || (p.y < 40 && h.room > 0.1);
    const near = 1 - ease(Math.hypot(p.x - WARD.x, p.z - WARD.z), 420, 620);
    set(rig.bus.gain, near);
    set(music.level, h.gain);
    set(music.wall, h.hz);
    set(music.room, h.room);
    set(rig.rain.gain, uniforms.uRain.value * (inside ? 0.012 : 0.13), 0.5);
    set(rig.drip.frequency, inside ? 420 : 7000, 0.3);
    set(rig.hum.gain, inside ? 0.002 : 0.007);
    const z = trainZ();
    const d = z === null ? 1e4 : Math.hypot(p.x - WARD.x - 33, (p.y - 66) * 0.7, Math.max(0, Math.abs(p.z - WARD.z - z) - 60));
    const roar = 1 - ease(d, 20, 420);
    set(rig.train.gain, roar ** 2 * (inside ? 0.25 : 1.1), 0.15);
    set(rig.trainTone.frequency, 120 + 900 * roar ** 3 * (inside ? 0.1 : 1), 0.15);
  }
  // Same clock as everyone else's speakers.
  const lag = ctx.outputLatency || ctx.baseLatency || 0;
  const o = serverNow() / 1000 - t - lag;
  if (!(Math.abs(o - offset) < 0.06)) {
    offset = o;
    nextStep = Math.ceil((serverNow() + 60) / STEP_MS);
  } else offset += (o - offset) * 0.03;
  if (h.gain < 0.004) {
    nextStep = Math.ceil((serverNow() + 60) / STEP_MS);
    return;
  }
  for (let guard = 0; guard < 16; guard++) {
    const when = (nextStep * STEP_MS) / 1000 - offset;
    if (when > t + LOOKAHEAD_S) break;
    if (when > t) music.step(nextStep, when, clubPhase((nextStep * STEP_MS) + 1));
    nextStep++;
  }
}

export function sleepSound(/** @type {boolean} */ asleep) {
  if (rig) rig.bus.gain.setTargetAtTime(asleep ? 0 : 1, rig.ctx.currentTime, 0.3);
}
