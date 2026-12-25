// @ts-check
/**
 * Things you can't have until somebody gives you them: pieces for a house (shared/pieces.js, same key), clothes
 * (shared/clothes.js) and paints. Names only; what gives you which is in shared/quests.js. Browser and server share this.
 */

/** @type {Readonly<Record<string, { name: string, for: 'house' | 'you' | 'paint' }>>} */
export const ITEMS = Object.freeze({
  // From your own pocket
  key: { name: 'Key on a cord', for: 'you' },
  headphones: { name: 'Headphones', for: 'you' },
  satchel: { name: 'Satchel', for: 'you' },
  spotless: { name: 'Spotless gray', for: 'you' },
  // Mika
  mug: { name: 'Mika’s spare mug', for: 'house' },
  'small-radio': { name: 'Small radio', for: 'house' },
  'photo-street': { name: 'Photograph of a street', for: 'house' },
  curtain: { name: 'Patchwork curtain', for: 'house' },
  cardigan: { name: 'Cardigan', for: 'you' },
  'odd-door': { name: 'Odd door', for: 'house' },
  toolbelt: { name: 'Tool belt', for: 'you' },
  bell: { name: 'Door bell', for: 'house' },
  mustard: { name: 'Mika’s mustard', for: 'you' },
  'free-door': { name: 'Free door', for: 'house' },
  'goodnight-radio': { name: 'Radio that says goodnight', for: 'house' },
  'tape-deck': { name: 'Tape of the street', for: 'house' },
  mask: { name: 'Sleep mask', for: 'you' },
  // Oz
  bakery: { name: 'Bakery sign', for: 'house' },
  elm: { name: 'Young elm', for: 'house' },
  corner: { name: 'Street corner', for: 'house' },
  beanie: { name: 'Oz’s beanie', for: 'you' },
  // Wren
  'photo-elbow': { name: 'Half a photograph', for: 'house' },
  headscarf: { name: 'Headscarf', for: 'you' },
  glasses: { name: 'Found glasses', for: 'you' },
  broom: { name: 'Broom', for: 'you' },
  // Ferris
  'folding-chair': { name: 'Folding chair', for: 'house' },
  'conductor-cap': { name: 'Conductor’s cap', for: 'you' },
  'free-chair': { name: 'Free chair', for: 'house' },
  'free-cap': { name: 'Free cap', for: 'you' },
  rocker: { name: 'Rocking chair', for: 'house' },
  whistle: { name: 'Tram whistle', for: 'you' },
  // Odile
  'lake-jar': { name: 'Jar of lake light', for: 'house' },
  'fishing-hat': { name: 'Fishing hat', for: 'you' },
  'paper-boat': { name: 'Paper boat', for: 'house' },
  letterbox: { name: 'Letterbox', for: 'house' },
  cape: { name: 'Rain cape', for: 'you' },
  // Tam
  'paint-blue': { name: 'Most people’s blue', for: 'paint' },
  'paint-green': { name: 'Hardly anyone’s green', for: 'paint' },
  'paint-yellow': { name: 'Tam’s yellow', for: 'paint' },
  'tam-gray': { name: 'Gray, on a break', for: 'you' },
});

/** Paints past the ordinary ones, by their place in TINTS (shared/pieces.js). @type {Readonly<Record<number, string>>} */
export const PAINT_ITEM = Object.freeze({ 20: 'paint-blue', 21: 'paint-green', 22: 'paint-yellow' });

/** What someone must have been given to place a piece in this paint; nothing for most. @param {{ key: string } | undefined} def @param {number} tint @returns {string[]} */
export const itemsFor = (def, tint) => [def && ITEMS[def.key]?.for === 'house' ? def.key : '', PAINT_ITEM[tint] ?? ''].filter(Boolean);
