// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { onNet, sendNet } from './net.js';
import { addBroadcastTarget } from './broadcast.js';
import { carrying } from './carry.js';
import { flag } from './story.js';
import { env } from './env.js';
import { lotAt, tileKey, tileOf } from '../shared/land.js';
import { isLoaded, loadIn, setTiles, updateLoadField } from './load-field.js';

/**
 * Client copy of the land: loaded tiles go to the load field, lots stay here.
 * Bus: `land:ready {mine, lit}` · `land:loaded {x, z, by}` · `land:lot {lot}`
 *
 * @typedef {{ i: number, owner: string, name: string, at: number }} Lot
 */

/** @type {Map<number, Lot>} */
export const lots = new Map();
export const home = { lot: -1, lit: false };
/** Standing this near the end of the ground counts as being at it. */
const EDGE = 14;
/** Tiles this player loaded, as "tx,tz". @type {Set<string>} */
const own = new Set();

/** Whether you may build at (x, z): your lot, or ground you loaded. */
export function mayBuild(/** @type {number} */ x, /** @type {number} */ z) {
  const on = lotAt(x, z);
  if (on >= 0) return home.lit && on === home.lot;
  return own.has(tileKey(tileOf(x), tileOf(z)));
}

/** Share of the ground around the player that hasn't loaded, sampled on two rings. */
function unloadedAround(/** @type {number} */ x, /** @type {number} */ z) {
  let missing = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = i % 2 ? 26 : 70;
    if (!isLoaded(x + Math.cos(a) * r, z + Math.sin(a) * r)) missing++;
  }
  return missing / 12;
}

/** Close to the line between loaded ground and none, on either side of it. */
function atEdge() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  const here = isLoaded(p.x, p.z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    if (isLoaded(p.x + Math.cos(a) * EDGE, p.z + Math.sin(a) * EDGE) !== here) return true;
  }
  return false;
}

export function initLand() {
  onNet('welcome', ({ land }) => {
    if (!land) return;
    setTiles(land.tiles);
    own.clear();
    for (const key of land.own) own.add(key);
    lots.clear();
    for (const lot of land.lots) lots.set(lot.i, lot);
    home.lot = land.mine;
    home.lit = land.lit;
    emit('land:ready', home);
  });
  // Nobody is told the world grows. But whoever has woken a neighbor and then stops at the edge of everything gets
  // one hint: the same prompt that lit the lamp, until the first time it works.
  addBroadcastTarget({
    get position() { return state.player?.position ?? { x: 0, y: 0, z: 0 }; },
    radius: 1, label: 'Hold', last: true,
    enabled: () => home.lit && own.size === 0 && !state.localPlayerMoving && flag('mika_lit') && atEdge(),
    onDone: () => sendNet({ type: 'signal_done', biome: carrying()?.biome }),
  });
  onNet('land', ({ tiles, x, z, by, pid }) => {
    if (pid && pid === state.wallet.pid) for (let i = 0; i < tiles.length; i += 3) own.add(tileKey(tiles[i], tiles[i + 1]));
    const p = state.player?.position;
    // Too far away to see the wave: skip straight to the result.
    if (p && Math.hypot(p.x - x, p.z - z) < 1500) loadIn({ x, z, tiles });
    else setTiles(tiles);
    emit('land:loaded', { x, z, by });
  });
  // Whoever had it never came back.
  onNet('lot_free', ({ i }) => {
    lots.delete(i);
    emit('land:lot', { lot: { i, owner: '', name: '', at: 0 } });
  });
  onNet('lot', ({ lot }) => {
    lots.set(lot.i, lot);
    if (lot.owner === state.wallet.pid) {
      home.lot = lot.i;
      home.lit = true;
    }
    emit('land:lot', { lot });
  });
}

export function updateLand(/** @type {number} */ delta) {
  updateLoadField(delta);
  const p = state.player?.position;
  if (!p) return;
  if (env.staged > 0) return; // the opening drives the sky
  const goal = THREE.MathUtils.smoothstep(unloadedAround(p.x, p.z), 0.15, 0.75);
  env.unloaded += (goal - env.unloaded) * (1 - Math.exp(-delta * (goal < env.unloaded ? 1.5 : 0.8)));
}
