// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { burst } from './fx.js';
import { MOVE_FLAGS, onNet, sendNet } from './net.js';
import { addCylinder, groundHeightAt } from './physics.js';
import { addInteractable } from './interact.js';
import { closePanel, onKey, openPanelId, toast, togglePanel } from './ui.js';
import { playSfx } from './audio.js';
import { coastDistance, terrainHeight } from './terrain.js';
import { createRig } from './fishing-rig.js';
import { fishGeometry, fishMaterial } from './fish-model.js';
import {
  buildCatcher, buildGauge, buildLog, drawGauge, drawNextPortrait, hideCard, showBang, showCard, showCatcher, showGauge,
} from './fishing-ui.js';
import { FISH, fishById, formatSize } from '../shared/fish.js';
import {
  DOCK_POSITION, FISHING_CANCEL_DIST, FISHING_CAST_DIST, FISHING_REACH, FISHING_REMOTE_RIGS, LAKE_LEVEL, SEA_LEVEL, ZONES,
} from './constants.js';

/**
 * Fishing: cast, wait, hook, reel, show off. The server decides what bites and
 * when (server/features/fishing.js); this file is the feel of it.
 *
 * @typedef {'idle' | 'casting' | 'waiting' | 'bite' | 'hooked' | 'reeling' | 'landing' | 'card'} Phase
 */

const CAST_S = 0.85;
/** Give up if the server goes quiet for this long. */
const REPLY_TIMEOUT_S = 5;
const LOG_PANEL = 'fish-log';
const SPOT_CHECK_S = 0.25;
const CAST_TRIES = [1, 0.75, 0.5];
const BOARD_AT = { x: -110, z: 102 };
const SPLASH = [0xffffff, 0xbfe9ff, 0x8fe3ff];
const RARITY_BURST = {
  common: [0xffffff, 0xbfe9ff], uncommon: [0x8ef0b0, 0xffffff], rare: [0x8fe3ff, 0xffffff],
  epic: [0xb79bff, 0xff8fc4, 0xffffff], legendary: [0xffd977, 0xff9d6c, 0xffffff],
};

/** @type {Phase} */
let phase = 'idle';
let clock = 0; // real seconds in this phase: bites are timed against the server, however slow the frames
let enteredAt = 0;
let time = 0;
/** @type {ReturnType<typeof createRig> | null} */
let rig = null;
const target = new THREE.Vector3();
const stand = new THREE.Vector3();
const from = new THREE.Vector3();
let waterY = 0;

/** @type {{ wait: number, window: number, nibbles: number[] } | null} */
let bite = null;
let holding = false;
let clickIn = 0;
const fight = { reel: 3, pull: 0.3, progress: 0, tension: 0, running: false, warning: false, turnIn: 0, slack: 0, side: 1 };

/** @type {import('./fishing-ui.js').FishLog} */
let log = {};
/** @type {{ pid: string, name: string, fish: string, size: number }[]} */
let board = [];

let spotIn = 0;
let canCast = false;

function enter(/** @type {Phase} */ next) {
  phase = next;
  clock = 0;
  enteredAt = performance.now();
  showBang(next === 'bite');
  showCatcher(next === 'bite' || next === 'hooked' || next === 'reeling');
  showGauge(next === 'reeling');
}

// -- Finding water --

/** Surface height if (x, z) is open water, else null. */
function waterLevel(/** @type {number} */ x, /** @type {number} */ z) {
  const { LAKE } = ZONES;
  const ground = terrainHeight(x, z);
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) {
    const underDock = x > DOCK_POSITION.x - 8 && Math.abs(z - DOCK_POSITION.z) < 8;
    return ground < LAKE_LEVEL - 0.8 && !underDock ? LAKE_LEVEL : null;
  }
  return coastDistance(x, z) > 0 && ground < SEA_LEVEL - 0.6 ? SEA_LEVEL : null;
}

/** Pick a landing spot: straight ahead if possible, otherwise the nearest direction with water. */
function findSpot() {
  const player = /** @type {THREE.Group} */ (state.player);
  const { x, z } = player.position;
  for (let turn = 0; turn <= 6; turn++) {
    for (const side of turn && turn < 6 ? [1, -1] : [1]) {
      const a = player.rotation.y + (side * turn * Math.PI) / 6;
      for (const reach of CAST_TRIES) {
        const d = FISHING_REACH + (FISHING_CAST_DIST - FISHING_REACH) * reach;
        const tx = x + Math.sin(a) * d;
        const tz = z + Math.cos(a) * d;
        const level = waterLevel(tx, tz);
        if (level === null) continue;
        target.set(tx, level, tz);
        return true;
      }
    }
  }
  return false;
}

/** Within reach of a shoreline, feet dry. */
function nearWater() {
  const player = /** @type {THREE.Group} */ (state.player);
  const { x, y, z } = player.position;
  if (y > 14 || state.moveFlags & (MOVE_FLAGS.SWIMMING | MOVE_FLAGS.RIDING | MOVE_FLAGS.BOARDING)) return false;
  const toLake = Math.hypot(x - ZONES.LAKE.x, z - ZONES.LAKE.z) - ZONES.LAKE.r;
  if (toLake > FISHING_REACH && coastDistance(x, z) < -FISHING_REACH - 8) return false;
  return findSpot();
}

// -- Casting and waiting --

function cast() {
  if (!rig || !state.player || !findSpot()) return;
  if (!sendNet({ type: 'fish_cast', x: +target.x.toFixed(1), z: +target.z.toFixed(1) })) {
    toast('Still connecting. Try again in a second.');
    return;
  }
  hideCard();
  hero.visible = false;
  const p = state.player;
  p.rotation.y = Math.atan2(target.x - p.position.x, target.z - p.position.z);
  stand.copy(p.position);
  waterY = target.y;
  bite = null;
  holding = false;
  rig.show(p);
  rig.bobber.copy(p.position);
  rig.bobber.y += 9;
  rig.update({ delta: 0, tension: 0, swing: 0.9, waterY });
  from.copy(rig.tip);
  playSfx('cast', { position: p.position });
  enter('casting');
}

function splash(/** @type {number} */ amount) {
  if (!rig) return;
  rig.ripple(Math.min(1, amount * 1.3));
  burst({ position: rig.bobber, count: Math.round(8 + amount * 30), color: SPLASH, speed: 5 + amount * 5, size: 0.5 + amount * 0.3, life: 0.7, gravity: 26, velocity: { x: 0, y: 5 + amount * 7, z: 0 } });
}

/** Stop fishing and put everything away. */
function reelIn() {
  if (phase === 'idle') return;
  if (phase !== 'card' && phase !== 'landing') sendNet({ type: 'fish_stop' });
  rig?.hide();
  hideCard();
  hero.visible = false;
  holding = false;
  enter('idle');
}

function lose(/** @type {string} */ text) {
  splash(0.7);
  reelIn();
  toast(text);
}

function hook(/** @type {boolean} */ pressed) {
  sendNet({ type: 'fish_hook' });
  playSfx('reel');
  splash(0.5);
  holding = pressed;
  enter('hooked');
}

/** E, the prompt, or a tap: whatever makes sense right now. */
function act() {
  if (phase === 'idle') cast();
  else if (phase === 'bite') hook(false);
  else if (phase === 'waiting') {
    if (bite && clock > bite.wait - 0.25) return; // a hair early: don't punish it
    reelIn();
  }
}

function label() {
  if (phase === 'idle') return 'Cast a line';
  if (phase === 'bite') return 'Hook it';
  return phase === 'waiting' ? 'Reel in' : ''; // no prompt, but E still belongs to the rod
}

function updateCasting() {
  const r = /** @type {NonNullable<typeof rig>} */ (rig);
  const t = Math.min(1, clock / CAST_S);
  const fly = Math.max(0, (t - 0.25) / 0.75);
  r.bobber.lerpVectors(fly > 0 ? from : r.tip, target, fly);
  r.bobber.y = THREE.MathUtils.lerp(from.y, waterY, fly) + Math.sin(fly * Math.PI) * 6;
  if (t < 1) return;
  playSfx('splash', { position: r.bobber, volume: 0.7, pitch: 1.2 });
  splash(0.35);
  enter('waiting');
}

function updateWaiting() {
  const r = /** @type {NonNullable<typeof rig>} */ (rig);
  if (!bite) {
    if (clock > REPLY_TIMEOUT_S) lose('The line went quiet. Try another cast.');
    return;
  }
  if (bite.nibbles.length && clock > bite.nibbles[0]) {
    bite.nibbles.shift();
    dip = 0.75;
    r.ripple(0.55);
    playSfx('nibble', { position: r.bobber });
  }
  if (clock < bite.wait) return;
  dip = 0;
  splash(0.8);
  playSfx('bite');
  enter('bite');
}

let dip = 0;
function floatBobber(/** @type {number} */ delta) {
  const r = /** @type {NonNullable<typeof rig>} */ (rig);
  dip = Math.max(0, dip - delta * 2.4);
  const under = phase === 'bite' || phase === 'hooked' ? 1.5 + Math.sin(time * 23) * 0.35 : 0;
  r.bobber.set(
    target.x + (under ? Math.sin(time * 17) * 0.5 : 0),
    waterY + 0.1 + Math.sin(time * 1.9) * 0.14 - Math.sin(dip * Math.PI) * 0.8 - under,
    target.z + (under ? Math.cos(time * 13) * 0.5 : 0)
  );
}

// -- The fight --

function startFight(msg) {
  Object.assign(fight, {
    reel: msg.reel, pull: msg.pull, progress: 0, tension: 0.12, running: false, warning: false, slack: 0,
    turnIn: 1.1 + Math.random() * 0.6, side: Math.random() < 0.5 ? -1 : 1,
  });
  enter('reeling');
}

/** The fish alternates between tiring and running, with a short tell before each run. */
function updateFish(/** @type {number} */ delta) {
  fight.turnIn -= delta;
  if (fight.turnIn > 0) return;
  if (fight.running) {
    fight.running = false;
    fight.turnIn = 0.9 + Math.random() * 1.1 + (1 - fight.pull) * 0.8;
  } else if (fight.warning) {
    fight.warning = false;
    fight.running = true;
    fight.side = -fight.side;
    fight.turnIn = 0.55 + Math.random() * 0.35 + fight.pull * 0.5;
    splash(0.4 + fight.pull * 0.5);
    playSfx('splash', { position: rig?.bobber, volume: 0.45 + fight.pull * 0.3, pitch: 1.1 });
  } else {
    fight.warning = true;
    fight.turnIn = 0.42;
  }
}

function updateReeling(/** @type {number} */ delta) {
  updateFish(delta);
  const f = fight;
  const pulling = holding || state.keys.KeyE === true;
  if (pulling) {
    f.tension += (f.running ? 1.05 + 0.8 * f.pull : 0.05 + 0.1 * f.pull) * delta;
    f.progress += ((f.running ? 0.2 : 1) / f.reel) * delta;
    f.slack = 0;
    clickIn -= delta * (f.running ? 0.5 : 1);
    if (clickIn <= 0) {
      clickIn = 0.085;
      playSfx('reel', { pitch: 0.9 + f.tension * 0.5 });
    }
  } else {
    f.tension = Math.max(0, f.tension - (f.running ? 0.75 : 1.1) * delta);
    f.progress = Math.max(0, f.progress - (f.running ? 0.05 + 0.05 * f.pull : 0.015) * delta);
    f.slack += f.running ? 0 : delta;
  }

  const r = /** @type {NonNullable<typeof rig>} */ (rig);
  const near = 0.72 * f.progress;
  r.bobber.lerpVectors(target, stand, near);
  // Runs dart sideways across the line.
  const dx = stand.x - target.x;
  const dz = stand.z - target.z;
  const len = Math.hypot(dx, dz) || 1;
  sway += ((f.running ? f.side * 5 : Math.sin(time * 2.1) * 1.2) - sway) * Math.min(1, delta * 5);
  r.bobber.x += (-dz / len) * sway;
  r.bobber.z += (dx / len) * sway;
  r.bobber.y = waterY - 0.35 + Math.sin(time * 19) * 0.16;
  wakeIn -= delta;
  if (wakeIn <= 0) {
    wakeIn = f.running ? 0.16 : 0.42;
    splash(f.running ? 0.3 : 0.08);
  }

  drawGauge({ progress: f.progress, tension: f.tension, running: f.running, warning: f.warning, holding: pulling, touch: state.isTouchDevice, time });

  if (f.tension >= 1) {
    playSfx('snap');
    lose('The line snapped. Let go when it runs.');
  } else if (f.slack > 5) {
    lose('Too much slack. It slipped away.');
  } else if (f.progress >= 1) {
    sendNet({ type: 'fish_land' });
    splash(1);
    playSfx('splash', { position: r.bobber });
    enter('landing');
  }
}
let sway = 0;
let wakeIn = 0;

// -- The catch --

const hero = new THREE.Mesh(new THREE.BufferGeometry(), fishMaterial({ studio: true }));
const heroPose = { scale: 0 };
const v = new THREE.Vector3();

/** Floats in front of the lens, above the card, whatever the camera is doing. */
function setupHero() {
  hero.visible = false;
  hero.frustumCulled = false; // positioned at draw time, straight from the camera
  hero.matrixAutoUpdate = false;
  hero.matrixWorldAutoUpdate = false;
  hero.renderOrder = 1000; // over nametags
  hero.material.transparent = true; // drawn after the world…
  hero.onBeforeRender = (renderer, _scene, camera) => {
    renderer.clearDepth(); // …and in front of it
    const cam = /** @type {THREE.PerspectiveCamera} */ (camera);
    const depth = 12;
    const viewH = 2 * depth * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const viewW = viewH * cam.aspect;
    const { radius, center } = /** @type {THREE.Sphere} */ (hero.geometry.boundingSphere);
    const short = window.innerHeight < 700; // the card takes up more of a short window
    const size = (Math.min(viewW * 0.36, viewH * (short ? 0.15 : 0.21)) / radius) * heroPose.scale;
    hero.rotation.set(0.12 + Math.sin(time * 1.1) * 0.06, -0.55 + Math.sin(time * 0.8) * 0.5, Math.sin(time * 1.4) * 0.05);
    hero.scale.setScalar(size);
    v.copy(center).multiply(hero.scale).applyEuler(hero.rotation);
    hero.position.set(-v.x, viewH * (short ? 0.23 : 0.17) - v.y + Math.sin(time * 1.7) * 0.12, -depth);
    hero.updateMatrix();
    hero.matrixWorld.multiplyMatrices(cam.matrixWorld, hero.matrix);
  };
  state.scene?.add(hero);
}

function reveal(msg) {
  const fish = fishById(msg.fish);
  if (!fish || phase !== 'landing') return;
  log[fish.id] = { n: msg.n, best: msg.best };
  board = msg.board;
  rig?.hide();
  hero.geometry = fishGeometry(fish);
  hero.visible = true;
  heroPose.scale = 0;
  enter('card');
  const p = /** @type {THREE.Group} */ (state.player).position;
  const grand = fish.rarity === 'legendary' || fish.rarity === 'epic';
  burst({ position: { x: p.x, y: p.y + 9, z: p.z }, count: grand ? 160 : 50, color: RARITY_BURST[fish.rarity], speed: grand ? 26 : 15, size: grand ? 0.9 : 0.6, life: 1.4, gravity: 6, shell: grand });
  playSfx(fish.rarity === 'legendary' ? 'levelup' : 'catch');
  if (grand) playSfx('star');
  showCard(msg, { onAgain: cast, onLog: openLog, onClose: reelIn, touch: state.isTouchDevice });
  emit('quest', { id: 'fish' });
}

function updateHero() {
  if (!hero.visible) return;
  // Springy pop, slightly past full size.
  const t = clock / 0.55;
  heroPose.scale = t >= 1 ? 1 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
  hero.material.uniforms.uTime.value = time;
}

// -- Fish log --

function openLog() {
  if (phase === 'card') reelIn();
  if (openPanelId() === LOG_PANEL) return;
  togglePanel({ id: LOG_PANEL, title: 'Fish log', wide: true, content: buildLog(log, board, state.wallet.pid) });
  sendNet({ type: 'fish_board' });
}

function refreshLog() {
  if (openPanelId() !== LOG_PANEL) return;
  closePanel();
  togglePanel({ id: LOG_PANEL, title: 'Fish log', wide: true, content: buildLog(log, board, state.wallet.pid) });
}

/** Noticeboard where the pier meets the shore. */
function buildNoticeboard() {
  const y = groundHeightAt(BOARD_AT.x, BOARD_AT.z);
  const wood = (geo, color) => {
    const c = new THREE.Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const frame = mergeGeometries([
    wood(new THREE.BoxGeometry(0.5, 9, 0.5).translate(-3.6, 4, 0), 0x7d5230),
    wood(new THREE.BoxGeometry(0.5, 9, 0.5).translate(3.6, 4, 0), 0x7d5230),
    wood(new THREE.BoxGeometry(7.6, 4.6, 0.3).translate(0, 5.6, 0), 0x8f6238),
    wood(new THREE.BoxGeometry(8.8, 0.4, 1.7).rotateX(0.32).translate(0, 8.7, 0.3), 0xd8674a),
  ]);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(frame, new THREE.MeshLambertMaterial({ vertexColors: true })));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.9, 4), new THREE.MeshLambertMaterial({ map: signTexture() }));
  sign.position.set(0, 5.6, 0.17);
  group.add(sign);
  group.position.set(BOARD_AT.x, y, BOARD_AT.z);
  group.rotation.y = 1.05;
  for (const side of [-3.6, 3.6]) {
    addCylinder({ x: BOARD_AT.x + Math.cos(1.05) * side, z: BOARD_AT.z - Math.sin(1.05) * side, r: 0.4, minY: y - 1, maxY: y + 8 });
  }
  state.scene?.add(group);
  addInteractable({ position: { x: BOARD_AT.x, y, z: BOARD_AT.z }, radius: 9, label: 'Open the fish log', onInteract: openLog, enabled: () => phase === 'idle' });
}

function signTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 296;
  const c = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  c.fillStyle = '#f6e8cb';
  c.fillRect(0, 0, 512, 296);
  c.fillStyle = '#2b4a5e';
  c.textAlign = 'center';
  c.font = '800 70px ui-rounded, Nunito, system-ui, sans-serif';
  c.fillText('Fish log', 256, 98);
  c.font = '600 30px ui-rounded, Nunito, system-ui, sans-serif';
  c.fillText(`${FISH.length} species. One landlord.`, 256, 258);
  c.lineWidth = 7;
  c.strokeStyle = '#d8674a';
  c.lineJoin = 'round';
  c.beginPath();
  c.ellipse(262, 168, 74, 34, 0, 0, Math.PI * 2);
  c.moveTo(192, 168);
  c.lineTo(146, 138);
  c.lineTo(146, 198);
  c.closePath();
  c.stroke();
  c.beginPath();
  c.arc(302, 160, 5, 0, Math.PI * 2);
  c.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// -- Other people fishing --

/** @type {Map<string, { rig: ReturnType<typeof createRig>, y: number }>} */
const others = new Map();
/** @type {ReturnType<typeof createRig>[]} */
const spare = [];
/** @type {{ mesh: THREE.Mesh, owner: THREE.Object3D | null, left: number }[]} */
const trophies = [];

function onRemoteLine(msg) {
  const current = others.get(msg.id);
  if (current) {
    current.rig.hide();
    spare.push(current.rig);
    others.delete(msg.id);
  }
  const who = state.remotePlayers.get(msg.id);
  if (!who || typeof msg.x !== 'number' || others.size >= FISHING_REMOTE_RIGS) return;
  const r = spare.pop() ?? createRig();
  const y = waterLevel(msg.x, msg.z) ?? LAKE_LEVEL;
  r.bobber.set(msg.x, y, msg.z);
  r.show(who.group);
  others.set(msg.id, { rig: r, y });
  playSfx('cast', { position: who.group.position, volume: 0.6 });
}

/** Someone landed one: they hold it over their head for a few seconds. */
function onRemoteShow(msg) {
  const who = state.remotePlayers.get(msg.id);
  const fish = fishById(msg.fish);
  if (!who || !fish) return;
  let t = trophies.find((x) => !x.owner);
  if (!t && trophies.length < 4) trophies.push((t = { mesh: new THREE.Mesh(new THREE.BufferGeometry(), fishMaterial()), owner: null, left: 0 }));
  if (!t) return;
  t.mesh.geometry = fishGeometry(fish);
  t.mesh.scale.setScalar(THREE.MathUtils.clamp(msg.size * 0.055, 2.6, 11));
  t.owner = who.group;
  t.left = 5;
  who.group.add(t.mesh);
  playSfx('catch', { position: who.group.position, volume: 0.5 });
}

function dropTrophy(t) {
  t.mesh.removeFromParent();
  t.owner = null;
}

function updateOthers(/** @type {number} */ delta) {
  for (const o of others.values()) {
    o.rig.bobber.y = o.y + 0.1 + Math.sin(time * 1.9 + o.rig.bobber.x) * 0.14;
    o.rig.update({ delta, tension: 0.05, waterY: o.y });
  }
  for (const t of trophies) {
    if (!t.owner) continue;
    t.left -= delta;
    if (t.left <= 0) {
      dropTrophy(t);
      continue;
    }
    t.mesh.position.set(0, 14 + Math.sin(time * 2) * 0.3, 0);
    t.mesh.rotation.y = time * 1.3;
    lightSkin(t.mesh.material);
  }
}

function lightSkin(material) {
  const u = material.uniforms;
  u.uTime.value = time;
  u.uLight.value = 1 - env.night * 0.65;
  u.uSun.value.copy(env.night > 0.5 ? env.moonDir : env.sunDir);
}

// -- A fish jumps, now and then, to say the lake is worth a visit --

/** @type {THREE.Mesh | null} */
let leaper = null;
const leap = { waitS: 4, t: 1, x: 0, z: 0, yaw: 0 };
const LEAP_S = 1.05;

function updateLeaper(/** @type {number} */ delta) {
  if (!leaper) return;
  const p = /** @type {THREE.Group} */ (state.player).position;
  const { LAKE } = ZONES;
  if (leap.t < 1) {
    leap.t += delta / LEAP_S;
    const t = Math.min(1, leap.t);
    const along = (t - 0.5) * 9;
    leaper.position.set(leap.x + Math.cos(leap.yaw) * along, LAKE_LEVEL - 1 + Math.sin(t * Math.PI) * 6.5, leap.z - Math.sin(leap.yaw) * along);
    leaper.rotation.set(0, leap.yaw, Math.cos(t * Math.PI) * 1.05, 'YZX');
    lightSkin(leaper.material);
    if (leap.t >= 1) {
      leaper.visible = false;
      plop(leaper.position);
    }
    return;
  }
  leap.waitS -= delta;
  if (leap.waitS > 0 || Math.hypot(p.x - LAKE.x, p.z - LAKE.z) > 150) return;
  leap.waitS = 5 + Math.random() * 9;
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * LAKE.r * 0.6;
  Object.assign(leap, { t: 0, x: LAKE.x - 8 + Math.cos(a) * r, z: LAKE.z + Math.sin(a) * r, yaw: Math.random() * Math.PI * 2 });
  const lake = FISH.filter((f) => f.where.includes('lake') && f.rarity !== 'legendary');
  leaper.geometry = fishGeometry(lake[Math.floor(Math.random() * lake.length)]);
  leaper.visible = true;
  plop({ x: leap.x - Math.cos(leap.yaw) * 4.5, y: LAKE_LEVEL, z: leap.z + Math.sin(leap.yaw) * 4.5 });
}

function plop(/** @type {{ x: number, y: number, z: number }} */ at) {
  burst({ position: { x: at.x, y: LAKE_LEVEL, z: at.z }, count: 22, color: SPLASH, speed: 6, size: 0.6, life: 0.7, gravity: 26, velocity: { x: 0, y: 8, z: 0 } });
  playSfx('splash', { position: at, volume: 0.35, pitch: 1.15 });
}

// -- Lifecycle --

/**
 * Follows the player. Overhead while idle, so a friend or the noticeboard close by wins the
 * "press E" prompt; at their feet once a line is out, so nothing can steal the hook.
 */
const promptAt = { x: 0, y: 0, z: 0 };

export function initFishing() {
  rig = createRig();
  setupHero();
  buildCatcher((down) => {
    holding = down;
    if (down && phase === 'bite') hook(true);
  });
  buildGauge();
  buildNoticeboard();
  leaper = new THREE.Mesh(new THREE.BufferGeometry(), fishMaterial());
  leaper.visible = false;
  leaper.scale.setScalar(3.6);
  state.scene?.add(leaper);

  addInteractable({
    position: promptAt,
    radius: 10,
    label,
    onInteract: act,
    enabled: () => phase !== 'idle' || canCast,
  });
  onKey('KeyE', () => {
    if (phase === 'card' && clock > 0.5) cast();
  });
  onKey('Escape', reelIn);
  on('panel', (id) => {
    if (id && phase === 'card') reelIn();
  });
  on('net:close', reelIn);
  on('remote:remove', (r) => {
    onRemoteLine({ id: r.id });
    for (const t of trophies) if (t.owner === r.group) dropTrophy(t);
  });

  onNet('welcome', (msg) => {
    log = msg.fish?.log ?? {};
    board = msg.fish?.board ?? [];
  });
  onNet('fish_cast', (msg) => {
    if (phase !== 'casting' && phase !== 'waiting') return;
    const wait = msg.wait / 1000 - (phase === 'casting' ? CAST_S - clock : -clock);
    const nibbles = [0.35 + Math.random() * 0.2, 0.7 + Math.random() * 0.15].map((k) => wait * k);
    bite = { wait, window: msg.window / 1000, nibbles: wait > 4 ? nibbles : nibbles.slice(1) };
  });
  onNet('fish_fight', (msg) => {
    if (phase === 'hooked') startFight(msg);
  });
  onNet('fish_away', () => {
    if (phase === 'hooked' || phase === 'landing' || phase === 'bite') lose('It got away.');
  });
  onNet('fish_caught', reveal);
  onNet('fish_board', (msg) => {
    const changed = JSON.stringify(msg.board) !== JSON.stringify(board);
    board = msg.board;
    if (changed) refreshLog();
  });
  onNet('fish_line', onRemoteLine);
  onNet('fish_show', onRemoteShow);
  onNet('fish_legend', (msg) => {
    const fish = fishById(msg.fish);
    if (!fish) return;
    toast(`${msg.name} just landed ${fish.name.startsWith('The') ? '' : 'a '}${fish.name}, ${formatSize(msg.size)}`, { kind: 'event', ms: 5200 });
    playSfx('star');
  });
}

/** @param {number} delta */
export function updateFishing(delta) {
  if (!rig || !state.player) return;
  time = (time + delta) % 1000;
  clock = (performance.now() - enteredAt) / 1000;
  const p = state.player.position;
  promptAt.x = p.x;
  promptAt.y = p.y + (phase === 'idle' ? 9 : 0);
  promptAt.z = p.z;

  updateOthers(delta);
  updateLeaper(delta);
  updateHero();
  if (openPanelId() === LOG_PANEL) drawNextPortrait();

  if (phase === 'idle') {
    spotIn -= delta;
    if (spotIn <= 0) {
      spotIn = SPOT_CHECK_S;
      canCast = nearWater();
    }
    return;
  }
  if (Math.hypot(p.x - stand.x, p.z - stand.z) > FISHING_CANCEL_DIST) {
    reelIn();
    return;
  }
  if (phase === 'card') return;

  if (phase === 'casting') updateCasting();
  else if (phase === 'waiting') {
    floatBobber(delta);
    updateWaiting();
  } else if (phase === 'bite') {
    floatBobber(delta);
    if (bite && clock > bite.window) lose('Missed it. It’ll be back.');
  } else if (phase === 'hooked') {
    floatBobber(delta);
    if (clock > REPLY_TIMEOUT_S) lose('It got away.');
  } else if (phase === 'reeling') updateReeling(delta);
  else if (phase === 'landing' && clock > REPLY_TIMEOUT_S) lose('It got away.');

  const tension = phase === 'reeling' ? 0.2 + fight.tension * 0.8 : phase === 'bite' || phase === 'hooked' ? 0.5 : 0;
  const swing = phase === 'casting' ? Math.max(0, 0.9 - clock * 5) : 0;
  rig.update({ delta, tension, swing, afloat: phase !== 'casting', waterY });
}
