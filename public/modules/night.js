// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { on } from './bus.js';
import { env } from './env.js';
import { onNet, sendNet, serverNow } from './net.js';
import { addCylinder } from './physics.js';
import { addBroadcastTarget } from './broadcast.js';
import { addInteractable } from './interact.js';
import { arrive } from './player.js';
import { blink } from './opening.js';
import { dark, holeDepth, patchLoad } from './load-field.js';
import { hangBulb } from './lamps.js';
import { npcById } from './npc.js';
import { burst } from './fx.js';
import { shakeCamera } from './camera.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing, strike } from './audio-synth.js';
import { dockItems, el } from './ui.js';
import { isInvite } from './invite.js';
import { whisper } from './say.js';
import { terrainHeight } from './terrain.js';
import { CALL_MS, LAMP, NEAR, REACH, clock, scarRadius } from '../shared/night.js';

/**
 * Hold back the dark, as you see it: the lamp on the Green, the holes that open round it at night, the neighbors who
 * come out to help, one line at the top of the screen, and the call that brings friends. The server decides all of it.
 */

const HEIGHT = 34;
const WARM = new THREE.Color(1.0, 0.72, 0.4);
/** By day the count shows only this near the lamp. */
const COUNT_NEAR = 330;
const HERE = 130;
/** Fall this far and you're picked up. */
const CAUGHT_Y = -24;
/** After a lost night everything round the lamp lets go for this long. */
const FALL_SECONDS = 1.5;
const END_MS = 9_000;
const PARAM = 'night';
const FOLK = ['tam', 'wren', 'ferris'];

/** The server's side of it. `from` and `to`: the night that's on, or the next. */
export const night = { streak: 0, best: 0, on: false, from: 0, to: 0, people: 0, helpers: 0, scar: 0, by: /** @type {(string | number)[]} */ ([]) };
let known = false;
/** Where each hole is heading. Same order as `dark`. @type {{ r: number, speed: number, at: number, open: boolean }[]} */
const aims = [0, 1].map(() => ({ r: 0, speed: 0, at: 0, open: false }));
let scar = 0;
let falling = 0;
let heldOnce = false;

Object.assign(SFX, {
  darkopens: {
    seconds: 3.4, gain: 0.55, send: 0.4, range: 260,
    make(o) {
      sing(o, { f: 74, to: 37, glide: 2.2, attack: 0.25, hold: 0.8, decay: 0.45, harmonics: [1, 0.5, 0.2] });
      hiss(o, { f: 900, to: 90, mode: 'low', gain: 0.35, attack: 0.3, hold: 0.5, decay: 0.4 });
    },
  },
  darkcloses: {
    seconds: 1.8, gain: 0.4, send: 0.5, range: 260,
    make(o) {
      ['D4', 'A4', 'D5'].forEach((f, i) => sing(o, { f, at: i * 0.06, gain: 0.5, attack: 0.05, hold: 0.1, decay: 0.24, harmonics: [1, 0.3, 0.1] }));
    },
  },
  darkwins: {
    seconds: 4, gain: 0.7, send: 0.6,
    make(o) {
      sing(o, { f: 'D3', to: 'D1', glide: 2.6, attack: 0.02, hold: 1.2, decay: 0.4, harmonics: [1, 0.6, 0.35, 0.15] });
      hiss(o, { f: 2600, to: 70, mode: 'low', gain: 0.6, attack: 0.02, hold: 0.7, decay: 0.45 });
    },
  },
  dawn: {
    seconds: 4, gain: 0.5, send: 0.6,
    make(o) {
      for (const [f, at] of /** @type {[string, number][]} */ ([['D3', 0], ['A3', 0.18], ['D4', 0.36], ['F#4', 0.54], ['A4', 0.72], ['D5', 0.95]])) {
        sing(o, { f, at, gain: 0.34, attack: 0.35, hold: 0.7, decay: 0.4, harmonics: [1, 0.35, 0.12] });
      }
      strike(o, { f: 'D6', at: 1.1, gain: 0.25, decay: 0.5 });
    },
  },
});

// -- The lamp --

/** @type {THREE.MeshBasicMaterial} */
let bulb;
/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>} */
let beam;
/** @type {THREE.MeshBasicMaterial} */
let plate;
let painted = '';
let ground = 0;

function createLamp() {
  const { x, z } = LAMP;
  ground = terrainHeight(x, z);
  const metal = patchLoad(new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.42, metalness: 0.75 }));
  const arms = [0, 1, 2].map((i) => new THREE.TorusGeometry(3, 0.2, 6, 16, Math.PI).rotateZ(Math.PI / 2).rotateY((i / 3) * Math.PI));
  const parts = [
    new THREE.CylinderGeometry(3.4, 4.1, 1.3, 20).translate(0, 0.4, 0),
    new THREE.CylinderGeometry(1.3, 1.9, 4.4, 16).translate(0, 3, 0),
    new THREE.CylinderGeometry(0.5, 0.95, HEIGHT - 8, 14).translate(0, HEIGHT / 2 - 0.4, 0),
    new THREE.CylinderGeometry(1.5, 0.5, 1.1, 16).translate(0, HEIGHT - 3.4, 0),
    ...arms.flatMap((a) => [a.clone().translate(0, HEIGHT, 0), a.rotateY(Math.PI).translate(0, HEIGHT, 0)]),
    new THREE.CylinderGeometry(0.2, 1.4, 1.2, 16).translate(0, HEIGHT + 3.4, 0),
    new THREE.BoxGeometry(5.5, 6.4, 5.5).translate(0, 9.4, 0),
  ];
  const post = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(parts.map((g) => g.toNonIndexed()))), metal);
  post.castShadow = true;
  post.name = 'night-lamp';
  bulb = new THREE.MeshBasicMaterial();
  const glass = new THREE.Mesh(new THREE.SphereGeometry(2, 20, 14), bulb);
  glass.position.y = HEIGHT;
  // How many nights, and who held the last one, on all four sides of the post.
  plate = new THREE.MeshBasicMaterial();
  const face = new THREE.PlaneGeometry(5.2, 6.07).translate(0, 9.4, 2.78);
  const signs = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries([0, 1, 2, 3].map((i) => face.clone().rotateY((i * Math.PI) / 2)))), plate);
  const lamp = new THREE.Group();
  lamp.add(post, glass, signs);
  lamp.position.set(x, ground, z);

  beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 700, 14, 1, true).translate(0, 350, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPower: { value: 0 } },
    // As wide on screen from far off as it needs to be to be seen.
    vertexShader: 'varying float vY; varying vec3 vN, vV; void main() { vY = position.y; float d = distance(cameraPosition, modelMatrix[3].xyz); vec4 w = modelMatrix * vec4(position.xz * max(0.8, d * 0.0035), position.y, 1.0).xzyw; vN = normal; vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uPower; varying float vY; varying vec3 vN, vV; void main() { float a = pow(abs(dot(normalize(vN.xz), normalize(vV.xz))), 2.0); gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a * uPower * exp(-vY / 190.0), 1.0); }',
  }));
  beam.position.set(x, ground + HEIGHT + 2, z);
  beam.frustumCulled = false; // it reaches out of the top of any view
  beam.visible = false;
  state.scene?.add(lamp, beam);
  addCylinder({ x, z, r: 1.9, minY: ground - 1, maxY: ground + HEIGHT });
  hangBulb({ x, y: ground + HEIGHT, z, power: () => glow * 2.4 });
}

function paintSign() {
  const what = JSON.stringify([night.streak, night.by]);
  if (painted === what) return;
  painted = what;
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 560;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const write = (/** @type {string} */ text, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ color, weight = 400) => {
    g.fillStyle = color;
    g.font = `${weight} ${size}px system-ui, sans-serif`;
    g.fillText(text, 240, y, 440);
  };
  g.fillStyle = '#0f1116';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  write(String(night.streak), 126, 128, '#f0c48a', 500);
  write(night.streak === 1 ? 'night held' : 'nights held', 176, 36, '#d8cdb8');
  if (night.by.length) {
    g.fillStyle = '#e9dcc633';
    g.fillRect(60, 206, 360, 2);
    write('Last held by', 246, 25, '#a59b89');
    night.by.forEach((name, i) => write(typeof name === 'number' ? `and ${name} more` : name, 290 + i * 41, typeof name === 'number' ? 27 : 34, typeof name === 'number' ? '#a59b89' : '#f4ead8', 500));
  }
  plate.map?.dispose();
  plate.map = new THREE.CanvasTexture(c);
  plate.map.colorSpace = THREE.SRGBColorSpace;
  plate.map.anisotropy = 4;
  plate.needsUpdate = true;
}

/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]} */
let walls = [];

/** What burns off at an edge: a low wall of light, so you can see from the lamp where the ground is going. */
function createWalls() {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
  walls = aims.map((_, i) => {
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uAround: { value: 0 } },
      vertexShader: 'varying vec2 vAt; varying float vNear; void main() { vAt = vec2(atan(position.z, position.x) / 6.2831853, position.y); vec4 w = modelMatrix * vec4(position, 1.0); vNear = smoothstep(6.0, 34.0, distance(w.xyz, cameraPosition)); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime, uPower, uAround; varying vec2 vAt; varying float vNear;
        void main() {
          // Whole waves round the ring, so there's no seam.
          float a = vAt.x * 6.2831853;
          float n = max(6.0, floor(uAround / 9.0));
          float tongue = 0.5 + 0.22 * sin(a * n + uTime * 1.7) + 0.17 * sin(a * (n * 2.0 + 3.0) - uTime * 2.6) + 0.11 * sin(a * (n * 5.0 + 1.0) + uTime * 4.1);
          float h = clamp(1.0 - vAt.y / (0.3 + tongue * 0.7), 0.0, 1.0);
          vec3 c = mix(vec3(0.95, 0.3, 0.08), vec3(1.0, 0.66, 0.34), h);
          gl_FragColor = vec4(c * h * h * (0.35 + 0.65 * vNear) * uPower, 1.0);
        }`,
    }));
    mesh.name = `night-edge-${i}`;
    mesh.visible = false;
    state.scene?.add(mesh);
    return mesh;
  });
}

function drawWalls(/** @type {number} */ delta) {
  walls.forEach((w, i) => {
    const r = dark[i].z;
    w.visible = r > 1;
    if (!w.visible) return;
    w.position.set(dark[i].x, -0.5, dark[i].y);
    w.scale.set(r, 12 + r * 0.16, r);
    const { uTime, uPower, uAround } = w.material.uniforms;
    uTime.value = env.shaderTime;
    uAround.value = r * Math.PI * 2;
    uPower.value += (Math.min(1, r / 12) - uPower.value) * (1 - Math.exp(-delta * 4));
  });
}

let glow = 0;
const calling = (/** @type {number} */ t) => known && (night.on || (t > night.from - CALL_MS && t < night.to));

function light(/** @type {number} */ delta, /** @type {number} */ t) {
  let goal = 0.16 + env.night * 0.5;
  if (night.on) goal = 1;
  if (scar > 0.02 || falling > 0) goal = 0.12 * (1 - scar);
  // It feels an edge coming.
  let close = 0;
  for (let i = 0; i < aims.length; i++) if (dark[i].z > 0) close = Math.max(close, dark[i].z / 89);
  if (night.on && close > 0.6) goal *= 1 - (close - 0.6) * (1.2 + Math.sin(t / 47) * Math.sin(t / 131));
  glow += (goal - glow) * (1 - Math.exp(-delta * (goal < glow ? 9 : 2.5)));
  bulb.color.copy(WARM).multiplyScalar(0.08 + glow * 3);
  const power = beam.material.uniforms.uPower;
  power.value += ((calling(t) && !falling ? 0.5 : 0) * env.night - power.value) * (1 - Math.exp(-delta * 1.5));
  beam.visible = power.value > 0.004;
}

// -- The dark --

function takeHoles(/** @type {number[][]} */ list) {
  const at = performance.now();
  const left = [...list];
  aims.forEach((a, i) => {
    const k = left.findIndex(([x, z]) => dark[i].z > 0 && Math.hypot(dark[i].x - x, dark[i].y - z) < 2);
    if (k < 0) {
      if (a.open) playSfx('darkcloses', { position: { x: dark[i].x, y: 4, z: dark[i].y } });
      a.open = false;
      return;
    }
    const [, , r, speed] = left.splice(k, 1)[0];
    Object.assign(a, { r, speed, at, open: true });
  });
  for (const [x, z, r, speed] of left) {
    const i = aims.findIndex((a, n) => !a.open && dark[n].z <= 0);
    if (i < 0) continue;
    dark[i].set(x, z, 0.1);
    Object.assign(aims[i], { r, speed, at, open: true });
    playSfx('darkopens', { position: { x, y: 2, z } });
    shakeCamera(0.12);
  }
}

function moveHoles(/** @type {number} */ delta) {
  if (falling > 0) {
    falling -= delta;
    const k = 1 - Math.max(0, falling) / FALL_SECONDS;
    dark[0].set(LAMP.x, LAMP.z, 6 + k * k * 150);
    dark[1].z = 0;
    return;
  }
  aims.forEach((a, i) => {
    const d = dark[i];
    if (!a.open) d.z = Math.max(0, d.z - delta * 26);
    else {
      const goal = Math.max(1, a.r + a.speed * Math.min(0.6, (performance.now() - a.at) / 1000));
      d.z += (goal - d.z) * (1 - Math.exp(-delta * 7));
    }
  });
  const goal = night.on ? 0 : night.scar;
  scar += (goal - scar) * (1 - Math.exp(-delta * 1.6));
  if (scar < 0.01) scar = 0;
  dark[2].set(LAMP.x, LAMP.z, scarRadius(scar));
}

/** Beside the lamp, on the side away from the widest hole, looking at it. By day, looking at the lamp. */
function standByLamp() {
  let to = null;
  for (let i = 0; i < aims.length; i++) if (dark[i].z > 0 && (!to || dark[i].z > to.z)) to = dark[i];
  const jitter = (Math.random() - 0.5) * 10;
  if (!to || falling > 0) {
    const off = Math.max(15, scarRadius(night.scar) + 6);
    return arrive(LAMP.x + jitter, LAMP.z + off, Math.PI);
  }
  const a = Math.atan2(LAMP.x - to.x, LAMP.z - to.y);
  arrive(LAMP.x + Math.sin(a) * 7 + Math.cos(a) * jitter, LAMP.z + Math.cos(a) * 7 - Math.sin(a) * jitter, a + Math.PI);
}

function catchFallers() {
  const p = state.player?.position;
  if (!p || p.y > CAUGHT_Y || falling > 0 || holeDepth(p.x, p.z) < 0) return;
  standByLamp();
  burst({ position: { x: p.x, y: p.y + 5, z: p.z }, count: 26, color: [0xffd9a0, 0x9fe6ff], speed: 14, size: 0.5, life: 0.8, spread: 2 });
}

// -- The neighbors --

/** Whoever is out, and where they go back to if nothing else says. @type {Map<import('./npc.js').Npc, { x: number, z: number, heading: number }>} */
const out = new Map();
let sinceFolk = 0;

function moveNeighbors(/** @type {number} */ delta) {
  sinceFolk += delta;
  if (sinceFolk < 0.4) return;
  sinceFolk = 0;
  const p = state.player?.position;
  const near = !!p && Math.hypot(p.x - LAMP.x, p.z - LAMP.z) < 420;
  const open = aims.map((a, i) => (a.open ? dark[i] : null)).filter((h) => h !== null);
  FOLK.forEach((id, i) => {
    const npc = npcById(id);
    if (!npc) return;
    const was = out.get(npc);
    if (!night.on || !near || i >= night.helpers) {
      if (!was) return;
      out.delete(npc);
      npc.busy = false;
      npc.stop = null; // the routine takes them home
      npc.pose('stand');
      if (!npc.routine) npc.walkTo({ x: was.x, z: was.z }).then(() => { npc.restHeading = was.heading; });
      return;
    }
    if (!was) {
      if (npc.busy || npc.talking) return;
      out.set(npc, { x: npc.group.position.x, z: npc.group.position.z, heading: npc.restHeading });
      npc.busy = true;
      if (npc.away) {
        npc.away = false;
        npc.place({ x: LAMP.x - 22 + i * 6, z: LAMP.z + 26 }, Math.PI);
      }
    }
    const hole = open.length ? open[i % open.length] : null;
    const at = npc.group.position;
    let spot;
    if (hole) {
      // In a row on the lamp's side of it, close enough to touch.
      const reach = hole.z + 11;
      const a = Math.atan2(LAMP.z - hole.y, LAMP.x - hole.x) + (i - 1) * (10.5 / reach);
      spot = { x: hole.x + Math.cos(a) * reach, z: hole.y + Math.sin(a) * reach };
    } else spot = { x: LAMP.x + (i - 1) * 9, z: LAMP.z + 12 };
    const far = Math.hypot(spot.x - at.x, spot.z - at.z);
    if (far > 7) {
      npc.pose('stand');
      npc.goal = { ...spot, running: far > 16 };
    } else if (!npc.goal) {
      npc.pose(hole ? 'tpose' : 'stand');
      npc.face(hole ? { x: hole.x, z: hole.y } : LAMP);
    }
  });
}

// -- One line at the top --

/** @type {HTMLElement} */
let box;
/** @type {HTMLElement} */
let line;
/** @type {HTMLElement} */
let hint;
/** @type {HTMLButtonElement} */
let act;
/** @type {HTMLElement} */
let end;
let shown = '';
let endAt = 0;
/** @type {'go' | 'call'} */
let does = 'go';

const nights = (/** @type {number} */ n) => (n === 1 ? '1 night held' : `${n} nights held`);

function createLine() {
  box = el('div', 'night');
  box.setAttribute('role', 'status');
  line = el('div', 'night__line');
  hint = el('div', 'night__hint');
  act = /** @type {HTMLButtonElement} */ (el('button', 'night__do'));
  act.type = 'button';
  act.addEventListener('click', () => {
    act.blur();
    if (does === 'go') blink(standByLamp);
    else callForHelp();
  });
  box.append(line, hint, act);
  end = el('div', 'night-end');
  end.setAttribute('role', 'status');
  document.body.append(box, end);
}

function write(/** @type {number} */ t) {
  const p = state.player?.position;
  const d = p ? Math.hypot(p.x - LAMP.x, p.z - LAMP.z) : Infinity;
  const call = calling(t);
  const quiet = env.staged > 0 || !known || state.gameState !== 'EXPLORING' || state.cameraOverride !== null || endAt > performance.now();
  let text = '';
  let small = '';
  let button = '';
  if (quiet || (!call && d > COUNT_NEAR)) text = '';
  else if (night.on) {
    text = `Night ${night.streak + 1} · dawn in ${clock((night.to - t) / 1000)}`;
    if (!heldOnce && d < HERE * 1.6) small = state.isTouchDevice ? 'Stand at the edge of the dark and press “Hold it back”' : 'Stand at the edge of the dark and hold T';
  } else if (call && t >= night.from) {
    text = `Night ${night.streak + 1} · nobody is at the lamp`;
  } else {
    text = `${night.streak ? nights(night.streak) : 'No nights held yet'} · dark in ${clock((night.from - t) / 1000)}`;
    if (night.scar > 0 && d < HERE * 1.6) small = state.isTouchDevice ? 'The lamp is out. Press “Bring it back” beside it.' : 'The lamp is out. Hold T beside it to bring it back.';
  }
  if (text && call && !state.buildMode) {
    does = d > HERE ? 'go' : 'call';
    button = does === 'go' ? 'Go to the lamp' : 'Call for help';
  }
  const all = `${text}|${small}|${button}|${call}`;
  if (all === shown) return; // the page is touched once a second at most
  shown = all;
  line.textContent = text;
  hint.textContent = small;
  act.textContent = button;
  act.hidden = !button;
  box.classList.toggle('is-on', !!text);
  box.classList.toggle('is-calling', call);
}

const people = (/** @type {number} */ n) => (n === 1 ? '1 person' : `${n} people`);

/** @param {{ row: { n: number, held: boolean, secs: number, count: number }, streak: number, best: number, before: number, together: boolean, you: number, paid: number, named: boolean }} msg */
function showEnd({ row, streak, best, before, together, you, paid, named }) {
  const title = row.held ? `Night ${row.n} held` : `The lamp went out on night ${row.n}`;
  const lines = [];
  if (row.held) {
    lines.push(`${people(row.count)} held back the dark.${streak > before && streak === best && streak > 1 ? ' The longest anyone has kept it lit.' : ''}`);
  } else {
    lines.push(`You kept it lit for ${clock(row.secs)}.`);
    if (!together) lines.push(before ? `You were on your own, so the ${nights(before)} still count.` : 'Linked arms push harder. Bring someone.');
    else if (streak < before) lines.push(`Back to ${nights(streak)}.`);
    else lines.push('Linked arms push harder. Bring someone.');
  }
  if (you > 0) lines.push(`You held for ${clock(you)}${paid ? `, and earned ${paid} tokens` : ''}.`);
  if (named) lines.push('Your name is on the lamp.');
  const kids = [el('div', 'night-end__title', title), ...lines.map((l) => el('p', 'night-end__line', l))];
  if (!row.held) {
    const b = /** @type {HTMLButtonElement} */ (el('button', 'night__do', 'Call for help'));
    b.type = 'button';
    b.addEventListener('click', callForHelp);
    kids.push(b);
  }
  end.replaceChildren(...kids);
  endAt = performance.now() + END_MS;
  end.classList.add('is-on');
}

// -- Friends --

async function callForHelp() {
  const url = `${location.origin}/?${PARAM}=${state.wallet.pid}`;
  if (state.isTouchDevice && navigator.share) {
    try {
      await navigator.share({ title: 'Hold back the dark', text: `Night ${night.streak + 1}. We need more arms.`, url });
      return;
    } catch (err) {
      if (/** @type {Error} */ (err).name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    whisper('Link copied. It leads straight here.');
  } catch {
    window.prompt('This link leads to the lamp.', url);
  }
}

/** Whoever called us, from the address bar. */
function takeCall() {
  const url = new URL(location.href);
  const pid = url.searchParams.get(PARAM);
  if (pid === null) return;
  url.searchParams.delete(PARAM);
  history.replaceState(history.state, '', url);
  standByLamp();
  let told = false;
  on('net:open', () => {
    if (told) return;
    told = true;
    if (isInvite(pid)) sendNet({ type: 'night_came', pid });
    standByLamp(); // now that we know where the holes are
  });
}

const openLog = () => import('./night-log.js').then((m) => m.openLog(night)).catch((err) => console.warn('[night]', err));

// -- Together --

export function initNight() {
  createLamp();
  createWalls();
  createLine();
  paintSign();
  const take = (/** @type {typeof night} */ s) => {
    const { streak, best, on: isOn, from, to, people: n, helpers, scar: bare, by } = s;
    Object.assign(night, { streak, best, on: isOn, from, to, people: n, helpers, scar: bare, by });
    known = true;
    paintSign();
  };
  onNet('welcome', ({ night: s }) => {
    if (!s) return;
    take(s);
    scar = night.on ? 0 : night.scar;
    takeHoles(s.h);
  });
  onNet('night', take);
  onNet('dark', ({ h }) => { if (falling <= 0) takeHoles(h); });
  onNet('night_end', (msg) => {
    showEnd(msg);
    if (msg.row.held) {
      playSfx('dawn');
      burst({ position: { x: LAMP.x, y: ground + HEIGHT, z: LAMP.z }, count: 60, color: [0xffd9a0, 0xffb066], speed: 30, size: 0.6, life: 1.6, spread: 2, gravity: 8 });
      return;
    }
    playSfx('darkwins');
    shakeCamera(0.6);
    const p = state.player?.position;
    falling = FALL_SECONDS;
    for (const a of aims) a.open = false;
    if (p && Math.hypot(p.x - LAMP.x, p.z - LAMP.z) < 170) setTimeout(() => blink(() => { falling = 0; dark[0].z = 0; scar = night.scar; standByLamp(); }), 700);
  });
  on('net:close', () => { for (const a of aims) a.open = false; });
  on('broadcast:done', () => { if (night.on && aims.some((a) => a.open)) heldOnce = true; });
  // The prompt that lit the first lamp, at every edge. Holding is all there is to it: the server sees your arms.
  aims.forEach((a, i) => addBroadcastTarget({
    get position() { return { x: dark[i].x, y: 0, z: dark[i].y }; },
    get radius() { return dark[i].z + REACH; },
    label: 'Hold it back',
    enabled: () => night.on && a.open,
    onDone: () => {},
  }));
  addBroadcastTarget({
    position: { x: LAMP.x, y: 0, z: LAMP.z }, radius: NEAR * 2, label: 'Bring it back',
    enabled: () => !night.on && night.scar > 0, onDone: () => {},
  });
  addInteractable({ position: { x: LAMP.x, y: ground, z: LAMP.z }, radius: 11, label: 'Read the nights', enabled: () => !night.on && !night.scar, onInteract: openLog });
  dockItems.set('nights', { id: 'nights', label: 'The nights', onClick: openLog });
  takeCall();
}

let sinceLine = 1;

export function updateNight(/** @type {number} */ delta) {
  const t = serverNow();
  moveHoles(delta);
  drawWalls(delta);
  catchFallers();
  moveNeighbors(delta);
  light(delta, t);
  sinceLine += delta;
  if (sinceLine < 0.2) return;
  sinceLine = 0;
  if (endAt && performance.now() > endAt) {
    endAt = 0;
    end.classList.remove('is-on');
  }
  write(t);
}
