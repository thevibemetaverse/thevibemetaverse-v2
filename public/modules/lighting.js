// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { horizonGlow, keyDir, palette, sceneToDisplay, updateSky } from './sky.js';
import { isPostFxActive } from './postfx.js';
import {
  FOG_DENSITY,
  KEY_LIGHT_MIN_ELEVATION,
  KEY_LIGHT_STEP,
  NOON_FOG_THINNING,
  REFLECTION_PHASE_STEP,
  SHADOW_DISTANCE,
  SHADOW_MAP_SIZE,
  SHADOW_NORMAL_BIAS,
  SHADOW_RANGE,
  SHADOW_RANGE_LOW,
} from './constants.js';

/**
 * Live light colours for custom shaders, updated every frame. Pass the Color
 * objects straight in as uniform values. All scene-linear (before tone mapping).
 *
 * `albedo * (sun * max(dot(N, keyDir), 0.) + ambient)` matches Lambert materials;
 * keyDir comes from sky.js.
 */
export const skyColors = {
  /** Horizon colour in the direction the camera faces. */
  horizon: new THREE.Color(),
  zenith: palette.zenith,
  /** Sun by day, moon by night. */
  sun: new THREE.Color(),
  ambient: new THREE.Color(),
};

/** @type {THREE.DirectionalLight} */
let keyLight;
/** @type {THREE.HemisphereLight} */
let hemisphere;
let shadowTexel = 1;

export function setupLighting() {
  hemisphere = new THREE.HemisphereLight();
  state.scene.add(hemisphere);

  const low = state.quality === 'low';
  const range = low ? SHADOW_RANGE_LOW : SHADOW_RANGE;
  const mapSize = low ? SHADOW_MAP_SIZE / 2 : SHADOW_MAP_SIZE;
  shadowTexel = (range * 2) / mapSize;

  keyLight = new THREE.DirectionalLight();
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(mapSize, mapSize);
  keyLight.shadow.bias = -0.0008;
  keyLight.shadow.normalBias = Math.max(SHADOW_NORMAL_BIAS, shadowTexel * 1.5);
  Object.assign(keyLight.shadow.camera, {
    left: -range, right: range, top: range, bottom: -range, near: 1, far: SHADOW_DISTANCE * 1.8,
  });
  state.scene.add(keyLight, keyLight.target);

  setupReflections();
  updateLighting();
}

/** Per-frame sky, light and fog updates from the shared time of day. */
export function updateLighting() {
  updateSky();
  keyLight.color.copy(palette.key);
  keyLight.intensity = palette.keyPower;
  hemisphere.color.copy(palette.hemiSky);
  hemisphere.groundColor.copy(palette.hemiGround);
  hemisphere.intensity = palette.hemiPower;
  skyColors.sun.copy(palette.key).multiplyScalar(palette.keyPower / Math.PI);
  skyColors.ambient.lerpColors(palette.hemiGround, palette.hemiSky, 0.75).multiplyScalar(palette.hemiPower / Math.PI);
  updateFog();
  aimKeyLight();
  updateReflections();
}

const view = new THREE.Vector3();

/** Tint fog like the stretch of horizon the camera faces, so distant hills melt into it. */
function updateFog() {
  state.camera.getWorldDirection(view);
  const { sunDir } = env;
  const flat = Math.hypot(view.x, view.z) * Math.hypot(sunDir.x, sunDir.z);
  const facing = flat > 1e-4 ? (view.x * sunDir.x + view.z * sunDir.z) / flat : 0;
  skyColors.horizon.lerpColors(palette.horizon, palette.glow, horizonGlow(facing));
  state.scene.fog.color.copy(skyColors.horizon);
  // three mixes fog in after tone mapping when drawing straight to the screen, but
  // before it when drawing into the composer, where bright haze also reads thicker.
  const postFx = isPostFxActive();
  if (!postFx) sceneToDisplay(state.scene.fog.color);
  const noon = Math.max(0, sunDir.y);
  state.scene.fog.density = FOG_DENSITY * (postFx ? 0.65 : 1) * (1 - noon * NOON_FOG_THINNING);
}

// --- Shadows ------------------------------------------------------------------

const wanted = new THREE.Vector3();
const aim = new THREE.Vector3(0, 1, 0);
const across = new THREE.Vector3();
const up = new THREE.Vector3();
const focus = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

function aimKeyLight() {
  wanted.copy(keyDir);
  wanted.y = Math.max(wanted.y, KEY_LIGHT_MIN_ELEVATION);
  wanted.normalize();
  if (wanted.angleTo(aim) > KEY_LIGHT_STEP) aim.copy(wanted);

  // Move the shadow camera in whole texels, otherwise edges shimmer as you walk.
  across.crossVectors(WORLD_UP, aim).normalize();
  up.crossVectors(aim, across);
  focus.copy(state.player?.position ?? state.camera.position);
  const snapX = Math.round(focus.dot(across) / shadowTexel) * shadowTexel;
  const snapY = Math.round(focus.dot(up) / shadowTexel) * shadowTexel;
  const depth = focus.dot(aim);
  focus.copy(across).multiplyScalar(snapX).addScaledVector(up, snapY).addScaledVector(aim, depth);
  keyLight.target.position.copy(focus);
  keyLight.position.copy(focus).addScaledVector(aim, SHADOW_DISTANCE);
}

// --- Reflections ----------------------------------------------------------------

/** @type {THREE.PMREMGenerator} */
let pmrem;
/** @type {THREE.Scene} */
let reflectionScene;
/** @type {THREE.WebGLRenderTarget | null} */
let reflections = null;
let reflectionPhase = -1;

/** A soft-focus copy of the sky, just enough for glossy materials to reflect. */
function setupReflections() {
  pmrem = new THREE.PMREMGenerator(state.renderer);
  reflectionScene = new THREE.Scene();
  reflectionScene.add(new THREE.Mesh(
    new THREE.SphereGeometry(50, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uZenith: { value: palette.zenith },
        uHorizon: { value: palette.horizon },
        uGround: { value: palette.hemiGround },
        uKey: { value: palette.key },
        uKeyDir: { value: keyDir },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uKey;
        uniform vec3 uKeyDir;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          vec3 color = mix(uHorizon, uZenith, smoothstep(0.0, 0.7, dir.y));
          color = mix(uGround * 0.35, color, smoothstep(-0.12, 0.05, dir.y));
          color += uKey * pow(max(dot(dir, uKeyDir), 0.0), 60.0) * 3.0;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    }),
  ));
}

function updateReflections() {
  const moved = Math.abs(env.phase - reflectionPhase);
  if (reflectionPhase >= 0 && Math.min(moved, 1 - moved) < REFLECTION_PHASE_STEP) return;
  reflectionPhase = env.phase;
  const previous = reflections;
  reflections = pmrem.fromScene(reflectionScene, 0.03);
  state.scene.environment = reflections.texture;
  previous?.dispose();
}
