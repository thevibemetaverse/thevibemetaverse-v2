// @ts-check
/**
 * What the Explorer can wear. A look is six small numbers, so it travels and saves as one short list:
 * [jacket cut, jacket color, shirt, trousers, shoes, hair]. Data only, used by browser and server.
 */

/** `item`: only once somebody has given it to you (shared/unlocks.js). New ones go at the end, so what people wear stays what it was. @typedef {{ name: string, color?: number, item?: string }} Option */
/** @type {readonly { id: string, name: string, options: readonly Option[] }[]} */
export const WARDROBE = Object.freeze([
  { id: 'cut', name: 'Layer', options: [{ name: 'None' }, { name: 'Jacket' }, { name: 'Open jacket' }, { name: 'Long coat' }, { name: 'Cardigan', item: 'cardigan' }, { name: 'Rain cape', item: 'cape' }] },
  { id: 'layer', name: 'Layer color', options: [
    { name: 'Soot', color: 0x1b1c20 }, { name: 'Oxblood', color: 0x4a1c1c }, { name: 'Moss', color: 0x3b4230 }, { name: 'Sand', color: 0x9a8665 },
    { name: 'Harbor', color: 0x24364a }, { name: 'Rust', color: 0x8a4526 }, { name: 'Ash', color: 0x6d6f73 }, { name: 'Bone', color: 0xc9c0ae },
    { name: 'Mika’s mustard', color: 0xc08a24, item: 'mustard' }, { name: 'Spotless gray', color: 0xb9bcc0, item: 'spotless' }, { name: 'Gray, on a break', color: 0x83868a, item: 'tam-gray' },
  ] },
  { id: 'shirt', name: 'Shirt', options: [
    { name: 'Gray', color: 0x8b8d92 }, { name: 'White', color: 0xd9d6ce }, { name: 'Black', color: 0x202125 }, { name: 'Clay', color: 0x9c5a42 },
    { name: 'Pine', color: 0x2f4a3f }, { name: 'Ochre', color: 0xb08434 }, { name: 'Slate', color: 0x42546a }, { name: 'Plum', color: 0x54384f },
  ] },
  { id: 'legs', name: 'Trousers', options: [
    { name: 'Denim', color: 0x33435e }, { name: 'Black', color: 0x1d1e22 }, { name: 'Canvas', color: 0x8a7a5e }, { name: 'Olive', color: 0x474a34 },
    { name: 'Gray', color: 0x5d5f64 }, { name: 'Brick', color: 0x6b3a2c },
  ] },
  { id: 'shoes', name: 'Shoes', options: [
    { name: 'White', color: 0xd6d3cb }, { name: 'Black', color: 0x222327 }, { name: 'Tan', color: 0x94683f }, { name: 'Red', color: 0x8d2f2a }, { name: 'Forest', color: 0x31473a },
  ] },
  { id: 'hair', name: 'Hair', options: [
    { name: 'Dark brown', color: 0x2e211a }, { name: 'Black', color: 0x131215 }, { name: 'Chestnut', color: 0x5a3521 }, { name: 'Copper', color: 0x8a4320 },
    { name: 'Sandy', color: 0xa98a5c }, { name: 'Silver', color: 0xa9abb0 }, { name: 'Ink blue', color: 0x27334f },
  ] },
  // Worn over all that (modules/worn.js), and every one of them a present.
  { id: 'head', name: 'Head', options: [
    { name: 'Nothing' }, { name: 'Headphones', item: 'headphones' }, { name: 'Oz’s beanie', item: 'beanie' }, { name: 'Headscarf', item: 'headscarf' },
    { name: 'Conductor’s cap', item: 'conductor-cap' }, { name: 'Free cap', item: 'free-cap' }, { name: 'Fishing hat', item: 'fishing-hat' },
  ] },
  { id: 'face', name: 'Face', options: [{ name: 'Nothing' }, { name: 'Found glasses', item: 'glasses' }, { name: 'Sleep mask', item: 'mask' }] },
  { id: 'neck', name: 'Neck', options: [{ name: 'Nothing' }, { name: 'Key on a cord', item: 'key' }, { name: 'Tram whistle', item: 'whistle' }] },
  { id: 'back', name: 'Carried', options: [{ name: 'Nothing' }, { name: 'Satchel', item: 'satchel' }, { name: 'Tool belt', item: 'toolbelt' }, { name: 'Broom', item: 'broom' }] },
]);
/** How many there were before the ones people give you. */
const FIRST = 6;

/** @param {unknown} look @returns {look is number[]} */
export const isLook = (look) => Array.isArray(look) && look.length === WARDROBE.length
  && look.every((v, i) => Number.isInteger(v) && v >= 0 && v < WARDROBE[i].options.length);

/** A look saved when there was less to wear, brought up to date; anything else is null. @param {unknown} look */
export function fitLook(look) {
  if (!Array.isArray(look) || look.length < FIRST || look.length > WARDROBE.length) return null;
  const whole = [...look, ...Array(WARDROBE.length - look.length).fill(0)];
  return isLook(whole) ? whole : null;
}

/** What someone wears before they've chosen: different for everyone, the same every visit. @param {string} pid */
export function defaultLook(pid) {
  let h = 2166136261;
  return WARDROBE.map(({ options }, i) => {
    if (i >= FIRST) return 0;
    for (const c of `${pid}${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    // Silver and blue hair are choices, not defaults; so is anything you have to be given.
    return (h >>> 0) % (i === 5 ? 5 : options.filter((o) => !o.item).length);
  });
}

/** Whether everything in it is theirs to wear. @param {number[]} look @param {(item: string) => boolean} has */
export const mayWear = (look, has) => look.every((v, i) => {
  const { item } = WARDROBE[i].options[v];
  return !item || has(item);
});
