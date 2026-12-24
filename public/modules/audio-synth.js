// @ts-check
/**
 * Offline synthesis: plain maths that fills Float32Arrays. Every sound in the
 * game is rendered once with these, then played back as a cheap buffer source.
 * No WebAudio in here, so it also runs (and can be measured) outside a browser.
 */
export const RATE = 44100;
const TAU = Math.PI * 2;

const NOTE_OFFSETS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'F#4' → 66 */
export function midi(/** @type {string} */ name) {
  const sharp = name[1] === '#' ? 1 : 0;
  return NOTE_OFFSETS[/** @type {keyof typeof NOTE_OFFSETS} */ (name[0])] + sharp + 12 * (Number(name.slice(1 + sharp)) + 1);
}

export function midiToHz(/** @type {number} */ m) {
  return 440 * 2 ** ((m - 69) / 12);
}

/** Note name or frequency → Hz. */
function hz(/** @type {string | number} */ f) {
  return typeof f === 'string' ? midiToHz(midi(f)) : f;
}

/** The world is in D major pentatonic: anything played over anything else sounds good. */
const SCALE = [0, 2, 4, 7, 9];

/** Pentatonic degree → midi. Degree 0 is D4; negatives go down. */
export function degreeToMidi(/** @type {number} */ degree) {
  const octave = Math.floor(degree / SCALE.length);
  return 62 + octave * 12 + SCALE[degree - octave * SCALE.length];
}

/** Repeatable 0–1 hash, for "random" choices every client must agree on. */
export function hash(/** @type {number} */ n, salt = 0) {
  let h = Math.imul((n | 0) ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function buffer(/** @type {number} */ seconds) {
  return new Float32Array(Math.ceil(seconds * RATE));
}

/**
 * Struck object (key, tine, bar, bell): a sum of decaying partials.
 * @param {Float32Array} out
 * @param {{ f: string | number, at?: number, gain?: number, decay?: number, attack?: number,
 *   partials?: number[][] }} o - partials: [ratio, amplitude, decay multiplier]
 */
export function strike(out, { f, at = 0, gain = 1, decay = 0.5, attack = 0.003, partials = [[1, 1, 1]] }) {
  const base = hz(f);
  const start = Math.floor(at * RATE);
  const attackN = Math.max(1, attack * RATE);
  for (const [ratio, amp, decayMul] of partials) {
    const w = (TAU * base * ratio) / RATE;
    if (w > Math.PI * 0.85) continue;
    // Two-pole resonator: a decaying sine for the price of two multiplies.
    const r = Math.exp(-1 / (decay * decayMul * RATE));
    const k1 = 2 * r * Math.cos(w);
    const k2 = -r * r;
    let y1 = 0;
    let y2 = -Math.sin(w) / r;
    y2 *= amp * gain;
    const n = Math.min(out.length - start, Math.ceil(decay * decayMul * 9 * RATE));
    for (let i = 0; i < n; i++) {
      const y = k1 * y1 + k2 * y2;
      y2 = y1;
      y1 = y;
      const ramp = i < attackN ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attackN) : 1;
      out[start + i] += y * ramp;
    }
  }
}

/**
 * Sine voice that can glide, wobble and swell — for anything that bends.
 * @param {Float32Array} out
 * @param {{ f: string | number, to?: string | number, glide?: number, at?: number, gain?: number, attack?: number,
 *   hold?: number, decay?: number, vibrato?: number, vibratoHz?: number, harmonics?: number[] }} o
 *   glide: seconds to reach `to`; vibrato in semitones; harmonics: amplitudes of partials 1, 2, 3…
 */
export function sing(out, {
  f, to = f, glide = 0.1, at = 0, gain = 1, attack = 0.005, hold = 0, decay = 0.2,
  vibrato = 0, vibratoHz = 5, harmonics = [1],
}) {
  const from = hz(f);
  const ratio = hz(to) / from;
  const start = Math.floor(at * RATE);
  const n = Math.min(out.length - start, Math.ceil((attack + hold + decay * 7) * RATE));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const g = Math.min(1, t / glide);
    const bend = vibrato ? 2 ** ((vibrato * Math.sin(TAU * vibratoHz * t)) / 12) : 1;
    phase += (TAU * from * ratio ** (g * g * (3 - 2 * g)) * bend) / RATE;
    const env = t < attack
      ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attack)
      : Math.exp(-Math.max(0, t - attack - hold) / decay);
    let s = 0;
    for (let h = 0; h < harmonics.length; h++) s += harmonics[h] * Math.sin(phase * (h + 1));
    out[start + i] += s * env * gain;
  }
}

/**
 * Filtered noise (state-variable band-pass, or low-pass with `mode: 'low'`) whose
 * centre sweeps from `f` to `to`.
 * @param {Float32Array} out
 * @param {{ f: number, to?: number, q?: number, mode?: 'band' | 'low' | 'high', at?: number, gain?: number,
 *   attack?: number, hold?: number, decay?: number, sweep?: number }} o
 */
export function hiss(out, {
  f, to = f, q = 1, mode = 'band', at = 0, gain = 1, attack = 0.002, hold = 0, decay = 0.1, sweep = attack + hold + decay * 3,
}) {
  const start = Math.floor(at * RATE);
  const n = Math.min(out.length - start, Math.ceil((attack + hold + decay * 7) * RATE));
  let seed = (start + f * 31 + n) | 1;
  let low = 0;
  let band = 0;
  const damp = 1 / q;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const cutoff = f * (to / f) ** Math.min(1, t / sweep);
    const k = 2 * Math.sin(Math.PI * Math.min(cutoff / RATE, 0.16));
    seed = Math.imul(seed ^ (seed << 13), 1);
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const white = seed / 2147483648;
    low += k * band;
    const high = white - low - damp * band;
    band += k * high;
    const env = t < attack
      ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attack)
      : Math.exp(-Math.max(0, t - attack - hold) / decay);
    out[start + i] += (mode === 'low' ? low : mode === 'high' ? high : band) * env * gain;
  }
}

/** Loudest 50 ms, as RMS — close to how loud a short sound feels. */
export function loudness(/** @type {Float32Array} */ data) {
  const win = Math.floor(0.05 * RATE);
  let best = 0;
  for (let i = 0; i < data.length; i += win >> 1) {
    let sum = 0;
    const end = Math.min(data.length, i + win);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    best = Math.max(best, sum / win);
  }
  return Math.sqrt(best);
}

/**
 * Remove DC, level to a common loudness, cap the peak and fade the tail so
 * nothing clicks or jumps out of the mix.
 */
export function finish(/** @type {Float32Array} */ data, target = 0.2, maxPeak = 0.85) {
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    y1 = x - x1 + 0.9965 * y1; // 25 Hz high-pass
    x1 = x;
    data[i] = y1;
  }
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(target / (loudness(data) || 1), maxPeak / (peak || 1));
  const fade = Math.min(data.length >> 2, Math.floor(0.02 * RATE));
  for (let i = 0; i < data.length; i++) {
    const tail = data.length - 1 - i;
    data[i] *= gain * (tail < fade ? tail / fade : 1);
  }
  return data;
}

/** In-place radix-2 FFT. */
function fft(/** @type {Float64Array} */ re, /** @type {Float64Array} */ im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const wr = Math.cos(TAU / len);
    const wi = Math.sin(TAU / len);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = i; j < i + half; j++) {
        const tr = re[j + half] * cr - im[j + half] * ci;
        const ti = re[j + half] * ci + im[j + half] * cr;
        re[j + half] = re[j] - tr;
        im[j + half] = im[j] - ti;
        re[j] += tr;
        im[j] += ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

/**
 * PADsynth: smear each harmonic into a small cloud of frequencies with random
 * phases. The result is a lush, endlessly shifting note that loops seamlessly.
 * @param {{ f: string | number, rate: number, size: number, tilt?: number, cents?: number, maxHz?: number, seed?: number }} o
 *   size: power of two samples; tilt: harmonic rolloff exponent; cents: smear width
 */
export function padLoop({ f, rate, size, tilt = 1.6, cents = 38, maxHz = 3600, seed = 1 }) {
  const base = hz(f);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const binHz = rate / size;
  for (let h = 1; base * h < maxHz; h++) {
    const centre = (base * h) / binHz;
    const width = Math.max(0.8, centre * (2 ** (cents / 1200) - 1) * 0.5);
    const amp = (h % 2 ? 1 : 0.7) / h ** tilt / Math.sqrt(width);
    for (let b = Math.max(1, Math.floor(centre - width * 3)); b <= centre + width * 3; b++) {
      const d = (b - centre) / width;
      const a = amp * Math.exp(-d * d);
      const phase = hash(b, seed) * TAU;
      re[b] += a * Math.cos(phase);
      im[b] += a * Math.sin(phase);
    }
  }
  fft(re, im);
  const out = new Float32Array(size);
  let sum = 0;
  for (let i = 0; i < size; i++) sum += re[i] * re[i];
  const gain = 0.2 / Math.sqrt(sum / size);
  for (let i = 0; i < size; i++) out[i] = re[i] * gain;
  return out;
}

/** One channel of a synthetic hall: a noise tail that gets darker as it fades. */
export function reverbTail(/** @type {number} */ seconds, /** @type {number} */ rate, /** @type {number} */ seed) {
  const n = Math.floor(seconds * rate);
  const out = new Float32Array(n);
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const open = 0.75 * (1 - t) ** 2 + 0.05;
    low += open * (hash(i, seed) * 2 - 1 - low);
    const bloom = Math.min(1, i / (0.03 * rate));
    out[i] = low * bloom * Math.exp(-t * 6.2) * (1 - t);
  }
  return out;
}
