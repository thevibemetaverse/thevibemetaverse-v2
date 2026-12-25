import * as THREE from 'three';
import { state } from './state.js';
import { FOG_DENSITY, MAX_DELTA } from './constants.js';
import { createRenderer, onResize } from './renderer.js';
import { initQuality, updateQuality } from './quality.js';
import { on } from './bus.js';
import { updateEnv } from './env.js';
import { createCamera, updateCamera } from './camera.js';
import { createWorld, updateTrees } from './world.js';
import { setupLighting, updateLighting } from './lighting.js';
import { initPostFx, renderFrame } from './postfx.js';
import { createPlayer, updatePlayer } from './player.js';
import { loadPlayerModel } from './character.js';
import { initAvatarPicker } from './avatar-picker.js';
import { setupPlayerControls } from './controls.js';
import { initMobileControls } from './mobile-controls.js';
import { initPortals, updatePortals } from './portals.js';
import { initGrass, updateGrass } from './grass.js';
import { initSettings, updateSettings } from './settings.js';
import { initModels } from './models.js';
import { initDevTools } from './dev-tools.js';
import { initPortalEditor } from './portal-editor.js';
import { initClouds, updateClouds } from './clouds.js';
import { initMultiplayer, updateMultiplayer, notifyLocalNameChanged } from './multiplayer.js';
import { initNametag, setLocalNametagVisible } from './nametag.js';
import { beginInputFrame } from './input.js';
import { initWebXR, syncXrControllersToWorldAnchor } from './webxr.js';
import { initUi } from './ui.js';
import { initInteract, updateInteract } from './interact.js';
import { initFx, updateFx } from './fx.js';
import { initWater, updateWater } from './water.js';
import { initCritters, updateCritters } from './critters.js';
import { initSocial, updateSocial } from './social.js';
import { initPhotoMode, updatePhotoMode } from './photo-mode.js';
import { initClothes } from './clothes.js';
import { initMirror, updateMirror } from './mirror.js';
import { initAudio, updateAudio } from './audio.js';
import { initEmotes, updateEmotes } from './emotes.js';
import { initLand, updateLand } from './land.js';
import { initLamps, updateLamps } from './lamps.js';
import { initPlay, updatePlay } from './play.js';
import { initCarry, updateCarry } from './carry.js';
import { initBroadcast, updateBroadcast } from './broadcast.js';
import { initRegions, updateRegions } from './regions.js';
import { initHorizon, updateHorizon } from './horizon.js';
import { initVista, updateVista } from './vista.js';
import { initOpening, updateOpening } from './opening.js';
import { initAccount } from './account.js';
import { initMenu } from './menu.js';
import { initBuild, updateBuild } from './build.js';
import { initGreen, updateGreen } from './green.js';
import { initWeather, updateWeather } from './weather.js';
import { initStory } from './story.js';
import { initSay, updateSay } from './say.js';
import { initNpcs, updateNpcs } from './npc.js';
import { initNeighbors, updateNeighbors } from './neighbors.js';
import { initGreenFolk, updateGreenFolk } from './npc-green.js';
import { initWonder, updateWonder } from './wonder.js';

/**
 * One broken feature must never cost someone the whole world: a feature that
 * throws is logged and switched off, everything else keeps running.
 * @type {Set<string>}
 */
const disabled = new Set();

function guard(name, fn, arg) {
  if (disabled.has(name)) return;
  try {
    fn(arg);
  } catch (err) {
    disabled.add(name);
    console.error(`[game] ${name} failed and was disabled:`, err);
  }
}

/** Self-contained features: [name, init, update]. Order = init order and update order. */
const FEATURES = [
  ['land', initLand, updateLand],
  ['regions', initRegions, updateRegions],
  ['story', initStory, () => {}],
  ['say', initSay, updateSay], // before carry: while someone talks, E belongs to them
  ['carry', initCarry, updateCarry],
  ['play', initPlay, updatePlay],
  ['broadcast', initBroadcast, updateBroadcast],
  ['lamps', initLamps, updateLamps],
  ['vista', initVista, updateVista],
  ['build', initBuild, updateBuild],
  ['opening', initOpening, updateOpening],
  ['neighbors', initNeighbors, updateNeighbors],
  ['green-folk', initGreenFolk, updateGreenFolk],
  ['npcs', initNpcs, updateNpcs],
  ['horizon', () => { initHorizon().catch((err) => console.warn('[horizon]', err)); }, updateHorizon],
  ['wonder', initWonder, updateWonder], // after land, before weather
  ['weather', initWeather, updateWeather],
  ['green', initGreen, updateGreen],
  ['water', initWater, updateWater],
  ['critters', initCritters, updateCritters],
  ['clothes', initClothes, () => {}],
  ['mirror', initMirror, updateMirror],
  ['emotes', initEmotes, updateEmotes],
  ['social', initSocial, updateSocial],
  ['photo-mode', initPhotoMode, updatePhotoMode],
  ['audio', initAudio, updateAudio],
];

export function init() {
  state.dom.errorToast = document.getElementById('error-toast');
  // Console / screenshot-tool handle (tools/shot.mjs).
  window.__vibe = { state, THREE };

  createRenderer();
  initQuality();
  initUi();
  initInteract();
  updateEnv();

  state.scene = new THREE.Scene();
  state.scene.fog = new THREE.FogExp2(0xCCE8FF, FOG_DENSITY);

  createCamera();
  guard('world', createWorld);
  guard('clouds', initClouds);
  guard('grass', initGrass);
  guard('lighting', setupLighting);
  guard('fx', initFx);
  createPlayer();

  setupPlayerControls();
  guard('mobile-controls', initMobileControls);
  guard('avatar', loadPlayerModel);
  guard('nametag', () => initNametag({ onNameChanged: notifyLocalNameChanged }));
  guard('avatar-picker', initAvatarPicker);
  guard('portals', () => initPortals(state.scene, state.player));
  guard('models', initModels);
  for (const [name, initFeature] of FEATURES) guard(name, initFeature);
  guard('postfx', initPostFx);
  guard('account', initAccount);
  guard('menu', initMenu);
  guard('settings', initSettings);
  guard('dev-tools', initDevTools);
  guard('portal-editor', initPortalEditor);
  // Last: every onNet() subscription must exist before `welcome` arrives.
  initMultiplayer();
  guard('webxr', initWebXR);

  window.addEventListener('resize', onResize);
  on('resize', onResize);
  state.renderer.setAnimationLoop(animate);
}

/**
 * @param {number} _time
 * @param {globalThis.XRFrame | undefined} frame
 */
function animate(_time, frame) {
  beginInputFrame(frame);
  const rawDelta = state.clock.getDelta();
  const delta = Math.min(rawDelta, MAX_DELTA);
  updateQuality(rawDelta);
  updateEnv();
  updatePlayer(delta);
  updateMultiplayer(delta);
  guard('grass', updateGrass);
  guard('world', updateTrees);
  guard('clouds', updateClouds, delta);
  guard('portals', updatePortals);
  for (const [name, , updateFeature] of FEATURES) guard(name, updateFeature, delta);
  updateInteract();
  guard('fx', updateFx, delta);
  // Camera last, so it follows wherever riding / launching left the player.
  updateCamera(delta);
  guard('lighting', updateLighting);
  if (state.animationMixer) state.animationMixer.update(delta);
  guard('settings', updateSettings);
  updateLocalAvatarForVr();
  renderFrame(delta);
  syncXrControllersToWorldAnchor(frame);
}

function updateLocalAvatarForVr() {
  const xr = state.renderer?.xr?.isPresenting === true;
  const hideBody = xr && state.vrPov === 'first';
  if (state.playerModel) state.playerModel.visible = !hideBody;
  setLocalNametagVisible(!hideBody);
}
