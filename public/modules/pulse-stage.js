// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  PIANO_HALF_ANGLE,
  PIANO_INNER_R,
  PIANO_KEYS,
  PIANO_OUTER_R,
  PULSE_FLOOR_Y,
  PULSE_LED_RADIUS,
  PULSE_MAX_DANCERS,
} from './constants.js';

/**
 * Everything you see at the Pulse. Built once in local space (centre of the
 * dance floor at the origin, stage toward +X, keyboard toward −X); all motion
 * lives in shaders driven by the shared uniforms below.
 */

export const STAGE_Y = PULSE_FLOOR_Y + 1.5;
/** Solid parts, local space: [minX, maxX, minZ, maxZ, minY, maxY]. */
export const SOLIDS = [
  [9.8, 18, -9.4, 9.4, 0, STAGE_Y],
  [10.6, 12.8, -4.2, 4.2, 0, STAGE_Y + 3.4],
  [16.4, 18, -10.8, 10.8, 0, 11],
  [9.8, 14.4, 10.8, 15.4, 0, 13],
  [9.8, 14.4, -15.4, -10.8, 0, 13],
];

export const EQ_COLUMNS = 14;

/** Live inputs for every shader here; written by pulse.js. */
export const uniforms = {
  /** Beats since the last drop, 0–128. */
  uBeat: { value: 0 },
  /** 1 on the kick, decaying through the beat; 0 while the kick is out. */
  uKick: { value: 0 },
  uEnergy: { value: 1 },
  /** 0–1: how many people are dancing. */
  uGroove: { value: 0 },
  uNight: { value: 0 },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  /** White-out on the drop. */
  uFlash: { value: 0 },
  /** xz position, strength, hue offset. */
  uDancers: { value: Array.from({ length: PULSE_MAX_DANCERS }, () => new THREE.Vector4()) },
  uKeys: { value: new Float32Array(PIANO_KEYS) },
  uEq: { value: new Float32Array(EQ_COLUMNS) },
};

const COMMON = /* glsl */ `
  uniform float uBeat, uKick, uEnergy, uGroove, uNight, uFlash;
  uniform vec3 uSun;
  // Sunset ramp: orange, pink, violet, cyan, and back.
  vec3 ramp(float t) {
    t = fract(t) * 4.0;
    vec3 a = vec3(1.0, 0.34, 0.06), b = vec3(1.0, 0.07, 0.30), c = vec3(0.32, 0.10, 1.0), d = vec3(0.02, 0.58, 1.0);
    if (t < 1.0) return mix(a, b, t);
    if (t < 2.0) return mix(b, c, t - 1.0);
    if (t < 3.0) return mix(c, d, t - 2.0);
    return mix(d, a, t - 3.0);
  }
  float hash21(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }
  vec3 lit(vec3 albedo, vec3 n) {
    float sun = max(dot(n, uSun), 0.0);
    float sky = 0.5 + 0.5 * n.y;
    vec3 day = albedo * (vec3(0.34, 0.4, 0.5) * sky + vec3(1.15, 1.02, 0.85) * sun);
    vec3 night = albedo * (vec3(0.05, 0.06, 0.13) + ramp(uBeat / 32.0) * (0.18 + 0.3 * uKick) * (0.6 - 0.4 * n.x));
    return mix(day, night, uNight);
  }
`;

/**
 * @param {{ vertex: string, fragment: string, additive?: boolean, side?: THREE.Side }} o
 *   vertex: body that may edit `p` (vec3) and `n`; fragment: body that sets `gl_FragColor`
 */
function material({ vertex, fragment, additive = false, side = THREE.FrontSide }) {
  const [vertexHead, vertexBody] = split(vertex);
  const [fragmentHead, fragmentBody] = split(fragment);
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    vertexShader: `${COMMON}${vertexHead}
      varying vec3 vNormalW;
      varying vec3 vPos;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        vec3 n = normal;
        ${vertexBody}
        vPos = p;
        vNormalW = n;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `${COMMON}${fragmentHead}
      varying vec3 vNormalW;
      varying vec3 vPos;
      #include <fog_pars_fragment>
      void main() {
        ${fragmentBody}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${additive ? '' : '#include <fog_fragment>'}
      }`,
    fog: true,
    side,
    transparent: additive,
    depthWrite: !additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** Declarations and body are separated by a line of dashes. */
function split(/** @type {string} */ source) {
  const parts = source.split('----');
  return parts.length === 2 ? parts : ['', source];
}

// -- Geometry helpers --

/** Move, tint and strip a primitive so it can be merged with the rest. */
function piece(geo, color, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1], attrs = {} } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale)
  );
  g.applyMatrix4(m);
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  fill(g, 'color', n, [c.r, c.g, c.b]);
  for (const [name, value] of Object.entries(attrs)) fill(g, name, n, Array.isArray(value) ? value : [value]);
  return g;
}

function fill(g, name, count, value) {
  const data = new Float32Array(count * value.length);
  for (let i = 0; i < count; i++) data.set(value, i * value.length);
  g.setAttribute(name, new THREE.BufferAttribute(data, value.length));
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const INK = 0x2b2146;
const INK_LIGHT = 0x40335f;

// -- Static structure --

function structure() {
  const parts = [
    piece(new THREE.CylinderGeometry(20.8, 21.2, PULSE_FLOOR_Y, 64), INK_LIGHT, { at: [0, PULSE_FLOOR_Y / 2, 0] }),
    piece(box(8.2, STAGE_Y, 18.8), INK, { at: [13.9, STAGE_Y / 2, 0] }),
    // DJ booth with two decks and a mixer
    piece(box(2.2, 3.4, 8.4), INK_LIGHT, { at: [11.7, STAGE_Y + 1.7, 0] }),
    piece(box(1.5, 0.3, 1.5), 0x17112a, { at: [11.8, STAGE_Y + 3.5, 0] }),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      piece(new THREE.CylinderGeometry(0.95, 0.95, 0.22, 24), 0x120d22, { at: [11.8, STAGE_Y + 3.52, side * 2.4] }),
      piece(new THREE.CylinderGeometry(0.32, 0.32, 0.26, 12), 0xff9d6c, { at: [11.8, STAGE_Y + 3.54, side * 2.4] }),
      piece(box(4.6, 8, 4.6), INK, { at: [12.1, PULSE_FLOOR_Y + 4, side * 13.1] }),
      piece(box(3.8, 4.2, 3.8), INK, { at: [12.1, PULSE_FLOOR_Y + 10.2, side * 13.1] })
    );
  }
  // Nested band-shell arches, stepping back and in
  for (let i = 0; i < 3; i++) {
    const r = 11.6 - i * 1.15;
    const arch = new THREE.TorusGeometry(r, 0.55, 6, 40, Math.PI);
    parts.push(piece(arch, i % 2 ? INK : INK_LIGHT, { at: [15.9 + i * 0.75, STAGE_Y - 0.8, 0], turn: [0, Math.PI / 2, 0] }));
  }
  // Four slim ribs meet above the floor and hold the mirror ball
  for (const a of [0.86, 2.28, -0.86, -2.28]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(Math.cos(a) * 20.2, 0, Math.sin(a) * 20.2),
      new THREE.Vector3(Math.cos(a) * 19, 23, Math.sin(a) * 19),
      new THREE.Vector3(0, 25, 0)
    );
    parts.push(piece(new THREE.TubeGeometry(curve, 20, 0.26, 5), INK_LIGHT));
  }
  parts.push(piece(new THREE.CylinderGeometry(0.07, 0.07, 3.8, 5), 0x9a90b8, { at: [0, 23.1, 0] }));
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// -- LED floor --

function ledFloor() {
  const geo = new THREE.CircleGeometry(PULSE_LED_RADIUS + 1.4, 48).rotateX(-Math.PI / 2).translate(0, PULSE_FLOOR_Y + 0.04, 0);
  return new THREE.Mesh(geo, material({
    vertex: '',
    fragment: /* glsl */ `
      uniform vec4 uDancers[${PULSE_MAX_DANCERS}];
      const float TILE = 1.9;
      float pattern(vec2 tile, float r, float which) {
        float beat = floor(uBeat);
        float fine = floor(uBeat * 2.0);
        if (which < 1.0) return 0.5 + 0.5 * cos(r * 0.62 - uBeat * 3.14159);                       // rings running outward
        if (which < 2.0) return mod(tile.x + tile.y + beat, 2.0);                                  // checker flips each beat
        if (which < 3.0) return smoothstep(0.55, 1.0, sin((tile.x + tile.y) * 0.62 - uBeat * 1.5708)); // diagonal sweep
        return step(0.62, hash21(tile + fine * 7.13));                                             // sparkle
      }
      ----
      vec2 tile = floor(vPos.xz / TILE + 0.5);
      vec2 centre = tile * TILE;
      float r = length(centre);
      if (r > ${PULSE_LED_RADIUS.toFixed(1)} || centre.x > 9.4) discard;

      vec2 q = abs(vPos.xz - centre) / TILE;
      float edge = max(q.x, q.y);
      float glass = 1.0 - smoothstep(0.42, 0.47, edge);
      float bulb = 1.0 - smoothstep(0.0, 0.55, length(q));

      float section = floor(uBeat / 16.0);
      float which = mod(section, 4.0);
      float show = mix(pattern(tile, r, which), pattern(tile, r, mod(which + 1.0, 4.0)), smoothstep(15.0, 16.0, mod(uBeat, 16.0)));
      vec3 hue = ramp(uBeat / 32.0 + r * 0.018 + hash21(tile) * 0.06);
      float level = show * (0.4 + 0.7 * uKick) * (0.3 + 0.7 * uEnergy) + 0.06;

      vec3 steps = vec3(0.0);
      for (int i = 0; i < ${PULSE_MAX_DANCERS}; i++) {
        vec4 d = uDancers[i];
        if (d.z < 0.01) continue;
        float away = distance(centre, d.xy);
        float spot = exp(-away * away * 0.12);
        float ripple = exp(-pow(away - (1.0 - uKick) * 9.0, 2.0) * 0.4) * (0.3 + 0.7 * uKick) * 0.7;
        steps += ramp(d.w) * (spot * 1.3 + ripple) * d.z;
      }

      // Light thrown by the mirror ball
      float spin = uBeat * 0.09;
      vec2 polar = vec2(atan(vPos.z, vPos.x) * 5.1 + spin * 5.1, length(vPos.xz) * 0.42);
      vec2 cell = fract(polar) - 0.5;
      float fleck = smoothstep(0.17, 0.06, length(cell * vec2(clamp(length(vPos.xz) * 0.2, 0.3, 2.6), 1.0))) * step(0.35, hash21(floor(polar)));

      vec3 light = hue * level + steps;
      light *= 0.95 / max(0.95, max(light.r, max(light.g, light.b))); // a full floor stays colourful instead of white
      light = light * (0.4 + 0.6 * bulb) * glass * mix(1.0, 0.9, uNight);
      light += vec3(1.0, 0.95, 0.85) * fleck * mix(0.08, 0.3, uNight) + hue * uFlash * glass;
      vec3 base = mix(vec3(0.05, 0.04, 0.085) + 0.05 * glass, vec3(0.012, 0.01, 0.025), uNight);
      gl_FragColor = vec4(base + light, 1.0);
    `,
  }));
}

// -- Walk-on piano --

/** Flat-topped slab bent around the floor. */
function ringSlab(r0, r1, a0, a1, y0, y1) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r1, a0, a1, false);
  shape.absarc(0, 0, r0, a1, a0, true);
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 });
  // Shape space (x, y) → floor (−x, z): keeps the angle convention in keyAt().
  return g.applyMatrix4(new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, y0, 0, 1, 0, 0, 0, 0, 0, 1));
}

function piano() {
  const parts = [];
  const step = (PIANO_HALF_ANGLE * 2) / PIANO_KEYS;
  const gap = 0.006;
  const y = PULSE_FLOOR_Y;
  for (let i = 0; i < PIANO_KEYS; i++) {
    const a = -PIANO_HALF_ANGLE + i * step;
    parts.push(piece(ringSlab(PIANO_INNER_R, PIANO_OUTER_R, a + gap, a + step - gap, y, y + 0.34), 0xfff4e6, { attrs: { aKey: i } }));
    // Black keys are for looks; they follow a keyboard's 2–3 grouping.
    if (i < PIANO_KEYS - 1 && [0, 1, 3, 4, 5].includes(i % 7)) {
      const b = a + step;
      parts.push(piece(ringSlab(PIANO_INNER_R + 2.6, PIANO_OUTER_R, b - step * 0.24, b + step * 0.24, y + 0.3, y + 0.62), 0x1a1330, { attrs: { aKey: -1 } }));
    }
  }
  return new THREE.Mesh(mergeGeometries(parts), material({
    vertex: /* glsl */ `
      attribute float aKey;
      attribute vec3 color;
      uniform float uKeys[${PIANO_KEYS}];
      varying vec3 vColor;
      varying float vPress, vKey;
      ----
      vColor = color;
      vKey = aKey;
      vPress = aKey < 0.0 ? 0.0 : uKeys[int(aKey + 0.5)];
      p.y -= vPress * 0.2;
    `,
    fragment: /* glsl */ `
      varying vec3 vColor;
      varying float vPress, vKey;
      ----
      vec3 c = lit(vColor, vNormalW);
      vec3 hue = ramp(vKey / ${PIANO_KEYS.toFixed(1)} * 0.92);
      float inner = smoothstep(${PIANO_OUTER_R.toFixed(1)}, ${PIANO_INNER_R.toFixed(1)}, length(vPos.xz));
      // At night the keys keep a faint coloured edge so the way in is always visible.
      if (vKey >= 0.0) c += hue * (vPress * (1.1 + 0.9 * inner) + uNight * 0.5 * inner * inner);
      gl_FragColor = vec4(c, 1.0);
    `,
    side: THREE.DoubleSide,
  }));
}

/** Which key is under a local-space point, or −1. */
export function keyAt(/** @type {number} */ x, /** @type {number} */ z) {
  const r = Math.hypot(x, z);
  if (r < PIANO_INNER_R || r > PIANO_OUTER_R) return -1;
  const a = Math.atan2(z, -x);
  if (Math.abs(a) >= PIANO_HALF_ANGLE) return -1;
  return Math.floor(((a + PIANO_HALF_ANGLE) / (PIANO_HALF_ANGLE * 2)) * PIANO_KEYS);
}

// -- Lights --

/** Glowing trim: aKind 0 platform rim, 1–3 arches, 4 ribs; aU runs 0–1 along each piece. */
function trim() {
  const strip = (geo, kind, along) => {
    const g = piece(geo, 0xffffff, { attrs: { aKind: kind } });
    const pos = g.attributes.position;
    const u = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) u[i] = along(pos.getX(i), pos.getY(i), pos.getZ(i));
    g.setAttribute('aU', new THREE.BufferAttribute(u, 1));
    return g;
  };
  const parts = [
    strip(new THREE.TorusGeometry(21, 0.16, 5, 96).rotateX(Math.PI / 2).translate(0, PULSE_FLOOR_Y - 0.1, 0), 0,
      (x, _y, z) => Math.atan2(z, x) / (Math.PI * 2) + 0.5),
  ];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.TorusGeometry(11.6 - i * 1.15, 0.17, 5, 48, Math.PI).rotateY(Math.PI / 2).translate(15.32 + i * 0.75, STAGE_Y - 0.8, 0);
    parts.push(strip(g, 1 + i, (_x, y, z) => Math.atan2(y - STAGE_Y + 0.8, z) / Math.PI));
  }
  return new THREE.Mesh(mergeGeometries(parts), material({
    vertex: /* glsl */ `
      attribute float aKind, aU;
      varying float vKind, vU;
      ----
      vKind = aKind;
      vU = aU;
    `,
    fragment: /* glsl */ `
      varying float vKind, vU;
      ----
      float glow;
      vec3 hue;
      if (vKind < 0.5) {
        float chase = fract(vU * 6.0 - uBeat * 0.25);
        glow = 0.35 + pow(chase, 6.0) * 1.6 + uKick * 0.35;
        hue = ramp(vU * 2.0 + uBeat / 32.0);
      } else {
        // Each beat opens the arches one after another, from the middle outward.
        float turn = 1.0 - clamp(abs(fract(uBeat) * 3.2 - (3.0 - vKind)), 0.0, 1.0);
        float mirrored = abs(vU - 0.5) * 2.0;
        float dots = 0.55 + 0.45 * step(0.35, fract(mirrored * 14.0 - uBeat * 0.5));
        glow = (0.3 + turn * 1.5 * uEnergy) * dots + uFlash;
        hue = ramp(uBeat / 32.0 + vKind * 0.09 + mirrored * 0.1);
      }
      gl_FragColor = vec4(hue * glow * mix(1.25, 1.5, uNight), 1.0);
    `,
  }));
}

/** Half-disc screen inside the arches: a pulsing sun behind an equaliser skyline. */
function screen() {
  const geo = new THREE.CircleGeometry(9.5, 40, 0, Math.PI).rotateY(-Math.PI / 2).translate(17.2, STAGE_Y - 0.4, 0);
  return new THREE.Mesh(geo, material({
    vertex: '',
    fragment: /* glsl */ `
      uniform float uEq[${EQ_COLUMNS}];
      ----
      vec2 uv = vec2(vPos.z, vPos.y - ${(STAGE_Y - 0.4).toFixed(2)}) / 9.5;
      // Quantise to big pixels so it reads as a wall of LEDs.
      vec2 px = floor(uv * 52.0) / 52.0;
      vec2 dot2 = fract(uv * 52.0) - 0.5;
      float led = 0.35 + 0.65 * smoothstep(0.5, 0.2, length(dot2));

      float d = length(px - vec2(0.0, 0.34));
      float size = 0.36 + 0.07 * uKick * uEnergy;
      float slats = step(0.0, sin(px.y * 58.0 + uBeat * 0.8) + smoothstep(0.12, 0.7, px.y) * 2.4 - 0.55);
      float sun = smoothstep(size, size - 0.03, d) * slats;
      float halo = exp(-max(d - size, 0.0) * 6.0) * (0.25 + 0.3 * uKick);
      float rays = smoothstep(0.75, 1.0, sin(atan(px.y - 0.34, px.x) * 12.0 + uBeat * 0.39)) * 0.16 * uEnergy;

      vec3 c = vec3(0.018, 0.012, 0.05);
      c += ramp(0.36 + uBeat / 64.0) * (halo + rays);
      c = mix(c, mix(vec3(1.0, 0.2, 0.42), vec3(1.0, 0.72, 0.28), smoothstep(0.0, 0.7, px.y)) * (0.95 + 0.4 * uKick), sun);

      float slot = (px.x * 0.5 + 0.5) * ${EQ_COLUMNS.toFixed(1)};
      float level = uEq[int(clamp(slot, 0.0, ${(EQ_COLUMNS - 1).toFixed(1)}))] * 0.42 + 0.03;
      float bar = step(px.y, level) * step(0.14, fract(slot)) * step(fract(slot), 0.86);
      c = mix(c, ramp(0.62 + px.y * 0.7) * 1.15, bar);
      c += uFlash * 0.8;
      gl_FragColor = vec4(c * led * mix(1.05, 1.35, uNight), 1.0);
    `,
  }));
}

function eqColumns() {
  const mesh = new THREE.InstancedMesh(box(0.85, 1, 0.85).translate(0, 0.5, 0), material({
    vertex: /* glsl */ `
      attribute float aSlot;
      uniform float uEq[${EQ_COLUMNS}];
      varying float vTop, vSlot;
      ----
      float tall = 0.4 + uEq[int(aSlot + 0.5)] * 8.5;
      vTop = p.y * tall;
      vSlot = aSlot;
      p.y *= tall;
      p = (instanceMatrix * vec4(p, 1.0)).xyz;
    `,
    fragment: /* glsl */ `
      varying float vTop, vSlot;
      ----
      float rung = step(0.2, fract(vTop * 1.6));
      vec3 hue = ramp(0.05 + vTop * 0.075 + uBeat / 32.0);
      gl_FragColor = vec4(hue * (0.12 + rung * mix(0.8, 0.6, uNight)), 1.0);
    `,
  }), EQ_COLUMNS);
  const slot = new Float32Array(EQ_COLUMNS);
  const m = new THREE.Matrix4();
  for (let i = 0; i < EQ_COLUMNS; i++) {
    const side = i % 2 ? 1 : -1;
    const a = side * (1.13 + Math.floor(i / 2) * 0.115);
    m.makeRotationY(-a).setPosition(Math.cos(a) * 19.4, PULSE_FLOOR_Y, Math.sin(a) * 19.4);
    mesh.setMatrixAt(i, m);
    slot[i] = Math.floor(i / 2) * 2;
  }
  mesh.geometry.setAttribute('aSlot', new THREE.InstancedBufferAttribute(slot, 1));
  mesh.computeBoundingSphere();
  return mesh;
}

/** Soft cones from the ribs, sweeping in time. Fades out completely by day. */
function beams() {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    const cone = new THREE.CylinderGeometry(0.15, 3.4, 44, 14, 1, true).translate(0, -22, 0);
    parts.push(piece(cone, 0xffffff, { attrs: { aBeam: [Math.cos(a) * 11, 20.5, Math.sin(a) * 11, i] } }));
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), material({
    additive: true,
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      attribute vec4 aBeam;
      varying float vAlong, vBeam;
      varying vec3 vView;
      ----
      vAlong = -p.y / 44.0;
      vBeam = aBeam.w;
      float side = mod(aBeam.w, 2.0) * 2.0 - 1.0;
      // Aim up and out like searchlights, swaying over two bars.
      float tilt = 2.35 + 0.34 * sin(uBeat * 0.785 + aBeam.w * 0.9) * side;
      float yaw = atan(aBeam.z, aBeam.x) + 0.5 * sin(uBeat * 0.3927 + aBeam.w);
      float ct = cos(tilt), st = sin(tilt), cy = cos(yaw), sy = sin(yaw);
      mat3 turn = mat3(cy, 0.0, sy, 0.0, 1.0, 0.0, -sy, 0.0, cy) * mat3(ct, -st, 0.0, st, ct, 0.0, 0.0, 0.0, 1.0);
      p = turn * p;
      n = turn * n;
      p += aBeam.xyz;
      vView = normalize((inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz - p);
    `,
    fragment: /* glsl */ `
      varying float vAlong, vBeam;
      varying vec3 vView;
      ----
      float facing = abs(dot(normalize(vNormalW), normalize(vView)));
      float fade = pow(1.0 - vAlong, 1.7) * smoothstep(0.0, 0.03, vAlong);
      float pulse = 0.35 + 0.65 * uKick + uFlash;
      vec3 hue = ramp(uBeat / 32.0 + vBeam * 0.125);
      float a = facing * facing * fade * pulse * uNight * (0.42 + 0.4 * uGroove) * (0.4 + 0.6 * uEnergy);
      gl_FragColor = vec4(hue * a * 2.0, a);
    `,
  }));
  mesh.renderOrder = 4;
  return mesh;
}

/** Fan of thin beams from the arch, switched on once two people are dancing. */
function lasers() {
  const parts = [];
  for (let i = 0; i < 12; i++) {
    for (const turn of [0, Math.PI / 2]) {
      const blade = new THREE.PlaneGeometry(60, 0.16).translate(-30, 0, 0).rotateX(turn);
      parts.push(piece(blade, 0xffffff, { attrs: { aFan: (i / 11) * 2 - 1 } }));
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), material({
    additive: true,
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      attribute float aFan;
      varying float vAlong, vFan;
      ----
      vAlong = -p.x / 60.0;
      vFan = aFan;
      float spread = 0.75 + 0.35 * sin(uBeat * 0.3927);
      float yaw = aFan * spread;
      float lift = 0.12 + 0.2 * sin(uBeat * 0.785 + abs(aFan) * 2.5);
      p.y += p.x * -lift;
      p.xz = mat2(cos(yaw), sin(yaw), -sin(yaw), cos(yaw)) * p.xz;
      p += vec3(15.4, ${(STAGE_Y + 10.6).toFixed(1)}, 0.0);
    `,
    fragment: /* glsl */ `
      varying float vAlong, vFan;
      ----
      float on = smoothstep(0.25, 0.4, uGroove) * smoothstep(0.5, 0.8, uEnergy);
      float strobe = step(0.5, fract(uBeat * 0.5 + abs(vFan) * 0.5)) * 0.7 + 0.3;
      float a = on * strobe * (1.0 - vAlong) * mix(0.22, 0.8, uNight);
      gl_FragColor = vec4(mix(vec3(0.2, 1.0, 0.75), vec3(1.0, 0.25, 0.6), step(0.5, fract(uBeat / 16.0))) * a * 1.8, a);
    `,
  }));
  mesh.renderOrder = 4;
  return mesh;
}

function mirrorBall() {
  const geo = new THREE.SphereGeometry(2.3, 26, 18).toNonIndexed();
  // One normal per facet pair: little square mirrors.
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i += 3) {
    const u = (Math.floor(((uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3) * 26) + 0.5) / 26;
    const v = (Math.floor(((uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3) * 18) + 0.5) / 18;
    const theta = (1 - v) * Math.PI;
    const x = -Math.cos(u * Math.PI * 2) * Math.sin(theta);
    const z = Math.sin(u * Math.PI * 2) * Math.sin(theta);
    for (let j = 0; j < 3; j++) nor.setXYZ(i + j, x, Math.cos(theta), z);
  }
  const mesh = new THREE.Mesh(geo, material({
    vertex: /* glsl */ `
      varying vec3 vView;
      varying vec2 vUv;
      ----
      vUv = uv * vec2(26.0, 18.0);
      float s = sin(uBeat * 0.0982), c = cos(uBeat * 0.0982);
      mat2 spin = mat2(c, s, -s, c);
      p.xz = spin * p.xz;
      n.xz = spin * n.xz;
      p.y += 19.0;
      vView = normalize((inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz - p);
    `,
    fragment: /* glsl */ `
      varying vec3 vView;
      varying vec2 vUv;
      ----
      vec3 r = reflect(-vView, normalize(vNormalW));
      vec2 q = abs(fract(vUv) - 0.5);
      float grout = 1.0 - smoothstep(0.4, 0.47, max(q.x, q.y));
      vec3 day = mix(vec3(0.24, 0.3, 0.2), vec3(0.75, 0.88, 1.0), smoothstep(-0.25, 0.35, r.y));
      vec3 night = mix(ramp(uBeat / 32.0) * 0.5, vec3(0.06, 0.07, 0.17), smoothstep(-0.5, 0.2, r.y));
      vec3 c = mix(day, night, uNight);
      // A handful of facets catch a light at any moment.
      float a = atan(r.z, r.x);
      float glint = pow(max(0.0, sin(a * 5.0 + 1.0)), 24.0) * smoothstep(-0.7, 0.1, r.y);
      c += ramp(a * 0.32 + 0.1) * glint * 3.0 + pow(max(dot(r, uSun), 0.0), 40.0) * 5.0 * (1.0 - uNight);
      gl_FragColor = vec4(c * (0.25 + 0.75 * grout) + uFlash, 1.0);
    `,
  }));
  return mesh;
}

// -- DJ Saturn and the speaker cones --

const PART = { BODY: 0, HEAD: 1, LEFT: 2, RIGHT: 3, CONE: 4 };

function performers() {
  const parts = [];
  const add = (part, geo, color, o) => parts.push(piece(geo, color, { ...o, attrs: { aPart: part } }));
  const x = 14.4;
  const y = STAGE_Y;
  add(PART.BODY, new THREE.CapsuleGeometry(1.35, 2.2, 6, 16), 0x6a4bd6, { at: [x, y + 2.5, 0] });
  add(PART.BODY, new THREE.TorusGeometry(1.05, 0.42, 8, 18), 0x5136b0, { at: [x, y + 4.5, 0], turn: [Math.PI / 2, 0, 0] });

  const headY = y + 6.6;
  const head = new THREE.SphereGeometry(1.95, 28, 20);
  add(PART.HEAD, head, 0xffa765, { at: [x, headY, 0] });
  add(PART.HEAD, new THREE.SphereGeometry(1.97, 28, 4, 0, Math.PI * 2, 1.0, 0.26), 0xff7f5c, { at: [x, headY, 0] });
  add(PART.HEAD, new THREE.SphereGeometry(1.97, 28, 4, 0, Math.PI * 2, 1.95, 0.2), 0xffd08a, { at: [x, headY, 0] });
  add(PART.HEAD, new THREE.TorusGeometry(3.05, 0.36, 5, 44), 0xffe3b0, { at: [x, headY, 0], turn: [Math.PI / 2 + 0.2, 0.32, 0], scale: [1, 1, 0.22] });
  for (const side of [-1, 1]) {
    add(PART.HEAD, new THREE.SphereGeometry(0.27, 12, 10), 0x1b1430, { at: [x - 1.78, headY + 0.42, side * 0.62], scale: [0.5, 1.25, 1] });
    add(PART.HEAD, new THREE.SphereGeometry(0.24, 10, 8), 0xff6f7d, { at: [x - 1.72, headY - 0.12, side * 1.02], scale: [0.3, 0.6, 1] });
    add(side < 0 ? PART.LEFT : PART.RIGHT, new THREE.SphereGeometry(0.62, 14, 10), 0xffa765, { at: [12.1, y + 4.1, side * 2.3], scale: [1, 0.7, 1] });
  }

  for (const side of [-1, 1]) {
    for (const [cy, r, face] of [[2.5, 1.75, 9.75], [6.2, 1.45, 9.75], [10.2, 1.4, 10.15]]) {
      const at = [face, PULSE_FLOOR_Y + cy, side * 13.1];
      const turn = [0, 0, Math.PI / 2];
      add(PART.CONE, new THREE.CylinderGeometry(r * 0.42, r, 0.5, 24, 1, true), 0x54467e, { at, turn });
      add(PART.CONE, new THREE.SphereGeometry(r * 0.44, 14, 10), 0xff9d6c, { at, scale: [0.6, 1, 1] });
      add(PART.BODY, new THREE.TorusGeometry(r, 0.16, 6, 26), 0x8f7fc4, { at: [face, at[1], at[2]], turn: [0, Math.PI / 2, 0] });
    }
  }
  return new THREE.Mesh(mergeGeometries(parts), material({
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      attribute float aPart;
      attribute vec3 color;
      varying vec3 vColor;
      ----
      vColor = color;
      float sway = sin(uBeat * 1.5708);
      float bob = abs(sin(uBeat * 3.14159)) * (0.35 + 0.35 * uEnergy);
      vec3 hip = vec3(${x.toFixed(1)}, ${y.toFixed(2)}, 0.0);
      if (aPart < 1.5) {
        // Lean from the hips; the head nods further and a touch later.
        bool isBody = aPart < 0.5 && p.x > 12.9 && abs(p.z) < 5.0;
        if (isBody || aPart > 0.5) {
          vec3 q = p - hip;
          float lean = sway * 0.10 * (0.4 + 0.6 * uEnergy);
          q.yz = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * q.yz;
          if (aPart > 0.5) {
            float nod = -0.2 * bob;
            vec3 neck = q - vec3(0.0, 4.8, 0.0);
            neck.xy = mat2(cos(nod), -sin(nod), sin(nod), cos(nod)) * neck.xy;
            q = neck + vec3(0.0, 4.8, 0.0);
          }
          q.y += bob * 0.7;
          p = q + hip;
        }
      } else if (aPart < 2.5) {
        p.y += max(0.0, sin(uBeat * 3.14159)) * 0.5;
        p.x += sin(uBeat * 6.2832) * 0.22;
      } else if (aPart < 3.5) {
        // The other hand goes up for the build and the drop.
        float raise = smoothstep(112.0, 126.0, uBeat) + (1.0 - smoothstep(0.0, 6.0, uBeat));
        p.y += raise * (4.4 + 0.6 * sin(uBeat * 6.2832)) + max(0.0, -sin(uBeat * 3.14159)) * 0.5;
        p.x += raise * 0.9;
        p.z += raise * 1.4;
      } else {
        p.x -= uKick * 0.5;
      }
    `,
    fragment: /* glsl */ `
      varying vec3 vColor;
      ----
      vec3 n = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
      gl_FragColor = vec4(lit(vColor, n) + vColor * uNight * 0.14, 1.0);
    `,
  }));
}

/** @returns {THREE.Group} */
export function buildPulse() {
  const group = new THREE.Group();
  group.name = 'pulse';
  group.add(structure(), ledFloor(), piano(), trim(), screen(), eqColumns(), performers(), mirrorBall(), beams(), lasers());
  for (const child of group.children) child.matrixAutoUpdate = false;
  return group;
}
