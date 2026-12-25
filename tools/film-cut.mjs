/**
 * Cuts filmed frames together, renders the game's own instruments and effects under them, and sets the words.
 *
 *   node tools/film-cut.mjs <main|vertical|run|run-tall> <frames dir> <out.mp4> [--nohead] [--sound-only]
 *
 * <frames dir> holds one folder per shot, as film.mjs leaves them.
 */
import { spawn, spawnSync, execFileSync } from 'child_process';
import { createRequire } from 'module';
import { existsSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { edits, suffix, without } from './film-edits.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [name, frames, out, ...rest] = process.argv.slice(2);
const edit = edits[name];
if (!edit || !out) throw new Error('usage: film-cut.mjs <main|vertical|run|run-tall> <frames dir> <out.mp4> [--nohead] [--sound-only]');
const nohead = rest.includes('--nohead');
const [W, H] = edit.size;
const tall = H > W;
const FPS = 30;
const pieces = nohead ? without(edit.pieces, tall) : edit.pieces;
let clock = 0;
const timeline = pieces.map((p) => { const t = clock; clock += p.dur; return { ...p, t }; });
const total = clock;
const work = mkdtempSync(join(tmpdir(), 'cut-'));
const PORT = 4390;

// -- Sound, played by the game's own code into an offline context --

/** Runs in the page. */
async function score(/** @type {{ timeline: any[], total: number }} */ { timeline, total }) {
  const { buildGraph } = await import('/modules/audio.js');
  const { createMusic } = await import('/modules/audio-music.js');
  const { createClubMusic } = await import('/modules/regions/club-music.js');
  const { SFX, renderSfx } = await import('/modules/audio-sfx.js');
  const { buffer, finish, hiss, sing, hash, RATE } = await import('/modules/audio-synth.js');
  const ctx = new OfflineAudioContext(2, Math.ceil((total + 0.2) * 48000), 48000);
  const { master, dry, wet } = buildGraph(ctx);
  const at = (/** @type {string} */ shot) => timeline.find((p) => p.shot === shot);

  /** @type {Map<string, AudioBuffer>} */
  const made = new Map();
  const own = {
    slam: () => { const o = buffer(5); sing(o, { f: 82, to: 29, glide: 1.4, hold: 0.5, decay: 1.1, attack: 0.002, harmonics: [1, 0.2] }); hiss(o, { f: 2600, to: 300, sweep: 2, gain: 0.5, decay: 0.7, attack: 0.002 }); return finish(o, 0.34, 0.95); },
    fall: () => { const o = buffer(3); sing(o, { f: 'D4', to: 'D2', glide: 1.6, attack: 0.05, hold: 0.6, decay: 0.5, harmonics: [1, 0.4, 0.2, 0.1] }); hiss(o, { f: 2400, to: 160, sweep: 1.8, q: 0.8, gain: 0.5, attack: 0.05, hold: 0.8, decay: 0.4 }); return finish(o, 0.2, 0.8); },
    rise: () => { const o = buffer(2.1); hiss(o, { f: 180, to: 1800, q: 0.8, sweep: 2, gain: 0.6, attack: 1.95, hold: 0.02, decay: 0.03 }); sing(o, { f: 'D2', to: 'A2', glide: 2, gain: 0.5, attack: 1.9, decay: 0.05, harmonics: [1, 0.4, 0.2] }); return finish(o, 0.16, 0.7); },
    spark: () => { const o = buffer(1.6); for (const f of ['D5', 'A5', 'D6']) sing(o, { f, attack: 0.01, decay: 0.28, gain: 0.4, harmonics: [1, 0.2] }); hiss(o, { f: 5200, q: 2, gain: 0.3, decay: 0.05 }); return finish(o, 0.16, 0.7); },
    noise: () => { const o = buffer(6); let low = 0; for (let i = 0; i < o.length; i++) o[i] = low += 0.3 * (hash(i, 60) * 2 - 1 - low); return finish(o, 0.2, 0.8); },
  };
  const sound = (/** @type {string} */ n) => {
    if (!made.has(n)) {
      const d = n in own ? own[n]() : renderSfx(n);
      const b = ctx.createBuffer(1, d.length, RATE);
      b.copyToChannel(d, 0);
      made.set(n, b);
    }
    return /** @type {AudioBuffer} */ (made.get(n));
  };
  const hit = (/** @type {string} */ n, /** @type {number} */ t, gain = 1, { pitch = 1, pan = 0, send = SFX[n]?.send ?? 0.2 } = {}) => {
    if (t < 0 || t > total) return;
    const src = ctx.createBufferSource();
    src.buffer = sound(n);
    src.playbackRate.value = pitch;
    const g = ctx.createGain();
    g.gain.value = gain * (SFX[n]?.gain ?? 1);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(dry);
    const s = ctx.createGain();
    s.gain.value = send;
    p.connect(s).connect(wet);
    src.start(t);
  };
  /** A bed that fades in and out. */
  const bed = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ gain, /** @type {BiquadFilterType} */ type, /** @type {number} */ hz, q = 0.6, edge = 0.4) => {
    const src = ctx.createBufferSource();
    src.buffer = sound('noise');
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = hz; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, Math.max(0, from));
    g.gain.linearRampToValueAtTime(gain, from + edge);
    g.gain.setValueAtTime(gain, Math.max(from + edge, to - edge));
    g.gain.linearRampToValueAtTime(0, to);
    src.connect(f).connect(g).connect(dry);
    src.start(Math.max(0, from)); src.stop(to + 0.1);
  };
  /** The game's score, from one of its own bars, faded by hand. levels: [time, gain] */
  const song = (/** @type {any} */ mix, /** @type {number} */ step, /** @type {number} */ from, /** @type {number} */ to, /** @type {number[][]} */ levels) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(levels[0][1], 0);
    for (const [t, v] of levels) g.gain.linearRampToValueAtTime(v, Math.max(0.001, t));
    g.connect(master);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    const m = createMusic(ctx, g, send);
    g.connect(send);
    send.connect(wet);
    while (m.prepareNext());
    m.setMix({ island: 1, pulse: 0, night: 0, golden: 0, height: 0, ...mix }, 0.01);
    for (let k = 0, t = from; t < to; k++, t += 0.125) if (t >= 0) m.step(step + k, t + 0.02);
  };

  /** Sol's legs: wind, a murmur, and then somebody starts the music. It stops when he's wrong. */
  const race = async () => {
    await import('/modules/say.js');
    const near = at('run-near').t;
    const end = at('run-end').t;
    const last = at('run-last').t;
    bed(0, near, 0.16, 'bandpass', 320, 0.6, 0.3);
    hit('slam', 0.02, 0.8, { pitch: 0.75, send: 0.6 });
    for (const p of timeline) {
      // One murmur a word, as in the game.
      const words = p.text?.split(/\s+/).length ?? 0;
      for (let k = 0; k < words; k++) hit(`murmur${Math.floor(hash(k, p.t + 2) * 5)}`, p.t + p.at[0] + 0.1 + k * 0.15, 3.4, { pitch: 0.7 * (0.96 + 0.08 * hash(k, 5)) });
    }
    hit('rise', near - 2.05, 0.4);
    hit('slam', near, 0.5);
    hit('dust', near, 0.8);
    const g = ctx.createGain();
    g.connect(master);
    g.gain.setValueAtTime(1, end - 0.02);
    g.gain.linearRampToValueAtTime(0, end + 0.01);
    const c = createClubMusic(ctx, g, wet);
    while (c.prepareNext());
    c.room.value = 0.12;
    c.level.setValueAtTime(1, 0);
    c.wall.setValueAtTime(15000, 0);
    for (let k = 0; near + k * 0.125 < end; k++) c.step(16 * 64 + k, near + k * 0.125, { e: 0.8, build: -1, drop: Math.floor(k / 16) + 4 });
    for (let t = near, k = 0; t < end - 0.05; t += 0.25, k++) hit('step', t, 1.5, { pitch: 0.9 + 0.2 * hash(k, 9), pan: k % 2 ? 0.25 : -0.25 });
    bed(near, end, 0.1, 'bandpass', 620, 0.5, 0.2);
    hit('lantern', at('run-lamp').t + 0.6, 0.9);
    bed(end + 0.05, total, 0.16, 'bandpass', 320, 0.6, 0.3);
    song({ night: 1 }, 128 * 36, last - 0.02, total - 1.2, [[0, 0], [last - 0.05, 0], [last + 0.1, 2.4], [total - 1.2, 2], [total - 0.1, 0]]);
    hit('slam', last, 0.6, { pitch: 0.75, send: 0.6 });
    hit('claim', last + 0.5, 0.9);
  };

  const film = () => {
  const pic = at('picture');
  const lamp = at('lamp');
  const club = at('club');
  const head = at('head');
  const sky = at('skyline');
  // 1. A bright, slightly silly morning, which then comes apart.
  const goes = pic.t + 2.2 - pic.from;
  ['bird1', 'bird2', 'bird3', 'bird1'].forEach((b, i) => hit(b, pic.t + 0.1 + i * 0.45, 1.6, { pan: i % 2 ? 0.5 : -0.5 }));
  hit('levelup', pic.t + 0.12, 0.7);
  hit('fall', goes, 0.75);
  bed(goes + 0.6, lamp.t + 3, 0.12, 'bandpass', 300, 0.5, 0.8);
  // 2. The ground arrives.
  const slam = lamp.t + 1.65 - lamp.from;
  hit('rise', slam - 2, 0.75);
  hit('slam', slam, 0.95);
  hit('lantern', slam - 0.45, 0.9);
  hit('claim', slam + 0.25, 0.8);
  // 3. One section of the night music from the slam to the club.
  const quiet = club.t + 1;
  song({ night: 1 }, 128 * 36 - 64, slam - 8, quiet, [[0, 0], [slam - 1, 0], [slam + 0.3, 2.3], [quiet - 1.6, 2.1], [quiet - 0.6, 0]]);
  for (const p of timeline) {
    if (p.shot === 'house') {
      // Pieces go down faster and faster, as they do on screen.
      let t = p.t + 0.05;
      for (let i = 0; t < p.t + p.dur - 0.1; i++) {
        hit('place', t, 0.5 + 0.35 * hash(i, 3), { pitch: 0.75 + hash(i, 1) * 0.6, pan: hash(i, 2) * 1.2 - 0.6 });
        t += i < 8 ? 0.25 : i % 4 === 3 ? 0.125 : 0.0625 * 2;
      }
    }
    if (p.shot === 'wired') {
      for (let i = 0; i < 8; i++) {
        const t = p.t + 1 - p.from + 0.5 * i;
        if (t < p.t || t > p.t + p.dur) continue;
        hit('click', t, 1.2, { pitch: 0.7 + 0.04 * i });
        hit('lantern', t, 0.4, { pitch: [1, 1.122, 1.335, 1.498, 2, 1.498, 1.335, 2][i] });
      }
      bed(p.t + 1, p.t + p.dur, 0.12, 'lowpass', 140, 1.2);
    }
    if (p.shot === 'links') {
      hit('spark', p.t + 0.7 - p.from, 0.8);
      hit('rise', p.t + 0.15 - p.from, 0.45);
      hit('slam', p.t + 2.15 - p.from, 0.6);
      hit('claim', p.t + 2.3 - p.from, 0.5);
    }
    if (p.shot === 'ward') { bed(p.t - 0.2, p.t + p.dur + 0.2, 0.085, 'highpass', 1400, 0.4, 0.3); bed(p.t, p.t + p.dur, 0.12, 'lowpass', 160, 0.8, 0.6); }
    if (p.shot === 'glide') { hit('glide', p.t, 1); bed(p.t - 0.1, p.t + p.dur + 0.3, 0.16, 'bandpass', 520, 0.5, 0.5); }
    if (p.shot === 'lake') { bed(p.t, p.t + p.dur + 0.3, 0.07, 'bandpass', 760, 1.3, 0.6); hit('splash', p.t + 1, 0.35, { pan: 0.4 }); hit('bird2', p.t + 0.7, 1.2, { pan: -0.4 }); }
    if (p.shot === 'mesa') bed(p.t, p.t + p.dur + 0.3, 0.13, 'bandpass', 360, 0.5, 0.6);
  }

  // 4. The club: heard through a wall from the alley, then through nothing. It drops one second in.
  const drop = club.t + 1;
  const outOf = timeline.find((p) => p.t > club.t && !['glide', 'club'].includes(p.shot));
  const over = outOf ? outOf.t : club.t + club.dur;
  const cg = ctx.createGain();
  cg.connect(master);
  const c = createClubMusic(ctx, cg, wet);
  while (c.prepareNext());
  const alley = at('ward');
  c.room.value = 0.12;
  c.level.setValueAtTime(0, 0);
  c.level.setValueAtTime(0, alley.t);
  c.level.linearRampToValueAtTime(0.5, alley.t + 0.6);
  c.level.setValueAtTime(0.5, club.t - 0.02);
  c.level.linearRampToValueAtTime(1.15, club.t);
  c.wall.setValueAtTime(170, 0);
  c.wall.setValueAtTime(260, club.t - 0.02);
  c.wall.linearRampToValueAtTime(15000, club.t + 0.02);
  // Outside again, over the roofs, it's a long way down.
  c.wall.setValueAtTime(15000, club.t + club.dur);
  c.wall.linearRampToValueAtTime(1100, club.t + club.dur + 0.5);
  c.level.setValueAtTime(1, over - 0.9);
  c.level.linearRampToValueAtTime(0, over + 0.7);
  hit('rise', drop - 2.05, 0.5);
  const first = Math.ceil((alley.t - drop) / 0.125);
  for (let k = first; drop + k * 0.125 < over + 0.7; k++) {
    const bar = Math.floor(k / 16);
    c.step(16 * 64 + k, drop + k * 0.125, { e: 0.7, build: bar === -1 ? 7 : -1, drop: bar >= 0 && bar < 16 ? bar + 4 : -1 });
  }

  // 5. Evening, then something very large.
  const calm = at('lake')?.t;
  const cold = head?.t ?? sky.t;
  if (calm !== undefined) song({ golden: 1 }, 128 * 64, calm - 0.5, cold, [[0, 0], [calm - 0.5, 0], [calm + 0.4, 2.2], [cold - 0.4, 2], [cold + 0.5, 0]]);
  if (head) {
    bed(head.t, head.t + head.dur + 0.4, 0.2, 'bandpass', 260, 0.7, 0.8);
    hit('slam', head.t + 0.02, 0.55, { pitch: 0.7, send: 0.6 });
    const o = buffer(7);
    for (const f of [36.7, 55, 73.4, 110.4]) sing(o, { f, attack: 2.4, hold: 2, decay: 0.7, gain: 0.5, vibrato: 0.1, vibratoHz: 0.4, harmonics: [1, 0.5, 0.35, 0.2, 0.1] });
    const d = finish(o, 0.22, 0.8);
    const b = ctx.createBuffer(1, d.length, RATE); b.copyToChannel(d, 0);
    const src = ctx.createBufferSource(); src.buffer = b;
    const g = ctx.createGain(); g.gain.value = 1; src.connect(g); g.connect(dry); const s = ctx.createGain(); s.gain.value = 0.5; g.connect(s).connect(wet);
    src.start(head.t);
  }
  // 6. Home.
  song({ night: 1 }, 128 * 36, sky.t - 0.02, total - 1.5, [[0, 0], [sky.t - 0.1, 0], [sky.t + 0.2, 2.6], [total - 1.4, 2.2], [total - 0.1, 0]]);
  hit('claim', sky.t + 0.5, 0.9);
  };
  if (at('run-face')) await race(); else film();

  const b = await ctx.startRendering();
  const [l, r] = [b.getChannelData(0), b.getChannelData(1)];
  const pcm = new Int16Array(l.length * 2);
  for (let i = 0; i < l.length; i++) { pcm[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767; pcm[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
  const bytes = new Uint8Array(pcm.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}

const server = spawn('node', [new URL('../server.js', import.meta.url).pathname], { env: { ...process.env, PORT: String(PORT), DATA_DIR: work }, stdio: 'ignore' });
const browser = await chromium.launch();
try {
  await new Promise((ok) => setTimeout(ok, 1500));
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.log(String(e)));
  await page.route('**/modules/game.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const init = async () => {};' }));
  await page.goto(`http://localhost:${PORT}/`);
  writeFileSync(join(work, 'sound.raw'), Buffer.from(await page.evaluate(score, { timeline, total }), 'base64'));
const raw = ['-f', 's16le', '-ar', '48000', '-ac', '2', '-i', join(work, 'sound.raw')];
  // One gain for the whole piece, so the quiet parts stay quiet.
  const heard = Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(spawnSync('ffmpeg', ['-hide_banner', ...raw, '-af', 'ebur128', '-f', 'null', '-']).stderr.toString())?.[1]);
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...raw, '-af', `volume=${(-15 - heard).toFixed(1)}dB,alimiter=limit=0.84:level=false`, join(work, 'sound.wav')]);

  // Words, in the game's own type.
  const size = tall ? 84 : 62;
  const cards = [];
  for (const p of timeline) {
    if (p.text && p.at) cards.push({ from: p.t + p.at[0], to: p.t + p.at[1], html: `<p>${p.text.replace('\n', '<br>')}</p>` });
    if (p.end) cards.push({ from: p.t + 0.9, to: total + 1, html: `<h1>thevibemetaverse.com</h1><p class="s">Open the link. You’re in.</p>` });
  }
  for (const [i, c] of cards.entries()) {
    await page.setContent(`<style>*{margin:0}body{background:${c.html.startsWith('<h1') ? 'radial-gradient(closest-side,rgba(4,8,16,.72),rgba(4,8,16,0))' : 'linear-gradient(transparent 62%,rgba(4,8,16,.5))'};width:${W}px;height:${H}px;display:flex;flex-direction:column;align-items:center;
      justify-content:${c.html.startsWith('<h1') ? 'center' : 'flex-end'};padding-bottom:${c.html.startsWith('<h1') ? 0 : tall ? H * 0.27 : H * 0.11}px;box-sizing:border-box;
      font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#fff;text-align:center;text-shadow:0 2px 28px rgba(0,0,0,.75),0 1px 4px rgba(0,0,0,.7)}
      p{font-size:${size}px;font-weight:500;letter-spacing:-.015em;line-height:1.15}h1{font-size:${tall ? 88 : 104}px;font-weight:600;letter-spacing:-.03em}.s{font-size:${tall ? 50 : 46}px;font-weight:400;margin-top:.7em;opacity:.92}</style>${c.html}`);
    await page.screenshot({ path: join(work, `t${i}.png`), omitBackground: true });
  }

  if (rest.includes('--sound-only')) execFileSync('cp', [join(work, 'sound.wav'), out]);
  else {
    const seq = join(work, 'seq');
    mkdirSync(seq);
    let n = 0;
    for (const p of timeline) {
      const dir = resolve(frames, suffix(p, tall, nohead));
      const have = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jpg')).length : 0;
      if (have < Math.round((p.from + p.dur) * FPS)) throw new Error(`${dir}: ${have} frames, need ${Math.round((p.from + p.dur) * FPS)}`);
      for (let i = 0; i < Math.round(p.dur * FPS); i++) symlinkSync(join(dir, `${String(Math.round(p.from * FPS) + i).padStart(5, '0')}.jpg`), join(seq, `${String(n++).padStart(5, '0')}.jpg`));
    }
    const inputs = cards.flatMap((c, i) => ['-loop', '1', '-framerate', String(FPS), '-t', String(Math.min(c.to, total) - c.from), '-i', join(work, `t${i}.png`)]);
    // Filmed smaller, it's brought up to size here.
    let last = 'full';
    const graph = cards.map((c, i) => {
      const long = Math.min(c.to, total) - c.from;
      const fades = `fade=in:st=0:d=0.3:alpha=1${c.to < total ? `,fade=out:st=${long - 0.3}:d=0.3:alpha=1` : ''}`;
      const s = `[${i + 2}:v]format=rgba,${fades},setpts=PTS+${c.from}/TB[c${i}];[${last}][c${i}]overlay=eof_action=pass[v${i}]`;
      last = `v${i}`;
      return s;
    });
    graph.unshift(`[0:v]scale=${W}:${H}:flags=lanczos[full]`);
    graph.push(`[${last}]fade=out:st=${total - 0.7}:d=0.7,format=yuv420p[v]`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', join(seq, '%05d.jpg'), '-i', join(work, 'sound.wav'), ...inputs, '-filter_complex', graph.join(';'),
      '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '3100k', '-bufsize', '9000k', '-profile:v', 'high', '-c:a', 'aac', '-b:a', '160k', '-t', String(total), '-movflags', '+faststart', out], { stdio: 'inherit' });
  }
  console.log(`${out}: ${total} s, ${pieces.length} shots`);
} finally {
  await browser.close();
  server.kill();
}
