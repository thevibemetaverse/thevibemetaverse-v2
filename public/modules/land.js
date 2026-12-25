// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { onNet } from './net.js';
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
/** Tiles this player loaded, as "tx,tz". @type {Set<string>} */
const own = new Set();

/** Whether you may build at (x, z): your lot, or ground you loaded. */
export function mayBuild(/** @type {number} */ x, /** @type {number} */ z) {
  if (home.lit && lotAt(x, z) === home.lot) return true;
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
  onNet('land', ({ tiles, x, z, by, pid }) => {
    if (pid && pid === state.wallet.pid) for (let i = 0; i < tiles.length; i += 3) own.add(tileKey(tiles[i], tiles[i + 1]));
    const p = state.player?.position;
    // Too far away to see the wave: skip straight to the result.
    if (p && Math.hypot(p.x - x, p.z - z) < 1500) loadIn({ x, z, tiles });
    else setTiles(tiles);
    emit('land:loaded', { x, z, by });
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
