// @ts-check
/** The things people give you, drawn with the same pen as the rest of the house (build-geometry.js). Key: shared/pieces.js. */
import * as THREE from 'three';

/** @typedef {import('./build-geometry.js').Pen} Pen */

const HINGE = /** @type {import('./build-geometry.js').Mover} */ ({ kind: 'turn', pivot: [0, 0, 0], axis: [0, 1, 0] });
/** Draw `fn` flat against a wall, so what was "up" points out of it. @param {Pen} g @param {number} x @param {number} y @param {number} z @param {() => void} fn */
const facing = (g, x, y, z, fn) => g.at(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z), fn);
/** @param {Pen} g @param {number} x @param {number} y @param {number} z @param {number} rx @param {number} rz @param {() => void} fn */
const leaning = (g, x, y, z, rx, rz, fn) => g.at(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z), fn);

/** Speaker holes, as one dark round of cloth. @param {Pen} g @param {number} x @param {number} y @param {number} z @param {number} r */
function speaker(g, x, y, z, r) {
  g.use('rubber', 2.4);
  facing(g, x, y, z, () => g.drum(0, 0, 0, r, 0.05, 16, 0.02));
  g.use('brass');
  facing(g, x, y, z + 0.03, () => g.drum(0, 0, 0, r * 0.18, 0.05, 8, 0.01));
}

/** @type {Record<string, (g: Pen) => void>} */
export const KEEPSAKES = {
  mug: (g) => {
    g.turned(0, 0, [[0, 0], [0.38, 0], [0.42, 0.06], [0.44, 0.9], [0.4, 0.95], [0.37, 0.9], [0.36, 0.72], [0, 0.72]], 18);
    g.tube([[0.4, 0.74, 0], [0.66, 0.72, 0], [0.72, 0.48, 0], [0.62, 0.26, 0], [0.4, 0.24, 0]], 0.06, 6);
    g.use('rust');
    g.turned(0, 0, [[0.437, 0.5], [0.447, 0.64]], 18);
    g.use('woodDark', 0.5);
    g.drum(0, 0.66, 0, 0.35, 0.74, 14, 0.01);
  },
  'small-radio': (g) => {
    g.box(-1.3, 0.12, -0.5, 1.3, 1.65, 0.5, 0.14);
    for (const x of [-0.95, 0.95]) g.box(x - 0.14, 0, -0.35, x + 0.14, 0.14, 0.35, 0.03);
    speaker(g, -0.52, 0.9, 0.5, 0.5);
    g.use('warm', 0.55);
    g.box(0.22, 1.02, 0.49, 1.06, 1.3, 0.55, 0.02);
    g.use('enamel');
    for (const x of [0.42, 0.88]) facing(g, x, 0.55, 0.5, () => g.drum(0, 0, 0, 0.17, 0.16, 10, 0.03));
    g.use('steel');
    g.tube([[1, 1.6, -0.3], [1.55, 3.9, -0.5]], 0.035, 5);
  },
  'photo-street': (g) => {
    g.box(-1.5, 6.4, 0, 1.5, 8.6, 0.2, 0.05);
    g.use('linen');
    g.box(-1.34, 6.56, 0.17, 1.34, 8.44, 0.23, 0);
    // A street, eleven roofs, one gap.
    g.use('wool', 0.9);
    g.box(-1.14, 6.8, 0.2, 1.14, 7.0, 0.25, 0);
    for (let i = 0; i < 6; i++) {
      if (i === 3) continue;
      const x = -1.02 + i * 0.36;
      g.use(i % 2 ? 'wool' : 'woodDark', 0.8);
      g.box(x - 0.14, 7, 0.2, x + 0.14, 7.42 + ((i * 7) % 3) * 0.12, 0.25, 0);
    }
  },
  curtain: (g) => {
    g.tube([[-5.6, 15.2, 1.05], [5.6, 15.2, 1.05]], 0.14, 8);
    for (const x of [-5.6, 5.6]) g.ball(x, 15.2, 1.05, 0.28);
    for (const x of [-4.6, 4.6]) g.tube([[x, 15.2, 1.05], [x, 15.2, 0.3]], 0.1, 5);
    // Drawn back to either side: other people's winters, squared off and sewn together.
    const patches = ['rust', 'mustard', 'linen', 'denim', 'wool', 'moss'];
    for (const s of [-1, 1]) {
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 7; r++) {
          const y = 1.2 + r * 1.98;
          const x = s * (5.2 - c * 0.68);
          g.use(patches[(c * 2 + r * 5 + (s > 0 ? 3 : 0) + ((c * r) % 3)) % 6], 0.8 + ((c * 3 + r * 7) % 5) * 0.09);
          g.box(x - 0.36, y, 0.86 + (c % 2) * 0.16, x + 0.36, y + 2, 1.08 + (c % 2) * 0.16, 0.05);
        }
      }
    }
  },
  /** Four different trees. */
  'odd-door': (g) => g.move(HINGE, () => {
    const planks = /** @type {Array<[string, number, number, number]>} */ ([['woodDark', 0.15, 2, 13.75], ['moss', 2.05, 3.85, 13.2], ['wood', 3.9, 6.1, 13.8], ['denim', 6.15, 7.85, 13.45]]);
    for (const [look, x0, x1, top] of planks) {
      g.use(look, look === 'wood' ? 0.9 : 1);
      g.box(x0, 0.1 + ((x0 * 7) % 3) * 0.08, -0.2, x1, top, 0.2, 0.05);
    }
    g.use('main', 0.75);
    for (const s of [-1, 1]) {
      g.box(0.3, 2, s * 0.2, 7.7, 3, s * 0.36, 0.04);
      g.box(0.3, 10.6, s * 0.2, 7.7, 11.6, s * 0.36, 0.04);
      leaning(g, 4, 6.8, s * 0.28, 0, 0.9, () => g.box(-4.7, -0.45, -0.08, 4.7, 0.45, 0.08, 0.03));
    }
    g.use('brass');
    for (const s of [-1, 1]) g.tube([[7.2, 5.6, s * 0.25], [7.2, 5.7, s * 0.75], [7.2, 7.2, s * 0.75], [7.2, 7.3, s * 0.25]], 0.13, 6);
  }),
  bell: (g) => {
    g.use('iron');
    g.box(-0.34, 9.9, 0, 0.34, 11.9, 0.16, 0.05);
    g.tube([[0, 11.5, 0.12], [0, 11.8, 0.7], [0, 11.5, 1.1]], 0.09, 6);
    g.use('main');
    g.turned(0, 1.1, [[0.62, 10], [0.58, 10.12], [0.38, 10.6], [0.33, 11.1], [0.2, 11.34], [0, 11.38]], 18);
    g.ball(0, 10, 1.1, 0.17);
    g.use('linen');
    g.tube([[0, 9.95, 1.1], [0.03, 9.4, 1.12]], 0.05, 5);
  },
  /** No hinges, no handle, no marks. */
  'free-door': (g) => g.move(HINGE, () => {
    g.use('cream');
    g.box(0.12, 0.1, -0.3, 7.88, 13.85, 0.3, 0.28);
    for (const s of [-1, 1]) {
      g.use('coral');
      g.tube(Array.from({ length: 25 }, (_, i) => [4 + Math.cos((i / 24) * Math.PI * 2) * 1.15, 9.6 + Math.sin((i / 24) * Math.PI * 2) * 1.15, s * 0.32]), 0.13, 7);
      g.ball(7.1, 6.3, s * 0.46, 0.27);
    }
  }),
  'goodnight-radio': (g) => {
    g.box(-1.9, 0.18, -0.75, 1.9, 2.6, 0.75, 0.32);
    g.box(-1.5, 0, -0.6, 1.5, 0.22, 0.6, 0.05, 0.7);
    speaker(g, -0.85, 1.42, 0.75, 0.82);
    g.use('amber', 0.9);
    g.box(0.3, 1.6, 0.74, 1.56, 2.02, 0.8, 0.03);
    g.use('enamel');
    for (const x of [0.52, 0.94, 1.36]) facing(g, x, 0.95, 0.75, () => g.drum(0, 0, 0, 0.2, 0.2, 12, 0.04));
    // The mast. That was you.
    g.use('steel');
    g.tube([[0, 2.55, -0.3], [0, 5.6, -0.3]], 0.06, 6);
    g.tube([[-1, 4.8, -0.3], [1, 4.8, -0.3]], 0.05, 6);
    g.ball(0, 5.65, -0.3, 0.13);
  },
  'tape-deck': (g) => {
    g.box(-1.7, 0, -1.1, 1.7, 0.7, 1.1, 0.1);
    for (const x of [-0.78, 0.78]) {
      g.use('steel', 0.9);
      g.drum(x, 0.68, -0.25, 0.68, 0.82, 20, 0.03);
      g.use('woodDark', 0.35);
      g.drum(x, 0.8, -0.25, x < 0 ? 0.52 : 0.36, 0.9, 20, 0.02);
      g.use('enamel');
      g.drum(x, 0.88, -0.25, 0.16, 0.95, 10, 0.02);
    }
    for (let i = 0; i < 4; i++) {
      g.use(i === 3 ? 'coral' : 'enamel');
      g.box(-1.2 + i * 0.44, 0.68, 0.62, -0.86 + i * 0.44, 0.82, 0.92, 0.03);
    }
    g.use('rose', 0.8);
    g.ball(1.2, 0.72, 0.76, 0.09);
  },
  bakery: (g) => {
    g.use('iron');
    g.drum(0, 0, 0, 1.1, 0.35, 16);
    g.drum(0, 0.3, 0, 0.24, 14.6, 10);
    g.tube([[0, 13.9, 0], [4.8, 13.9, 0]], 0.13, 6);
    g.tube([[0, 12.2, 0], [1.4, 13.8, 0]], 0.1, 6);
    for (const x of [1.4, 4.4]) g.tube([[x, 13.9, 0], [x, 12.9, 0]], 0.06, 5);
    g.use('main', 0.9);
    g.box(0.7, 9.2, -0.2, 5.1, 12.9, 0.2, 0.1);
    // A loaf, scored three times. Nobody could agree on the name.
    for (const s of [-1, 1]) {
      g.use('mustard', 1.15);
      g.ball(2.9, 10.9, s * 0.2, 1.6, 0.86, 0.2, 18);
      g.use('linen');
      for (const x of [2, 2.9, 3.8]) leaning(g, x, 11.05, s * 0.4, 0, -0.5, () => g.box(-0.07, -0.5, -0.03, 0.07, 0.5, 0.03, 0.02));
    }
  },
  elm: (g) => {
    g.turned(0, 0, [[0, 0], [1.2, 0], [1.6, 2.2], [1.75, 2.25], [1.75, 2.7], [1.5, 2.7], [1.45, 2.4], [0, 2.4]], 18);
    g.use('soil');
    g.drum(0, 2.2, 0, 1.45, 2.5, 12, 0.02);
    g.use('woodDark');
    // It leans, a bit. There was another one.
    g.tube([[0, 2.3, 0], [0.25, 5, 0.05], [0.9, 8.2, 0.1], [1.2, 11.4, 0]], 0.26, 7);
    const limbs = [[0.3, 5.6, 0, -2.2, 8.8, 0.6], [0.6, 6.8, 0, 3.2, 9.8, -0.8], [0.9, 8.4, 0, -0.6, 12, -1.5], [1, 9.2, 0, 2.4, 12.8, 1.2]];
    for (const [a, b, c, x, y, z] of limbs) g.tube([[a, b, c], [(a + x) / 2 + 0.1, (b + y) / 2 - 0.3, (c + z) / 2], [x, y, z]], 0.12, 5);
    for (const [x, y, z] of [...limbs.map((l) => l.slice(3)), [1.2, 11.6, 0], [0.4, 13.4, 0.2], [-1.4, 11, 0.8], [2.6, 11.2, -0.4]]) {
      g.use(y > 11 ? 'leaf' : 'leafDark', 1.15);
      g.leaves(x, y, z, 13, 2.7, 1.2, 0.6);
      g.leaves(x, y + 0.2, z, 7, 1.9, 1, 1.5);
    }
  },
  corner: (g) => {
    // Two kerbs meeting, a slab, a street sign with nowhere on it yet.
    g.box(-3.2, 0, -3.2, 3.2, 0.42, 3.2, 0.06);
    g.use('concrete', 1.25);
    g.box(-3.2, 0, 2.6, 3.2, 0.7, 3.2, 0.1);
    g.box(2.6, 0, -3.2, 3.2, 0.7, 2.62, 0.1);
    g.use('concrete', 0.8);
    for (const x of [-1.05, 0.95]) g.box(x - 0.03, 0.4, -3.1, x + 0.03, 0.44, 2.55, 0);
    g.box(-3.1, 0.4, -0.35, 2.55, 0.44, -0.29, 0);
    g.use('iron');
    g.drum(1.6, 0.4, 1.6, 0.2, 13.4, 10);
    g.ball(1.6, 13.5, 1.6, 0.32);
    g.use('moss', 0.7);
    g.box(-2.2, 12, 1.5, 1.7, 13, 1.7, 0.05);
    g.box(1.5, 10.8, -2.2, 1.7, 11.8, 1.7, 0.05);
    g.use('linen');
    g.box(-1.9, 12.42, 1.69, 1.1, 12.58, 1.73, 0);
    g.box(1.69, 11.22, -1.9, 1.73, 11.38, 1.1, 0);
  },
  'photo-elbow': (g) => {
    g.box(-1.1, 6.2, 0, 1.1, 8.8, 0.2, 0.05);
    g.use('linen');
    g.box(-0.94, 6.36, 0.17, 0.94, 8.64, 0.23, 0);
    // Torn down the middle. Sky, a sleeve, the crook of an arm.
    g.use('cool', 0.28);
    g.box(-0.86, 6.5, 0.2, 0.3, 8.5, 0.24, 0);
    g.use('denim', 0.8);
    leaning(g, -0.42, 7.85, 0.25, 0, 0.5, () => g.box(-0.2, -0.8, -0.01, 0.2, 0.6, 0.02, 0.01));
    leaning(g, -0.32, 7.0, 0.25, 0, -1.1, () => g.box(-0.18, -0.55, -0.01, 0.18, 0.62, 0.02, 0.01));
  },
  'folding-chair': (g) => {
    for (const x of [-1.35, 1.35]) {
      leaning(g, x, 1.72, 0, 0.62, 0, () => g.box(-0.1, -2.15, -0.13, 0.1, 2.2, 0.13, 0.03));
      leaning(g, x * 0.86, 3.5, -0.5, -0.42, 0, () => g.box(-0.1, -3.85, -0.13, 0.1, 4.1, 0.13, 0.03));
    }
    g.box(-1.4, 6.4, -2.15, 1.4, 7.2, -1.85, 0.05);
    g.box(-1.4, 5, -1.6, 1.4, 5.7, -1.3, 0.05);
    g.use('rust', 1.1);
    g.box(-1.5, 2.75, -1.2, 1.5, 3, 1.5, 0.08);
  },
  'free-chair': (g) => {
    g.use('cream');
    g.box(-1.5, 2.6, -1.4, 1.5, 3, 1.6, 0.18);
    leaning(g, 0, 5.1, -1.5, -0.16, 0, () => g.box(-1.45, -1.4, -0.18, 1.45, 1.4, 0.18, 0.17));
    g.use('coral');
    for (const x of [-1.1, 1.1]) for (const z of [-1, 1.2]) g.drum(x, 0, z, 0.15, 2.7, 10);
    g.box(-0.25, 2.8, -1.5, 0.25, 4.2, -1.3, 0.04);
    g.tube(Array.from({ length: 19 }, (_, i) => [Math.cos((i / 18) * Math.PI * 2) * 0.42, 5.25 + Math.sin((i / 18) * Math.PI * 2) * 0.42, -1.29]), 0.06, 5);
  },
  rocker: (g) => {
    for (const x of [-1.3, 1.3]) {
      g.tube(Array.from({ length: 11 }, (_, i) => { const a = -0.62 + (i / 10) * 1.24; return [x, 5.4 - Math.cos(a) * 5.25, Math.sin(a) * 4.1]; }), 0.15, 6);
      g.box(x - 0.13, 0.4, 0.9, x + 0.13, 4.5, 1.2, 0.04);
      leaning(g, x, 3.9, -1.5, -0.2, 0, () => g.box(-0.13, -3.5, -0.14, 0.13, 4, 0.14, 0.04));
      g.box(x - 0.2, 4.35, -1.7, x + 0.2, 4.6, 1.5, 0.06);
    }
    for (let i = 0; i < 5; i++) g.box(-1.35, 2.5, -1.3 + i * 0.58, 1.35, 2.72, -0.8 + i * 0.58, 0.04, 0.85 + (i % 3) * 0.12);
    for (let i = 0; i < 4; i++) leaning(g, -0.9 + i * 0.6, 5.3, -1.75, -0.2, 0, () => g.box(-0.2, -2.3, -0.08, 0.2, 2.3 - (i % 3) * 0.12, 0.08, 0.03, 0.85 + (i % 2) * 0.2));
  },
  'lake-jar': (g) => {
    g.turned(0, 0, [[0.56, 1.92], [0.6, 1.95], [0.6, 2.25], [0.5, 2.3], [0, 2.3]], 18);
    g.use('water');
    g.turned(0, 0, [[0, 0.02], [0.6, 0.02], [0.72, 0.16], [0.72, 1.6], [0.55, 1.92]], 18);
    g.use('cool', 0.85);
    for (const [x, y, z, r] of [[0.1, 0.62, 0.08, 0.24], [-0.24, 1.1, -0.12, 0.14], [0.26, 1.3, 0.1, 0.1], [-0.12, 0.4, 0.26, 0.09]]) g.ball(x, y, z, r, r, r, 8);
  },
  'paper-boat': (g) => {
    const [bow, stern] = [[1.35, 0.92, 0], [-1.35, 0.92, 0]];
    /** @param {number[]} a @param {number[]} b @param {number[]} c @param {number} shade */
    const fold = (a, b, c, shade) => {
      const n = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a))).normalize();
      for (const s of [1, -1]) g.tri(...(/** @type {[number, number, number]} */ ([a, b, c].map((p) => g.vertex(p[0] + n.x * s * 0.015, p[1] + n.y * s * 0.015, p[2] + n.z * s * 0.015, n.x * s, n.y * s, n.z * s, shade)))));
    };
    g.use('linen');
    for (const s of [1, -1]) {
      const [k0, k1] = [[-0.55, 0, 0], [0.55, 0, 0]];
      const [t0, t1] = [[-0.62, 0.72, s * 0.5], [0.62, 0.72, s * 0.5]];
      fold(k0, k1, t1, s > 0 ? 1 : 0.8);
      fold(k0, t1, t0, s > 0 ? 1.04 : 0.84);
      fold(k1, bow, t1, 0.9);
      fold(k0, t0, stern, 0.9);
      fold([-0.6, 0.55, s * 0.08], [0.6, 0.55, s * 0.08], [0, 1.5, 0], s > 0 ? 1.1 : 0.86);
    }
    // One line of the handwriting still shows.
    g.use('denim', 0.6);
    for (let i = 0; i < 4; i++) g.box(-0.4 + i * 0.2, 0.3, 0.28 + 0.02, -0.26 + i * 0.2, 0.33, 0.34, 0);
  },
  letterbox: (g) => {
    g.use('woodDark');
    g.box(-0.3, 0, -0.3, 0.3, 4.6, 0.3, 0.05);
    g.use('main');
    g.box(-1, 4.5, -0.8, 1, 6.7, 1.1, 0.1);
    leaning(g, 0, 7, 0.1, 0.12, 0, () => g.box(-1.12, -0.14, -1.05, 1.12, 0.14, 1.15, 0.06));
    g.use('rubber');
    g.box(-0.72, 6.1, 1.08, 0.72, 6.26, 1.13, 0);
    g.use('coral');
    g.box(1.0, 5.6, -0.3, 1.1, 6.9, -0.1, 0.02);
    g.box(1.0, 6.5, -0.3, 1.1, 6.95, 0.4, 0.02);
    g.use('linen');
    g.box(-0.5, 6.12, 0.95, 0.4, 6.22, 1.35, 0.01);
  },
};
