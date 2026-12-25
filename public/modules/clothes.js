// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { addDockButton, el, onKey, togglePanel } from './ui.js';
import { rename } from './nametag.js';
import { gearUp } from './worn.js';
import { has } from './quests.js';
import { WARDROBE, defaultLook } from '../shared/clothes.js';

/**
 * Real clothes for the Metaverse Explorer. Its garments are separate meshes, so colors are a tint over the
 * weave. A jacket is the shirt and the arms again, a finger's width further out.
 */

/** Mesh material names in the model, and which part of the look colors them. */
const PART = { 'T-shirt': 2, Jeans: 3, Sneakers: 4, embed_hair_male: 5 };
const CUT = { NONE: 0, JACKET: 1, OPEN: 2, COAT: 3, CARDIGAN: 4, CAPE: 5 };

/** @type {Map<string, THREE.Material>} shared between everyone wearing the same thing */
const cache = new Map();

/** The garment's own texture as light and dark, tinted. */
function dyed(/** @type {THREE.MeshLambertMaterial} */ source, /** @type {number} */ color, /** @type {number} */ lift) {
  const key = `${source.name}:${color}`;
  const known = cache.get(key);
  if (known) return known;
  const m = source.clone();
  m.color.set(color);
  m.emissive.set(color).multiplyScalar(0.16);
  m.emissiveMap = null;
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      #ifdef USE_MAP
        vec4 weave = texture2D(map, vMapUv);
        diffuseColor.rgb *= clamp(dot(weave.rgb, vec3(0.35, 0.5, 0.15)) * ${lift.toFixed(1)}, 0.25, 1.6);
        diffuseColor.a *= weave.a;
      #endif`);
  };
  m.customProgramCacheKey = () => `dyed:${lift}`;
  cache.set(key, m);
  return m;
}

function layerMaterial(/** @type {number} */ color, /** @type {number} */ cut, /** @type {boolean} */ sleeve) {
  const key = `layer:${color}:${cut}:${sleeve}`;
  const known = cache.get(key);
  if (known) return known;
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.78, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <skinning_vertex>', /* glsl */ `
        vBind = position;
        #include <skinning_vertex>
        vec3 outward = normalize(objectNormal);
        transformed += outward * ${sleeve ? '(3.2 - 2.2 * smoothstep(0.55, 0.74, abs(position.x)))' : '2.9'};
        ${cut === CUT.COAT && !sleeve ? /* glsl */ `
          float hem = 1.0 - smoothstep(-0.848, -0.66, position.y);
          transformed.y -= hem * 34.0;
          transformed.xz += outward.xz * hem * 5.5;` : ''}
        ${cut === CUT.CARDIGAN && !sleeve ? /* glsl */ `
          float hem = 1.0 - smoothstep(-0.848, -0.66, position.y);
          transformed.y -= hem * 9.0;
          transformed.xz += outward.xz * (hem * 1.6 + 0.5);` : ''}
        ${cut === CUT.CAPE && !sleeve ? /* glsl */ `
          float fall = 1.0 - smoothstep(-0.848, 0.55, position.y);
          transformed.y -= fall * 26.0;
          transformed.xz += outward.xz * (1.5 + fall * 13.0);` : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <clipping_planes_fragment>', sleeve
        ? '#include <clipping_planes_fragment>\nif (abs(vBind.x) > 0.755) discard;'
        : `#include <clipping_planes_fragment>\n${cut === CUT.JACKET || cut === CUT.CAPE ? '' : 'if (vBind.z > 0.0 && abs(vBind.x) < 0.1 + max(0.0, vBind.y) * 0.16) discard;'}\nif (vBind.y > 0.77) discard;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        ${sleeve ? 'diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.7, 0.735, abs(vBind.x));'
    : /* glsl */ `
          float seam = vBind.z > 0.0 ? abs(vBind.x) : 1.0;
          diffuseColor.rgb *= 1.0 - 0.5 * (1.0 - smoothstep(0.008, 0.02, seam));
          diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.7, 0.8, vBind.y);`}
        ${cut === CUT.CARDIGAN ? `diffuseColor.rgb *= 0.86 + 0.14 * sin(${sleeve ? 'vBind.y * 260.0' : 'atan(vBind.x, vBind.z) * 60.0'});` : ''}
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`);
  };
  m.customProgramCacheKey = () => `layer:${cut}:${sleeve}`;
  cache.set(key, m);
  return m;
}

/** Put a look on an avatar. Anything that isn't the Explorer is left alone. @param {THREE.Object3D | null | undefined} model @param {number[]} look */
export function dress(model, look) {
  if (!model) return;
  gearUp(model, look);
  /** @type {THREE.SkinnedMesh[]} */
  const worn = [];
  /** @type {THREE.SkinnedMesh[]} */
  const old = [];
  model.traverse((o) => {
    const mesh = /** @type {any} */ (o);
    if (!mesh.isSkinnedMesh) return;
    if (mesh.userData.layer) old.push(mesh);
    else worn.push(mesh);
  });
  for (const mesh of old) mesh.removeFromParent();
  for (const mesh of worn) {
    mesh.userData.source ??= mesh.material;
    const { source } = mesh.userData;
    const part = PART[/** @type {keyof typeof PART} */ (source.name)];
    if (part) mesh.material = dyed(source, WARDROBE[part].options[look[part]].color ?? 0, source.name === 'Jeans' ? 3.4 : 1.7);
    const sleeve = source.name === 'Std_Skin_Arm';
    if (!look[0] || (!sleeve && source.name !== 'T-shirt')) continue;
    const layer = new THREE.SkinnedMesh(mesh.geometry, layerMaterial(WARDROBE[1].options[look[1]].color ?? 0, look[0], sleeve));
    layer.userData.layer = true;
    layer.castShadow = !sleeve;
    layer.receiveShadow = true;
    layer.position.copy(mesh.position);
    layer.quaternion.copy(mesh.quaternion);
    layer.scale.copy(mesh.scale);
    layer.boundingSphere = mesh.boundingSphere;
    layer.bind(mesh.skeleton, mesh.bindMatrix);
    mesh.parent?.add(layer);
  }
}

/** @type {number[]} */
let mine = defaultLook('');

const dressRemote = (/** @type {any} */ r) => dress(r.modelRoot, r.info.look ?? defaultLook(r.pid));

/** What a row is about, and beside it what's chosen. @param {string} name @param {HTMLElement[]} chosen */
function head(name, ...chosen) {
  const h = el('div', 'clothes__head');
  h.append(el('span', 'clothes__what', name), ...chosen);
  return h;
}

/** Your name: engraved on your lamp, above your head and in the menu of everyone who knows you. */
function nameField() {
  const wrap = el('label', 'clothes__row');
  const input = /** @type {HTMLInputElement} */ (el('input', 'field clothes__field'));
  Object.assign(input, { value: state.localPlayerName, maxLength: 20, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' });
  input.setAttribute('aria-label', 'Name');
  const keep = () => {
    const name = input.value.trim();
    // Everyone has a name here; an empty one goes back to what it was.
    if (name && name !== state.localPlayerName) rename(name);
    input.value = state.localPlayerName;
  };
  input.addEventListener('change', keep);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  wrap.append(head('Name'), input);
  return wrap;
}

export const myLook = () => mine;
/** Whether an option is yours to wear: most are, some have to be given to you. @param {number} part @param {number} option */
export const mayWear = (part, option) => {
  const { item } = WARDROBE[part].options[option];
  return !item || has(item);
};
/** @type {ReturnType<typeof setTimeout> | undefined} */
let telling;
/** Put something on. Others hear about it once you've stopped flicking through. @param {number} part @param {number} option */
export function wear(part, option) {
  mine = mine.with(part, option);
  dress(state.playerModel, mine);
  clearTimeout(telling);
  telling = setTimeout(() => sendNet({ type: 'wear', look: mine }), 250);
}

/** The row a phone shows, kept for next time. */
let shown = 'cut';

/**
 * A phone has room for you or for all of the rows, so there it's one row at a time, picked by name. Anywhere wider these
 * tabs are hidden and every row is there (styles/calm.css).
 * @param {HTMLElement[]} rows
 */
function tabsFor(rows) {
  const tabs = el('div', 'clothes__tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'What to change');
  const all = rows.map((row) => {
    const tab = /** @type {HTMLButtonElement} */ (el('button', 'clothes__tab', row.querySelector('.clothes__what')?.textContent ?? ''));
    tab.type = 'button';
    tab.addEventListener('click', () => { shown = row.dataset.part ?? ''; settle(); });
    tabs.append(tab);
    return { row, tab };
  });
  const settle = () => {
    // Nothing to choose about the color of a jacket you aren't wearing.
    const bare = mine[0] === CUT.NONE;
    if ((bare && shown === 'layer') || !rows.some((row) => row.dataset.part === shown)) shown = 'cut';
    for (const { row, tab } of all) {
      const on = row.dataset.part === shown;
      row.classList.toggle('is-shown', on);
      tab.setAttribute('aria-pressed', String(on));
      tab.hidden = bare && row.dataset.part === 'layer';
      if (!on) continue;
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      row.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  return { tabs, settle };
}

/** Tell the camera how much of the screen the panel takes, when it's you it would cover. */
function measure() {
  // Offsets, not the box on screen: that one is still sliding in.
  const panel = /** @type {HTMLElement | null} */ (document.querySelector('.panel--clothes'));
  state.dressing = panel && panel.offsetLeft < innerWidth / 2 ? Math.min(0.6, 1 - panel.offsetTop / innerHeight) : 0;
}

/** What people have given you is only here once they have; nothing shows a lock. */
function openWardrobe() {
  const root = el('div', 'clothes');
  const rows = WARDROBE.flatMap(({ id, name, options }, part) => {
    if (options.filter((_, i) => mayWear(part, i)).length < 2) return [];
    const row = el('div', 'clothes__row');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', name);
    row.dataset.part = id;
    const label = el('span', 'clothes__name');
    const say = () => { label.textContent = options[mine[part]].name; };
    const buttons = options.map((option, i) => {
      const b = /** @type {HTMLButtonElement} */ (el('button', option.color === undefined ? 'clothes__cut' : 'clothes__color', option.color === undefined ? option.name : ''));
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', option.name);
      b.setAttribute('aria-checked', String(mine[part] === i));
      if (option.color !== undefined) b.style.setProperty('--dye', `#${option.color.toString(16).padStart(6, '0')}`);
      b.addEventListener('click', () => {
        wear(part, i);
        for (const other of buttons) other.setAttribute('aria-checked', String(other === b));
        say();
        settle();
      });
      b.hidden = !mayWear(part, i);
      return b;
    });
    say();
    const list = el('div', 'clothes__options');
    list.append(...buttons);
    row.append(head(name, label), list);
    return row;
  });
  const name = nameField();
  name.dataset.part = 'name';
  const { tabs, settle } = tabsFor([name, ...rows]);
  root.append(tabs, name, ...rows);
  if (togglePanel({ id: 'clothes', title: 'Name and clothes', content: root })) {
    // Turn the camera round to face you.
    state.orbitAngle = (state.player?.rotation.y ?? 0) + 0.45;
    state.orbitPitch = 0.08;
    state.lastLookAt = performance.now() + 60_000;
    root.closest('.panel')?.classList.add('panel--clothes');
    settle();
    measure();
  }
}

/** The wardrobe is open, and the view turned round to show you. */
let facingYou = false;

export function initClothes() {
  addDockButton({ id: 'wardrobe', icon: '', label: 'Name and clothes', onClick: openWardrobe });
  onKey('KeyC', openWardrobe);
  on('name:no', ({ name }) => {
    const field = /** @type {HTMLInputElement | null} */ (document.querySelector('.clothes__field'));
    if (field) field.value = name;
  });
  window.addEventListener('resize', measure);
  on('local:model', () => dress(state.playerModel, mine));
  // Done looking at yourself: the view is free to go back behind you.
  on('panel', (id) => {
    if (id !== 'clothes' && facingYou) state.lastLookAt = performance.now();
    facingYou = id === 'clothes';
    document.body.classList.toggle('is-dressing', facingYou);
    if (!facingYou) state.dressing = 0;
  });
  onNet('welcome', ({ look }) => {
    if (!look) return;
    mine = look;
    dress(state.playerModel, mine);
  });
  on('remote:add', dressRemote);
  on('remote:model', dressRemote);
  onNet('player_look', ({ id, look }) => {
    const r = state.remotePlayers.get(id);
    if (!r) return;
    /** @type {any} */ (r.info).look = look;
    dressRemote(r);
  });
}
