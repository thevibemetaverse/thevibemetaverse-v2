import { cleanPublicText } from '../sanitize.js';

/** cleanPublicText, plus a cap on stacked accents so nobody can paint over other people's screens. */
export function cleanMessage(value, maxLength) {
  return cleanPublicText(value, maxLength).replace(/(\p{M}{2})\p{M}+/gu, '$1');
}
