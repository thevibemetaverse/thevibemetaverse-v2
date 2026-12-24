// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';

/**
 * A rod, its line, and a bobber on the water. The rod hangs off a player's group;
 * line and bobber live in world space. Used for the local player and for others.
 */

const ROD_LENGTH = 9.5;
const LINE_SEGMENTS = 28;
/** Grip and lean, in the player's local space (+Z is forward). */
const GRIP = new THREE.Vector3(-1.7, 4.0, 0.45);
const LEAN = new THREE.Vector3(-0.06, 0.72, 0.69).normalize();
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

/** @type {{ rod: THREE.BufferGeometry, line: THREE.BufferGeometry, bobber: THREE.BufferGeometry, ripple: THREE.BufferGeometry } | null} */
let shared = null;

function tint(geo, color) {
  const c = new THREE.Color(color);
  const colors = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute('uv');
  return geo;
}

function sharedGeometry() {
  if (shared) return shared;
  const rod = mergeGeometries([
    tint(new THREE.CylinderGeometry(0.035, 0.13, ROD_LENGTH, 7, 14).translate(0, ROD_LENGTH / 2, 0), 0x7a4a2a),
    tint(new THREE.CylinderGeometry(0.2, 0.2, 1.5, 9).translate(0, 0.1, 0), 0xd9b48a),
    tint(new THREE.CylinderGeometry(0.42, 0.42, 0.4, 14).rotateZ(Math.PI / 2).translate(0, 1.25, 0.4), 0xff9d6c),
    tint(new THREE.CylinderGeometry(0.09, 0.09, 0.8, 6).rotateZ(Math.PI / 2).translate(0.5, 1.25, 0.4), 0xfff0dc),
  ]);
  const line = new THREE.BufferGeometry();
  const t = new Float32Array((LINE_SEGMENTS + 1) * 3);
  for (let i = 0; i <= LINE_SEGMENTS; i++) t[i * 3] = i / LINE_SEGMENTS;
  line.setAttribute('position', new THREE.BufferAttribute(t, 3));
  const bobber = mergeGeometries([
    tint(new THREE.SphereGeometry(0.62, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), 0xff5a4a),
    tint(new THREE.SphereGeometry(0.62, 18, 9, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0xfff6ee),
    tint(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 6).translate(0, 0.9, 0), 0xff5a4a),
  ]);
  const ripple = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  shared = { rod, line, bobber, ripple };
  return shared;
}

function rodMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uBend: { value: new THREE.Vector3() }, uLight: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      uniform vec3 uBend;
      varying vec3 vColor;
      varying vec3 vNormalW;
      void main() {
        float t = clamp(position.y / ${ROD_LENGTH.toFixed(1)}, 0.0, 1.0);
        vec3 p = position + uBend * t * t;
        vColor = color;
        vNormalW = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying vec3 vColor;
      varying vec3 vNormalW;
      void main() {
        gl_FragColor = vec4(vColor * uLight * (0.75 + 0.35 * normalize(vNormalW).y), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function lineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() }, uSag: { value: 1 }, uLight: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform vec3 uFrom, uTo;
      uniform float uSag;
      void main() {
        float t = position.x;
        vec3 p = mix(uFrom, uTo, t);
        p.y -= uSag * 4.0 * t * (1.0 - t);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      void main() {
        gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * uLight, 0.75);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

function rippleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uAge: { value: 9 }, uStrength: { value: 0 }, uLight: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv - 0.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAge, uStrength, uLight;
      varying vec2 vUv;
      void main() {
        float r = length(vUv) * 2.0;
        float a = 0.0;
        for (int i = 0; i < 3; i++) {
          float ring = uAge * 0.55 - float(i) * 0.13;
          if (ring > 0.0) a += (1.0 - smoothstep(0.0, 0.05, abs(r - ring))) * (1.0 - smoothstep(0.2, 0.95, ring));
        }
        gl_FragColor = vec4(vec3(0.9, 0.97, 1.0) * uLight, a * uStrength * 0.6);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

const m4 = new THREE.Matrix4();
const local = new THREE.Vector3();

/**
 * @typedef {Object} Rig
 * @property {THREE.Vector3} bobber - where the bobber is; move it and call update()
 * @property {THREE.Vector3} tip - rod tip in world space, valid after update()
 * @property {(owner: THREE.Object3D) => void} show
 * @property {() => void} hide
 * @property {(strength: number) => void} ripple - start rings at the bobber
 * @property {(o: { delta: number, tension: number, swing?: number, afloat?: boolean, waterY: number }) => void} update
 *   tension 0–1 bends the rod and straightens the line; swing tips the rod back for the cast
 */

/** @returns {Rig} */
export function createRig() {
  const geo = sharedGeometry();
  const rod = new THREE.Mesh(geo.rod, rodMaterial());
  rod.position.copy(GRIP);
  const lineMesh = new THREE.Line(geo.line, lineMaterial());
  lineMesh.frustumCulled = false; // placed by uniforms
  const bobberMesh = new THREE.Mesh(geo.bobber, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const ripple = new THREE.Mesh(geo.ripple, rippleMaterial());
  ripple.scale.setScalar(11);
  ripple.renderOrder = 1;
  const inWorld = [lineMesh, bobberMesh, ripple];
  for (const o of inWorld) {
    o.visible = false;
    state.scene?.add(o);
  }
  const bobber = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const bend = rod.material.uniforms.uBend.value;

  return {
    bobber,
    tip,
    show(owner) {
      owner.add(rod);
      for (const o of inWorld) o.visible = true;
      ripple.material.uniforms.uAge.value = 9;
    },
    hide() {
      rod.removeFromParent();
      for (const o of inWorld) o.visible = false;
    },
    ripple(strength) {
      ripple.material.uniforms.uAge.value = 0;
      ripple.material.uniforms.uStrength.value = strength;
    },
    update({ delta, tension, swing = 0, afloat = true, waterY }) {
      const owner = rod.parent;
      if (!owner) return;
      const light = 1 - env.night * 0.62;
      for (const o of [rod, lineMesh, ripple]) o.material.uniforms.uLight.value = light;

      local.copy(LEAN);
      local.applyAxisAngle(RIGHT, -swing);
      rod.quaternion.setFromUnitVectors(UP, local);
      owner.updateMatrixWorld();

      // Bend toward the bobber, in the rod's own space.
      m4.copy(rod.matrixWorld).invert();
      local.copy(bobber).applyMatrix4(m4);
      local.y -= ROD_LENGTH;
      const pull = local.length() || 1;
      bend.copy(local).multiplyScalar((0.5 + tension * 3.4) / pull);
      tip.set(0, ROD_LENGTH, 0).add(bend).applyMatrix4(rod.matrixWorld);

      bobberMesh.position.copy(bobber);
      // Tips toward the rod as the line tightens.
      bobberMesh.rotation.set((tip.z - bobber.z) * 0.02 * tension, 0, (bobber.x - tip.x) * 0.02 * tension);

      const u = lineMesh.material.uniforms;
      u.uFrom.value.copy(tip);
      u.uTo.value.copy(bobber);
      u.uTo.value.y += 1.3;
      u.uSag.value = afloat ? 2.6 * (1 - tension) : 0.5;

      ripple.position.set(bobber.x, waterY + 0.12, bobber.z);
      ripple.material.uniforms.uAge.value += delta;
    },
  };
}
