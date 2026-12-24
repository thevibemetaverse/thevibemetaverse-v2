// @ts-check
import { initOutfits, updateOutfits } from './cosmetics-outfits.js';
import { initWardrobe, updateWardrobe } from './wardrobe.js';

/**
 * Hats, pets, trails, auras and gear colours: cosmetics-outfits.js puts them on people,
 * wardrobe.js is where you pick them. What exists and what it costs is in shared/catalog.js.
 */

export function initCosmetics() {
  initOutfits();
  initWardrobe();
}

/** @param {number} delta */
export function updateCosmetics(delta) {
  updateOutfits(delta);
  updateWardrobe(delta);
}
