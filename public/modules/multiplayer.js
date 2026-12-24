import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { connectNet, onNet, sendNet } from './net.js';
import {
  MULTIPLAYER_SEND_INTERVAL_MS,
  MULTIPLAYER_REMOTE_LERP,
  PLAYER_SPAWN_Z,
  DEFAULT_PLAYER_NAME,
} from './constants.js';
import {
  BUNDLED_METAVERSE_EXPLORER,
  disposePlayerVisualResources,
  loadAvatarInstance,
  setMovingAnimationForContext,
} from './character.js';
import { createNametagSprite, updateNametagText } from './nametag.js';

/**
 * Player presence: sends the local player's movement, mirrors everyone else's.
 * Emits `remote:add` / `remote:remove` / `remote:model` so features can attach
 * things (cosmetics, chat bubbles) to other players without touching this file.
 */

/** Unchanged positions are re-sent this often so late packets can't leave anyone stranded. */
const IDLE_RESEND_MS = 2_000;
/** Remotes that jump further than this in one update teleported; don't slide them across the map. */
const TELEPORT_DIST = 60;

/** @type {Array<(itemId: string, count: number) => void>} */
const onItemViewCountCallbacks = [];
let lastSendAt = 0;
let lastSent = '';

function localAvatarUrl() {
  return new URLSearchParams(window.location.search).get('avatar_url') || '';
}

function removeRemote(id) {
  const r = state.remotePlayers.get(id);
  if (!r) return;
  emit('remote:remove', r);
  detachModel(r);
  if (r.nametagSprite) {
    r.nametagSprite.material.map?.dispose();
    r.nametagSprite.material.dispose();
  }
  state.scene?.remove(r.group);
  state.remotePlayers.delete(id);
}

function detachModel(r) {
  r.animationMixer?.stopAllAction();
  if (r.modelRoot) {
    r.group.remove(r.modelRoot);
    disposePlayerVisualResources(r.modelRoot);
  }
  r.modelRoot = null;
  r.animationMixer = null;
  r.idleAnimAction = null;
  r.runAnimAction = null;
  r.lastMovingState = null;
}

/** @param {import('./state.js').RemotePlayerRecord} r */
async function loadModel(r) {
  const url = r.avatarUrl;
  try {
    const v = await loadAvatarInstance(url || BUNDLED_METAVERSE_EXPLORER);
    // They may have left or switched avatars while this loaded.
    if (state.remotePlayers.get(r.id) !== r || r.avatarUrl !== url) {
      disposePlayerVisualResources(v.modelRoot);
      return;
    }
    detachModel(r);
    r.group.add(v.modelRoot);
    Object.assign(r, v);
    emit('remote:model', r);
  } catch (err) {
    console.error('Remote avatar load failed:', r.id, err);
  }
}

function addRemote(info) {
  if (!info?.id || info.id === state.localPlayerId || state.remotePlayers.has(info.id)) return;
  const name = typeof info.name === 'string' && info.name ? info.name : DEFAULT_PLAYER_NAME;
  const group = new THREE.Group();
  group.position.set(info.x ?? 0, info.y ?? 0, info.z ?? PLAYER_SPAWN_Z);
  group.rotation.y = info.ry ?? 0;
  state.scene.add(group);

  const nametagSprite = createNametagSprite(name);
  group.add(nametagSprite);

  /** @type {import('./state.js').RemotePlayerRecord} */
  const record = {
    id: info.id,
    pid: info.pid ?? '',
    avatarUrl: typeof info.avatarUrl === 'string' ? info.avatarUrl : '',
    name,
    level: info.level ?? 1,
    flags: info.flags ?? 0,
    info,
    group,
    modelRoot: null,
    animationMixer: null,
    idleAnimAction: null,
    runAnimAction: null,
    lastMovingState: null,
    targetPosition: group.position.clone(),
    targetRotY: group.rotation.y,
    moving: false,
    nametagSprite,
  };
  state.remotePlayers.set(info.id, record);
  loadModel(record);
  emit('remote:add', record);
}

function clearRemotes() {
  for (const id of [...state.remotePlayers.keys()]) removeRemote(id);
}

function subscribe() {
  onNet('welcome', (msg) => {
    clearRemotes();
    for (const p of msg.players ?? []) addRemote(p);
    for (const [itemId, count] of Object.entries(msg.itemViewCounts ?? {})) {
      state.itemViewCounts.set(itemId, count);
      onItemViewCountCallbacks.forEach((cb) => cb(itemId, count));
    }
    lastSent = '';
  });
  onNet('player_joined', addRemote);
  onNet('player_left', (msg) => removeRemote(msg.id));

  onNet('snap', (msg) => {
    for (const [id, x, y, z, ry, moving, flags] of msg.p) {
      const r = state.remotePlayers.get(id);
      if (!r) continue;
      r.targetPosition.set(x, y, z);
      r.targetRotY = ry;
      r.moving = moving === 1;
      r.flags = flags;
      if (r.group.position.distanceTo(r.targetPosition) > TELEPORT_DIST) {
        r.group.position.copy(r.targetPosition);
      }
    }
  });

  onNet('player_avatar', (msg) => {
    const r = state.remotePlayers.get(msg.id);
    if (!r) return;
    r.avatarUrl = typeof msg.avatarUrl === 'string' ? msg.avatarUrl : '';
    loadModel(r);
  });

  onNet('player_name', (msg) => {
    const r = state.remotePlayers.get(msg.id);
    if (!r) return;
    r.name = msg.name || DEFAULT_PLAYER_NAME;
    if (r.nametagSprite) updateNametagText(r.nametagSprite, r.name);
    emit('remote:name', r);
  });

  onNet('player_level', (msg) => {
    const r = state.remotePlayers.get(msg.id);
    if (r) r.level = msg.level;
  });

  onNet('item_view_count', (msg) => {
    state.itemViewCounts.set(msg.itemId, msg.count);
    onItemViewCountCallbacks.forEach((cb) => cb(msg.itemId, msg.count));
  });

  on('net:close', clearRemotes);
}

function sendState() {
  if (!state.localPlayerId || !state.player) return;
  const now = performance.now();
  if (now - lastSendAt < MULTIPLAYER_SEND_INTERVAL_MS) return;
  const p = state.player.position;
  const msg = {
    type: 'state',
    x: +p.x.toFixed(2),
    y: +p.y.toFixed(2),
    z: +p.z.toFixed(2),
    ry: +state.player.rotation.y.toFixed(2),
    moving: state.localPlayerMoving,
    flags: state.moveFlags,
  };
  const key = `${msg.x},${msg.y},${msg.z},${msg.ry},${msg.moving},${msg.flags}`;
  if (key === lastSent && now - lastSendAt < IDLE_RESEND_MS) return;
  if (sendNet(msg)) {
    lastSendAt = now;
    lastSent = key;
  }
}

export function initMultiplayer() {
  subscribe();
  connectNet(() => ({ avatarUrl: localAvatarUrl(), name: state.localPlayerName }));
}

/** Shortest-path angle interpolation. */
function lerpAngle(a, b, k) {
  const d = THREE.MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;
  return a + d * k;
}

export function updateMultiplayer(delta) {
  sendState();

  const k = 1 - Math.exp(-MULTIPLAYER_REMOTE_LERP * delta);
  for (const r of state.remotePlayers.values()) {
    r.group.position.lerp(r.targetPosition, k);
    r.group.rotation.y = lerpAngle(r.group.rotation.y, r.targetRotY, k);
    if (!r.animationMixer) continue;
    // The record has every field the animation context needs (playerModel aliased below).
    r.playerModel = r.modelRoot;
    setMovingAnimationForContext(r, r.moving);
    r.animationMixer.update(delta);
  }
}

/** @param {string} itemId */
export function sendItemViewed(itemId) {
  sendNet({ type: 'item_viewed', itemId });
}

/** Register a callback fired when any item's view count changes. */
export function onItemViewCount(cb) {
  onItemViewCountCallbacks.push(cb);
}

export function notifyLocalAvatarChanged() {
  sendNet({ type: 'avatar', avatarUrl: localAvatarUrl() });
}

export function notifyLocalNameChanged() {
  sendNet({ type: 'name', name: state.localPlayerName });
}
