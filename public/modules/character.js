// @ts-check
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { gltfLoader } from './loader.js';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { burst } from './fx.js';
import { Avatar } from './avatar-rig.js';
import { createSilhouette } from './avatar-silhouette.js';
import { createSway, createVibeling, tintVibeling } from './avatar-vibeling.js';
import { AVATAR_ANIM_OVERRIDES, PLAYER_TARGET_HEIGHT } from './constants.js';

/**
 * Turns an avatar URL into an animated Avatar, and owns the local player's one.
 * An empty URL is the Metaverse Explorer. While a file loads, a figure of light stands in.
 * Remote players go through the same functions from multiplayer.js.
 */

export const BUNDLED_METAVERSE_EXPLORER = 'assets/models/metaverse-explorer.glb';
export const BUNDLED_ROBOT = 'assets/models/animated_humanoid_robot.glb';
export const BUNDLED_HARE = 'assets/models/hare_animated.glb';
/** Not a file: shaped like one so it travels through avatar_url and the server's validator. */
export const VIBELING = 'assets/models/vibeling.glb';

/**
 * @typedef {Object} AvatarTemplate
 * @property {THREE.Object3D} scene - pristine; only ever cloned
 * @property {number} scale
 * @property {THREE.Vector3} offset
 * @property {{ idle: THREE.AnimationClip | null, run: THREE.AnimationClip | null, idleRate: number, runRate: number }} clips
 */

/** @type {Map<string, Promise<AvatarTemplate>>} */
const templates = new Map();

/** Locomotion prefers an explicit run over a walk; idle ignores bind-pose clips. */
function pickClips(/** @type {THREE.AnimationClip[]} */ clips) {
  const find = (/** @type {RegExp} */ re) => clips.find((c) => re.test(c.name)) ?? null;
  const idle = find(/idle|stand|breath/i);
  const run = find(/run|sprint|jog/i) ?? find(/walk/i) ?? clips.find((c) => c !== idle) ?? null;
  return { idle, run };
}

/** Fraction of a surface's own colour it keeps in full shade, so faces never go grey. */
const SHADE_FILL = 0.16;
const SKIN_WARMTH = 0xffd2b4;

/**
 * Matte version of a glTF material. The originals expect an environment map; without
 * one, metal reads as black. This is also the cheapest lit material to draw.
 */
function toMatte(/** @type {any} */ m) {
  const matte = new THREE.MeshLambertMaterial({
    name: m.name, color: m.color, map: m.map, side: m.side,
    transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
    emissive: m.emissive, emissiveMap: m.emissiveMap,
  });
  if (/skin|nails/i.test(m.name)) matte.color.set(SKIN_WARMTH);
  if (matte.map && !matte.emissiveMap) {
    matte.emissiveMap = matte.map;
    matte.emissive.copy(matte.color).multiplyScalar(SHADE_FILL);
  }
  // Hair cards: cut out rather than blended, or they sort against the sky and water.
  if (matte.transparent && matte.map) {
    matte.transparent = false;
    matte.alphaTest = 0.4;
  }
  return matte;
}

/** @param {string} path @returns {Promise<AvatarTemplate>} */
async function parseTemplate(path) {
  const gltf = await gltfLoader.loadAsync(path);
  const { scene } = gltf;
  scene.traverse((o) => {
    const mesh = /** @type {any} */ (o);
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.material.isMeshStandardMaterial) mesh.material = toMatte(mesh.material);
  });
  const box = new THREE.Box3().setFromObject(scene);
  const scale = PLAYER_TARGET_HEIGHT / Math.max(box.max.y - box.min.y, 0.001);
  const centre = box.getCenter(new THREE.Vector3());
  const rates = AVATAR_ANIM_OVERRIDES[path];
  return {
    scene,
    scale,
    offset: new THREE.Vector3(-centre.x, -box.min.y, -centre.z).multiplyScalar(scale),
    clips: { ...pickClips(gltf.animations), idleRate: rates?.idle ?? 1, runRate: rates?.locomotion ?? 1 },
  };
}

/** Parse each avatar file once; every player using it gets a cheap skeleton clone. */
function loadTemplate(/** @type {string} */ path) {
  let p = templates.get(path);
  if (!p) {
    p = parseTemplate(path);
    p.catch(() => templates.delete(path)); // allow a retry after a network blip
    templates.set(path, p);
  }
  return p;
}

/** Poses reach well outside the bind-pose bounds, so give culling some slack. */
function padBounds(/** @type {THREE.Object3D} */ model) {
  model.traverse((o) => {
    const mesh = /** @type {any} */ (o);
    if (!mesh.isSkinnedMesh) return;
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius *= 2;
  });
}

/** A figure of light, ready at once, for as long as the real avatar takes to load. */
export function createPlaceholderAvatar() {
  const { model, tick, setReveal } = createSilhouette();
  padBounds(model);
  const avatar = new Avatar(model, {}, tick);
  avatar.setReveal = setReveal;
  return avatar;
}

function createVibelingAvatar(/** @type {string} */ seed) {
  const model = createVibeling(seed);
  padBounds(model);
  return new Avatar(model, {}, createSway(model));
}

/**
 * Independent, animated copy of an avatar. Geometry and materials stay shared.
 * @param {string} url - '' for the Metaverse Explorer
 * @param {string} seed - picks the Vibeling's suit
 */
export async function loadAvatar(url, seed) {
  if (url === VIBELING) return createVibelingAvatar(seed);
  const path = url || BUNDLED_METAVERSE_EXPLORER;
  const { scene, scale, offset, clips } = await loadTemplate(path);
  const model = cloneSkinned(scene);
  model.scale.multiplyScalar(scale);
  model.position.multiplyScalar(scale).add(offset);
  model.updateMatrixWorld(true);
  padBounds(model);
  if (path !== BUNDLED_METAVERSE_EXPLORER) return new Avatar(model, clips);
  // Its own clip swings the arms; the T-pose run needs the procedural legs.
  const explorer = new Avatar(model);
  explorer.tPoses = true;
  return explorer;
}

/** For someone still made of light whose own avatar can't be had: anything beats nothing. */
export async function loadFallbackAvatar(/** @type {string} */ seed) {
  return loadAvatar('', seed).catch(() => createVibelingAvatar(seed));
}

/**
 * Put a new avatar where the old one was, mid-stride.
 * @param {THREE.Object3D} parent @param {Avatar | null} previous @param {Avatar} avatar
 */
export function replaceAvatar(parent, previous, avatar) {
  parent.add(avatar.root);
  if (!previous) return;
  avatar.motion = previous.motion;
  if (previous.setReveal) avatar.emergeFrom(previous);
  else previous.dispose();
}

const AVATAR_KEY = 'vibe:avatar';

/** Current avatar_url, or '' for the Metaverse Explorer. */
export function localAvatarUrl() {
  return new URLSearchParams(window.location.search).get('avatar_url') || '';
}

/** The URL is what portals pass on, so it stays the source of truth. */
function writeAvatarUrl(/** @type {string} */ url) {
  const u = new URL(window.location.href);
  if (url) u.searchParams.set('avatar_url', url);
  else u.searchParams.delete('avatar_url');
  history.replaceState(history.state, '', u);
}

/** Returning visitors keep the avatar they picked last time, unless a link names one. */
function restoreAvatarChoice() {
  if (localAvatarUrl()) return;
  try {
    const saved = localStorage.getItem(AVATAR_KEY);
    if (saved) writeAvatarUrl(saved);
  } catch {
    /* storage blocked */
  }
}

/** Others see the suit our public id picks; until the server tells us ours, use the name. */
const localSeed = () => state.wallet.pid || state.localPlayerName;

function setLocalAvatar(/** @type {Avatar} */ avatar) {
  const player = /** @type {THREE.Group} */ (state.player);
  replaceAvatar(player, state.avatar, avatar);
  state.avatar = avatar;
  state.playerModel = avatar.root;
  emit('local:model', avatar.root);
}

/** @param {string} path @param {boolean} celebrate - sparkle when the player chose it */
async function swapLocalAvatar(path, celebrate) {
  try {
    const avatar = await loadAvatar(path, localSeed());
    if (localAvatarUrl() !== path) return; // picked another meanwhile
    setLocalAvatar(avatar);
    avatar.kick(3);
    if (!celebrate || !state.player) return;
    const { x, y, z } = state.player.position;
    burst({ position: { x, y: y + 5, z }, count: 40, color: [0xffd977, 0xff9d6c, 0xb79bff], speed: 16, size: 0.7, spread: 2, life: 0.8 });
  } catch (err) {
    console.warn('Avatar failed to load:', path || 'default', err);
    if (!state.avatar?.setReveal) return; // keep the one they have
    const fallback = await loadFallbackAvatar(localSeed());
    if (state.avatar.setReveal) setLocalAvatar(fallback);
  }
}

export function loadPlayerModel() {
  restoreAvatarChoice();
  setLocalAvatar(createPlaceholderAvatar());
  swapLocalAvatar(localAvatarUrl(), false);
  on('wallet', refreshLocalTint);
}

let tintedFor = '';

/** Give the local Vibeling its final suit once the name or public id is known. */
export function refreshLocalTint() {
  const seed = localSeed();
  if (!state.playerModel || seed === tintedFor) return;
  tintedFor = seed;
  tintVibeling(state.playerModel, seed);
}

/** @param {string | null} urlOrNull - null for the Metaverse Explorer */
export function setPlayerAvatarUrl(urlOrNull) {
  writeAvatarUrl(urlOrNull ?? '');
  try {
    localStorage.setItem(AVATAR_KEY, urlOrNull ?? '');
  } catch {
    /* storage blocked */
  }
  swapLocalAvatar(urlOrNull ?? '', true);
  emit('local:avatar', urlOrNull ?? '');
}
