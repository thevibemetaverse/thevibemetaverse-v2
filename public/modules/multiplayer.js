import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { connectNet, MOVE_FLAGS, onNet, sendNet } from './net.js';
import {
  MULTIPLAYER_SEND_INTERVAL_MS,
  ISLAND_RADIUS,
  LAKE_LEVEL,
  MOVE_FLAG_FLIP,
  REMOTE_INTERP_DELAY_MS,
  SEA_LEVEL,
  PLAYER_SPAWN_Z,
  DEFAULT_PLAYER_NAME,
} from './constants.js';
import {
  createPlaceholderAvatar,
  loadAvatar,
  loadFallbackAvatar,
  localAvatarUrl,
  refreshLocalTint,
  replaceAvatar,
} from './character.js';
import { tintVibeling } from './avatar-vibeling.js';
import { airJumpPuff, landingPuff, ring } from './movement-fx.js';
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
/** Snapshots kept per remote; at 20 Hz this comfortably covers the interpolation delay. */
const MAX_SAMPLES = 8;
/** Keep coasting this long past the newest snapshot before standing still. */
const EXTRAPOLATE_MS = 120;
/** After a pause the last sample is old; pretend it was this recent so they don't drift off slowly. */
const RESUME_GAP_MS = 60;
/** Remotes further than this animate at a third of the frame rate. */
const FAR_DISTANCE = 170;
/** Remote effects (dust, ripples) are only worth drawing nearby. */
const FX_DISTANCE = 120;

/** @type {Array<(itemId: string, count: number) => void>} */
const onItemViewCountCallbacks = [];
let lastSendAt = 0;
let lastSent = '';

function removeRemote(id) {
  const r = state.remotePlayers.get(id);
  if (!r) return;
  emit('remote:remove', r);
  r.avatar?.dispose();
  if (r.nametagSprite) {
    r.nametagSprite.material.map?.dispose();
    r.nametagSprite.material.dispose();
  }
  state.scene?.remove(r.group);
  state.remotePlayers.delete(id);
}

/** @param {import('./state.js').RemotePlayerRecord} r @param {import('./avatar-rig.js').Avatar} avatar */
function attachAvatar(r, avatar) {
  replaceAvatar(r.group, r.avatar, avatar);
  r.avatar = avatar;
  r.modelRoot = avatar.root;
}

/** @param {import('./state.js').RemotePlayerRecord} r @param {import('./avatar-rig.js').Avatar} avatar */
function showAvatar(r, avatar) {
  attachAvatar(r, avatar);
  avatar.kick(3);
  emit('remote:model', r);
}

/** The same suit their own screen shows. @param {import('./state.js').RemotePlayerRecord} r */
const suitSeed = (r) => r.pid || r.name;

/** @param {import('./state.js').RemotePlayerRecord} r */
async function loadModel(r) {
  const url = r.avatarUrl;
  try {
    const avatar = await loadAvatar(url, suitSeed(r));
    // They may have left or switched avatars while this loaded.
    if (state.remotePlayers.get(r.id) !== r || r.avatarUrl !== url) avatar.dispose();
    else showAvatar(r, avatar);
  } catch (err) {
    console.warn('Remote avatar failed to load:', r.id, err);
    if (!r.avatar?.setReveal) return; // keep the one they have
    const fallback = await loadFallbackAvatar(suitSeed(r));
    if (state.remotePlayers.get(r.id) === r && r.avatar.setReveal) showAvatar(r, fallback);
    else fallback.dispose();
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
    avatar: null,
    samples: [],
    placedAt: performance.now(),
    velocity: new THREE.Vector3(),
    turn: 0,
    sinceRipple: 0,
    skippedDelta: 0,
    targetPosition: group.position.clone(),
    targetRotY: group.rotation.y,
    moving: false,
    nametagSprite,
  };
  state.remotePlayers.set(info.id, record);
  attachAvatar(record, createPlaceholderAvatar());
  emit('remote:add', record);
  loadModel(record);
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
      if (r.targetPosition.distanceTo(_v.set(x, y, z)) > TELEPORT_DIST) {
        r.samples.length = 0;
        r.group.position.set(x, y, z);
      }
      r.targetPosition.set(x, y, z);
      r.targetRotY = ry;
      pushSample(r, { t: performance.now(), x, y, z, ry, moving: moving === 1, flags });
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
    if (r.modelRoot) tintVibeling(r.modelRoot, suitSeed(r));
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
  on('local:avatar', () => sendNet({ type: 'avatar', avatarUrl: localAvatarUrl() }));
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
  refreshLocalTint(); // the avatar was made before the name was known
  connectNet(() => ({ avatarUrl: localAvatarUrl(), name: state.localPlayerName }));
}

const _v = new THREE.Vector3();
const _prev = new THREE.Vector3();
let frame = 0;

const angleDelta = (a, b) => THREE.MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;

function pushSample(r, sample) {
  const last = r.samples[r.samples.length - 1];
  if (last && sample.t - last.t > EXTRAPOLATE_MS * 2) last.t = sample.t - RESUME_GAP_MS;
  r.samples.push(sample);
  if (r.samples.length > MAX_SAMPLES) r.samples.shift();
}

/** Place a remote where it was a moment ago, between two snapshots we already have. */
function interpolate(r, delta) {
  const { samples, group } = r;
  if (!samples.length) return;
  const now = performance.now();
  const t = now - REMOTE_INTERP_DELAY_MS;
  let i = samples.length - 1;
  while (i > 0 && samples[i].t > t) i--;
  const a = samples[i];
  const b = samples[i + 1];
  r.moving = a.moving;
  r.flags = a.flags;

  _prev.copy(group.position);
  let ry = a.ry;
  if (b) {
    const k = THREE.MathUtils.clamp((t - a.t) / Math.max(1, b.t - a.t), 0, 1);
    group.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    ry += angleDelta(a.ry, b.ry) * k;
  } else if (a.moving && t - a.t < EXTRAPOLATE_MS) {
    // The next snapshot is late: carry on in a straight line.
    group.position.addScaledVector(r.velocity, delta);
  } else {
    // Eased, so an extrapolation that overshot settles instead of snapping back.
    group.position.lerp(_v.set(a.x, a.y, a.z), 1 - Math.exp(-14 * delta));
  }
  // Wall time, not the clamped game delta: remotes keep moving at full speed through a slow frame.
  const dt = Math.max(0.001, (now - r.placedAt) / 1000);
  r.placedAt = now;
  const smooth = 1 - Math.exp(-12 * dt);
  r.velocity.lerp(_v.subVectors(group.position, _prev).divideScalar(dt), smooth);
  r.turn += (angleDelta(group.rotation.y, ry) / dt - r.turn) * smooth;
  group.rotation.y = ry;
}

/** The same dust, rings and ripples the local player gets, from flags alone. */
function remoteEffects(r, before, vy, delta) {
  const at = r.group.position;
  if (!state.player || at.distanceToSquared(state.player.position) > FX_DISTANCE ** 2) return;
  const rose = r.flags & ~before;
  const fell = before & ~r.flags;
  if (rose & MOVE_FLAG_FLIP) airJumpPuff(at);
  if (fell & MOVE_FLAGS.AIRBORNE && !(r.flags & MOVE_FLAGS.SWIMMING)) {
    landingPuff(at, -vy);
    r.avatar.kick(-Math.min(110, Math.max(0, -vy)) * 0.075);
  }
  r.sinceRipple += delta;
  if (r.flags & MOVE_FLAGS.SWIMMING && r.sinceRipple > (r.moving ? 0.3 : 1)) {
    r.sinceRipple = 0;
    ring({ x: at.x, y: Math.hypot(at.x, at.z) > ISLAND_RADIUS - 60 ? SEA_LEVEL : LAKE_LEVEL, z: at.z }, { radius: 4, strength: 0.3 });
  }
}

function animateRemote(r, delta) {
  const m = r.avatar.motion;
  m.flags = r.flags;
  m.moving = r.moving;
  m.speed = Math.hypot(r.velocity.x, r.velocity.z);
  m.vy = r.velocity.y;
  m.turn = THREE.MathUtils.clamp(r.turn, -4, 4);
  r.avatar.update(delta);
}

export function updateMultiplayer(delta) {
  sendState();
  frame++;
  let n = 0;
  for (const r of state.remotePlayers.values()) {
    const before = r.flags;
    const vy = r.velocity.y;
    interpolate(r, delta);
    r.group.visible = !env.staged; // the opening picture has one person in it
    if (!r.avatar) continue;
    remoteEffects(r, before, vy, delta);
    r.skippedDelta += delta;
    const far = state.player && r.group.position.distanceToSquared(state.player.position) > FAR_DISTANCE ** 2;
    if (far && (frame + n++) % 3) continue;
    animateRemote(r, r.skippedDelta);
    r.skippedDelta = 0;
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

export function notifyLocalNameChanged() {
  refreshLocalTint();
  sendNet({ type: 'name', name: state.localPlayerName });
}
