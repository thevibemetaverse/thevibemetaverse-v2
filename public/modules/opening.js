// @ts-check
import { on } from './bus.js';
import { arrive } from './player.js';
import { home } from './land.js';
import { arrivalOf } from '../shared/land.js';
import { state } from './state.js';

/** Arriving: black, then you, on your own street. An invite link or a portal can place you elsewhere first. */

const VEIL_LIMIT_MS = 5000;

export function initOpening() {
  const veil = document.getElementById('veil');
  const lift = () => veil?.classList.add('is-up');
  let placed = false;
  on('land:ready', () => {
    if (placed) return;
    placed = true;
    if (home.lot >= 0 && !new URLSearchParams(location.search).has('pos')) {
      const { x, z } = arrivalOf(home.lot);
      arrive(x, z, Math.PI);
      if (!home.lit) state.playerVel.set(0, 0, 0);
    }
    setTimeout(lift, 250);
  });
  // No server: still a place to walk around in.
  setTimeout(lift, VEIL_LIMIT_MS);
}
