// @ts-check
import { RATE, buffer, degreeToMidi, finish, hash, hiss, midi, padLoop, sing, strike } from './audio-synth.js';

/**
 * The score: pads, bass and a sparse melody at 60 bpm in D major, whose harmony and density follow the time of day.
 *
 * Everything is decided from the step index alone (hashes, not Math.random), so
 * two people standing together hear the same bar. Notes are pre-rendered
 * samples: one source + one gain each.
 */

/** Island chords last 8 s; a phrase is two chords, a section is four phrases. */
const STEPS_PER_CHORD = 64;
const CHORDS_PER_PHRASE = 2;
const PHRASES_PER_SECTION = 4;
const PAD_RATE = 22050;
const PAD_SIZE = 2 ** 17;

// -- Instruments --

/** @typedef {{ root: number, make: () => Float32Array, rate?: number, loop?: boolean }} Sample */

const FELT = [[1, 1, 1], [2.003, 0.4, 0.72], [3.008, 0.2, 0.5], [4.02, 0.09, 0.36], [5.03, 0.05, 0.25], [6.05, 0.02, 0.2]];
const TINE = [[1, 1, 1], [2.0, 0.16, 0.6], [5.4, 0.1, 0.12], [8.9, 0.04, 0.06]];
const GLASS = [[1, 1, 1], [2.01, 0.3, 0.7], [3.02, 0.1, 0.45], [5.43, 0.05, 0.2]];

function struck(note, seconds, decay, partials, thump = 0) {
  const out = buffer(seconds);
  strike(out, { f: note, decay, partials, attack: 0.004 });
  if (thump) hiss(out, { f: 320, mode: 'low', gain: thump, decay: 0.02 });
  return finish(out);
}

function subNote() {
  const out = buffer(6);
  sing(out, { f: 'D2', attack: 0.35, hold: 2.4, decay: 0.45, harmonics: [1, 0.42, 0.16, 0.05] });
  return finish(out, 0.25);
}

const pad = (note, seed) => () => padLoop({ f: note, rate: PAD_RATE, size: PAD_SIZE, seed });

/** @type {Record<string, Sample>} */
const SAMPLES = {
  padL: { root: midi('D3'), make: pad('D3', 3), rate: PAD_RATE, loop: true },
  padR: { root: midi('D3'), make: pad('D3', 11), rate: PAD_RATE, loop: true },
  piano3: { root: midi('D3'), make: () => struck('D3', 5, 1.15, FELT, 0.07) },
  piano4: { root: midi('D4'), make: () => struck('D4', 4, 0.9, FELT, 0.07) },
  piano5: { root: midi('D5'), make: () => struck('D5', 3, 0.62, FELT, 0.06) },
  tine4: { root: midi('D4'), make: () => struck('D4', 2.4, 0.42, TINE, 0.04) },
  tine5: { root: midi('D5'), make: () => struck('D5', 1.8, 0.3, TINE, 0.04) },
  glass5: { root: midi('D5'), make: () => struck('D5', 4, 0.8, GLASS) },
  sub: { root: midi('D2'), make: subNote },
};

/** Playable instruments: pick the sample whose root is nearest the note. */
const INSTRUMENTS = {
  piano: ['piano3', 'piano4', 'piano5'],
  tine: ['tine4', 'tine5'],
  glass: ['glass5'],
};

// -- Island theme --

const chord = (/** @type {string} */ bass, /** @type {string} */ notes) => ({ bass: midi(bass), notes: notes.split(' ').map(midi) });

/** Four chords per progression, voiced by hand so inner voices move by step. */
const HARMONY = {
  day: [
    [chord('D2', 'A3 D4 E4 F#4'), chord('G2', 'A3 B3 D4 F#4'), chord('B1', 'A3 B3 D4 F#4'), chord('A1', 'A3 B3 D4 E4')],
    [chord('G2', 'G3 B3 D4 F#4'), chord('D2', 'F#3 A3 D4 E4'), chord('E2', 'G3 B3 D4 F#4'), chord('A1', 'G3 A3 D4 E4')],
  ],
  golden: [
    [chord('G2', 'G3 B3 D4 A4'), chord('F#2', 'F#3 A3 C#4 E4'), chord('E2', 'G3 B3 D4 F#4'), chord('A1', 'G3 B3 D4 E4')],
    [chord('B1', 'F#3 A3 D4 E4'), chord('G2', 'G3 B3 D4 F#4'), chord('D2', 'F#3 A3 D4 E4'), chord('A1', 'E3 A3 C#4 E4')],
  ],
  night: [
    [chord('B1', 'F#3 A3 D4 E4'), chord('G1', 'F#3 A3 B3 D4'), chord('D2', 'F#3 A3 B3 E4'), chord('E2', 'G3 A3 B3 F#4')],
    [chord('G1', 'F#3 B3 D4 E4'), chord('B1', 'F#3 A3 C#4 D4'), chord('E2', 'G3 B3 D4 F#4'), chord('B1', 'E3 A3 B3 F#4')],
  ],
};

/**
 * Melodies: [eighth-note slot in a 16 s phrase, pentatonic degree, velocity].
 * Degree 0 = D4, 5 = D5. Long gaps are the point.
 */
const MOTIFS = [
  [[0, 7, 0.9], [3, 8, 0.6], [4, 6, 0.8], [8, 5, 0.8], [14, 3, 0.5], [16, 7, 0.9], [19, 8, 0.6], [20, 9, 0.8], [24, 8, 0.7]],
  [[2, 5, 0.7], [3, 6, 0.6], [4, 8, 0.9], [10, 7, 0.6], [12, 6, 0.7], [18, 5, 0.7], [19, 6, 0.6], [20, 4, 0.8], [26, 3, 0.6]],
  [[0, 3, 0.7], [1, 5, 0.6], [2, 7, 0.8], [8, 6, 0.7], [11, 5, 0.6], [16, 4, 0.7], [17, 5, 0.6], [18, 8, 0.9], [22, 7, 0.5], [24, 6, 0.7]],
  [[4, 9, 0.7], [6, 8, 0.7], [7, 7, 0.5], [12, 5, 0.8], [20, 8, 0.7], [22, 7, 0.7], [23, 6, 0.5], [28, 5, 0.7]],
  [[0, 5, 0.8], [6, 7, 0.6], [8, 8, 0.9], [15, 9, 0.5], [16, 10, 0.8], [22, 8, 0.6], [24, 7, 0.8]],
  [[0, 8, 0.8], [2, 7, 0.6], [4, 5, 0.8], [6, 3, 0.6], [8, 4, 0.8], [16, 8, 0.8], [18, 7, 0.6], [20, 5, 0.7], [22, 6, 0.6], [24, 7, 0.9]],
];
/** What each of the four phrases in a section does with its motif: silence, the tune, or an answer. */
const PLANS = ['tune rest vary rest', 'rest tune rest vary', 'tune vary rest rest', 'tune rest tune vary', 'rest rest tune rest'];

/** Broken-chord accompaniment, as chord-note indices per eighth. */
const ARPEGGIO = [0, 2, 1, 3, 2, 1, 3, 2];

/**
 * Build the score's audio graph. Works on live and offline contexts alike.
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} out
 * @param {AudioNode} reverb
 */
export function createMusic(ctx, out, reverb) {
  /** @type {Map<string, AudioBuffer>} */
  const samples = new Map();

  const island = ctx.createGain();
  const islandSend = ctx.createGain();
  island.connect(out);
  island.connect(islandSend).connect(reverb);
  islandSend.gain.value = 0.5;

  // Dotted-eighth echo for the melody.
  const echo = ctx.createDelay(1.5);
  echo.delayTime.value = 0.75;
  const echoBack = ctx.createGain();
  echoBack.gain.value = 0.36;
  const echoIn = ctx.createGain();
  echoIn.gain.value = 0.32;
  echoIn.connect(echo).connect(echoBack).connect(echo);
  echo.connect(island);

  const mix = { island: 1, night: 0, golden: 0, height: 0 };
  let chordPlaying = -1;

  /** @param {string} name */
  function sampleBuffer(name) {
    let b = samples.get(name);
    if (!b) {
      const s = SAMPLES[name];
      const data = s.make();
      b = ctx.createBuffer(1, data.length, s.rate ?? RATE);
      b.copyToChannel(/** @type {any} */ (data), 0);
      samples.set(name, b);
    }
    return b;
  }

  /**
   * @param {string} name
   * @param {{ when: number, note?: number, gain: number, to: AudioNode, pan?: number, attack?: number, until?: number, release?: number }} o
   */
  function play(name, { when, note, gain, to, pan = 0, attack = 0, until = 0, release = 0 }) {
    const src = ctx.createBufferSource();
    src.buffer = sampleBuffer(name);
    if (note !== undefined) src.playbackRate.value = 2 ** ((note - SAMPLES[name].root) / 12);
    const g = ctx.createGain();
    if (attack) {
      if (until) attack = Math.min(attack, (until - when) * 0.8);
      g.gain.value = 0;
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(gain, when + attack);
    } else {
      g.gain.value = gain;
    }
    if (until) g.gain.setTargetAtTime(0, until, release / 4);
    src.connect(g);
    if (SAMPLES[name].loop) src.loop = true;
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(to);
    } else {
      g.connect(to);
    }
    src.start(when, SAMPLES[name].loop ? hash(note ?? 0, 5) * 5 : 0);
    if (until) src.stop(until + release * 1.6);
  }

  /** @param {'piano' | 'tine' | 'glass'} instrument */
  function playNote(instrument, note, o) {
    const names = INSTRUMENTS[instrument];
    let best = names[0];
    for (const n of names) if (Math.abs(SAMPLES[n].root - note) < Math.abs(SAMPLES[best].root - note)) best = n;
    // Quieter up high, where the ear is most sensitive.
    play(best, { ...o, note, gain: o.gain * (1 - Math.max(0, note - 74) * 0.018) });
  }

  // -- Island --

  function mood() {
    if (mix.golden > 0.45) return HARMONY.golden;
    return mix.night > 0.5 ? HARMONY.night : HARMONY.day;
  }

  function chordAt(/** @type {number} */ index) {
    const sets = mood();
    const section = Math.floor(index / (CHORDS_PER_PHRASE * PHRASES_PER_SECTION));
    const set = sets[Math.floor(hash(section, 1) * sets.length)];
    return set[index % set.length];
  }

  /** Pads and bass for one chord. May start late when someone arrives mid-chord. */
  function islandChord(index, when, seconds) {
    const { bass: root, notes } = chordAt(index);
    const bass = root < 38 ? root + 12 : root; // keep it where small speakers can still play it
    const until = when + seconds;
    const airy = mix.height;
    notes.forEach((note, i) => {
      const gain = (0.088 - i * 0.007) * (note < 57 ? 0.85 : 1);
      play('padL', { when, note, gain, to: island, pan: -0.75, attack: 2.2, until, release: 3.2 });
      play('padR', { when, note, gain, to: island, pan: 0.75, attack: 2.2, until, release: 3.2 });
    });
    // High above the ground the harmony gains an octave of air and loses its floor.
    if (airy > 0.15) play('padL', { when, note: notes[3] + 12, gain: 0.07 * airy, to: island, attack: 3, until, release: 3.2 });
    const bassGain = 0.2 * (1 - airy * 0.75);
    play('sub', { when, note: bass, gain: bassGain, to: island });
    if (seconds > 7) play('sub', { when: when + 4, note: hash(index, 9) > 0.6 ? bass + 12 : bass, gain: bassGain * 0.6, to: island });
  }

  function islandMelody(eighth, when) {
    const perPhrase = (STEPS_PER_CHORD * CHORDS_PER_PHRASE) / 4;
    const slot = eighth % perPhrase;
    const phrase = Math.floor(eighth / perPhrase);
    const section = Math.floor(phrase / PHRASES_PER_SECTION);
    const part = PLANS[Math.floor(hash(section, 2) * PLANS.length)].split(' ')[phrase % PHRASES_PER_SECTION];
    const motif = MOTIFS[Math.floor(hash(section, 3) * MOTIFS.length)];
    const quiet = mix.night * 0.45;
    const loose = (hash(eighth, 4) - 0.5) * 0.022; // nobody plays exactly on the grid

    for (const [at, degree, velocity] of part === 'rest' ? [] : motif) {
      if (at !== slot) continue;
      // An answer keeps the rhythm but drops a few notes and lands elsewhere.
      if (part === 'vary' && hash(eighth, 6) < 0.25 + quiet) continue;
      const bend = part === 'vary' && slot > 12 ? (hash(phrase, 7) > 0.5 ? 1 : -1) : 0;
      const note = degreeToMidi(degree + bend);
      const t = when + 0.012 + loose;
      const gain = velocity * 0.44 * (1 - quiet * 0.5);
      const lead = mix.night > 0.5 ? 'glass' : mix.golden > 0.45 || hash(section, 8) > 0.55 ? 'piano' : 'tine';
      playNote(lead, note, { when: t, gain, to: island, pan: (hash(eighth, 10) - 0.5) * 0.4 });
      playNote(lead, note, { when: t, gain, to: echoIn });
      if (lead === 'piano' && slot % 8 === 0) playNote('piano', note - 12, { when: t + 0.01, gain: gain * 0.5, to: island });
      if (mix.height > 0.4) playNote('glass', note + 12, { when: t + 0.03, gain: gain * 0.3 * mix.height, to: echoIn });
    }

    // Soft broken chords under some sections, mostly by day.
    if (hash(section, 11) < 0.55 - quiet && part !== 'rest') {
      const { notes } = chordAt(Math.floor((eighth * 4) / STEPS_PER_CHORD));
      const note = notes[ARPEGGIO[eighth % ARPEGGIO.length]] + 12;
      const swell = 0.6 + 0.4 * Math.sin((slot / perPhrase) * Math.PI);
      playNote('tine', note, { when: when + 0.01 - loose, gain: 0.12 * swell * (0.7 + 0.3 * hash(eighth, 12)), to: island, pan: eighth % 2 ? 0.45 : -0.45 });
    }
  }

  function islandStep(step, when) {
    const index = Math.floor(step / STEPS_PER_CHORD);
    if (index !== chordPlaying) {
      chordPlaying = index;
      islandChord(index, when, (STEPS_PER_CHORD - (step % STEPS_PER_CHORD)) * 0.125);
    }
    if (step % 4 === 0) islandMelody(step / 4, when);
  }

  return {
    /** Samples left to render; call prepareNext() from idle time until it returns false. */
    prepareNext() {
      const next = Object.keys(SAMPLES).find((n) => !samples.has(n));
      if (next) sampleBuffer(next);
      return next !== undefined;
    },
    /** Schedule one sixteenth. @param {number} step - absolute index since the epoch @param {number} when - context time */
    step(step, when) {
      if (mix.island > 0.02) islandStep(step, when);
      else chordPlaying = -1;
    },
    /**
     * @param {{ island: number, night: number, golden: number, height: number }} next
     *   levels 0–1; `height` thins the bass and opens up the reverb
     */
    setMix(next, glide = 0.4) {
      Object.assign(mix, next);
      const t = ctx.currentTime;
      island.gain.setTargetAtTime(mix.island * (1 - mix.night * 0.15), t, glide);
      islandSend.gain.setTargetAtTime(0.45 + mix.height * 0.5, t, glide);
    },
  };
}

