// @ts-check
import { on } from './bus.js';
import { onNet } from './net.js';
import { toast } from './ui.js';
import { ZONES } from './constants.js';
import { starsNow, whaleNow } from './event-clock.js';
import { WHALE_BREACH_S } from '../shared/whale-path.js';
import { initEventHud, updateEventHud } from './event-hud.js';
import { initFireworks, launchFinale, updateFireworks } from './fireworks.js';
import { initStarShower, updateStarShower } from './star-shower.js';

/** Things that happen to everybody at once: star showers, fireworks and the pill announcing them. */

export { launchFireworks } from './fireworks.js';

export function initWorldEvents() {
  initStarShower();
  initFireworks();
  initEventHud();
  onNet('star_finale', (msg) => {
    toast('The island did it. Look up over the plaza.', { kind: 'event', ms: 5000 });
    launchFinale(ZONES.PLAZA, Number(msg.index) || 0);
  });
  on('event:start', ({ id }) => {
    if (id === 'stars') toast('Star shower. Run to the lights.', { kind: 'event', ms: 4200 });
    if (id === 'whale' && whaleNow().s < WHALE_BREACH_S) toast('Something enormous is rising from the sea', { kind: 'event', ms: 4200 });
  });
}

/** @param {number} delta */
export function updateWorldEvents(delta) {
  updateStarShower(starsNow());
  updateFireworks(delta);
  updateEventHud(delta);
}
