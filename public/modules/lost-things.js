// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { addInteractable } from './interact.js';
import { carrying } from './carry.js';
import { say, whisper } from './say.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { strike } from './audio-synth.js';
import { groundHeightAt } from './physics.js';
import { LOST_SHAPES, halo, trinket } from './trinkets.js';
import { quests } from './quests.js';
import { LOST, LOST_PAY } from '../shared/quests.js';

/**
 * Small things other people dropped on the Green. Anyone can trip over one; the door key in your pocket gets warm when
 * something is near: a pulse you can hear, quicker as you close in, and a glow on the thing itself.
 */

/** How near before the key knows. */
const WARM = 52;
const SEEN = 90;
const REACH = 6;

/** @type {THREE.Mesh[]} */
const meshes = [];
/** @type {THREE.Sprite} */
let glow;
let since = 0;
let pulse = 0;
let near = -1;
let distance = Infinity;
let told = false;
/** What someone's asked you to find, which counts as lost too. @type {() => ({ x: number, y: number, z: number } | null)} */
let wanted = () => null;
export const alsoLost = (/** @type {typeof wanted} */ fn) => { wanted = fn; };
const spot = new THREE.Vector3();

SFX.warm = {
  seconds: 0.7, gain: 0.2, send: 0.2, range: 80, jitter: 0.01,
  make(o) {
    strike(o, { f: 'A2', gain: 0.5, decay: 0.2, attack: 0.02, partials: [[1, 1, 1], [2, 0.3, 0.6]] });
    strike(o, { f: 'E3', at: 0.13, gain: 0.3, decay: 0.24, attack: 0.02, partials: [[1, 1, 1], [2, 0.2, 0.6]] });
  },
};

export function setUpLost(/** @type {(i: number) => boolean} */ found) {
  LOST.forEach((l, i) => {
    const mesh = trinket(LOST_SHAPES[i]());
    mesh.position.set(l.x, 0, l.z);
    mesh.rotation.y = i * 1.9;
    mesh.scale.setScalar(1.25);
    mesh.visible = false;
    mesh.castShadow = false;
    state.scene?.add(mesh);
    meshes.push(mesh);
    addInteractable({
      position: mesh.position, radius: REACH, label: `Pick up ${l.name}`,
      enabled: () => mesh.visible && !carrying(),
      onInteract: () => {
        const at = mesh.position.clone();
        if (!found(i)) return;
        playSfx('given', { position: at });
        const left = LOST.length - quests().lost.length;
        say('', [l.line, left ? `${LOST_PAY} tokens, for looking down.` : `${LOST_PAY} tokens. That’s all of them. The Green feels a bit heavier.`], { hush: true, auto: true });
      },
    });
  });
  glow = halo('#ffc46b', 9);
  glow.visible = false;
  state.scene?.add(glow);
  on('land:loaded', () => { since = 1; });
}

export function updateLost(/** @type {number} */ delta, /** @type {THREE.Vector3} */ p) {
  since += delta;
  if (since > 0.35) {
    since = 0;
    near = -1;
    distance = Infinity;
    const { lost, pocket } = quests();
    LOST.forEach((l, i) => {
      const d = Math.hypot(l.x - p.x, l.z - p.z);
      const mesh = meshes[i];
      const show = d < SEEN && !lost.includes(i);
      if (show && !mesh.visible) mesh.position.y = groundHeightAt(l.x, l.z, 60);
      mesh.visible = show;
      if (show && d < distance) { distance = d; near = i; spot.copy(mesh.position); }
    });
    const other = wanted();
    if (other) {
      const d = Math.hypot(other.x - p.x, other.z - p.z);
      if (d < distance) { distance = d; near = LOST.length; spot.set(other.x, other.y, other.z); }
    }
    glow.visible = pocket === 'key' && near >= 0 && distance < WARM;
    glow.position.copy(spot).setY(spot.y + 1);
  }
  if (!glow.visible) return;
  const k = 1 - distance / WARM;
  pulse += delta * (0.42 + k * 1.5);
  /** @type {THREE.SpriteMaterial} */ (glow.material).opacity = 0.2 + 0.4 * k * (0.6 + 0.4 * Math.cos(pulse * Math.PI * 2));
  if (pulse < 1) return;
  pulse %= 1;
  playSfx('warm', { volume: 0.35 + k * 0.65, pitch: 1 + k * 0.12 });
  if (!told) {
    told = true;
    whisper('The key’s warm.');
  }
}
