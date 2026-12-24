// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { seededRandom } from './utils.js';

/**
 * Parametric fish. One function turns a `FishLook` (public/shared/fish.js) into
 * a single merged mesh: body lofted along X (nose at +0.5, tail at −0.5), fins,
 * eyes and the odd hat. Length is always 1; scale it at the call site.
 */

const RINGS = 60;
const SIDES = 26;
const BODY_FRONT = 0.5;
const BODY_LENGTH = 0.8;
const TAIL_ROOT = BODY_FRONT - BODY_LENGTH;
const TAIL_THICKNESS = 0.17;
const INK = new THREE.Color(0x1b1430);
const WHITE = new THREE.Color(0xffffff);
const GOLD = new THREE.Color(0xffc94d);

const { smoothstep, lerp, clamp } = THREE.MathUtils;

/** Collects coloured, glowing triangles. */
class Mesher {
  constructor() {
    this.position = [];
    this.color = [];
    this.glow = [];
    this.index = [];
  }

  vertex(x, y, z, color, glow = 0) {
    this.position.push(x, y, z);
    this.color.push(color.r, color.g, color.b);
    this.glow.push(glow);
    return this.position.length / 3 - 1;
  }

  quad(a, b, c, d) {
    this.index.push(a, b, c, a, c, d);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/** Body radius along its length, 0–1. */
function girth(t, { peak = 0.4, blunt = 0.5 }) {
  if (t < peak) return Math.sin((Math.PI / 2) * (t / peak)) ** lerp(0.95, 0.42, blunt);
  const s = (t - peak) / (1 - peak);
  return TAIL_THICKNESS + (1 - TAIL_THICKNESS) * (0.5 + 0.5 * Math.cos(Math.PI * s)) ** 1.05;
}

/** Marking strength at a point of the skin: 0 none … 1 full accent. `up` runs −1 belly … 1 back. */
function marking({ pattern, tall }, t, up, angle, cells) {
  const flank = smoothstep(up, -0.45, 0.1);
  switch (pattern) {
    case 'bands':
      return flank * smoothstep(Math.sin(t * 27 + up * 0.9), 0.25, 0.5);
    case 'stripes':
      return smoothstep(0.17 - Math.abs(up - 0.22), 0, 0.07) * smoothstep(t, 0.1, 0.2);
    case 'pleats':
      return smoothstep(Math.sin(t * 62), 0.1, 0.6) * smoothstep(t, 0.24, 0.32);
    case 'spots':
    case 'mottled': {
      let near = 1;
      for (const [ct, ca, cr] of cells) {
        const da = Math.atan2(Math.sin(angle - ca), Math.cos(angle - ca)) * (0.05 + tall * 0.4);
        near = Math.min(near, Math.hypot(t - ct, da) / cr);
      }
      return (pattern === 'mottled' ? 0.9 : 1) * flank * smoothstep(1 - near, 0, pattern === 'mottled' ? 0.35 : 0.14);
    }
    default:
      return 0;
  }
}

function body(look, colors, rand) {
  const m = new Mesher();
  const { tall, wide, pattern, glow = 0 } = look;
  const [back, belly, accent] = colors;
  const large = pattern === 'mottled';
  const cells = Array.from({ length: large ? 13 : 30 }, () => [0.14 + rand() * 0.8, rand() * Math.PI * 2, (large ? 0.05 : 0.024) + rand() * (large ? 0.06 : 0.018)]);
  const panes = Array.from({ length: 9 * 6 }, () => colors[Math.floor(rand() * 3)]);
  const c = new THREE.Color();

  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const ridge = pattern === 'pleats' ? 1 - 0.05 * smoothstep(Math.sin(t * 62), 0, 0.7) * smoothstep(t, 0.24, 0.32) : 1;
    const r = girth(t, look) * ridge;
    const x = BODY_FRONT - t * BODY_LENGTH;
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      const up = Math.cos(a);
      c.copy(belly).lerp(back, smoothstep(up, -0.5, 0.3));
      let lit = glow * 0.35;
      if (pattern === 'panes') {
        const u = t * 9;
        const v = (a / (Math.PI * 2)) * 6 + Math.floor(u) * 0.5;
        const lead = Math.min(Math.abs((u % 1) - 0.5), Math.abs((v % 1) - 0.5));
        const edge = Math.max(Math.abs((u % 1) - 0.5), Math.abs((v % 1) - 0.5));
        c.copy(panes[(Math.floor(u) % 9) * 6 + (Math.floor(v) % 6)]);
        if (edge > 0.4) c.copy(INK);
        lit = edge > 0.4 ? 0 : glow * (0.5 + lead * 0.6);
      } else {
        const k = marking(look, t, up, a, cells);
        c.lerp(accent, k);
        lit += glow * k * 0.8;
      }
      m.vertex(x, up * tall * 0.5 * r, Math.sin(a) * wide * 0.5 * r, c, lit);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SIDES; j++) {
      const p = i * (SIDES + 1) + j;
      m.quad(p, p + 1, p + SIDES + 2, p + SIDES + 1);
    }
  }
  return m.geometry();
}

/**
 * A fin is a sheet between a root curve and a tip curve.
 * @param {(s: number) => number[]} root @param {(s: number) => number[]} tip - s runs 0–1 along the fin
 */
function fin(root, tip, from, to, glow, segments = 16) {
  const m = new Mesher();
  const c = new THREE.Color();
  const rows = 4;
  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    const a = root(s);
    const b = tip(s);
    const ray = 0.86 + 0.14 * Math.cos(s * segments * Math.PI);
    for (let r = 0; r <= rows; r++) {
      const k = r / rows;
      c.copy(from).lerp(to, k).multiplyScalar(ray);
      m.vertex(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k), c, glow * (0.3 + 0.7 * k));
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let r = 0; r < rows; r++) {
      const p = i * (rows + 1) + r;
      m.quad(p, p + 1, p + rows + 2, p + rows + 1);
    }
  }
  return m.geometry();
}

/** Tail tip outline: how far back and how high the edge is at v = −1…1. */
const TAILS = {
  fork: (v) => [0.11 + 0.13 * Math.abs(v) ** 1.3, v * 0.2],
  fan: (v) => [0.2 - 0.05 * v * v, v * 0.16],
  moon: (v) => [0.07 + 0.15 * Math.abs(v) ** 2.2, v * 0.27],
  veil: (v) => [0.33 + 0.09 * Math.cos(v * 7), v * 0.25 - 0.03],
  ribbon: (v) => [0.16 - 0.08 * Math.abs(v), v * 0.05],
};

function fins(look, colors) {
  const { tall, wide, dorsal, spines = 0, tail, glow = 0 } = look;
  const [back, , accent] = colors;
  const at = (t) => BODY_FRONT - t * BODY_LENGTH;
  const top = (t) => girth(t, look) * tall * 0.5;
  const ragged = (s) => 1 - spines * 0.32 * (0.5 + 0.5 * Math.cos(s * 16 * Math.PI));
  const tailScale = clamp(0.55 + tall * 1.1, 0.6, 1.15);
  const shape = TAILS[tail];
  const list = [
    fin(
      (s) => [TAIL_ROOT + 0.015, (s * 2 - 1) * tall * 0.5 * TAIL_THICKNESS * 0.95, 0],
      (s) => {
        const [x, y] = shape(s * 2 - 1);
        return [TAIL_ROOT - x * tailScale, y * tailScale, 0];
      },
      back, accent, glow, 24
    ),
    fin(
      (s) => [at(0.24 + s * 0.5), top(0.24 + s * 0.5) * 0.96, 0],
      (s) => {
        const rise = Math.sin(Math.PI * s ** 0.62) ** 0.8 * dorsal * (0.08 + tall * 0.24) * ragged(s);
        return [at(0.24 + s * 0.5) - rise * 0.45, top(0.24 + s * 0.5) * 0.96 + rise, 0];
      },
      back, accent, glow, 32
    ),
    fin(
      (s) => [at(0.62 + s * 0.2), -top(0.62 + s * 0.2) * 0.95, 0],
      (s) => [at(0.7 + s * 0.2), -top(0.62 + s * 0.2) - Math.sin(Math.PI * s ** 0.7) * (0.04 + tall * 0.12), 0],
      back, accent, glow, 10
    ),
  ];
  for (const side of [-1, 1]) {
    const z = girth(0.36, look) * wide * 0.5 * side;
    list.push(fin(
      (s) => [at(0.34 + s * 0.05), -tall * 0.1 - s * tall * 0.08, z * 0.95],
      (s) => [at(0.46 + s * 0.12), -tall * 0.06 - s * (0.1 + tall * 0.18), z + side * (0.09 - s * 0.03)],
      back, accent, glow, 8
    ));
  }
  return list;
}

/** Any three.js primitive, coloured and placed. */
function solid(geo, color, [x, y, z], glow = 0, turn = [0, 0, 0], scale = [1, 1, 1]) {
  const g = geo;
  g.deleteAttribute('uv');
  g.scale(scale[0], scale[1], scale[2]);
  g.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]);
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
  return g;
}

function face(look, colors) {
  const { tall, wide, eye = 1, blunt = 0.5 } = look;
  const t = lerp(0.17, 0.13, blunt);
  const r = girth(t, look);
  const size = clamp(tall * 0.075, 0.016, 0.042) * eye;
  const x = BODY_FRONT - t * BODY_LENGTH;
  const y = r * tall * 0.5 * 0.36;
  const z = r * wide * 0.5 * 0.9;
  const list = [];
  for (const side of [-1, 1]) {
    const flat = [1, 1, 0.55];
    list.push(
      solid(new THREE.SphereGeometry(size, 16, 12), WHITE, [x, y, z * side], 0.12, [0, 0, 0], flat),
      solid(new THREE.SphereGeometry(size * 0.66, 14, 10), INK, [x + size * 0.12, y, side * (z + size * 0.3)], 0, [0, 0, 0], flat),
      solid(new THREE.SphereGeometry(size * 0.2, 8, 6), WHITE, [x + size * 0.32, y + size * 0.3, side * (z + size * 0.64)], 0.8, [0, 0, 0], flat)
    );
  }
  const lip = colors[2].clone().lerp(INK, 0.35);
  const mouth = clamp(tall * 0.09, 0.01, 0.04);
  list.push(solid(new THREE.TorusGeometry(mouth, mouth * 0.38, 7, 14), lip, [BODY_FRONT - 0.012, -tall * 0.05, 0], 0, [0, Math.PI / 2, 0], [1.1, 0.7, 1]));
  return list;
}

function starShape(radius) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? radius * 0.46 : radius;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }).translate(0, 0, -0.01);
}

const EXTRAS = {
  lure(look) {
    const top = girth(0.16, look) * look.tall * 0.5;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0.36, top, 0), new THREE.Vector3(0.42, top + 0.2, 0), new THREE.Vector3(0.57, top + 0.1, 0)
    );
    return [
      solid(new THREE.TubeGeometry(curve, 14, 0.007, 6), INK, [0, 0, 0]),
      solid(new THREE.SphereGeometry(0.034, 14, 10), GOLD, [0.57, top + 0.09, 0], 2.2),
    ];
  },
  tophat(look) {
    const y = girth(0.2, look) * look.tall * 0.5 - 0.004;
    const tilt = [0, 0, -0.2];
    const felt = new THREE.Color(0x241b3d);
    const eyeY = girth(0.13, look) * look.tall * 0.18;
    const eyeZ = girth(0.13, look) * look.wide * 0.47;
    return [
      solid(new THREE.CylinderGeometry(0.115, 0.115, 0.014, 28), felt, [0.35, y, 0], 0, tilt),
      solid(new THREE.CylinderGeometry(0.078, 0.07, 0.13, 28), felt, [0.364, y + 0.068, 0], 0, tilt),
      solid(new THREE.CylinderGeometry(0.0735, 0.0725, 0.026, 28), GOLD, [0.354, y + 0.02, 0], 0.25, tilt),
      solid(new THREE.TorusGeometry(0.05, 0.007, 8, 26), GOLD, [0.396, eyeY, eyeZ + 0.012], 0.3),
    ];
  },
  star(look) {
    const y = girth(0.2, look) * look.tall * 0.5;
    return [solid(starShape(0.075), GOLD, [0.36, y + 0.085, 0], 1.6)];
  },
  horn() {
    return [solid(new THREE.ConeGeometry(0.014, 0.34, 10), new THREE.Color(0xe5dbff), [0.63, -0.005, 0], 0.1, [0, 0, -Math.PI / 2])];
  },
  whiskers(look, colors) {
    return [-1, 1].map((side) => {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0.485, -look.tall * 0.08, side * 0.02), new THREE.Vector3(0.56, -look.tall * 0.22, side * 0.07),
        new THREE.Vector3(0.5, -look.tall * 0.42, side * 0.09)
      );
      return solid(new THREE.TubeGeometry(curve, 10, 0.006, 5), colors[2], [0, 0, 0]);
    });
  },
};

/** @type {Map<string, THREE.BufferGeometry>} */
const cache = new Map();

/** @param {import('../shared/fish.js').Fish} fish @returns {THREE.BufferGeometry} shared, never dispose */
export function fishGeometry(fish) {
  let g = cache.get(fish.id);
  if (g) return g;
  const { look } = fish;
  const colors = look.colors.map((c) => new THREE.Color(c));
  const rand = seededRandom(fish.id.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 100003, 7));
  const parts = [body(look, colors, rand), ...fins(look, colors), ...face(look, colors)];
  if (look.extra) parts.push(...EXTRAS[look.extra](look, colors));
  g = /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))));
  g.computeBoundingSphere();
  cache.set(fish.id, g);
  return g;
}

/**
 * Swimming, softly lit, rim-lit fish skin.
 * @param {{ studio?: boolean }} [o] - studio: constant flattering light (card, log) instead of the world's
 */
export function fishMaterial({ studio = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uWiggle: { value: 1 }, uLight: { value: 1 }, uSun: { value: new THREE.Vector3(0.4, 0.8, 0.5).normalize() } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aGlow;
      uniform float uTime, uWiggle;
      varying vec3 vColor, vNormalV, vNormalW, vViewDir;
      varying float vGlow;
      void main() {
        vec3 p = position;
        float back = 0.5 - p.x;
        p.z += sin(p.x * 5.5 + uTime * 6.5) * 0.09 * back * back * uWiggle;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vColor = color;
        vGlow = aGlow;
        vNormalV = normalMatrix * normal;
        vNormalW = mat3(modelMatrix) * normal;
        vViewDir = -mv.xyz;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLight, uTime;
      uniform vec3 uSun;
      varying vec3 vColor, vNormalV, vNormalW, vViewDir;
      varying float vGlow;
      void main() {
        vec3 v = normalize(vViewDir);
        vec3 n = normalize(vNormalV);
        float flip = dot(n, v) < 0.0 ? -1.0 : 1.0;
        n *= flip;
        ${studio
          ? 'vec3 key = normalize(vec3(0.35, 0.75, 0.6)); float up = n.y;'
          : 'vec3 key = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float up = normalize(vNormalW).y * flip;'}
        float diffuse = max(dot(n, key), 0.0);
        float gloss = pow(max(dot(n, normalize(key + v)), 0.0), 42.0);
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 c = vColor * (0.42 + 0.16 * up + 0.76 * diffuse) * uLight;
        c += (vec3(1.0, 0.95, 0.88) * gloss * 0.5 + mix(vec3(0.55, 0.75, 1.0), vColor, 0.4) * rim * 0.4) * uLight;
        c += vColor * vGlow * (0.75 + 0.15 * sin(uTime * 2.3));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
  });
}

// -- Portraits for the fish log --

const PORTRAIT_W = 256;
const PORTRAIT_H = 160;
/** @type {{ scene: THREE.Scene, camera: THREE.OrthographicCamera, mesh: THREE.Mesh, target: THREE.WebGLRenderTarget, pixels: Uint8Array } | null} */
let studio = null;
/** Linear → sRGB: render targets hold linear light. */
const TO_SRGB = Uint8ClampedArray.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
});

function openStudio() {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), fishMaterial({ studio: true }));
  mesh.rotation.set(0.1, -0.42, 0);
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-0.62, 0.62, 0.3875, -0.3875, 0.1, 10);
  camera.position.z = 3;
  const target = new THREE.WebGLRenderTarget(PORTRAIT_W, PORTRAIT_H, { samples: 4 });
  return { scene, camera, mesh, target, pixels: new Uint8Array(PORTRAIT_W * PORTRAIT_H * 4) };
}

/** Draw one fish into a 2D canvas. A few ms each: spread them over frames. */
export function drawPortrait(/** @type {import('../shared/fish.js').Fish} */ fish, /** @type {HTMLCanvasElement} */ canvas) {
  const { renderer } = state;
  const ctx = canvas.getContext('2d');
  if (!renderer || !ctx) return;
  studio ??= openStudio();
  const { scene, camera, mesh, target, pixels } = studio;
  mesh.geometry = fishGeometry(fish);
  const { center, radius } = /** @type {THREE.Sphere} */ (mesh.geometry.boundingSphere);
  mesh.scale.setScalar(0.56 / radius);
  mesh.position.set(-center.x * mesh.scale.x * 0.9, -center.y * mesh.scale.x, 0);

  const before = renderer.getRenderTarget();
  const alpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearAlpha(0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.readRenderTargetPixels(target, 0, 0, PORTRAIT_W, PORTRAIT_H, pixels);
  renderer.setClearAlpha(alpha);
  renderer.setRenderTarget(before);

  canvas.width = PORTRAIT_W;
  canvas.height = PORTRAIT_H;
  const image = ctx.createImageData(PORTRAIT_W, PORTRAIT_H);
  for (let y = 0; y < PORTRAIT_H; y++) {
    const from = (PORTRAIT_H - 1 - y) * PORTRAIT_W * 4; // GL rows run bottom-up
    for (let i = 0; i < PORTRAIT_W * 4; i++) {
      const v = pixels[from + i];
      image.data[y * PORTRAIT_W * 4 + i] = i % 4 === 3 ? v : TO_SRGB[v];
    }
  }
  ctx.putImageData(image, 0, 0);
}
