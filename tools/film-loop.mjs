/**
 * A silent loop with no seam: the ground slams in, holds, and lets go again, ending on the frame it began with.
 *
 *   node tools/film-loop.mjs <frames of the lamp shot> <out.mp4>
 */
import { execFileSync } from 'child_process';
import { mkdtempSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

const [dir, out] = process.argv.slice(2);
if (!out) throw new Error('usage: film-loop.mjs <frames dir> <out.mp4>');
const FROM = 24; // arms already out, nothing loaded
const TO = 144;
const work = mkdtempSync(join(tmpdir(), 'loop-'));
let n = 0;
const add = (/** @type {number} */ i) => symlinkSync(join(resolve(dir), `${String(i).padStart(5, '0')}.jpg`), join(work, `${String(n++).padStart(5, '0')}.jpg`));
for (let i = FROM; i <= TO; i++) add(i);
// Back out: slow to start, quick through the middle, slow to settle.
const BACK = 120;
for (let k = 1; k < BACK; k++) {
  const e = k / BACK;
  add(Math.round(TO - (TO - FROM) * (e * e * (3 - 2 * e))));
}
execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '30', '-i', join(work, '%05d.jpg'), '-vf', 'format=yuv420p', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '19',
  '-maxrate', '3200k', '-bufsize', '6400k', '-movflags', '+faststart', out], { stdio: 'inherit' });
console.log(`${out}: ${(n / 30).toFixed(1)} s`);
