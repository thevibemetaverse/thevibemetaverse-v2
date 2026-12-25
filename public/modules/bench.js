// @ts-check
import { state } from './state.js';
import { onNet } from './net.js';
import { setPhase } from './env.js';
import { arrive } from './player.js';
import { setNametagsHidden } from './nametag.js';
import { COMMIT_HASH } from './version.js';
import { arrivalOf } from '../shared/land.js';

/**
 * `?bench=1`: how fast the game runs on the computer in front of you. Stands in six places, looks at each for a few
 * seconds and ends with a page of plain text to copy. Only fetched when the address asks for it (game.js).
 *
 * @typedef {{ name: string, at: [number, number], eye: number[], look: number[], phase: number }} Place
 */

/** The street's camera is worked out from the first lot, the rest are fixed. @type {Place[]} */
const PLACES = [
  { name: 'The Green', at: [0, 60], eye: [6, 9, 92], look: [-10, 24, -60], phase: 0.2 },
  (() => {
    const { x, z } = arrivalOf(0);
    return { name: 'A dark street', at: /** @type {[number, number]} */ ([x, z]), eye: [x + 30, 14, z + 26], look: [x - 40, 6, z - 50], phase: 0.44 };
  })(),
  { name: 'The lake', at: [-140, 95.6], eye: [-122, 7, 103], look: [-170, 8, 92], phase: 0.47 },
  { name: 'Neon Ward', at: [1493, 312], eye: [1503, 5, 332], look: [1500, 13, 220], phase: 0.7 },
  { name: 'Chip Mesa', at: [-1330, 24], eye: [-1318, 14, 44], look: [-1420, 16, 20], phase: 0.45 },
  { name: 'Cold Storage', at: [0, -1352], eye: [0, 9, -1334], look: [0, 60, -1600], phase: 0.72 },
];

/** Time for a place to download and be built before anything counts: at least this, and a while with nothing new arriving. */
const SETTLE_MS = 5000;
const QUIET_MS = 2500;
const SETTLE_LIMIT_MS = 30_000;
const MEASURE_MS = 6000;
/** A very slow computer is watched for longer, so there's something to average. */
const FRAMES_ENOUGH = 20;
const MEASURE_LIMIT_MS = 20_000;

const now = () => performance.now();
const rest = (/** @type {number} */ ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** @type {{ frames: number, total: number, worst: number, last: number } | null} */
let tally = null;
/** @type {Place} */
let place = PLACES[0];

/** Runs once a frame, just before the picture is drawn. */
function watch(/** @type {import('three').PerspectiveCamera} */ camera) {
  camera.position.set(place.eye[0], place.eye[1], place.eye[2]);
  camera.lookAt(place.look[0], place.look[1], place.look[2]);
  camera.fov = 50;
  camera.updateProjectionMatrix();
  if (!tally) return;
  const t = now();
  if (tally.last) {
    tally.frames++;
    tally.total += t - tally.last;
    tally.worst = Math.max(tally.worst, t - tally.last);
  }
  tally.last = t;
}

async function settle(/** @type {import('three').WebGLRenderer} */ renderer) {
  const start = now();
  let seen = '';
  let quietSince = start;
  while (now() - start < SETTLE_LIMIT_MS) {
    const { geometries, textures } = renderer.info.memory;
    const things = [performance.getEntriesByType('resource').length, geometries, textures, renderer.info.programs?.length].join();
    if (things !== seen) { seen = things; quietSince = now(); }
    if (now() - start > SETTLE_MS && now() - quietSince > QUIET_MS) return;
    await rest(250);
  }
}

function aboutThisComputer() {
  const gl = /** @type {import('three').WebGLRenderer} */ (state.renderer).getContext();
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  return [
    `Version   ${COMMIT_HASH}`,
    `Graphics  ${gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER)}`,
    `Browser   ${navigator.userAgent}`,
    `Window    ${innerWidth} x ${innerHeight}, ${devicePixelRatio} screen pixels per point, ${navigator.hardwareConcurrency || '?'} processor threads`,
    `Quality   ${state.quality}`,
  ];
}

/** @param {string} words */
function panel(words) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:60;padding:16px 20px;display:grid;gap:12px;background:#0c0e13f2;color:#ece6da;font:15px/1.4 system-ui,sans-serif';
  box.textContent = words;
  document.body.append(box);
  return box;
}

async function run() {
  const { renderer } = state;
  if (!renderer) return;
  state.gameState = 'PROMPTING'; // keys do nothing meanwhile
  state.cameraOverride = watch;
  document.body.classList.add('is-picture');
  setNametagsHidden(true);
  const box = panel('Getting ready');
  const rows = [];
  let hidden = document.hidden;
  document.addEventListener('visibilitychange', () => { hidden ||= document.hidden; });

  for (const [i, next] of PLACES.entries()) {
    place = next;
    setPhase(next.phase);
    arrive(next.at[0], next.at[1], 0);
    box.textContent = `Measuring ${i + 1} of ${PLACES.length}: ${next.name}. Leave this window open and in front. It takes about two minutes.`;
    await settle(renderer);
    const count = tally = { frames: 0, total: 0, worst: 0, last: 0 };
    await rest(MEASURE_MS);
    for (const end = now() + MEASURE_LIMIT_MS - MEASURE_MS; count.frames < FRAMES_ENOUGH && now() < end;) await rest(250);
    tally = null;
    const { calls, triangles } = renderer.info.render;
    const average = count.total / Math.max(1, count.frames);
    rows.push([next.name, average.toFixed(1), count.worst.toFixed(1), Math.round(1000 / average), calls, triangles, renderer.getPixelRatio().toFixed(2)]);
  }

  const table = [['Place', 'Average ms', 'Worst ms', 'Frames/s', 'Draw calls', 'Triangles', 'Sharpness'], ...rows]
    .map((row) => row.map((cell, i) => (i ? String(cell).padStart(12) : String(cell).padEnd(14))).join('')).join('\n');
  const text = [
    'The Vibe Metaverse, speed test', '', ...aboutThisComputer(), '', table, '',
    'Milliseconds are per frame: 16.7 is 60 frames a second. A screen never shows more frames than its own limit,',
    'so an average of 16.7 (or 8.3 on a 120 Hz screen) means it kept up.',
    'Sharpness is pixels drawn per point. The game lowers it by itself when frames take too long.',
    ...(hidden ? ['The window was out of sight for part of this, so the numbers may be wrong. Please run it again.'] : []),
  ].join('\n');

  const words = document.createElement('textarea');
  words.readOnly = true;
  words.value = text;
  words.rows = text.split('\n').length + 1;
  words.style.cssText = 'width:100%;max-height:70vh;box-sizing:border-box;border:0;padding:0;background:none;color:inherit;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre;overflow:auto;resize:none';
  const copy = document.createElement('button');
  copy.className = 'btn';
  copy.textContent = 'Copy';
  copy.style.justifySelf = 'start';
  copy.onclick = async () => {
    words.select();
    await navigator.clipboard?.writeText(text).catch(() => {});
    copy.textContent = 'Copied';
  };
  box.replaceChildren(words, copy);
  words.select();
}

export function initBench() {
  let started = false;
  // Land arrives with the welcome; without a server there's still plenty to draw.
  const start = () => {
    if (started) return;
    started = true;
    setTimeout(() => run().catch((err) => console.error('[bench]', err)), 500);
  };
  onNet('welcome', start);
  if (state.localPlayerId) start();
  setTimeout(start, 6000);
}
