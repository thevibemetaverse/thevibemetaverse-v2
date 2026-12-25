// @ts-check
import { state } from './state.js';
import { on } from './bus.js';
import { regionTiles, setTiles } from './load-field.js';
import { REGIONS } from '../shared/land.js';
import { initFarSkyline, updateFarSkyline } from './regions/neon-ward-skyline.js';

/**
 * Finished places, far out. Their code downloads when you head toward them, so arriving costs nothing.
 * Each lives in ./regions/<file> and exports `init()`, `update(delta, distance)` and, if it needs one,
 * `sleep(asleep)`: called with true when the player is far enough away to hide everything.
 *
 * @typedef {{ init: () => void | Promise<void>, update?: (delta: number, distance: number) => void, sleep?: (asleep: boolean) => void }} Region
 */

/** Download this far out from a region's edge; go to sleep a little further. */
const NEAR = 900;
const FAR = 1100;

/** @type {Array<{ at: { x: number, z: number, r: number }, load: () => Promise<Region>, region: Region | null, asking: boolean, asleep: boolean }>} */
const places = [
  { at: REGIONS.NEON_WARD, load: () => import('./regions/neon-ward.js') },
  { at: REGIONS.COLD_STORAGE, load: () => import('./regions/cold-storage.js') },
  { at: REGIONS.CHIP_MESA, load: () => import('./regions/chip-mesa.js') },
  { at: REGIONS.DEFAULT, load: () => import('./regions/default.js') },
].map((p) => ({ ...p, region: null, asking: false, asleep: false }));

export function initRegions() {
  const lay = () => { for (const id of /** @type {(keyof typeof REGIONS)[]} */ (Object.keys(REGIONS))) setTiles(regionTiles(id)); };
  lay();
  on('land:ready', lay);
  initFarSkyline();
}

export function updateRegions(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  updateFarSkyline();
  for (const place of places) {
    const d = Math.hypot(p.x - place.at.x, p.z - place.at.z);
    const edge = d - place.at.r;
    if (!place.region) {
      if (edge > NEAR || place.asking) continue;
      place.asking = true;
      place.load().then(async (region) => {
        await region.init();
        place.region = region;
      }).catch((err) => console.error('[region]', err));
      continue;
    }
    const asleep = edge > (place.asleep ? NEAR : FAR);
    if (asleep !== place.asleep) {
      place.asleep = asleep;
      place.region.sleep?.(asleep);
    }
    if (!asleep) place.region.update?.(delta, d);
  }
}
