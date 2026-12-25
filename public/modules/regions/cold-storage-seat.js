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
  playEmote('chair');
}
export const isSitting = () => state.avatar?.emote?.id === 'chair';

/** Any push at all gets you to your feet, even when that way is a table. */
export function updateSeat() {
  if (!isSitting()) return;
  const { keys, moveInput } = state;
  if (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || keys.ArrowUp || keys.ArrowDown || Math.hypot(moveInput.x, moveInput.z) > 0.2) state.avatar?.stopEmote();
}
