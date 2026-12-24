// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { createAura, setAuraFrame } from './cosmetics-auras.js';
import { tintGear } from './cosmetics-gear.js';
import { createHat } from './cosmetics-hats.js';
import { merge, part, sphere, toyMesh, tube } from './cosmetics-parts.js';
import { createPetModel } from './cosmetics-pets.js';
import { createBoard, createGlider } from './gear.js';

/**
 * Wardrobe thumbnails: the real models, drawn once each into small canvases by a temporary
 * renderer that is thrown away when the wardrobe closes.
 */

const SIZE = 208;
/** Any moment where every animated item looks its best. */
const POSE_TIME = 2.4;

/** @type {Map<string, HTMLCanvasElement>} */
const canvases = new Map();
/** @type {import('../shared/catalog.js').Item[]} */
const queue = [];
/** @type {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera } | null} */
let studio = null;
/** @type {THREE.BufferGeometry | null} */
let bust = null;

function openStudio() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.toneMapping = state.renderer?.toneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
  key.position.set(3, 5, 6);
  const rim = new THREE.DirectionalLight(0xb79bff, 1.6);
  rim.position.set(-5, 2, -4);
  scene.add(key, rim, new THREE.HemisphereLight(0xe8e0ff, 0x6a5078, 1.5));
  studio = { renderer, scene, camera: new THREE.PerspectiveCamera(30, 1, 0.1, 100) };
  return studio;
}

/** A plain head to show hats on: the unit sphere they're modelled around. */
function mannequin() {
  bust ??= merge([
    part(sphere(1, 28, 20), 0x8272ad, { at: [0, -1, 0] }),
    part(sphere(0.84, 24, 16), 0x241b3d, { at: [0, -1.02, 0.28], size: [1, 0.74, 0.92] }),
    part(sphere(0.13, 10, 8), 0xbdf4ff, { at: [-0.3, -0.98, 1.02], size: [0.8, 1.35, 0.4], glow: 1.4 }),
    part(sphere(0.13, 10, 8), 0xbdf4ff, { at: [0.3, -0.98, 1.02], size: [0.8, 1.35, 0.4], glow: 1.4 }),
  ]);
  return toyMesh(bust);
}

/** @type {THREE.BufferGeometry | null} */
let figure = null;
function silhouette() {
  figure ??= merge([
    part(sphere(2.2, 24, 16), 0x4a3f70, { at: [0, 7.4, 0] }),
    part(tube(1.1, 1.7, 4, 20), 0x4a3f70, { at: [0, 3.4, 0] }),
    part(tube(0.6, 0.6, 1.6, 12), 0x4a3f70, { at: [-0.8, 0.8, 0] }),
    part(tube(0.6, 0.6, 1.6, 12), 0x4a3f70, { at: [0.8, 0.8, 0] }),
  ]);
  return toyMesh(figure);
}

/**
 * @typedef {{ objects: THREE.Object3D[], from: [number, number, number], at: [number, number, number] }} Shot
 * @type {Partial<Record<import('../shared/catalog.js').Slot, (id: string) => Shot>>}
 */
const SHOTS = {
  hat: (id) => {
    const hat = createHat(id);
    if (hat) hat.animate?.(hat.object, POSE_TIME);
    return { objects: hat ? [mannequin(), hat.object] : [], from: [3.6, 1.9, 8.4], at: [0, -0.1, 0] };
  },
  pet: (id) => {
    const pet = createPetModel(id);
    return { objects: pet ? [pet.root] : [], from: [4.2, 3.4, 9], at: [0, 1.55, 0] };
  },
  aura: (id) => {
    const aura = createAura(id);
    return { objects: aura ? [silhouette(), aura] : [], from: [0, 13, 30], at: [0, 4.9, 0] };
  },
  glider: (id) => {
    const glider = createGlider();
    tintGear(glider, id);
    return { objects: [glider], from: [10, 19, -24], at: [0, 4.4, 0] };
  },
  board: (id) => {
    const board = createBoard();
    tintGear(board, id);
    return { objects: [board], from: [9, 11, 10], at: [0, 0, 0] };
  },
};

function backdrop(/** @type {CanvasRenderingContext2D} */ ctx) {
  const glow = ctx.createRadialGradient(SIZE / 2, SIZE * 0.42, 0, SIZE / 2, SIZE * 0.5, SIZE * 0.72);
  glow.addColorStop(0, '#54457f');
  glow.addColorStop(1, '#251b40');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SIZE, SIZE);
}

const css = (/** @type {number} */ hex) => `#${hex.toString(16).padStart(6, '0')}`;

/** Trails are motion, so they get a drawing instead: a swoosh in their own colours. */
function drawTrail(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {import('../shared/catalog.js').Item} */ item) {
  const point = (/** @type {number} */ t) => ({
    x: SIZE * (0.1 + t * 0.76),
    y: SIZE * (0.74 - t * 0.42 + Math.sin(t * Math.PI * 1.6) * 0.12),
  });
  if (item.id === 'trail-rainbow') {
    const band = 9;
    ctx.lineWidth = band + 0.6;
    item.colors.forEach((c, i) => {
      const fade = ctx.createLinearGradient(SIZE * 0.1, 0, SIZE * 0.86, 0);
      fade.addColorStop(0, `${css(c)}00`);
      fade.addColorStop(0.5, css(c));
      ctx.strokeStyle = fade;
      ctx.beginPath();
      for (let k = 0; k <= 30; k++) {
        const { x, y } = point(k / 30);
        ctx.lineTo(x, y + (i - 2.5) * band);
      }
      ctx.stroke();
    });
    return;
  }
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 34; i++) {
    const t = i / 33;
    const { x, y } = point(t);
    // A fixed scatter, so the picture is the same every time.
    const px = x + Math.sin(i * 12.9) * 15 * (1.2 - t);
    const py = y + Math.sin(i * 78.2) * 24 * (1.2 - t);
    const r = 4 + t * 9 + Math.sin(i * 5.1) * 2.5;
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    const c = css(item.colors[i % item.colors.length]);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.3, c);
    g.addColorStop(1, `${c}00`);
    ctx.globalAlpha = 0.25 + t * 0.75;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/** @param {import('../shared/catalog.js').Item} item */
function draw(item) {
  const ctx = canvases.get(item.id)?.getContext('2d');
  if (!ctx) return;
  backdrop(ctx);
  const shoot = SHOTS[item.slot];
  if (!shoot) {
    drawTrail(ctx, item);
    return;
  }
  const { renderer, scene, camera } = studio ?? openStudio();
  const { objects, from, at } = shoot(item.id);
  camera.position.set(...from);
  camera.lookAt(...at);
  setAuraFrame(POSE_TIME, SIZE); // cosmetics.js sets it back before the world is drawn
  scene.add(...objects);
  renderer.render(scene, camera);
  scene.remove(...objects);
  // Additive auras carry no useful alpha, so they are added over the backdrop.
  if (item.slot === 'aura') ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(renderer.domElement, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}

/** The item's thumbnail; it fills in within a few frames. @param {import('../shared/catalog.js').Item} item */
export function previewCanvas(item) {
  let canvas = canvases.get(item.id);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.setAttribute('aria-hidden', 'true');
    canvases.set(item.id, canvas);
    queue.push(item);
  }
  return canvas;
}

/** Draw a couple of waiting thumbnails. Call once per frame while the wardrobe is open. */
export function drawQueuedPreviews() {
  for (let i = 0; i < 2 && queue.length; i++) draw(/** @type {import('../shared/catalog.js').Item} */ (queue.shift()));
}

export function closeStudio() {
  if (!studio) return;
  studio.renderer.dispose();
  studio.renderer.forceContextLoss();
  studio = null;
}
