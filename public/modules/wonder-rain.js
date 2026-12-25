// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { rainfall, weather } from './weather.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing, strike } from './audio-synth.js';
import { palette } from './sky.js';
import { reflection } from './reflect.js';
import { seen } from './wonder.js';

export const name = 'rain';
const NEAR = 60;

SFX.hush = {
  seconds: 3, gain: 0.16, send: 0.7,
  make(o) {
    hiss(o, { f: 5200, to: 700, q: 0.8, gain: 0.5, attack: 0.5, decay: 0.35, sweep: 1.6 });
    sing(o, { f: 'A5', gain: 0.12, at: 0.7, attack: 0.7, hold: 0.2, decay: 0.35, vibrato: 0.05 });
  },
};
SFX.unhush = {
  seconds: 1.6, gain: 0.26, send: 0.3,
  make(o) {
    hiss(o, { f: 1500, to: 3800, q: 0.6, gain: 0.6, attack: 0.05, hold: 0.06, decay: 0.22 });
    for (let i = 0; i < 26; i++) strike(o, { f: 900 + ((i * 397) % 1700), at: 0.03 + ((i * 0.618) % 1) * 0.5, gain: 0.12, decay: 0.02 });
  },
};

let holding = false;
/** @type {THREE.Mesh} */
let drops;
const uniforms = {
  /** 0 falling, 1 not. */
  uHeld: { value: 0 },
  uFallen: { value: 0 },
  uPixel: { value: new THREE.Vector2() },
  uHigh: { value: palette.zenith }, uLow: { value: palette.horizon },
  uMirror: reflection.uMirror, uMirrorOn: reflection.uMirrorOn,
};

export function init() {
  const count = { low: 2400, medium: 8500, high: 12000 }[state.quality];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4));
  geo.instanceCount = count;
  drops = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    name: 'Drops', uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uHeld, uFallen;
      varying vec2 vAt;
      varying float vFade;
      const vec3 BOX = vec3(76.0, 46.0, 76.0);
      void main() {
        vec3 p = aSeed.xyz * BOX - vec3(0.0, uFallen * (0.85 + aSeed.w * 0.3), 0.0);
        p = cameraPosition + mod(p - cameraPosition, BOX) - BOX * 0.5;
        float away = distance(cameraPosition, p);
        // Mostly small; a few are worth walking up to.
        float r = 0.05 + 0.075 * aSeed.w * aSeed.w * aSeed.w + away * 0.0008;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        // Falling, they blur upward.
        mv.xyz += vec3(position.x * r, 0.0, 0.0) + mat3(viewMatrix) * vec3(0.0, position.y * r * (1.12 + (1.0 - uHeld) * 14.0), 0.0);
        vAt = position.xy;
        vFade = uHeld * smoothstep(1.0, 2.2, away) * (1.0 - smoothstep(26.0, 38.0, away)) * step(0.1, p.y);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMirror;
      uniform float uMirrorOn, uHeld;
      uniform vec2 uPixel;
      uniform vec3 uHigh, uLow;
      varying vec2 vAt;
      varying float vFade;
      void main() {
        float d = length(vAt);
        if (d > 1.0) discard;
        // Everything behind it, small and upside down.
        vec2 uv = gl_FragCoord.xy * uPixel - vAt * (0.05 + 0.13 * d * d) * vec2(0.7, 1.2);
        vec3 c = uMirrorOn > 0.5 ? min(textureLod(uMirror, clamp(uv, 0.01, 0.99), 0.0).rgb, vec3(4.0)) : mix(uHigh, uLow, 0.5 - vAt.y * 0.5);
        c = mix(c, uLow, 0.12) * (1.25 - 0.4 * smoothstep(0.6, 1.0, d) * (0.5 + 0.5 * vAt.y));
        c += (uLow * 2.2 + 0.25) * smoothstep(0.34, 0.1, distance(vAt, vec2(-0.32, 0.42)));
        c += uLow * 0.7 * smoothstep(0.55, 0.95, d) * smoothstep(-0.2, -0.9, vAt.y);
        gl_FragColor = vec4(c, vFade * smoothstep(1.0, 0.8, d) * mix(0.25, 0.94, uHeld));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  drops.name = 'drops';
  drops.frustumCulled = false; // it lives around the camera
  drops.renderOrder = 6;
  drops.visible = false;
  state.scene?.add(drops);
  return drops;
}

const size = new THREE.Vector2();

export function update(/** @type {number} */ delta) {
  const p = state.player?.position;
  const goal = weather.rain > 0.25 && p && seen.pairs.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < NEAR);
  if (!goal && rainfall.rate === 1) return void (drops.visible = false);
  if (Boolean(goal) !== holding) {
    holding = Boolean(goal);
    playSfx(holding ? 'hush' : 'unhush');
  }
  // It takes a moment to stop, and drops like anything let go of.
  rainfall.rate = holding ? Math.max(0, rainfall.rate - delta / 1.8) : Math.min(1, rainfall.rate + delta * (0.25 + rainfall.rate * 6));
  rainfall.lag = (rainfall.lag + delta * (1 - rainfall.rate)) % 1000;
  uniforms.uHeld.value = (1 - rainfall.rate) ** 2 * Math.min(1, weather.rain * 1.6);
  uniforms.uFallen.value = (uniforms.uFallen.value + delta * rainfall.rate * 95) % 4600;
  state.renderer?.getDrawingBufferSize(size);
  uniforms.uPixel.value.set(1 / size.x, 1 / size.y);
  drops.visible = true;
}
