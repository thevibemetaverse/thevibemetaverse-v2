// @ts-check
/** How the machines show what they're getting: where their light comes from and how fast their wheels go. */

/** Middle of the light, local. @type {Record<string, [number, number, number]>} */
export const EMITTERS = {
  lamp: [0, 7.4, 0], pendant: [0, -5.9, 0], sconce: [0, 10.8, 1.4], neon: [0, 0, 0.9], 'panel-light': [0, -1.2, 0], bollard: [0, 4.4, 0],
  screen: [0, 7.2, 1.6], arcade: [0, 6.4, 1.6], aquarium: [0, 5.5, 1.9], 'garden-bed': [0, 4.4, 0], fridge: [0, 8.5, 2.4], core: [0, 4.2, 2.2],
};

/** @typedef {import('../shared/power.js').Part} Part */
/** Radians a second. @type {Record<string, (part: Part, level: number) => number>} */
export const SPINS = {
  generator: (p) => (p.make > 0 ? 9 : 0),
  fan: (p, level) => level * 11,
  turbine: (p) => (p.make > 0 ? 0.5 + p.make * 0.5 : 0),
  'heat-engine': (p) => p.make * 2.4,
  antenna: (p, level) => level * 0.35,
  core: (p, level) => level * (0.4 + p.company * 0.4),
  aquarium: (p, level) => level * 0.35,
};
