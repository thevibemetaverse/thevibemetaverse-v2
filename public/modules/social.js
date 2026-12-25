// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { whisper } from './say.js';
import { lots } from './land.js';
import { burst } from './fx.js';
import { addInteractable } from './interact.js';
import { playSfx } from './audio.js';
import { playEmote } from './emotes.js';
import { HIGHFIVE_RADIUS, PLAYER_TARGET_HEIGHT } from './constants.js';
import { initChat } from './chat.js';
import { updateBubbles } from './bubbles.js';
import { friends, initRelations, isMuted } from './relations.js';
import { initPeople } from './people.js';
import { initInvite } from './invite.js';
import { setLocalNametagLevel, updateNametag, updateNametags } from './nametag.js';

/** Everything about other people being here: chat, people panel, friends, invites, high fives. */

/** Don't keep offering a high five to the person you're standing with. */
const HIGHFIVE_AGAIN_MS = 60_000;
const CLAP_COLORS = [0xffd977, 0xff9d6c, 0xfff6ee];

/** @type {Map<string, number>} connection id → when the prompt may return */
const highFivedUntil = new Map();
/** @type {import('./state.js').RemotePlayerRecord | null} */
let nearest = null;
/** Live position the prompt tracks; parked far away while nobody is close. */
const nearestPosition = { x: 0, y: -1e6, z: 0 };
let settled = false;

/** @param {import('./state.js').RemotePlayerRecord} r */
function refreshTag(r) {
  if (r.nametagSprite) updateNametag(r.nametagSprite, { level: r.level, friend: friends.has(r.pid) });
}

function friendsHere() {
  return [...state.remotePlayers.values()].filter((r) => friends.has(r.pid));
}

function announceFriendsAlreadyHere() {
  const here = friendsHere();
  if (!here.length) return;
  const text = here.length === 1 ? `${here[0].name} is here` : `${here[0].name} and ${here.length - 1} more of your friends are here`;
  whisper(`${text}.`);
}

function initTags() {
  on('wallet', (w) => setLocalNametagLevel(w.level));
  on('relations', () => state.remotePlayers.forEach(refreshTag));
  onNet('player_level', (msg) => {
    const r = state.remotePlayers.get(msg.id);
    if (r?.nametagSprite) updateNametag(r.nametagSprite, { level: msg.level });
  });
  on('remote:add', (r) => {
    refreshTag(r);
    if (settled && friends.has(r.pid)) {
      whisper(`${r.name} is here.`);
    }
  });
  on('net:open', () => {
    settled = true;
    announceFriendsAlreadyHere();
  });
  on('net:close', () => { settled = false; });
  onNet('friend_added', (msg) => {
    if (isMuted(msg.pid)) return;
    whisper(msg.mutual ? `You and ${msg.name} are friends now.` : `${msg.name} added you as a friend.`);
  });
  on('crew', ({ lot, news }) => { if (news) whisper(`You can build at ${lots.has(lot) ? `${lots.get(lot)?.name}’s` : 'this'} place now.`); });
  onNet('report_received', () => whisper('Thanks for telling us. We keep a record of every report.'));
}

/** @param {string} id - connection id, may be the local player */
function positionOf(id) {
  return id === state.localPlayerId ? state.player?.position : state.remotePlayers.get(id)?.group.position;
}

/** @param {{ a: string, b: string }} msg */
function onHighFive({ a, b }) {
  const pa = positionOf(a);
  const pb = positionOf(b);
  if (!pa || !pb) return;
  const position = {
    x: (pa.x + pb.x) / 2,
    y: (pa.y + pb.y) / 2 + PLAYER_TARGET_HEIGHT * 0.85,
    z: (pa.z + pb.z) / 2,
  };
  burst({ position, count: 46, color: CLAP_COLORS, speed: 26, size: 0.9, life: 0.8, shell: true });
  burst({ position, count: 24, color: CLAP_COLORS, speed: 9, size: 1.2, life: 1.1, gravity: 8 });
  playSfx('highfive', { position });

  const partner = a === state.localPlayerId ? b : b === state.localPlayerId ? a : '';
  if (!partner) return;
  playEmote('clap');
  highFivedUntil.set(partner, performance.now() + HIGHFIVE_AGAIN_MS);
  emit('quest', { id: 'highfive' });
}

function initHighFives() {
  addInteractable({
    position: nearestPosition,
    radius: HIGHFIVE_RADIUS,
    label: () => `High five ${nearest?.name ?? ''}`,
    last: true,
    enabled: () => nearest !== null,
    onInteract: () => {
      if (nearest) sendNet({ type: 'highfive', id: nearest.id });
    },
  });
  onNet('highfive', onHighFive);
  on('remote:remove', (r) => {
    highFivedUntil.delete(r.id);
    if (nearest === r) nearest = null;
  });
}

function findHighFivePartner() {
  nearest = null;
  if (!state.player) return;
  const p = state.player.position;
  const now = performance.now();
  let best = HIGHFIVE_RADIUS * HIGHFIVE_RADIUS;
  for (const r of state.remotePlayers.values()) {
    const d2 = r.group.position.distanceToSquared(p);
    if (d2 >= best || now < (highFivedUntil.get(r.id) ?? 0) || isMuted(r.pid)) continue;
    best = d2;
    nearest = r;
  }
  if (!nearest) return;
  nearestPosition.x = nearest.group.position.x;
  nearestPosition.y = nearest.group.position.y;
  nearestPosition.z = nearest.group.position.z;
}

export function initSocial() {
  initRelations();
  initChat();
  initPeople();
  initInvite();
  initTags();
  initHighFives();
}

/** @param {number} delta */
export function updateSocial(delta) {
  updateNametags();
  updateBubbles(delta);
  findHighFivePartner();
}
