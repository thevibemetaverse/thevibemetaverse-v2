// @ts-check
/**
 * The houses people have built, as the server tells it. Your own edits show at once and are taken back if refused.
 * Bus: `build:changed {lot, house}` · `power:changed {lot, house, power}` · `build:refused {why}`
 */
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { env } from './env.js';
import { House, houses } from './build-house.js';
import { home, mayBuild } from './land.js';
import { material } from './materials.js';
import { LOT, LOTS, lampOf } from '../shared/land.js';
import { priceOf } from '../shared/tokens.js';
import { SHAPE_CELL, SHAPE_SIDE, decodeBuild, fromBase64, inTheWay, onLot } from '../shared/pieces.js';

/** @typedef {import('../shared/pieces.js').Piece} Piece */

/** @type {Map<number, House>} */
export const sites = new Map();
/** Lot → who may build there besides its owner, [pid, name]. @type {Map<number, Array<[string, string]>>} */
export const crews = new Map();

const wire = (/** @type {Piece} */ p) => [p.t, p.m, Math.round(p.x * 16), Math.round(p.y * 16), Math.round(p.z * 16), p.turn, p.tint];
const unwire = (/** @type {number[]} */ a) => ({ t: a[0], m: a[1], x: a[2] / 16, y: a[3] / 16, z: a[4] / 16, turn: a[5], tint: a[6] });

/** Sent, not answered yet: number → what was drawn. @type {Map<number, { lot: number, slots: number[], ps: Piece[] }>} */
const waiting = new Map();
let serial = 0;
/** What those will cost, if they are let stand. */
export const owing = () => {
  let sum = 0;
  for (const w of waiting.values()) for (const p of w.ps) sum += priceOf(p.t, p.m);
  return sum;
};

const HALF = LOT / 2;
/** How far off the lot its crew can still work on it. */
const CREW_ROOM = 90;

/** What you are to a house. Crew change anything, guests add. @param {House} h @returns {'owner' | 'crew' | 'guest'} */
export const roleAt = (h) => (h.lot === home.lot ? 'owner' : crews.get(h.lot)?.some(([pid]) => pid === state.wallet.pid) ? 'crew' : 'guest');

/** The house you can build on from here: the one whose lot you're standing on, or else your own. */
export function siteHere() {
  const own = home.lit ? sites.get(home.lot) : undefined;
  const p = state.player?.position;
  if (!p) return own ?? null;
  const off = (/** @type {House} */ h) => Math.max(Math.abs(h.at.x - p.x), Math.abs(h.at.z - p.z));
  if (own && off(own) <= HALF) return own;
  for (const h of sites.values()) if (h !== own && off(h) <= HALF) return h;
  for (const h of sites.values()) if (h !== own && off(h) <= CREW_ROOM && roleAt(h) === 'crew') return h;
  return own ?? null;
}
/** Whether you may put this down here. @param {House} h @param {Piece} p in lot axes */
export function allowed(h, p) {
  const role = roleAt(h);
  if (role === 'owner') return mayBuild(h.at.x + p.x, h.at.z + p.z);
  const lamp = lampOf(h.lot);
  return onLot(p) && (role === 'crew' || !inTheWay(h.structure, p, { x: lamp.x - h.at.x, z: lamp.z - h.at.z }));
}

const mine = (/** @type {House} */ h, /** @type {number} */ i) => h.guests.get(i)?.pid === state.wallet.pid;
/** Whether you may change or take these. A guest: their own, and never bringing anyone else's down with it. @param {House} h @param {number[]} ids */
export const yours = (h, ids) => roleAt(h) !== 'guest' || (ids.every((i) => mine(h, i)) && h.structure.falls(ids).every((i) => mine(h, i)));
/** Whether you may plug this in. @param {House} h @param {number} slot */
export const mayWire = (h, slot) => roleAt(h) !== 'guest' || mine(h, slot);

/** @param {House} h @param {Piece[]} ps @param {number[]} [want] slots to use again @returns {number[]} where they went */
export function addPieces(h, ps, want) {
  const s = h.structure;
  const guest = roleAt(h) === 'guest';
  const me = { pid: state.wallet.pid, name: '' };
  const slots = ps.map((p, i) => {
    let slot = want?.[i];
    if (slot === undefined || s.pieces[slot]) slot = s.free.at(-1) ?? s.pieces.length;
    h.add(p, slot);
    if (guest) h.guests.set(slot, me);
    return slot;
  });
  const k = (serial = (serial % 1e6) + 1);
  waiting.set(k, { lot: h.lot, slots, ps });
  sendNet({ type: 'piece_add', lot: h.lot, k, ps: ps.map(wire), s: slots });
  return slots;
}

/** @param {House} h @param {number[]} ids @returns {number[]} what came down with them */
export function removePieces(h, ids) {
  sendNet({ type: 'piece_del', lot: h.lot, ids });
  return h.remove(ids);
}
/** @param {House} h @param {number} id @param {number} tint */
export function paintPiece(h, id, tint) {
  const p = h.pieces[id];
  if (!p || p.tint === tint) return;
  h.repaint(id, tint);
  sendNet({ type: 'piece_paint', lot: h.lot, id, m: p.m, tint });
}
/** @param {House} h @param {number} a @param {number} b @param {number} slack */
export const addWire = (h, a, b, slack) => sendNet({ type: 'wire_add', lot: h.lot, a, b, slack: Math.round(slack) });
/** @param {House} h @param {number} i */
export const cutWire = (h, i) => sendNet({ type: 'wire_del', lot: h.lot, i });
/** @param {House} h @param {number} id @param {boolean} open */
export function moveDoor(h, id, open) {
  h.setDoor(id, open);
  if (h.lot >= 0) sendNet({ type: 'door', lot: h.lot, id, open });
}
/** @param {string} id a player near you */
export const letIn = (id) => sendNet({ type: 'crew_add', id });

/** @param {string} pid someone you let in before */
export const takeBack = (pid) => sendNet({ type: 'crew_del', pid });

export function initBuildStore() {
  onNet('build', (msg) => {
    const l = LOTS[msg.lot];
    if (!l || !state.scene) return;
    sites.get(msg.lot)?.dispose();
    const wires = Array.isArray(msg.wires) ? msg.wires : [];
    const h = new House(state.scene, { pieces: decodeBuild(msg.build), wires }, { x: l.x, z: l.z, lot: msg.lot });
    sites.set(msg.lot, h);
    crews.set(msg.lot, msg.crew ?? []);
    for (const [pid, name, ids] of msg.guests ?? []) for (const id of ids) h.guests.set(id, { pid, name });
    for (const id of msg.doors ?? []) h.setDoor(id, true, false);
    drawSkyline();
    emit('build:site', { lot: msg.lot, house: h });
  });
  onNet('build_far', ({ lot }) => {
    sites.get(lot)?.dispose();
    sites.delete(lot);
    drawSkyline();
  });
  // A new connection starts from nothing: the server sends everything again.
  on('net:close', () => waiting.clear());

  onNet('piece_add', (msg) => {
    const h = sites.get(msg.lot);
    if (!h) return;
    const mine = msg.by === state.localPlayerId ? waiting.get(msg.k) : undefined;
    /** @type {Array<[number, Piece]>} */
    const fresh = [];
    if (mine) {
      waiting.delete(msg.k);
      const kept = new Set(msg.ids);
      const strays = mine.slots.filter((s) => !kept.has(s));
      if (strays.length) h.remove(strays.filter((s) => h.pieces[s]));
    }
    msg.ids.forEach((/** @type {number} */ id, /** @type {number} */ i) => {
      const p = unwire(msg.ps[i]);
      const here = h.pieces[id];
      if (here && here.t === p.t && here.x === p.x && here.y === p.y && here.z === p.z) return;
      if (here) h.remove([id]);
      fresh.push([id, p]);
    });
    for (const [id, p] of fresh) h.add(p, id, !mine);
    if (msg.guest) for (const id of msg.ids) h.guests.set(id, { pid: msg.guest[0], name: msg.guest[1] });
  });
  onNet('piece_no', ({ k, why }) => {
    const w = waiting.get(k);
    waiting.delete(k);
    const h = w && sites.get(w.lot);
    if (h) h.remove([], w.slots.filter((s) => h.pieces[s]));
    emit('build:refused', { why });
  });
  onNet('piece_del', ({ lot, ids, fell }) => {
    const h = sites.get(lot);
    if (h) h.remove(ids.filter((/** @type {number} */ i) => h.pieces[i]), fell.filter((/** @type {number} */ i) => h.pieces[i]));
  });
  onNet('piece_paint', ({ lot, id, tint }) => sites.get(lot)?.repaint(id, tint));
  onNet('wire_add', ({ lot, i, w, by }) => {
    const h = sites.get(lot);
    if (!h) return;
    h.wire(w, i);
    if (by === state.localPlayerId) emit('build:wired', { house: h, i });
  });
  onNet('wire_del', ({ lot, i }) => sites.get(lot)?.unwire(i));
  onNet('door', ({ lot, id, open }) => sites.get(lot)?.setDoor(id, open));
  onNet('crew', ({ lot, crew }) => {
    const mayI = (/** @type {Array<[string, string]>} */ list = []) => list.some(([pid]) => pid === state.wallet.pid);
    const news = !mayI(crews.get(lot)) && mayI(crew) && lot !== home.lot;
    crews.set(lot, crew);
    emit('crew', { lot, news });
  });
  onNet('shapes', ({ list }) => {
    for (const [lot, shape, lit] of list) shapes.set(lot, { h: fromBase64(shape), lit });
    drawSkyline();
  });
}

// ── The skyline ───────────────────────────────────────────────

/** @type {Map<number, { h: Uint8Array, lit: number }>} */
const shapes = new Map();
const MAX_BOXES = 5000;
/** @type {THREE.InstancedMesh | null} */
let skyline = null;
const glow = { value: 0 };
const m = new THREE.Matrix4();
const c = new THREE.Color();

/** Every house too far away to have pieces, as one mesh: rows of equal height joined into long blocks, windows in the shader. */
function drawSkyline() {
  if (!skyline) {
    if (!shapes.size || !state.scene) return;
    const base = material('plaster');
    const mat = /** @type {THREE.MeshStandardMaterial} */ (base.clone());
    mat.onBeforeCompile = (shader, renderer) => {
      base.onBeforeCompile(shader, renderer);
      shader.uniforms.uGlow = glow;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLit;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = vec2(instanceColor.b * 8.0, instanceColor.r);');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLit;\nuniform float uGlow;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          #include <emissivemap_fragment>
          vec2 at = vec2(facing.x * facing.x > 0.5 ? vLoad.z : vLoad.x, vLoad.y - 2.0) / vec2(8.0, 18.0);
          vec2 cell = floor(at);
          vec2 q = abs(fract(at) - vec2(0.5, 0.52));
          float pane = step(q.x, 0.3) * step(q.y, 0.24) * step(abs(facing.y), 0.5);
          float home = fract(sin(dot(cell, vec2(12.99, 78.23)) + floor(vLoad.x / 128.0) * 3.7) * 43758.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.04, 0.05), pane);
          totalEmissiveRadiance += vec3(1.0, 0.66, 0.36) * pane * step(home, vLit.x) * uGlow * 1.3;`);
    };
    mat.customProgramCacheKey = () => `${base.customProgramCacheKey()}:skyline`;
    skyline = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5), mat, MAX_BOXES);
    skyline.name = 'skyline';
    skyline.frustumCulled = false; // spread all around the player
    skyline.setColorAt(0, c.set(1, 1, 1));
    state.scene.add(skyline);
  }
  let n = 0;
  for (const [lot, { h, lit }] of shapes) {
    if (sites.has(lot) || h.length < SHAPE_SIDE * SHAPE_SIDE) continue;
    const l = LOTS[lot];
    const used = new Uint8Array(h.length);
    const tone = 0.5 + ((lot * 37) % 10) / 24;
    for (let j = 0; j < SHAPE_SIDE; j++) {
      for (let i = 0; i < SHAPE_SIDE; i++) {
        const top = h[j * SHAPE_SIDE + i];
        if (top < 2 || used[j * SHAPE_SIDE + i] || n >= MAX_BOXES) continue;
        // Grow right, then down.
        let w = 1;
        while (i + w < SHAPE_SIDE && h[j * SHAPE_SIDE + i + w] === top && !used[j * SHAPE_SIDE + i + w]) w++;
        let d = 1;
        const row = (/** @type {number} */ k) => { for (let q = 0; q < w; q++) if (h[k * SHAPE_SIDE + i + q] !== top || used[k * SHAPE_SIDE + i + q]) return false; return true; };
        while (j + d < SHAPE_SIDE && row(j + d)) d++;
        for (let a = 0; a < d; a++) used.fill(1, (j + a) * SHAPE_SIDE + i, (j + a) * SHAPE_SIDE + i + w);
        const [x, z] = [(i - SHAPE_SIDE / 2) * SHAPE_CELL, (j - SHAPE_SIDE / 2) * SHAPE_CELL];
        skyline.setMatrixAt(n, m.makeScale(w * SHAPE_CELL, top * 2, d * SHAPE_CELL).setPosition(l.x + x, 0, l.z + z));
        skyline.setColorAt(n++, c.setRGB(tone, tone * 0.96, lit / 8));
      }
    }
  }
  skyline.count = n;
  skyline.visible = n > 0;
  skyline.instanceMatrix.needsUpdate = true;
  if (skyline.instanceColor) skyline.instanceColor.needsUpdate = true;
}

export function updateBuildStore() {
  glow.value = Math.max(env.night, env.golden * 0.5);
}
export { houses };
