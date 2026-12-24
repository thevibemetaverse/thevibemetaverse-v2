// @ts-check
import { serverNow } from './net.js';
import { starShower } from '../shared/events.js';
import { whaleVisit } from '../shared/whale-path.js';

/**
 * Clocks for the scheduled events. Normally just serverNow(). For screenshots,
 * `?event=whale` or `?event=stars` shifts that event's clock so it is on right
 * away, `&at=` seconds in. Only this browser sees it; the server won't pay for it.
 */
const params = new URLSearchParams(location.search);
const forced = params.get('event');
const startAt = Number.parseFloat(params.get('at') ?? '');

/** @param {number} secondsIn @param {number} fallback - default for `at` */
function shiftMs(secondsIn, fallback) {
  return ((Number.isFinite(startAt) ? startAt : fallback) - secondsIn) * 1000;
}

const whaleShift = forced === 'whale' ? shiftMs(whaleVisit(Date.now()).s, 20) : 0;
const starShift = forced === 'stars' ? shiftMs(starShower(Date.now()).s, 5) : 0;

export function whaleNow() {
  return whaleVisit(serverNow() + whaleShift);
}

export function starsNow() {
  return starShower(serverNow() + starShift);
}
