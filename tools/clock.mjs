/**
 * Start the server at another time of day: the world's clock runs from there as usual.
 *
 *   CLOCK=0.69 node --import ./tools/clock.mjs server.js      # just before the dark comes. 0 is sunrise, 1 the next one
 *
 * CLOCK is a share of the whole day, not env.phase.
 */
import { DAY_LENGTH_MS } from '../public/modules/constants.js';

const real = Date.now;
const now = real();
const day = Math.floor(now / DAY_LENGTH_MS) * DAY_LENGTH_MS;
const ahead = day + Number(process.env.CLOCK ?? 0) * DAY_LENGTH_MS - now;
Date.now = () => real() + ahead;
