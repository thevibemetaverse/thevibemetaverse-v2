// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { onNet } from './net.js';
import { env } from './env.js';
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
  env.unloaded = 1;
  onNet('welcome', ({ land }) => {
    if (!land) return;
    setTiles(land.tiles);
    lots.clear();
    for (const lot of land.lots) lots.set(lot.i, lot);
    home.lot = land.mine;
    home.lit = land.lit;
    emit('land:ready', home);
  });
  onNet('land', ({ tiles, x, z, by }) => {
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
  const goal = THREE.MathUtils.smoothstep(unloadedAround(p.x, p.z), 0.15, 0.75);
  env.unloaded += (goal - env.unloaded) * (1 - Math.exp(-delta * (goal < env.unloaded ? 1.5 : 0.8)));
}
