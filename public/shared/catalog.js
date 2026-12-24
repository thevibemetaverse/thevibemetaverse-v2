// @ts-check
/**
 * Cosmetics catalog. Imported by the browser (wardrobe) and by the server (till),
 * so a price or lock can never differ between the two. Data only: no imports.
 *
 * @typedef {'trail' | 'hat' | 'aura' | 'pet' | 'glider' | 'board'} Slot
 *
 * @typedef {Object} Item
 * @property {string} id
 * @property {Slot} slot
 * @property {string} name
 * @property {string} blurb - one short line for the wardrobe
 * @property {number} price - dust; 0 for items that can't be bought
 * @property {number} [level] - minimum level to buy
 * @property {number} [streak] - days in a row that unlock it (never for sale)
 * @property {number[]} colors - main colour first
 */

/** @type {readonly { id: Slot, name: string }[]} */
export const SLOTS = Object.freeze([
  { id: 'hat', name: 'Hats' },
  { id: 'pet', name: 'Pets' },
  { id: 'trail', name: 'Trails' },
  { id: 'aura', name: 'Auras' },
  { id: 'glider', name: 'Gliders' },
  { id: 'board', name: 'Boards' },
]);

/** @type {readonly Item[]} */
export const ITEMS = Object.freeze([
  { id: 'hat-party', slot: 'hat', name: 'Party cone', price: 100, colors: [0xff5d8f, 0xffd35c, 0x5fd4ff], blurb: 'Every day is somebody’s birthday.' },
  { id: 'hat-cat', slot: 'hat', name: 'Cat ears', price: 220, colors: [0x3b3350, 0xff9db5], blurb: 'They twitch when you stand still.' },
  { id: 'hat-mushroom', slot: 'hat', name: 'Toadstool', price: 300, colors: [0xe8443a, 0xfff3df], blurb: 'Grown, not sewn.' },
  { id: 'hat-flowers', slot: 'hat', name: 'Flower crown', price: 380, colors: [0xff8fb8, 0xffd977, 0x9b7bff], blurb: 'Picked this morning.' },
  { id: 'hat-top', slot: 'hat', name: 'Top hat', price: 480, colors: [0x241f33, 0xd6455f], blurb: 'For formal occasions and long glides.' },
  { id: 'hat-viking', slot: 'hat', name: 'Viking helm', price: 700, colors: [0xb8c0cc, 0xf5e6c4], blurb: 'Loud hat. Quiet confidence.' },
  { id: 'hat-wizard', slot: 'hat', name: 'Wizard hat', price: 900, level: 4, colors: [0x4a35b8, 0xffd35c], blurb: 'The stars on it are real. Probably.' },
  { id: 'hat-ufo', slot: 'hat', name: 'Tiny UFO', price: 2600, level: 8, colors: [0xaab7d4, 0x7dffb0], blurb: 'It picked you.' },
  { id: 'hat-crown', slot: 'hat', name: 'Gold crown', price: 5000, colors: [0xffc23d, 0xff4d6d], blurb: 'Heavy. Worth it.' },
  { id: 'hat-halo', slot: 'hat', name: 'Halo', price: 0, streak: 7, colors: [0xffe9a8], blurb: 'Seven days here. You earned a glow.' },

  { id: 'pet-slime', slot: 'pet', name: 'Slime', price: 500, colors: [0x6fe08a, 0xc9ffd4], blurb: 'Hops along. Easily impressed.' },
  { id: 'pet-fox', slot: 'pet', name: 'Ember fox', price: 950, colors: [0xff8a3d, 0xfff0dc], blurb: 'Trots at your heel, sits when you stop.' },
  { id: 'pet-ghost', slot: 'pet', name: 'Shy ghost', price: 1200, colors: [0xf2efff, 0xb79bff], blurb: 'Peeks at you from behind.' },
  { id: 'pet-orb', slot: 'pet', name: 'Orb bot', price: 1700, colors: [0xe8edf5, 0x5fe0ff], blurb: 'Scans everything. Judges nothing.' },
  { id: 'pet-whale', slot: 'pet', name: 'Baby whale', price: 3200, level: 7, colors: [0x5a8fd6, 0xe6f3ff], blurb: 'A very small piece of the big one.' },
  { id: 'pet-dragon', slot: 'pet', name: 'Pocket dragon', price: 0, streak: 30, colors: [0xd64f6f, 0xffd08a], blurb: 'Hatches after thirty days.' },

  { id: 'trail-sparks', slot: 'trail', name: 'Sparks', price: 100, colors: [0xffd35c, 0xffa53d], blurb: 'Kick up a little light.' },
  { id: 'trail-petals', slot: 'trail', name: 'Petals', price: 180, colors: [0xffa9c9, 0xff7fb0, 0xffd9e8], blurb: 'Spring follows you.' },
  { id: 'trail-bubbles', slot: 'trail', name: 'Bubbles', price: 260, colors: [0x9fe8ff, 0xc8b8ff], blurb: 'They float up when you stop.' },
  { id: 'trail-embers', slot: 'trail', name: 'Embers', price: 400, colors: [0xff5a1f, 0xff9a3d], blurb: 'Fresh from the campfire.' },
  { id: 'trail-stars', slot: 'trail', name: 'Stardrift', price: 650, level: 3, colors: [0xffffff, 0xa9c4ff, 0xffe9a8], blurb: 'A slow, quiet galaxy.' },
  { id: 'trail-ice', slot: 'trail', name: 'Frost', price: 900, colors: [0xbdf3ff, 0x7fc9ff], blurb: 'Snow that falls only on you.' },
  { id: 'trail-rainbow', slot: 'trail', name: 'Rainbow ribbon', price: 1500, level: 5, colors: [0xff4d5e, 0xff9a3d, 0xffe14d, 0x5fe07a, 0x4db8ff, 0xa06bff], blurb: 'Best seen from a glider.' },

  { id: 'aura-fireflies', slot: 'aura', name: 'Fireflies', price: 400, colors: [0xd6ff7a, 0xffe07a], blurb: 'They like you.' },
  { id: 'aura-moonring', slot: 'aura', name: 'Moon ring', price: 850, colors: [0x9fb8ff, 0xe6ecff], blurb: 'A slow tide around your feet.' },
  { id: 'aura-aurora', slot: 'aura', name: 'Aurora veil', price: 2200, level: 6, colors: [0x5fffb8, 0x9b6bff], blurb: 'Northern lights, fitted.' },
  { id: 'aura-constellation', slot: 'aura', name: 'Constellation', price: 0, streak: 14, colors: [0xffe9a8, 0x8fb8ff], blurb: 'Two weeks of stars, joined up.' },

  { id: 'glider-mint', slot: 'glider', name: 'Mint', price: 150, colors: [0x7df0c3, 0xeafff6], blurb: 'Fresh air, literally.' },
  { id: 'glider-sunset', slot: 'glider', name: 'Sunset', price: 250, colors: [0xff7a5c, 0xffc46b], blurb: 'Golden hour, any hour.' },
  { id: 'glider-night', slot: 'glider', name: 'Night sky', price: 450, colors: [0x2d2a6e, 0xb8a6ff], blurb: 'Dark above, bright beneath.' },
  { id: 'glider-gold', slot: 'glider', name: 'Gilded', price: 1200, level: 5, colors: [0xffc23d, 0xfff2c4], blurb: 'Subtle as a sunrise.' },

  { id: 'board-coral', slot: 'board', name: 'Coral', price: 150, colors: [0xff6f61, 0xffd0c4], blurb: 'Warm deck, quick feet.' },
  { id: 'board-aqua', slot: 'board', name: 'Aqua', price: 250, colors: [0x2ec7d6, 0xc7fbff], blurb: 'Wave not included.' },
  { id: 'board-violet', slot: 'board', name: 'Violet', price: 450, colors: [0x8a5cff, 0xe4d6ff], blurb: 'Hums in B flat.' },
  { id: 'board-gold', slot: 'board', name: 'Gilded', price: 1200, level: 5, colors: [0xffc23d, 0xfff2c4], blurb: 'Leaves everyone else in the dust.' },
]);

const byId = new Map(ITEMS.map((item) => [item.id, item]));

/**
 * Safe for untrusted ids: anything that isn't a real item comes back undefined.
 * @param {unknown} id
 * @returns {Item | undefined}
 */
export function itemById(id) {
  return typeof id === 'string' ? byId.get(id) : undefined;
}

/** @param {unknown} slot @returns {slot is Slot} */
export function isSlot(slot) {
  return SLOTS.some((s) => s.id === slot);
}
