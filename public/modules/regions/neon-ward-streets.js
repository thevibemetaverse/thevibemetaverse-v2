// @ts-check
/**
 * Street level: what you can touch. Every wall that faces a street is dressed module by module (doors, shutters,
 * lit shops, pipes, machines on brackets), then each place gets what makes it itself.
 */
import * as THREE from 'three';
import { BUILDINGS, RAIL, ROOF, STAIRS_UP, TERRACE, UPPER, VIEW_ROOF, rng } from './neon-ward-plan.js';
import { addSlope, addSolid } from './neon-ward-physics.js';
import { HUES, signSize } from './neon-ward-signs.js';

/**
 * Everything the builders fill in; neon-ward.js turns it into meshes.
 * @typedef {Object} Site
 * @property {import('./neon-ward-kit.js').Kit} kit
 * @property {import('./neon-ward-signs.js').Sign[]} signs
 * @property {import('./neon-ward-light.js').Lamp[]} lamps
 * @property {{ x0: number, x1: number, z0: number, z1: number, y: number }[]} covers
 * @property {import('./neon-ward-weather.js').Vent[]} vents
 * @property {{ x: number, z: number, nx: number, nz: number, y: number, w: number, h: number, seed: number, warm: number }[]} shops
 */

const DARK = 0x2a2d31;
const IRON = 0x565c62;
const WOOD = 0x8a6a50;
const CANVAS = [0x5b2a24, 0x2f4643, 0x6b5a3c, 0x3a3f4c];
export const WARM = 0xffb06a;
export const SODIUM = 0xff8f3a;

const rand = rng(1984);
const pick = (/** @type {any[]} */ list) => list[Math.floor(rand() * list.length)];

/** Box plus the wall it makes. @param {Site} site */
export function solidBox({ kit }, name, x0, x1, y0, y1, z0, z1, color, o) {
  kit.span(name, x0, x1, y0, y1, z0, z1, color, o);
  addSolid({ x0, x1, y0, y1, z0, z1 });
}

/** A neon sign and the light it throws. @param {Site} site @param {import('./neon-ward-signs.js').Sign} s @param {number} [reach] */
export function hangSign(site, s, reach = 26 + s.size * 5, power = 1) {
  site.signs.push(s);
  const push = (/** @type {number} */ d) => site.lamps.push({ x: s.x + s.nx * 3 * d, y: s.y, z: s.z + s.nz * 3 * d, nx: s.nx * d, nz: s.nz * d, color: s.color, reach, power: power * (s.power ?? 1) });
  push(1);
  if (s.both) push(-1);
}

/** A wall seen by someone standing in front of it: s runs along it to their right... out is toward them. */
class Front {
  constructor(/** @type {Site} */ site, x, z, nx, nz, len, y = 0) {
    Object.assign(this, { site, x, z, nx, nz, len, y });
    this.turn = Math.atan2(nx, nz);
  }
  at(/** @type {number} */ s, /** @type {number} */ out) {
    const { x, z, nx, nz } = /** @type {any} */ (this);
    return { x: x + nz * s + nx * out, z: z - nx * s + nz * out };
  }
  /** Centre along, bottom, how far it stands out from the wall. */
  box(name, s, y0, out, w, h, d, color, o = {}) {
    const p = this.at(s, out + d / 2);
    /** @type {any} */ (this).site.kit.box(name, p.x, /** @type {any} */ (this).y + y0 + h / 2, p.z, w, h, d, color, { ...o, turn: this.turn });
  }
  bar(name, s0, y0, out0, s1, y1, out1, r, color, o) {
    const a = this.at(s0, out0);
    const b = this.at(s1, out1);
    const y = /** @type {any} */ (this).y;
    /** @type {any} */ (this).site.kit.bar(name, [a.x, y + y0, a.z], [b.x, y + y1, b.z], r, color, o);
  }
  solid(s, y0, out, w, h, d) {
    const a = this.at(s - w / 2, out);
    const b = this.at(s + w / 2, out + d);
    const y = /** @type {any} */ (this).y;
    addSolid({ x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), y0: y + y0, y1: y + y0 + h });
  }
  cover(s, y, w, d) {
    const a = this.at(s - w / 2, 0);
    const b = this.at(s + w / 2, d);
    /** @type {any} */ (this).site.covers.push({ x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), y: /** @type {any} */ (this).y + y });
  }
  lamp(s, y, out, color, reach, power) {
    const p = this.at(s, out);
    const { nx, nz, site } = /** @type {any} */ (this);
    site.lamps.push({ x: p.x, y: /** @type {any} */ (this).y + y, z: p.z, nx, nz, color, reach, power });
  }
  sign(s, y, out, text, size, color, o = {}) {
    const p = this.at(s, out);
    const { nx, nz, site } = /** @type {any} */ (this);
    hangSign(site, { x: p.x, y: /** @type {any} */ (this).y + y, z: p.z, nx, nz, text, size, color, ...o }, o.reach);
  }
  /** Hangs out over the street, read from both ends of it. */
  blade(s, y, text, size, color, o = {}) {
    const { w, h } = signSize(text, size);
    const p = this.at(s, w / 2 + 2.6);
    const { nx, nz, site } = /** @type {any} */ (this);
    const base = /** @type {any} */ (this).y;
    hangSign(site, { x: p.x, y: base + y, z: p.z, nx: nz, nz: -nx, text, size, color, both: true, ...o });
    this.box('paint', s, y - h / 2 - 1, 1.6, 0.5, h + 2, w + 2, 0x15171a);
    for (const k of [-0.36, 0.36]) this.bar('steel', s, y + h * k, 0, s, y + h * k, 2, 0.16, DARK, { sides: 4 });
  }
}

// -- Pieces of wall --

function pipes(/** @type {Front} */ f, /** @type {number} */ s, tall = 46) {
  const n = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const r = 0.25 + rand() * 0.35;
    const x = s + i * 1.4;
    f.bar('steel', x, 0.4, 0.7, x, tall * (0.6 + rand() * 0.4), 0.7, r, pick([IRON, 0x6a5a4c, DARK]));
    for (let y = 5; y < tall * 0.6; y += 11) f.box('steel', x, y, 0, r * 3.2, 0.5, 1.2, DARK);
  }
}

function machine(/** @type {Front} */ f, s, y) {
  const w = 3.6 + rand() * 1.4;
  f.box('paint', s, y, 1.1, w, 2.9, 2.2, pick([0x8f918c, 0x76797a, 0x6d675c]));
  f.box('steel', s - w * 0.12, y + 0.35, 3.3, w * 0.55, 2.2, 0.12, 0x202326);
  f.box('steel', s, y - 0.5, 0, w * 0.8, 0.4, 3.2, DARK);
  f.bar('paint', s + w / 2, y + 0.6, 1.4, s + w / 2 + 0.6, y - 9 - rand() * 8, 0.4, 0.13, 0x9a9a92, { sides: 4 });
}

function cageLamp(/** @type {Front} */ f, s, y, color = WARM, reach = 34, power = 1.1) {
  f.box('steel', s, y, 0, 0.7, 0.7, 1.8, DARK);
  f.box('paint', s, y - 0.9, 1.1, 1.1, 1, 1.1, color, { emit: 5 });
  f.lamp(s, y - 1.4, 2.4, color, reach, power);
}

function door(/** @type {Front} */ f, s, lit = rand() < 0.6) {
  const c = pick([0x3c2a26, 0x26343a, 0x33362f, 0x4a3a2c]);
  f.box('concrete', s, 0, 0, 10.4, 0.7, 2.6, 0x9a9a98);
  f.box('paint', s, 0.7, 0, 9, 15.6, 0.9, 0x24262a);
  f.box('paint', s, 0.7, 0.9, 7, 14, 0.35, c);
  f.box('paint', s, 9.6, 1.2, 4.4, 3.4, 0.12, lit ? 0xffc890 : 0x0c1012, lit ? { emit: 0.9 } : {});
  f.box('steel', s + 2.6, 6.6, 1.25, 0.35, 1.5, 0.35, 0xb0a890);
  f.box('concrete', s, 16.6, 0, 11, 0.7, 3.4, 0x77787a);
  if (lit) cageLamp(f, s + (rand() < 0.5 ? -6.4 : 6.4), 13);
}

function shutter(/** @type {Front} */ f, s, w) {
  const c = pick([0x4f565a, 0x5a5148, 0x39474a, 0x5c4040]);
  f.box('steel', s, 0, 0, w, 14.5, 0.6, 0x1b1d20);
  // One in four is up a hand's width, with the light on behind it.
  const up = rand() < 0.26 ? 2.4 : 0;
  for (let y = up + 0.3; y < 13; y += 1.05) f.box('paint', s, y, 0.6, w - 1.4, 0.82, 0.42, c);
  if (up) {
    f.box('paint', s, 0.1, 0.62, w - 1.6, up, 0.1, WARM, { emit: 2.4 });
    f.lamp(s, 1.4, 2.6, WARM, 24, 0.8);
  }
  f.box('steel', s, 13.4, 0, w + 0.6, 2.4, 1.7, 0x3c4144);
  if (rand() < 0.4) f.box('paint', s + (rand() - 0.5) * w * 0.5, 6, 1.05, 2.4, 3.2, 0.06, pick([0xb8b0a0, 0x9c4a34, 0x6f8a86]));
}

function shop(/** @type {Front} */ f, s, w, warm = rand()) {
  const p = f.at(s, 1.5);
  const { site, nx, nz, y } = /** @type {any} */ (f);
  site.shops.push({ x: p.x, z: p.z, nx, nz, y: y + 2.4, w: w - 2, h: 11, seed: Math.floor(rand() * 900), warm });
  f.box('paint', s, 0, 0, w, 2.4, 2.2, pick([0x2c3a3a, 0x43302a, 0x2a2c34]));
  f.box('paint', s, 13.4, 0, w, 2.6, 2.4, 0x202226);
  for (const k of [-1, 1]) f.box('paint', s + k * (w / 2 - 0.5), 2.4, 0, 1, 11, 2.2, 0x202226);
  f.box('steel', s, 2.4, 1.6, 0.35, 11, 0.4, 0x202226);
  f.lamp(s, 8, 3, warm > 0.62 ? 0xbfe4ea : 0xffa860, 38, 1.25);
}

function awning(/** @type {Front} */ f, s, w, y = 15.5, d = 7, color = pick(CANVAS)) {
  f.box('paint', s, y - 0.8, 0.2, w, 0.3, d, color, { tip: 0.22 });
  f.box('paint', s, y - 2.6, d - 0.1, w, 1.4, 0.14, color);
  for (const k of [-1, 1]) f.bar('steel', s + k * (w / 2 - 0.4), y - 4.4, 0, s + k * (w / 2 - 0.4), y - 1.5, d - 0.4, 0.13, DARK, { sides: 4 });
  f.cover(s, y - 1, w, d);
}

function bins(/** @type {Front} */ f, s) {
  const n = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const w = 2.4 + rand() * 1.6;
    const h = 2.4 + rand() * 2.6;
    const x = s + (i - n / 2) * 4;
    f.box(rand() < 0.5 ? 'wood' : 'paint', x, 0.1, 0.6 + rand(), w, h, w, pick([WOOD, 0x3f4a44, 0x55504a]));
    if (rand() < 0.4) f.box('wood', x + 0.3, h + 0.1, 0.9, w * 0.8, 2, w * 0.8, WOOD);
  }
  f.solid(s, 0, 0, n * 4, 4, 4);
}

function balcony(/** @type {Front} */ f, s, y, w = 10) {
  f.box('concrete', s, y, 0, w, 0.7, 4.4, 0x8a8a88);
  f.box('steel', s, y + 4.2, 4.1, w, 0.25, 0.25, DARK);
  for (let k = -w / 2 + 0.3; k <= w / 2; k += 1.25) f.box('steel', s + k, y + 0.7, 4.15, 0.14, 3.6, 0.14, DARK);
  // Someone's washing, forgotten.
  if (rand() < 0.55) for (let i = 0; i < 4; i++) f.box('paint', s - w * 0.3 + i * 2, y + 1.6, 3.6, 1.5, 2.7, 0.1, pick([0x8c8f92, 0x6b4038, 0x455a63, 0x9a9078]));
  if (rand() < 0.4) f.box('wood', s + w * 0.3, y + 0.7, 1.6, 1.4, 1.6, 1.4, WOOD);
}

/**
 * Dress a stretch of wall. `mood` 0..1: how many of its shops are open.
 * @param {Front} f @param {{ mood?: number, hues: number[], blades?: number, rows?: number, tall?: number, busy?: number, skip?: [number, number][] }} o
 */
function dress(f, { mood = 0.3, hues, blades = 0.25, rows = 0.25, tall = 50, busy = 1, skip = [] }) {
  const len = /** @type {any} */ (f).len;
  let s = 2;
  while (s < len - 8) {
    const w = 13 + rand() * 7;
    const c = s + w / 2;
    if (c + w / 2 > len) break;
    s += w + 0.8;
    if (skip.some(([a, b]) => c + w / 2 > a && c - w / 2 < b)) continue;
    const kind = rand();
    if (kind < mood) {
      shop(f, c, w);
      if (rand() < 0.5) awning(f, c, w);
      if (rand() < 0.65) f.sign(c, rand() < 0.4 ? 14.7 : 18.6, 2.6, pick(SHOP_WORDS), 2.2 + rand() * 0.8, pick(hues));
    } else if (kind < mood + 0.24) door(f, c);
    else if (kind < 0.86) {
      shutter(f, c, w);
      if (rand() < 0.3) f.sign(c, 18.4, 1.4, `row${Math.floor(rand() * 10)}`, 2.6, pick(hues), { broken: rand() < 0.4 });
    } else pipes(f, c, tall);
    if (rand() < blades) f.blade(s - 0.4, 27 + rand() * 13, `blade${Math.floor(rand() * 12)}`, 3.4 + rand() * 1.8, pick(hues), { broken: rand() < 0.14 });
    else if (rand() < rows) f.blade(s - 0.4, 24 + rand() * 6, pick(['ROOMS', 'BAR', 'TEA', 'EELS', 'HOT', 'KEYS CUT', 'BATHS', 'PAWN']), 2.4, pick(hues));
    if (rand() < 0.55 * busy) pipes(f, s - 0.4, tall);
    if (rand() < 0.35 * busy) bins(f, c + (rand() - 0.5) * 4);
    for (let y = 21; y < tall; y += 14) {
      const r = rand();
      if (r < 0.34 * busy) machine(f, c + (rand() - 0.5) * w * 0.7, y + 1);
      else if (r < 0.52 * busy) balcony(f, c, y - 1);
    }
  }
  // A band of cable, held up by hope.
  if (busy > 0.4) for (let k = 0; k < 3; k++) f.bar('paint', 0, 17 + k * 0.45, 0.4, len, 16.6 + k * 0.6, 0.4, 0.14, 0x121417, { sides: 3 });
}
const SHOP_WORDS = ['OPEN', 'TEA', 'LATE', 'TEETH', 'WIRES', 'PARTS', 'RADIO', 'UMBRELLAS MENDED', 'DREAMS BOUGHT', 'GLASS EYES', 'LAUNDRY', 'YESTERDAY’S BREAD', 'NO SLEEP', 'row1', 'row4', 'row7', 'row2'];

/** Steps you see, slope you walk. */
export function steps(/** @type {Site} */ { kit }, name, x0, x1, z0, z1, /** @type {'x' | 'z'} */ rise, from, to, { open = false, color = 0x9b9c9d } = {}) {
  const n = Math.round(Math.abs(to - from) / 1.05);
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const top = from + (to - from) * (to > from ? t1 : t0);
    const low = open ? top - 0.5 : Math.min(from, to);
    if (rise === 'z') kit.span(name, x0, x1, low, top, z0 + (z1 - z0) * t0, z0 + (z1 - z0) * t1, color);
    else kit.span(name, x0 + (x1 - x0) * t0, x0 + (x1 - x0) * t1, low, top, z0, z1, color);
  }
  addSlope(x0, x1, z0, z1, rise, from, to);
}

/** Railing along x or z, with a wall behind it for clumsy feet. */
export function rail(/** @type {Site} */ { kit }, x0, z0, x1, z1, y, { solid = true, tall = 4.6, color = IRON } = {}) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 7));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const z = z0 + ((z1 - z0) * i) / n;
    kit.box('steel', x, y + tall / 2, z, 0.4, tall, 0.4, color);
  }
  for (const h of [tall, tall * 0.55]) kit.bar('steel', [x0, y + h, z0], [x1, y + h, z1], 0.2, color, { sides: 5 });
  if (solid) addSolid({ x0: Math.min(x0, x1) - 0.2, x1: Math.max(x0, x1) + 0.2, z0: Math.min(z0, z1) - 0.2, z1: Math.max(z0, z1) + 0.2, y0: y, y1: y + tall });
}

/** A post with a hooded lamp. The tube under the hood is a sign, so the water shows it back. */
function streetLamp(/** @type {Site} */ site, x, z, dx, dz, y = 0, color = 0xffc58a, power = 1.7) {
  const { kit } = site;
  kit.box('concrete', x, y + 0.5, z, 2, 1, 2, 0x77787a);
  kit.bar('steel', [x, y, z], [x, y + 21, z], 0.36, DARK, { r2: 0.24 });
  kit.bar('steel', [x, y + 21, z], [x + dx * 5, y + 22.4, z + dz * 5], 0.22, DARK, { sides: 5 });
  kit.box('steel', x + dx * 5, y + 22.4, z + dz * 5, dx ? 5 : 1.6, 0.5, dx ? 1.6 : 5, DARK);
  kit.box('paint', x + dx * 5, y + 22, z + dz * 5, dx ? 4.2 : 0.8, 0.3, dx ? 0.8 : 4.2, color, { emit: 5 });
  site.signs.push({ x: x + dx * 5, y: y + 21.9, z: z + dz * 5, nx: dx ? 0 : 1, nz: dx ? 1 : 0, text: 'tube', size: 1.1, color, both: true, power: 0.7 });
  site.lamps.push({ x: x + dx * 5, y: y + 20.5, z: z + dz * 5, ny: -1, color, reach: 44, power });
  addSolid({ x0: x - 0.6, x1: x + 0.6, z0: z - 0.6, z1: z + 0.6, y0: y, y1: y + 21 });
}

/** A market stall: counter, canvas, bulbs, things for sale. `side` faces the walkway. */
function stall(/** @type {Site} */ site, f, s, w) {
  const { kit } = site;
  const canvas = pick(CANVAS);
  f.box('wood', s, 0.1, 2.4, w, 4.6, 3.6, WOOD);
  f.box('wood', s, 4.7, 2, w + 0.8, 0.4, 4.6, 0xa58264);
  f.solid(s, 0, 0, w, 5.2, 6.4);
  for (const k of [-1, 1]) f.bar('wood', s + k * w * 0.48, 0, 6, s + k * w * 0.48, 13.2, 6, 0.25, WOOD, { sides: 5 });
  awning(f, s, w + 1.6, 15.6, 9, canvas);
  // Goods: boxes and jars in rows, a few of them glowing faintly.
  for (let i = 0; i < w * 0.9; i++) {
    const x = s - w * 0.45 + (i / (w * 0.9)) * w * 0.9;
    const h = 0.7 + rand() * 1.7;
    const glow = rand() < 0.14;
    f.box(rand() < 0.4 ? 'wood' : 'paint', x, 5.1, 2.6 + rand() * 2.6, 0.75, h, 0.9, glow ? pick([0x5fd6c0, 0xff7a4a]) : pick([0x7c4a34, 0x5d6b52, 0x8b8268, 0x3f5358, 0x9a4436]), glow ? { emit: 1.3 } : {});
  }
  for (const k of [-0.28, 0.28]) {
    const p = f.at(s + k * w, 5);
    kit.bar('paint', [p.x, f.y + 13.6, p.z], [p.x, f.y + 11.4, p.z], 0.06, 0x101010, { sides: 3 });
    kit.box('paint', p.x, f.y + 11, p.z, 0.75, 0.9, 0.75, 0xffc27a, { emit: 7 });
  }
  f.lamp(s, 10.6, 5, 0xffa050, 34, 1.5);
}

// -- Places --

function canal(/** @type {Site} */ site) {
  const { kit } = site;
  const cold = [HUES.teal, HUES.white, HUES.blue, HUES.white, HUES.red];
  for (const [x0, x1] of [[-450, -308], [-292, -128], [-112, -72]]) {
    for (const z of [-12.6, 12.6]) solidBox(site, 'concrete', x0, x1, 0, 1.5, z - 1.4, z + 1.4, 0x8b8c8c);
  }
  solidBox(site, 'concrete', -74.6, -71.8, 0, 1.5, -14, 14, 0x8b8c8c);
  dress(new Front(site, -440, -30, 0, 1, 270), { mood: 0.24, hues: cold, blades: 0.22, tall: 58 });
  dress(new Front(site, -150, -30, 0, 1, 90), { mood: 0.34, hues: cold, blades: 0.3, tall: 58 });
  dress(new Front(site, -52, 30, 0, -1, 388), { mood: 0.26, hues: cold, blades: 0.22, tall: 58 });
  // The street fronts run on past the last houses. Yards behind them, walled, so nobody walks in behind the scenery.
  solidBox(site, 'brick', -440, -408, 0, 17, 32, 63, 0x7c6a62);
  solidBox(site, 'brick', -440, -392, 0, 17, -86, -32, 0x7c6a62);
  for (let x = -430; x < -80; x += 58) {
    streetLamp(site, x, -15.8, 0, -1);
    streetLamp(site, x + 29, 15.8, 0, 1);
  }
  // Two footbridges, high enough to walk under: the canal bed is the straight way in from the Green.
  for (const [x, top] of [[-300, 11], [-120, 11]]) {
    const w = 7;
    steps(site, 'concrete', x - w, x + w, -26, -13, 'z', 0, top);
    solidBox(site, 'concrete', x - w, x + w, top - 1.6, top, -13, 13, 0x9b9c9d);
    steps(site, 'concrete', x - w, x + w, 13, 26, 'z', top, 0);
    for (const k of [-1, 1]) rail(site, x + k * w, -13, x + k * w, 13, top);
    site.covers.push({ x0: x - w, x1: x + w, z0: -13, z1: 13, y: top });
    site.lamps.push({ x, y: top - 3, z: 0, ny: -1, color: 0x9fe8dc, reach: 30, power: 0.9 });
    kit.box('paint', x, top - 1.9, 0, 0.7, 0.3, 14, 0x9fe8dc, { emit: 3.4 });
  }
  // Outfalls under the kerb, breathing.
  for (const x of [-402, -254, -186, -96]) site.vents.push({ x, y: 0.4, z: rand() < 0.5 ? -9 : 9, size: 4.4, tall: 24 });
  // A flat boat nobody has moved since the water left.
  kit.box('wood', -214, 1.1, 7, 22, 1.8, 6.4, 0x5c4a3c, { turn: 0.12, roll: 0.03 });
  kit.box('wood', -219, 4.2, 6.6, 8, 4.6, 5, 0x4a5a58, { turn: 0.12, roll: 0.03 });
  kit.box('paint', -215.2, 4.6, 6.9, 0.2, 1.6, 2.4, 0xffb870, { emit: 1.8, turn: 0.12 });
  site.lamps.push({ x: -210, y: 4.4, z: 7, nx: 1, color: WARM, reach: 26, power: 0.9 });
  addSolid({ x0: -225, x1: -203, z0: 3.4, z1: 10.6, y0: 0, y1: 2 });
  addSolid({ x0: -223, x1: -215, z0: 4, z1: 9.2, y0: 0, y1: 6.6 });
  for (const x of [-360, -230, -166, -96]) for (const o of [0, 5]) kit.hang([x + o, 44 + o, -30], [x + 14 - o, 47, 30], 7);
}

function plaza(/** @type {Site} */ site) {
  const { kit } = site;
  const hot = [HUES.amber, HUES.red, HUES.white, HUES.amber, HUES.teal];
  dress(new Front(site, -60, -30, 1, 0, 50), { mood: 0.5, hues: hot, blades: 0.5 });
  dress(new Front(site, -52, 80, 1, 0, 50), { mood: 0.5, hues: hot, blades: 0.5 });
  dress(new Front(site, 52, 80, 0, -1, 80), { mood: 0.45, hues: hot, blades: 0.4, tall: 42, skip: [[80, 200]] });
  dress(new Front(site, 90, 84, 0, -1, 38), { mood: 0.4, hues: hot, tall: 60 });
  dress(new Front(site, 90, 24, -1, 0, 60), { mood: 0.5, hues: hot, tall: 38 });
  dress(new Front(site, 90, -80, -1, 0, 56), { mood: 0.4, hues: hot, tall: 40 });
  // The wall under Upper Row: vaults, mostly shut.
  const low = [new Front(site, -60, -80, 0, 1, 30), new Front(site, 10, -80, 0, 1, 80)];
  for (const f of low) {
    for (let s = 8; s < /** @type {any} */ (f).len - 5; s += 15) {
      f.box('concrete', s - 6.6, 0, 0, 2, 18, 1.8, 0x8f9090);
      f.box('concrete', s, 15.4, 0, 12, 2.6, 1.6, 0x8f9090);
      if (rand() < 0.35) shop(f, s, 11, 0.3);
      else shutter(f, s, 11);
    }
    f.box('concrete', /** @type {any} */ (f).len / 2, 18, 0, /** @type {any} */ (f).len, 1.4, 2.2, 0xa0a1a1);
  }
  // Under the line: benches, a kiosk, light like weak tea.
  for (const z of [-40, 26]) {
    solidBox(site, 'wood', 45, 49, 1.8, 2.5, z - 7, z + 7, WOOD);
    for (const k of [-5, 5]) kit.box('concrete', 47, 0.9, z + k, 3, 1.8, 1, 0x8b8c8c);
  }
  solidBox(site, 'paint', -18, -4, 0, 11.6, 30, 40, 0x2d3b3a);
  kit.box('paint', -11, 12.2, 35, 17, 1, 13, 0x1d2123);
  site.covers.push({ x0: -19.5, x1: -2.5, z0: 28.5, z1: 41.5, y: 12.4 });
  site.shops.push({ x: -11, z: 29.4, nx: 0, nz: -1, y: 4.2, w: 12, h: 6.2, seed: 321, warm: 0.3 }, { x: -18.6, z: 35, nx: -1, nz: 0, y: 4.2, w: 8, h: 6.2, seed: 322, warm: 0.3 }, { x: -11, z: 40.6, nx: 0, nz: 1, y: 4.2, w: 12, h: 6.2, seed: 323, warm: 0.3 });
  site.lamps.push({ x: -11, y: 7, z: 27, nz: -1, color: 0xffa860, reach: 40, power: 1.5 }, { x: -21, y: 7, z: 35, nx: -1, color: 0xffa860, reach: 34, power: 1.1 }, { x: -11, y: 7, z: 43, nz: 1, color: 0xffa860, reach: 40, power: 1.5 });
  hangSign(site, { x: -11, y: 14.6, z: 29, nx: 0, nz: -1, text: 'YESTERDAY’S BREAD', size: 1.8, color: HUES.white });
  for (const [x, z] of [[-34, -44], [70, 52], [66, -52], [-30, 58]]) {
    kit.box('steel', x, 0.18, z, 7, 0.2, 5, 0x2b2e31);
    site.vents.push({ x, y: 0.3, z, size: 6, tall: 34 });
  }
  streetLamp(site, -44, -66, 1, 0);
  streetLamp(site, 76, 66, -1, 0);
  streetLamp(site, -40, 14, 1, 0);
}

/** Names on the rooflines, on scaffolds, for people arriving by night. */
function rooflines(/** @type {Site} */ site) {
  const { kit } = site;
  for (const [text, x, y, z, nx, nz, size, color, broken] of /** @type {[string, number, number, number, number, number, number, number, boolean][]} */ ([
    ['NO SLEEP', -104, 66, -33, 0, 1, 10, HUES.red, true],
    ['row3', -6, 69, 83, 0, -1, 11, HUES.amber, false],
    ['BATHS', 93, 60, -66, -1, 0, 10, HUES.teal, false],
    ['row9', 93, 53, 54, -1, 0, 8, HUES.white, false],
    ['UMBRELLAS MENDED', -250, 118, 34, 0, -1, 9, HUES.teal, false],
    ['row6', 4, 58, 336, 0, 1, 9, HUES.rose, false],
  ])) {
    const { w, h } = signSize(text, size);
    hangSign(site, { x, y, z, nx, nz, text, size, color, broken }, 74, 2.2);
    for (let k = -0.5; k <= 0.51; k += 0.25) {
      const px = x + nz * w * k - nx * 1.4;
      const pz = z + nx * w * k - nz * 1.4;
      kit.bar('steel', [px, y - h / 2 - 16, pz], [px, y + h / 2 + 1, pz], 0.35, DARK, { sides: 5 });
    }
    for (const k of [-0.5, 0.5]) kit.box('steel', x - nx, y + h * k, z - nz, nx ? 0.5 : w + 2, 0.5, nx ? w + 2 : 0.5, DARK);
  }
  // Too far to read, close enough to colour the rain.
  for (const [text, x, y, z, nx, nz, size, color] of /** @type {[string, number, number, number, number, number, number, number][]} */ ([
    ['blade4', 254, 250, -258, 0, 1, 26, HUES.red], ['blade7', 224, 190, -296, -1, 0, 22, HUES.teal], ['blade2', -66, 262, -170, 0, 1, 15, HUES.amber],
    ['one2', 224, 330, -296, -1, 0, 44, HUES.white], ['blade10', -134, 262, -170, 0, 1, 15, HUES.amber],
  ])) site.signs.push({ x, y, z, nx, nz, text, size, color, power: 1.3 });
}

function market(/** @type {Site} */ site) {
  const { kit } = site;
  const hot = [HUES.amber, HUES.red, HUES.amber, HUES.white, HUES.rose, HUES.teal];
  const west = new Front(site, -52, 228, 1, 0, 148);
  const east = new Front(site, -28, 80, -1, 0, 110);
  const southWest = new Front(site, -8, 330, 1, 0, 102);
  const southEast = new Front(site, 16, 228, -1, 0, 102);
  dress(west, { mood: 0.2, hues: hot, blades: 0.5, busy: 1.3, skip: [] });
  dress(east, { mood: 0.42, hues: hot, blades: 0.4, busy: 1.3, tall: 52 });
  dress(southWest, { mood: 0.42, hues: hot, blades: 0.45, busy: 1.3, tall: 56 });
  dress(southEast, { mood: 0.25, hues: hot, blades: 0.45, busy: 1.2, tall: 44 });
  dress(new Front(site, -8, 228, 0, -1, 44), { mood: 0.5, hues: hot, blades: 0.4, busy: 1.2 });
  for (const s of [48, 66, 84, 104, 122]) stall(site, west, s, 12 + rand() * 3);
  for (const s of [14, 33, 52, 74]) stall(site, southEast, s, 12 + rand() * 3);
  // Overhead: cable, washing lines, strings of bulbs.
  for (let z = 88; z < 188; z += 9) kit.hang([-52, 26 + rand() * 24, z], [-28, 28 + rand() * 22, z + (rand() - 0.5) * 16], 3 + rand() * 3, 0.1 + rand() * 0.1);
  for (let z = 234; z < 326; z += 8) kit.hang([-8, 24 + rand() * 20, z], [16, 24 + rand() * 20, z + (rand() - 0.5) * 14], 3 + rand() * 3, 0.1 + rand() * 0.1);
  const string = (/** @type {number[]} */ a, /** @type {number[]} */ b) => {
    kit.hang(a, b, 3.2, 0.07, 0x101214, 8);
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * 3.2 - 0.5, a[2] + (b[2] - a[2]) * t];
      kit.box('paint', p[0], p[1], p[2], 0.55, 0.8, 0.55, 0xffb866, { emit: 4.5 });
    }
    site.lamps.push({ x: (a[0] + b[0]) / 2, y: a[1] - 4, z: (a[2] + b[2]) / 2, color: 0xff9a4a, reach: 28, power: 0.55 });
  };
  string([-52, 21, 104], [-28, 21, 112]);
  string([-52, 21, 146], [-28, 21, 138]);
  string([-8, 20, 316], [16, 21, 308]);
  string([-8, 21, 262], [16, 20, 270]);
  string([-50, 21, 210], [-10, 22, 226]);
  for (const [x, z] of [[-37, 96], [-33, 164], [4, 250], [-1, 296], [-30, 212]]) site.vents.push({ x, y: 0.2, z, size: 5, tall: 30 });
  // The gate, where the road from nowhere arrives.
  dress(new Front(site, -60, 452, 1, 0, 122), { mood: 0.16, hues: [HUES.white, HUES.teal], blades: 0.2 });
  dress(new Front(site, 70, 330, -1, 0, 112), { mood: 0.16, hues: [HUES.white, HUES.amber], blades: 0.2 });
  dress(new Front(site, -60, 330, 0, 1, 52), { mood: 0.4, hues: hot, blades: 0.5 });
  dress(new Front(site, 16, 330, 0, 1, 54), { mood: 0.4, hues: hot, blades: 0.4, tall: 42 });
  streetLamp(site, -30, 372, 1, 0);
  streetLamp(site, 56, 400, -1, 0);
}

function avenue(/** @type {Site} */ site) {
  const cold = [HUES.teal, HUES.blue, HUES.white, HUES.red];
  dress(new Front(site, 90, -24, 0, 1, 350), { mood: 0.2, hues: cold, blades: 0.24, tall: 48, busy: 0.7 });
  dress(new Front(site, 440, 24, 0, -1, 350), { mood: 0.2, hues: cold, blades: 0.24, tall: 48, busy: 0.7 });
  for (let x = 128; x < 440; x += 70) {
    streetLamp(site, x, -17, 0, 1, 0, 0xbfe6ea, 1.3);
    streetLamp(site, x + 35, 17, 0, -1, 0, 0xbfe6ea, 1.3);
  }
  for (const x of [150, 262, 350]) site.vents.push({ x, y: 0.2, z: rand() * 16 - 8, size: 7, tall: 40 });
}

function upperRow(/** @type {Site} */ site) {
  const { kit } = site;
  const cool = [HUES.blue, HUES.white, HUES.rose, HUES.teal];
  for (const t of TERRACE) {
    kit.span('concrete', t.x0, t.x1, 0, UPPER, t.z0, t.z1, 0x86878a);
    addSolid({ x0: t.x0, x1: t.x1, z0: t.z0, z1: t.z1, y0: 0, y1: UPPER });
  }
  const s = STAIRS_UP;
  steps(site, 'concrete', s.x0, s.x1, s.z0, s.z1, 'z', UPPER, 0);
  for (const x of [s.x0 + 0.4, -10, s.x1 - 0.4]) {
    for (let i = 0; i < 4; i++) {
      const a = i / 4;
      const b = (i + 1) / 4;
      kit.bar('steel', [x, UPPER * (1 - a) + 4, s.z0 + 40 * a], [x, UPPER * (1 - b) + 4, s.z0 + 40 * b], 0.24, IRON);
      kit.bar('steel', [x, UPPER * (1 - b), s.z0 + 40 * b], [x, UPPER * (1 - b) + 4, s.z0 + 40 * b], 0.2, IRON, { sides: 5 });
    }
  }
  rail(site, -60, -80.6, -30, -80.6, UPPER);
  rail(site, 10, -80.6, 90, -80.6, UPPER);
  rail(site, -59.6, -120, -59.6, -80.6, UPPER);
  rail(site, 89.6, -120, 89.6, -80.6, UPPER);
  rail(site, -30, -120, -30, -80.6, UPPER);
  rail(site, 10, -120, 10, -80.6, UPPER);
  const north = new Front(site, -170, -156, 0, 1, 276, UPPER);
  dress(north, { mood: 0.2, hues: cool, blades: 0.2, tall: 44, busy: 0.9, skip: [[136, 166]] });
  dress(new Front(site, -60, -120, 0, -1, 90, UPPER), { mood: 0.2, hues: cool, blades: 0.2, tall: 34 });
  for (const x of [-138, -74, 52]) streetLamp(site, x, -124, 0, -1, UPPER, 0xcfe0ea, 1.1);
  streetLamp(site, 40, -84, 0, -1, UPPER, 0xffc58a, 1.4);
  for (const x of [30, 62]) {
    solidBox(site, 'wood', x - 6, x + 6, UPPER + 1.8, UPPER + 2.5, -88, -85, WOOD);
    for (const k of [-4, 4]) kit.box('concrete', x + k, UPPER + 0.9, -86.5, 1, 1.8, 2.4, 0x8b8c8c);
  }
  site.vents.push({ x: -96, y: UPPER + 0.2, z: -140, size: 5, tall: 26 }, { x: 74, y: UPPER + 0.2, z: -142, size: 5, tall: 26 });
  // Down to the water again, by the narrow way.
  steps(site, 'concrete', -170, -150, -120, -66, 'z', UPPER, 0);
  const left = new Front(site, -170, -30, 1, 0, 90);
  const right = new Front(site, -150, -120, -1, 0, 90);
  for (const f of [left, right]) for (let k = 6; k < 84; k += 9) if (rand() < 0.6) pipes(f, k, 54);
  door(left, 16, true);
  right.blade(72, 31, 'blade3', 4.4, HUES.rose);
  cageLamp(right, 30, 38);
  for (let z = -112; z < -36; z += 12) kit.hang([-170, 40 + rand() * 16, z], [-150, 42 + rand() * 14, z + 6], 3, 0.14);
}

function line(/** @type {Site} */ site) {
  const { kit } = site;
  const { x, y, half } = RAIL;
  for (let z = -440; z < 440; z += 80) {
    kit.span('concrete', x - half, x + half, y - 4, y, z, z + 80, 0x7d7e80);
    for (const k of [-1, 1]) kit.span('concrete', x + k * half - 0.6, x + k * half + 0.6, y, y + 3.4, z, z + 80, 0x8a8b8c);
    for (const k of [-3, 3]) kit.span('steel', x + k - 0.3, x + k + 0.3, y, y + 0.6, z, z + 80, 0x8f959a);
  }
  addSolid({ x0: x - half, x1: x + half, z0: -440, z1: 440, y0: y - 4, y1: y });
  for (const k of [-1, 1]) addSolid({ x0: x + k * half - 0.6, x1: x + k * half + 0.6, z0: -440, z1: 440, y0: y - 4, y1: y + 3.4 });
  site.covers.push({ x0: x - half, x1: x + half, z0: -440, z1: 440, y });
  for (let z = -420; z <= 420; z += 56) {
    const ground = z > -90 && z < 80 ? 0 : z > 330 ? 0 : z < -80 && z > -156 ? UPPER : 40;
    kit.span('concrete', x - 3.6, x + 3.6, ground, y - 9, z - 4, z + 4, 0x7a7b7d);
    kit.span('concrete', x - 7.4, x + 7.4, y - 9, y - 4, z - 3.4, z + 3.4, 0x7a7b7d);
    addSolid({ x0: x - 3.6, x1: x + 3.6, z0: z - 4, z1: z + 4, y0: ground, y1: y - 4 });
    if (ground === 40) continue;
    // Stencilled numbers, and rust where the rain runs down.
    kit.box('paint', x, ground + 9, z + 4.05, 3.4, 2, 0.08, 0xb06a2a);
    for (const k of [-14, 14]) {
      if (z + k > 90 && z < 300) continue;
      kit.box('paint', x, y - 4.3, z + k, 1.4, 0.5, 9, SODIUM, { emit: 5.5 });
      site.signs.push({ x: x - 0.9, y: y - 4.4, z: z + k, nx: -1, nz: 0, text: 'tube', size: 2.1, color: SODIUM, power: 0.8 }, { x: x + 0.9, y: y - 4.4, z: z + k, nx: 1, nz: 0, text: 'tube', size: 2.1, color: SODIUM, power: 0.8 });
      site.lamps.push({ x, y: y - 7, z: z + k, ny: -1, color: SODIUM, reach: 78, power: 3.4 });
      site.lamps.push({ x, y: 14 + ground, z: z + k, color: SODIUM, reach: 36, power: 0.5 });
    }
  }
}

function parapet(/** @type {Site} */ site, r, y, gaps = /** @type {{ side: string, a: number, b: number }[]} */ ([])) {
  for (const side of ['n', 's', 'w', 'e']) {
    const alongX = side === 'n' || side === 's';
    const fixed = side === 'n' ? r.z0 : side === 's' ? r.z1 : side === 'w' ? r.x0 : r.x1;
    let from = alongX ? r.x0 : r.z0;
    const end = alongX ? r.x1 : r.z1;
    for (const g of [...gaps.filter((k) => k.side === side).sort((a, b) => a.a - b.a), { a: end, b: end }]) {
      if (g.a > from) {
        const inward = side === 'n' || side === 'w' ? 1 : 0;
        const a = fixed - (inward ? 0 : 1.4);
        if (alongX) solidBox(site, 'concrete', from, g.a, y, y + 3.6, a, a + 1.4, 0x8a8b8c);
        else solidBox(site, 'concrete', a, a + 1.4, y, y + 3.6, from, g.a, 0x8a8b8c);
      }
      from = g.b;
    }
  }
}

function tank(/** @type {Site} */ { kit }, x, z, y, s = 1) {
  for (const [a, b] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) kit.bar('steel', [x + a * s, y, z + b * s], [x + a * s, y + 8 * s, z + b * s], 0.35, DARK, { sides: 5 });
  kit.bar('wood', [x, y + 8 * s, z], [x, y + 18 * s, z], 5 * s, 0x6d5644, { sides: 14, caps: true });
  kit.bar('steel', [x, y + 18 * s, z], [x, y + 21 * s, z], 5.3 * s, DARK, { sides: 14, r2: 0.4 });
  addSolid({ x0: x - 4 * s, x1: x + 4 * s, z0: z - 4 * s, z1: z + 4 * s, y0: y, y1: y + 18 * s });
}

function roofs(/** @type {Site} */ site) {
  const { kit } = site;
  const plan = (/** @type {string} */ name) => /** @type {any} */ (BUILDINGS.find((b) => b.name === name));
  const n = plan('roof-n');
  const s = plan('roof-s');
  const v = plan('view');
  for (const [r, y] of [[n, ROOF], [s, ROOF], [v, VIEW_ROOF]]) kit.span('concrete', r.x0, r.x1, y - 0.5, y + 0.06, r.z0, r.z1, 0x5d5e61);
  parapet(site, n, ROOF, [{ side: 'w', a: -124, b: -118 }, { side: 's', a: 150, b: 158 }]);
  parapet(site, s, ROOF, [{ side: 'n', a: 150, b: 158 }, { side: 'w', a: 24, b: 84 }]);
  parapet(site, v, VIEW_ROOF, [{ side: 'e', a: 86, b: 96 }]);
  rail(site, 110.4, 24, 110.4, 84, ROOF);

  // Iron stairs from the end of Upper Row.
  steps(site, 'steel', 118, 130, -150, -124, 'z', 40, UPPER, { open: true, color: 0x7a8086 });
  solidBox(site, 'steel', 106, 130, 39.2, 40, -156, -150, 0x7a8086);
  steps(site, 'steel', 106, 117, -150, -124, 'z', 40, ROOF, { open: true, color: 0x7a8086 });
  solidBox(site, 'steel', 106, 130, ROOF - 0.8, ROOF, -124, -118, 0x7a8086);
  rail(site, 106, -118, 130, -118, ROOF);
  rail(site, 106, -156, 106, -150, 40);
  for (const [x, y0, y1] of [[118, 40, 20], [130, 40, 20], [106, 40, 60], [117, 40, 60]]) kit.bar('steel', [x, y0 + 4, -150], [x, y1 + 4, -124], 0.2, IRON);
  for (const [x, z, y] of [[106.4, -155.6, 40], [117.4, -150, 40], [106.4, -118.6, ROOF], [117.4, -124, ROOF]]) kit.bar('steel', [x, UPPER, z], [x, y, z], 0.4, DARK);
  site.lamps.push({ x: 112, y: 50, z: -136, color: HUES.teal, reach: 34, power: 0.5 });
  const lampAt = (x, y, z, color = WARM, reach = 34, power = 1) => {
    kit.box('paint', x, y, z, 1, 1.1, 1, color, { emit: 5 });
    site.lamps.push({ x, y, z, color, reach, power });
  };
  lampAt(129, 34, -137, HUES.white, 30);
  lampAt(129, 74, -121, WARM, 34);

  // North roof: tanks, washing, someone's pigeon loft.
  tank(site, 176, -140, ROOF, 1.2);
  tank(site, 178, -48, ROOF);
  solidBox(site, 'brick', 138, 152, ROOF, ROOF + 14, -86, -70, 0xb09a90);
  kit.box('paint', 145, ROOF + 6.4, -69.6, 7, 12.6, 0.3, 0x3b2f2a);
  lampAt(150.4, ROOF + 13, -69, WARM, 36, 1.2);
  for (let i = 0; i < 3; i++) {
    kit.bar('steel', [160, ROOF, -110 + i * 16], [160, ROOF + 9, -110 + i * 16], 0.2, DARK, { sides: 5 });
    if (i) kit.hang([160, ROOF + 8.6, -126 + i * 16], [160, ROOF + 8.6, -110 + i * 16], 1, 0.06);
    if (i) for (let k = 0; k < 5; k++) kit.box('paint', 160, ROOF + 6, -123 + i * 16 + k * 2.6 - 1, 0.1, 3.6 - rand(), 2.1, pick([0x7e868a, 0x6b4038, 0x8c8468, 0x455a63]));
  }
  // The bridge over the avenue.
  solidBox(site, 'steel', 150, 158, ROOF - 1.2, ROOF, -24, 24, 0x6f757b);
  rail(site, 150, -24, 150, 24, ROOF);
  rail(site, 158, -24, 158, 24, ROOF);
  for (const z of [-20, -6, 8, 22]) kit.bar('steel', [150, ROOF - 1, z], [158, ROOF - 1, z], 0.4, DARK, { sides: 5 });
  site.covers.push({ x0: 150, x1: 158, z0: -24, z1: 24, y: ROOF });
  lampAt(154, ROOF - 2, 0, HUES.teal, 40, 0.9);

  // South roof, then two more flights to the place with the sofa.
  solidBox(site, 'paint', 160, 178, ROOF, ROOF + 8, 60, 74, 0x70757a);
  for (const k of [0, 1]) kit.bar('steel', [165 + k * 8, ROOF + 8, 67], [165 + k * 8, ROOF + 8.6, 67], 3, 0x24272a, { sides: 16, caps: true });
  site.vents.push({ x: 165, y: ROOF + 8.6, z: 67, size: 5, tall: 26 }, { x: 173, y: ROOF + 8.6, z: 67, size: 5, tall: 26 });
  tank(site, 172, 138, ROOF);
  lampAt(134, ROOF + 12, 110, WARM, 40, 1.1);
  kit.bar('steel', [134, ROOF, 110], [134, ROOF + 12, 110], 0.25, DARK);
  steps(site, 'steel', 111, 121, 96, 126, 'z', ROOF, 84, { open: true, color: 0x7a8086 });
  solidBox(site, 'steel', 111, 132, 83.2, 84, 126, 134, 0x7a8086);
  steps(site, 'steel', 122, 132, 96, 126, 'z', VIEW_ROOF, 84, { open: true, color: 0x7a8086 });
  solidBox(site, 'steel', 110, 132, VIEW_ROOF - 0.8, VIEW_ROOF, 86, 96, 0x7a8086);
  rail(site, 111, 134, 132, 134, 84);
  rail(site, 132, 126, 132, 134, 84);
  rail(site, 132, 86, 132, 96, VIEW_ROOF);
  rail(site, 110, 86, 132, 86, VIEW_ROOF);
  for (const x of [121.4, 132]) kit.bar('steel', [x, ROOF, 126], [x, x > 130 ? VIEW_ROOF : 84, 126], 0.4, DARK);
  for (const [x, a, b] of [[121, ROOF, 84], [132, VIEW_ROOF, 84], [122, VIEW_ROOF, 84]]) kit.bar('steel', [x, a + 4, 96], [x, b + 4, 126], 0.2, IRON);

  // The view. A sofa, a crate, a lamp on an extension lead.
  const y = VIEW_ROOF;
  solidBox(site, 'paint', 62, 67, y, y + 2, 98, 114, 0x5a2f2a);
  kit.span('paint', 65.6, 68.4, y, y + 5, 97.4, 114.6, 0x4e2925);
  for (const z of [97.2, 113.4]) kit.span('paint', 62, 67.4, y, y + 3.4, z, z + 1.4, 0x4e2925);
  addSolid({ x0: 65.6, x1: 68.4, z0: 97, z1: 115, y0: y, y1: y + 5 });
  solidBox(site, 'wood', 57.4, 60, y, y + 1.9, 103, 108, WOOD);
  kit.box('paint', 58.6, y + 2.5, 104.4, 0.8, 1.2, 0.8, 0xffb060, { emit: 4 });
  site.lamps.push({ x: 58.6, y: y + 4, z: 105, color: 0xff9a4a, reach: 24, power: 0.9 });
  for (const [a, b] of [[[54, y + 12, 86], [54, y + 12, 148]], [[54, y + 12, 148], [106, y + 12, 148]]]) {
    kit.bar('wood', [b[0], y, b[2]], b, 0.25, WOOD, { sides: 5 });
    kit.bar('wood', [a[0], y, a[2]], a, 0.25, WOOD, { sides: 5 });
    kit.hang(a, b, 3, 0.06, 0x101214, 14);
    for (let i = 1; i < 14; i++) {
      const t = i / 14;
      kit.box('paint', a[0] + (b[0] - a[0]) * t, y + 11.5 - Math.sin(t * Math.PI) * 3, a[2] + (b[2] - a[2]) * t, 0.5, 0.75, 0.5, 0xffb866, { emit: 3.4 });
    }
    site.lamps.push({ x: (a[0] + b[0]) / 2, y: y + 9, z: (a[2] + b[2]) / 2, color: 0xff9a4a, reach: 40, power: 0.7 });
  }
  tank(site, 98, 138, y, 0.9);
  kit.bar('steel', [100, y, 104], [100, y + 34, 104], 0.4, DARK, { r2: 0.12 });
  for (const h of [20, 26, 31]) kit.bar('steel', [100 - (36 - h) * 0.4, y + h, 104], [100 + (36 - h) * 0.4, y + h, 104], 0.12, DARK, { sides: 4 });
}

/** @param {Site} site */
export function buildStreets(site) {
  for (const b of BUILDINGS) {
    const inset = (b.taper ?? 0) * 0.5;
    const w = (b.x1 - b.x0) * inset * 0.25;
    addSolid({ x0: b.x0 + w, x1: b.x1 - w, z0: b.z0 + w, z1: b.z1 - w, y0: b.y0, y1: b.h });
    if (b.y0 === 0) site.covers.push({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y: Math.min(b.h, 139) });
  }
  canal(site);
  plaza(site);
  rooflines(site);
  market(site);
  avenue(site);
  upperRow(site);
  line(site);
  roofs(site);
}
export { HUES, Front, dress, shop, awning, streetLamp };
