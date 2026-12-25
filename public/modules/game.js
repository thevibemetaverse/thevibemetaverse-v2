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
import { setupPlayerControls } from './controls.js';
import { initMobileControls } from './mobile-controls.js';
import { initPortals, updatePortals } from './portals.js';
import { initGrass, updateGrass } from './grass.js';
import { initSettings, updateSettings } from './settings.js';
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
import { initWhoami } from './whoami.js';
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
import { initEvening, updateEvening } from './evening.js';
import { initOpening, updateOpening } from './opening.js';
import { initAccount } from './account.js';
import { initMenu } from './menu.js';
import { initBuild, updateBuild } from './build.js';
import { initGreen, updateGreen } from './green.js';
import { initWeather, updateWeather } from './weather.js';
import { initStory } from './story.js';
import { initQuests } from './quests.js';
import { initQuestSteps, updateQuestSteps } from './quest-steps.js';
import { initPocket, updatePocket } from './pocket.js';
import { initStreet, updateStreet } from './street.js';
import { initNotebook } from './notebook.js';
import { initSay, updateSay } from './say.js';
import { initNpcs, updateNpcs } from './npc.js';
import { initNeighbors, updateNeighbors } from './neighbors.js';
import { initGreenFolk, updateGreenFolk } from './npc-green.js';
import { initTokens, updateTokens } from './tokens.js';
import { initWonder, updateWonder } from './wonder.js';
import { initNight, updateNight } from './night.js';
import { initUpdating } from './updating.js';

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
  ['quests', initQuests, () => {}], // before story: what you've answered is part of what's true
  ['story', initStory, () => {}],
  ['say', initSay, updateSay], // before carry: while someone talks, E belongs to them
  ['carry', initCarry, updateCarry],
  ['play', initPlay, updatePlay],
  ['broadcast', initBroadcast, updateBroadcast],
  ['lamps', initLamps, updateLamps],
  ['vista', initVista, updateVista],
  ['build', initBuild, updateBuild],
  ['tokens', initTokens, updateTokens], // after build: it asks about your house
  ['opening', initOpening, updateOpening],
  ['neighbors', initNeighbors, updateNeighbors],
  ['evening', initEvening, updateEvening],
  ['green-folk', initGreenFolk, updateGreenFolk],
  ['npcs', initNpcs, updateNpcs],
  ['pocket', initPocket, updatePocket],
  ['quest-steps', initQuestSteps, updateQuestSteps], // after pocket: the key asks it what's missing
  ['street', initStreet, updateStreet],
  ['notebook', initNotebook, () => {}],
  ['horizon', () => { initHorizon().catch((err) => console.warn('[horizon]', err)); }, updateHorizon],
  ['wonder', initWonder, updateWonder], // after land, before weather
  ['night', initNight, updateNight], // after opening and green-folk: it follows the one and borrows the other
  ['weather', initWeather, updateWeather],
  ['green', initGreen, updateGreen],
  ['water', initWater, updateWater],
  ['critters', initCritters, updateCritters],
  ['clothes', initClothes, () => {}],
  ['mirror', initMirror, updateMirror],
  ['whoami', initWhoami, () => {}], // after lamps and mirror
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
  guard('portals', () => { initPortals().catch((err) => console.warn('[portals]', err)); });
  for (const [name, initFeature] of FEATURES) guard(name, initFeature);
  guard('postfx', initPostFx);
  guard('account', initAccount);
  guard('menu', initMenu);
  guard('settings', initSettings);
  guard('updating', initUpdating);
  // Last: every onNet() subscription must exist before `welcome` arrives.
  initMultiplayer();
  guard('webxr', initWebXR);

  window.addEventListener('resize', onResize);
  on('resize', onResize);
  state.renderer.setAnimationLoop(animate);
  // The owner's speed test: `?bench=1`. Nobody else downloads it.
  if (new URLSearchParams(location.search).has('bench')) import('./bench.js').then((m) => m.initBench());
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
