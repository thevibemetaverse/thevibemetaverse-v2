// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ball, createRig, limb } from './avatar-parts.js';

/**
 * A figure of light, there from the first frame while an avatar's model file loads.
 * It moves like any other avatar, then dissolves from the feet up to uncover the real one.
 */

/** Human proportions, PLAYER_TARGET_HEIGHT tall. */
const rig = createRig([
  ['Hips', '', 0, 5.3, 0],
  ['Spine', 'Hips', 0, 5.8, 0],
  ['Spine2', 'Spine', 0, 6.9, 0],
  ['Neck', 'Spine2', 0, 8.3, 0],
  ['Head', 'Neck', 0, 8.75, 0],
  ['LeftArm', 'Spine2', 1.05, 7.95, 0],
  ['LeftForeArm', 'LeftArm', 1.15, 6.5, 0],
  ['LeftHand', 'LeftForeArm', 1.2, 5.2, 0],
  ['RightArm', 'Spine2', -1.05, 7.95, 0],
  ['RightForeArm', 'RightArm', -1.15, 6.5, 0],
  ['RightHand', 'RightForeArm', -1.2, 5.2, 0],
  ['LeftUpLeg', 'Hips', 0.52, 5.1, 0],
  ['LeftLeg', 'LeftUpLeg', 0.52, 2.8, 0],
  ['LeftFoot', 'LeftLeg', 0.52, 0.55, 0],
  ['RightUpLeg', 'Hips', -0.52, 5.1, 0],
  ['RightLeg', 'RightUpLeg', -0.52, 2.8, 0],
  ['RightFoot', 'RightLeg', -0.52, 0.55, 0],
]);

/** @type {THREE.BufferGeometry | null} */
let geometry = null;

function buildGeometry() {
  const { part } = rig;
  const parts = [
    part(ball(1.05, 0, 7.25, 0, 1.08, 1.12, 0.66), 'Spine2'),
    part(ball(1.04, 0, 6.0, 0, 0.88, 1.15, 0.62), 'Spine'),
    part(ball(1.02, 0, 5.15, 0, 1, 0.72, 0.7), 'Hips'),
    part(limb(0.34, 0, 8.6, 0, 8.1), 'Neck'),
    part(ball(0.74, 0, 9.2, 0.05, 0.92, 1.14, 1.02), 'Head'),
  ];
  for (const side of [1, -1]) {
    const s = side > 0 ? 'Left' : 'Right';
    parts.push(
      part(limb(0.38, side * 1.05, 7.9, side * 1.15, 6.6), `${s}Arm`),
      part(limb(0.3, side * 1.15, 6.5, side * 1.2, 5.4), `${s}ForeArm`),
      part(ball(0.32, side * 1.2, 4.95, 0.03, 0.75, 1.35, 1), `${s}Hand`),
      part(limb(0.54, side * 0.52, 4.9, side * 0.52, 3.0), `${s}UpLeg`),
      part(limb(0.4, side * 0.52, 2.7, side * 0.52, 0.7), `${s}Leg`),
      part(ball(0.44, side * 0.54, 0.36, 0.38, 0.95, 0.78, 1.8), `${s}Foot`),
    );
  }
  const geo = /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts));
  // Drawn twice: depth alone, then light on the nearest surface only, so limbs don't show through each other.
  const count = /** @type {THREE.BufferAttribute} */ (geo.index).count;
  geo.addGroup(0, count, 0);
  geo.addGroup(0, count, 1);
  return geo;
}

const vertexShader = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vNormalView;
varying vec3 vToEye;
varying float vHeight;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  vec3 transformed = position + normal * 0.07;
  #include <skinning_vertex>
  vec4 view = modelViewMatrix * vec4(transformed, 1.0);
  vNormalView = normalMatrix * objectNormal;
  vToEye = -view.xyz;
  vHeight = position.y * 0.1;
  gl_Position = projectionMatrix * view;
}`;

const fragmentShader = /* glsl */ `
#include <common>
uniform float uTime;
uniform float uReveal;
uniform float uFade;
varying vec3 vNormalView;
varying vec3 vToEye;
varying float vHeight;
void main() {
  // The dissolving edge climbs from the feet, slightly ragged.
  float edge = vHeight - uReveal * 1.25 + 0.06 * sin(vNormalView.x * 9.0 + uTime * 6.0) + 0.1;
  if (uReveal > 0.0 && edge < 0.0) discard;
  float rim = 1.0 - max(0.0, dot(normalize(vNormalView), normalize(vToEye)));
  float band = smoothstep(0.86, 1.0, sin(vHeight * 16.0 - uTime * 4.2));
  vec3 color = mix(vec3(0.55, 0.45, 1.0), vec3(1.0, 0.76, 0.5), clamp(vHeight + 0.15 * sin(uTime * 1.3), 0.0, 1.0));
  color *= 1.15 + rim * rim * 0.45 + band * 0.6;
  float hem = uReveal > 0.0 ? 1.0 - smoothstep(0.0, 0.09, edge) : 0.0;
  color += vec3(1.5, 1.25, 0.85) * hem;
  float alpha = max(0.62 + rim * 0.2 + band * 0.15, max(hem, min(1.0, uReveal * 8.0)));
  gl_FragColor = vec4(color, min(alpha, 1.0) * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * @returns {{ model: THREE.Object3D, tick: (motion: unknown, t: number) => void, setReveal: (share: number) => void, setFade: (share: number) => void }}
 *   setReveal: 0 = whole, 1 = gone; setFade: 1 = there, 0 = clear
 */
export function createSilhouette() {
  geometry ??= buildGeometry();
  const uniforms = { uTime: { value: 0 }, uReveal: { value: 0 }, uFade: { value: 1 } };
  const light = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true });
  const depth = light.clone();
  depth.uniforms = uniforms;
  depth.colorWrite = false;
  const model = rig.skin(geometry, [depth, light]);
  model.name = 'silhouette';
  return {
    model,
    tick: (_, t) => { uniforms.uTime.value = t; },
    setReveal: (share) => { uniforms.uReveal.value = share; },
    setFade: (share) => { uniforms.uFade.value = share; },
  };
}
