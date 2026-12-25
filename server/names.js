import { cleanText, maskProfanity } from './sanitize.js';
import { hasBadWords, hasContact } from './word-filter.js';

/** Names that are also words. */
const ALSO_NAMES = /(?<!\p{L})isis(?!\p{L})/giu;

/**
 * A name goes on a lamp, over a head and in other people's lists, so it's held to what messages on the ground are.
 * @param {unknown} value @param {number} maxLength
 * @returns {string | null} cleaned up, or null when nobody should have to read it
 */
export function publicName(value, maxLength) {
  const text = cleanText(value, maxLength);
  if (hasContact(text) || hasBadWords(text.replace(ALSO_NAMES, ' '))) return null;
  return maskProfanity(text);
}
