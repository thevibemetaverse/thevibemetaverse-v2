import { STEP_MS } from '../../public/shared/notes.js';

/**
 * A few messages signed by the game, so there is always one to find. Raise HOUSE_VERSION after changing them.
 * `from`: where whoever wrote it came walking from, relative to where they stopped. `emote`: what they did there.
 */
export const HOUSE_VERSION = 1;
export const HOUSE_NOTES = [
  { x: 24, z: 112, ry: Math.PI, from: [26, 40], emote: 'wave', text: 'You can leave one of these anywhere. Whoever finds it sees you arrive.' },
  { x: -108, z: 106, ry: -1.9, from: [52, 18], emote: 'sit', text: 'Sit a while. The fish are in no hurry.' },
  { x: 136, z: 186, ry: -2.4, from: [34, 34], emote: 'sit', text: 'The best place to watch it get dark.' },
  { x: 12, z: -66, ry: Math.PI, from: [-20, 56], emote: 'point', text: 'Look up. Then go round the back.' },
  { x: 40, z: 212, ry: 0.4, from: [-12, -58], emote: 'wave', text: 'These go to other people’s worlds. Come back and tell someone.' },
];

const PACE = 24;
/** The walk there, bending a little, then a moment on the spot. Heights come from the ground when it's shown. */
export function houseSteps({ x, z, ry, from: [dx, dz], emote }) {
  const count = Math.ceil(Math.hypot(dx, dz) / (PACE * STEP_MS / 1000));
  const at = (k) => {
    const bend = Math.sin(k * Math.PI) * 0.16;
    return { x: x + dx * (1 - k) + dz * bend, z: z + dz * (1 - k) - dx * bend };
  };
  const steps = Array.from({ length: count }, (_, i) => {
    const a = at(i / count);
    const b = at((i + 1) / count);
    return { ...a, y: 0, ry: Math.atan2(b.x - a.x, b.z - a.z), flags: 0, moving: true, emote: '' };
  });
  const stand = { x, y: 0, z, ry, flags: 0, moving: false, emote: '' };
  return [...steps, stand, stand, { ...stand, emote }, ...Array(12).fill(stand)];
}
