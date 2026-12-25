// @ts-check
import { state } from '../state.js';
import { body } from '../locomotion.js';
import { playEmote } from '../emotes.js';
import { teleportPlayer } from '../player.js';

/** Sit down on something. @param {{ x: number, y: number, z: number, heading: number }} s */
export function sitOn(s) {
  teleportPlayer(s.x, s.y, s.z);
  body.vel.set(0, 0, 0);
  body.heading = s.heading;
  if (state.player) state.player.rotation.y = s.heading;
  state.localPlayerMoving = false;
  playEmote('sit');
}
export const isSitting = () => state.avatar?.emote?.id === 'sit';
