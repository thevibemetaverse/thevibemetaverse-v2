// @ts-check
/** A house with power in it is never quite silent: the nearest engine turns over, fans move air, racks whisper. */
import * as THREE from 'three';
import { state } from './state.js';
import { audioBus } from './audio.js';
import { houses } from './build-house.js';

const RANGE = 70;
const EVERY = 0.15;

/** What each kind of machine sounds like. */
const VOICES = /** @type {Record<string, { keys: string[], gain: number }>} */ ({
  engine: { keys: ['generator', 'heat-engine'], gain: 0.075 },
  air: { keys: ['fan', 'turbine', 'server'], gain: 0.05 },
  mains: { keys: ['core', 'battery', 'neon', 'fridge'], gain: 0.03 },
});

/** @type {Record<string, { gain: GainNode, pan: StereoPannerNode, tune: AudioParam | null }> | null} */
let voices = null;
let since = 0;
const at = new THREE.Vector3();
const side = new THREE.Vector3();

/** @param {AudioContext} ctx @param {AudioNode} out */
function create(ctx, out) {
  const make = (/** @type {AudioNode} */ source, /** @type {AudioParam | null} */ tune) => {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    source.connect(gain).connect(pan).connect(out);
    return { gain, pan, tune };
  };
  const low = (/** @type {number} */ f, /** @type {number} */ q = 0.7) => {
    const b = ctx.createBiquadFilter();
    b.type = 'lowpass';
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };
  const tone = (/** @type {OscillatorType} */ type, /** @type {number} */ f, /** @type {number} */ level, /** @type {AudioNode} */ into) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g).connect(into);
    o.start();
    return o;
  };
  // Two cylinders that never quite agree.
  const engine = low(240);
  tone('sawtooth', 41, 0.6, engine);
  tone('square', 41.6, 0.25, engine);
  tone('sine', 82.4, 0.5, engine);
  const beat = ctx.createGain();
  beat.gain.value = 0.7;
  const swing = ctx.createGain();
  tone('sine', 10.3, 0.28, swing);
  swing.connect(beat.gain);
  engine.connect(beat);

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const n = noise.getChannelData(0);
  for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  const hiss = ctx.createBufferSource();
  hiss.buffer = noise;
  hiss.loop = true;
  const air = low(520, 1.2);
  hiss.connect(air);
  hiss.start();

  const mains = low(420);
  tone('triangle', 110, 0.6, mains);
  tone('sine', 220.7, 0.22, mains);
  return { engine: make(beat, null), air: make(air, air.frequency), mains: make(mains, null) };
}

/** @param {number} delta */
export function updateHum(delta) {
  since += delta;
  if (since < EVERY || !state.player || !state.camera) return;
  since = 0;
  const bus = audioBus();
  if (!bus || bus.ctx.state !== 'running') return;
  const p = state.player.position;
  /** @type {Record<string, { level: number, pan: number }>} */
  const want = {};
  side.set(1, 0, 0).applyQuaternion(state.camera.quaternion);
  for (const h of houses) {
    if (!h.power || !h.view.isNear) continue;
    for (const [slot, part] of h.power.parts) {
      const voice = Object.entries(VOICES).find(([, v]) => v.keys.includes(part.key));
      const level = part.key === 'generator' || part.key === 'heat-engine' || part.key === 'turbine' ? Math.min(1, part.make / 3) : h.levels.get(slot) ?? 0;
      if (!voice || level < 0.05) continue;
      h.toWorld(part.x, part.y, part.z, at);
      const d = at.distanceTo(p);
      if (d > RANGE) continue;
      const near = (1 - d / RANGE) ** 2 * level;
      const w = (want[voice[0]] ??= { level: 0, pan: 0 });
      if (near > w.level) {
        w.level = near;
        w.pan = Math.max(-0.7, Math.min(0.7, at.sub(p).dot(side) / 24));
      }
    }
  }
  if (!voices) {
    if (!Object.keys(want).length) return;
    voices = create(bus.ctx, bus.out);
  }
  const now = bus.ctx.currentTime;
  for (const [name, v] of Object.entries(voices)) {
    const w = want[name];
    v.gain.gain.setTargetAtTime((w?.level ?? 0) * VOICES[name].gain, now, 0.25);
    if (w) v.pan.pan.setTargetAtTime(w.pan, now, 0.2);
    if (w && v.tune) v.tune.setTargetAtTime(320 + w.level * 500, now, 0.4);
  }
}
