// @ts-check
/**
 * The machines, drawn. Parts named warm / cool / amber / green / rose / violet light up with the power the machine gets.
 * One part per machine may move: wrap it in `g.move`.
 */
import * as THREE from 'three';
import { MAT } from '../shared/pieces.js';

/** @typedef {import('./build-geometry.js').Pen} Pen */

const turn = (/** @type {'x' | 'y' | 'z'} */ axis, /** @type {number} */ a, x = 0, y = 0, z = 0) => {
  const m = new THREE.Matrix4();
  if (axis === 'x') m.makeRotationX(a);
  else if (axis === 'y') m.makeRotationY(a);
  else m.makeRotationZ(a);
  return m.setPosition(x, y, z);
};
const QUARTER = Math.PI / 2;

/** Where a cable plugs in, local. */
export const PLUGS = /** @type {Record<string, [number, number, number]>} */ ({
  generator: [2.65, 1.5, 0.6], battery: [0, 5.3, -0.9], solar: [0, 0.4, 2.2], screen: [0, 4.8, 0.1], server: [0, 0.8, -2.25], fan: [0, 0.4, -1],
  antenna: [0, 0.8, 1], tank: [2.2, 0.8, 0], lamp: [0.6, 0.25, 0], speaker: [0, 0.8, -1.3], pendant: [0, -0.15, 0], sconce: [0, 9.2, 0.1], neon: [3.9, 0, 0],
  'panel-light': [3.9, -0.2, 0], 'heat-engine': [1.9, 0.7, 0], radiator: [2.8, 0.6, 0], 'garden-bed': [3.9, 1, 0], synth: [0, 3.4, -1.2], arcade: [0, 0.6, -1.9],
  workbench: [4.2, 3.9, -1.6], kettle: [0, 0.4, -0.9], socket: [0, 2.4, 0.4], bollard: [0, 0.2, 0.4], turbine: [0, 0.8, 0.7], core: [0, 0.6, 1.8],
  fridge: [0, 0.8, -1.8], duct: [7.8, -1.4, 0], telescope: [0, 0.4, 1.2], aquarium: [3.4, 1.8, -1.2],
});

/** A thin line of light and a couple of pilot lamps. @param {Pen} g */
function pilots(g, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, looks = ['green', 'amber'], gap = 0.32) {
  looks.forEach((look, i) => {
    g.use(look);
    g.box(x + i * gap - 0.07, y - 0.07, z, x + i * gap + 0.07, y + 0.07, z + 0.06, 0.02);
  });
}

/** Little rods for hanging a picture of data: abstract on purpose. @param {Pen} g */
function readout(g, /** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ z, look = 'cool') {
  const r = g.random;
  const rows = Math.max(3, Math.round((y1 - y0) / 0.42));
  for (let i = 0; i < rows; i++) {
    const y = y1 - ((i + 0.5) * (y1 - y0)) / rows;
    if (r() < 0.14) continue;
    let x = x0 + (r() < 0.4 ? 0.35 : 0);
    while (x < x1 - 0.3) {
      const w = Math.min(x1 - x, 0.3 + r() * (x1 - x0) * 0.32);
      g.use(r() < 0.12 ? 'warm' : look, 0.35 + r() * 0.65);
      g.face([x, y - 0.09, z], [x + w, y - 0.09, z], [x + w, y + 0.09, z], [x, y + 0.09, z], [0, 0, 1]);
      x += w + 0.14;
      if (r() < 0.4) break;
    }
  }
}

/** @type {Record<string, (g: Pen) => void>} */
const SHAPES = {
  generator: (g) => {
    // A block on skids: tank on top, fins in the middle, one warm window where the work happens.
    g.use('iron');
    for (const z of [-1.35, 1.35]) {
      g.tube([[-2.6, 0.75, z], [-2.45, 0.2, z], [2.45, 0.2, z], [2.6, 0.75, z], [2.6, 3.8, z], [2.4, 4.25, z], [-2.4, 4.25, z], [-2.6, 3.8, z], [-2.6, 0.75, z]], 0.15, 6);
    }
    for (const x of [-2.4, 2.4]) g.tube([[x, 4.25, -1.35], [x, 4.25, 1.35]], 0.13, 6);
    g.use('main');
    g.box(-2.1, 2.55, -1.15, 1.6, 4.05, 1.15, 0.28);
    g.use('steel');
    g.box(-2.1, 0.4, -1.05, 0.3, 2.5, 1.05, 0.12);
    for (let i = 0; i < 7; i++) g.box(-1.95 + i * 0.32, 0.55, -1.22, -1.8 + i * 0.32, 2.35, 1.22, 0.02);
    g.use('iron');
    g.at(turn('z', QUARTER, 2.2, 1.45, 0), () => g.drum(0, 0, 0, 1, 1.9, 18));
    g.use('rubber');
    g.box(0.7, 2.5, 1.1, 1.9, 3.9, 1.22, 0.05);
    pilots(g, 0.95, 3.6, 1.22, ['green', 'amber']);
    g.use('amber');
    g.box(0.9, 2.75, 1.2, 1.7, 3.25, 1.26, 0.02);
    g.use('steel');
    g.tube([[-1.6, 2.2, -1.1], [-1.6, 2.2, -1.55], [-1.6, 4.9, -1.55]], 0.2, 8);
    g.move({ kind: 'turn', pivot: [2.28, 1.45, 0], axis: [1, 0, 0] }, () => {
      g.use('grey');
      for (let i = 0; i < 3; i++) g.at(turn('x', (i * Math.PI) / 3, 0, 1.45, 0), () => g.box(2.22, -0.8, -0.09, 2.32, 0.8, 0.09, 0.02));
      g.use('brass');
      g.at(turn('z', QUARTER, 2.4, 1.45, 0), () => g.drum(0, 0, 0, 0.22, 0.2, 10));
    });
  },
  battery: (g) => {
    g.box(-1.7, 0.2, -1, 1.7, 5.6, 0.85, 0.16);
    g.use('iron');
    g.box(-1.5, 0, -0.8, 1.5, 0.25, 0.7, 0.03);
    g.use('rubber');
    g.box(-1.2, 0.8, 0.82, 1.2, 4.9, 0.9, 0.03);
    for (let i = 0; i < 6; i++) {
      g.use(i < 1 ? 'amber' : 'green', 0.45 + i * 0.09);
      g.box(-0.95, 1.05 + i * 0.63, 0.88, 0.95, 1.5 + i * 0.63, 0.95, 0.03);
    }
  },
  solar: (g) => {
    g.use('iron');
    for (const x of [-2.6, 2.6]) {
      g.box(x - 0.14, 0, -2, x + 0.14, 0.25, 2.2, 0.03);
      g.box(x - 0.12, 0.1, -2, x + 0.12, 2.1, -1.75, 0.03);
    }
    g.at(turn('x', 0.45, 0, 1.4, 0), () => {
      g.use('main');
      g.box(-4, -0.12, -2.6, 4, 0.1, 2.6, 0.05);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        g.use('glass');
        g.box(-3.85 + i * 1.94, 0.1, -2.45 + j * 1.64, -2.0 + i * 1.94, 0.15, -0.9 + j * 1.64, 0.02, 0.6);
        g.use('rubber');
        g.box(-3.85 + i * 1.94, 0.08, -2.45 + j * 1.64, -2.0 + i * 1.94, 0.12, -0.9 + j * 1.64, 0);
      }
    });
    pilots(g, -0.1, 0.45, 2.15, ['green']);
  },
  screen: (g) => {
    g.box(-4.4, 4.6, 0.05, 4.4, 9.8, 0.42, 0.08);
    g.use('rubber');
    g.box(-4.2, 4.8, 0.4, 4.2, 9.6, 0.46, 0);
    readout(g, -3.8, 5.2, 0.6, 9.2, 0.48);
    g.use('cool', 0.5);
    // One quiet picture: a hill, a sun.
    const pts = Array.from({ length: 9 }, (_, i) => [1.1 + i * 0.35, 5.4 + Math.sin(i * 0.62) * 0.7 + 0.8]);
    for (let i = 0; i < 8; i++) g.face([pts[i][0], 5.3, 0.48], [pts[i + 1][0], 5.3, 0.48], [pts[i + 1][0], pts[i + 1][1], 0.48], [pts[i][0], pts[i][1], 0.48], [0, 0, 1]);
    g.use('warm', 0.8);
    g.at(turn('x', QUARTER, 3, 8.2, 0.48), () => g.drum(0, -0.005, 0, 0.5, 0.005, 18, 0.001));
  },
  server: (g) => {
    g.box(-1.9, 0.15, -2.2, 1.9, 11, 1.95, 0.1);
    g.use('rubber');
    g.box(-1.65, 0.5, 1.9, 1.65, 10.7, 1.98, 0);
    for (let i = 0; i < 10; i++) {
      const y = 0.65 + i * 1;
      g.use('grey', 0.7 + (i % 3) * 0.2);
      g.box(-1.6, y, 1.9, 1.6, y + 0.88, 2.12, 0.04);
      const lit = 3 + Math.floor(g.random() * 5);
      for (let k = 0; k < lit; k++) {
        g.use(g.random() < 0.16 ? 'amber' : 'cool', 0.5 + g.random() * 0.6);
        g.box(-1.35 + k * 0.24, y + 0.55, 2.1, -1.22 + k * 0.24, y + 0.66, 2.15, 0);
      }
      g.use('rubber');
      for (let k = 0; k < 4; k++) g.box(0.75 + k * 0.19, y + 0.18, 2.1, 0.85 + k * 0.19, y + 0.7, 2.14, 0);
    }
  },
  fan: (g) => {
    const y = 3;
    g.use('iron');
    g.box(-1.5, 0, -0.8, 1.5, 0.3, 0.8, 0.08);
    g.box(-0.2, 0.2, -0.35, 0.2, 1, 0.1, 0.05);
    g.use('main');
    g.at(turn('x', QUARTER, 0, y, 0), () => {
      g.turned(0, 0, [[2.05, -0.75], [2.4, -0.75], [2.4, 0.75], [2.05, 0.75], [2.05, -0.75]], 28);
      for (const z of [-0.72, 0.72]) for (const r of [0.75, 1.4]) g.turned(0, 0, [[r - 0.05, z - 0.04], [r + 0.05, z - 0.04], [r + 0.05, z + 0.04], [r - 0.05, z + 0.04], [r - 0.05, z - 0.04]], 24);
    });
    for (let i = 0; i < 4; i++) for (const z of [-0.75, 0.75]) g.at(turn('z', (i * Math.PI) / 4, 0, y, z), () => g.box(-2.1, -0.04, -0.04, 2.1, 0.04, 0.04, 0));
    g.move({ kind: 'turn', pivot: [0, y, 0], axis: [0, 0, 1] }, () => {
      g.use('grey');
      for (let i = 0; i < 5; i++) {
        g.at(turn('z', (i / 5) * Math.PI * 2, 0, y, 0), () => {
          for (const s of [1, -1]) g.face([-0.32, 0.3, -0.2], [0.32, 0.3, 0.2], [0.62, 1.85, 0.28], [-0.62, 1.7, -0.28], [-0.45 * s, 0, 0.9 * s]);
        });
      }
      g.use('brass');
      g.at(turn('x', QUARTER, 0, y, 0), () => g.drum(0, -0.35, 0, 0.42, 0.35, 14));
    });
  },
  antenna: (g) => {
    g.use('iron');
    g.box(-1.2, 0, -1.2, 1.2, 0.35, 1.2, 0.08);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const at = (/** @type {number} */ y, /** @type {number} */ r) => [Math.cos(a) * r, y, Math.sin(a) * r];
      g.tube([at(0.3, 0.95), at(11, 0.3)], 0.1, 5);
      for (let y = 0; y < 5; y++) {
        const b = ((i + 1) / 3) * Math.PI * 2;
        const r0 = 0.95 - (y / 5) * 0.62;
        const r1 = 0.95 - ((y + 1) / 5) * 0.62;
        g.tube([[Math.cos(a) * r0, 0.4 + y * 2.1, Math.sin(a) * r0], [Math.cos(b) * r1, 0.4 + (y + 1) * 2.1, Math.sin(b) * r1]], 0.055, 4);
      }
    }
    g.use('main');
    g.tube([[0, 10.6, 0], [0, 15.6, 0]], 0.12, 6);
    for (const [y, l] of [[12, 1.9], [13, 1.55], [14, 1.2]]) g.box(-l, y - 0.06, -0.06, l, y + 0.06, 0.06, 0.02);
    g.use('rose');
    g.ball(0, 15.8, 0, 0.24, 0.24, 0.24, 8);
    g.move({ kind: 'turn', pivot: [0, 8.4, 0], axis: [0, 1, 0] }, () => {
      g.use('enamel', 0.8);
      g.at(turn('x', QUARTER - 0.25, 0, 8.6, 0.6), () => {
        g.turned(0, 0, [[0.05, 0], [0.7, 0.1], [1.2, 0.35], [1.55, 0.75]], 18);
        g.turned(0, 0, [[1.57, 0.75], [1.22, 0.3], [0.7, 0.05], [0.05, -0.06]], 18);
      });
      g.use('brass');
      g.tube([[0, 8.5, 0.6], [0, 8.9, 2]], 0.06, 5);
      g.ball(0, 8.9, 2, 0.16, 0.16, 0.16, 6);
    });
  },
  tank: (g) => {
    g.use('iron');
    for (const x of [-1.7, 1.7]) for (const z of [-1.7, 1.7]) g.box(x - 0.18, 0, z - 0.18, x + 0.18, 1.6, z + 0.18, 0.04);
    g.use('main');
    g.turned(0, 0, [[0, 1.4], [2.4, 1.4], [2.55, 1.6], [2.55, 6.6], [2.2, 7.3], [0.5, 7.8], [0, 7.8]], 22);
    g.use(g.mat === MAT.TIMBER ? 'iron' : 'main', 0.7);
    for (const y of [2.2, 4.1, 6]) g.turned(0, 0, [[2.55, y - 0.12], [2.64, y - 0.12], [2.64, y + 0.12], [2.55, y + 0.12]], 22);
    g.use('brass');
    g.tube([[2.5, 2, 0], [2.95, 2, 0], [2.95, 0.7, 0]], 0.15, 7);
    g.use('water');
    g.box(-0.16, 2.1, 2.5, 0.16, 6.2, 2.72, 0.04);
    g.use('cool', 0.5);
    g.box(-0.08, 2.2, 2.6, 0.08, 5, 2.64, 0);
  },
  lamp: (g) => {
    g.use('main');
    g.drum(0, 0, 0, 0.9, 0.22, 18);
    g.tube([[0, 0.2, 0], [0, 7.2, 0]], 0.1, 7);
    g.use('warm', 0.75);
    g.turned(0, 0, [[1.18, 6.35], [0.72, 8.75]], 18);
    g.turned(0, 0, [[0.7, 8.74], [1.15, 6.36]], 18);
    g.use('warm');
    g.ball(0, 7.4, 0, 0.36, 0.42, 0.36, 8);
  },
  speaker: (g) => {
    g.box(-1.5, 0.3, -1.3, 1.5, 6.4, 1.15, 0.12);
    g.use('iron');
    g.box(-1.3, 0, -1.1, 1.3, 0.35, 0.95, 0.03);
    g.use('rubber');
    g.box(-1.3, 0.55, 1.12, 1.3, 6.15, 1.2, 0.03);
    for (const [y, r] of [[2.1, 1.12], [4.9, 0.72]]) {
      g.at(turn('x', QUARTER, 0, y, 1.2), () => {
        g.use('grey');
        g.turned(0, 0, [[r, 0], [r, 0.1], [r * 0.86, 0.12], [r * 0.4, -0.12], [r * 0.38, 0.02], [0, 0.08]], 20);
      });
    }
    pilots(g, 1.05, 0.75, 1.18, ['warm']);
  },
  pendant: (g) => {
    g.use('iron');
    g.drum(0, -0.18, 0, 0.45, 0, 12, 0.03);
    g.tube([[0, -0.1, 0], [0, -4.7, 0]], 0.05, 5);
    g.use('main');
    g.turned(0, 0, [[1.2, -6.1], [1.12, -5.7], [0.5, -4.85], [0.18, -4.6], [0, -4.6]], 20);
    g.use('warm', 0.55);
    g.turned(0, 0, [[0.2, -4.75], [0.5, -4.95], [1.08, -5.74], [1.16, -6.1]], 20);
    g.use('warm');
    g.ball(0, -5.75, 0, 0.42, 0.42, 0.42, 10);
  },
  sconce: (g) => {
    g.use('main');
    g.box(-0.4, 9.1, 0, 0.4, 11.1, 0.16, 0.06);
    g.tube([[0, 9.7, 0.1], [0, 9.6, 0.8], [0, 10, 0.85]], 0.1, 6);
    g.turned(0, 0.85, [[0, 9.9], [0.35, 9.95], [0.42, 10.2]], 14);
    g.use('warm');
    g.at(new THREE.Matrix4().makeTranslation(0, 0, 0.85), () => g.turned(0, 0, [[0.36, 10.15], [0.55, 10.7], [0.42, 11.4], [0, 11.55]], 14));
  },
  neon: (g) => {
    g.use('main');
    for (const x of [-3.8, 0, 3.8]) g.box(x - 0.14, -0.2, -0.2, x + 0.14, 0.1, 0.1, 0.03);
    // Its colour is the paint you chose; bare, it's a cool white.
    g.use('cool', 0.9);
    g.flag |= 4;
    g.tube([[-4, 0, 0.12], [4, 0, 0.12]], 0.15, 7);
    g.ball(-4, 0, 0.12, 0.15, 0.15, 0.15, 6);
    g.ball(4, 0, 0.12, 0.15, 0.15, 0.15, 6);
  },
  'panel-light': (g) => {
    g.box(-4, -0.3, -1, 4, 0, 1, 0.05);
    g.use('warm', 0.8);
    g.box(-3.8, -0.46, -0.8, 3.8, -0.28, 0.8, 0.06);
  },
  'heat-engine': (g) => {
    // Glass-necked cylinder over a hot plate, turning a flywheel for as long as one side is warmer than the other.
    g.use('iron');
    g.box(-2, 0, -1.6, 2, 0.4, 1.4, 0.08);
    g.use('amber');
    g.at(new THREE.Matrix4().makeTranslation(-0.9, 0, 0), () => g.turned(0, 0, [[1, 0.42], [1.02, 0.5], [1.02, 0.72], [1, 0.78]], 18));
    g.use('main');
    g.at(new THREE.Matrix4().makeTranslation(-0.9, 0, 0), () => {
      for (let i = 0; i < 6; i++) g.turned(0, 0, [[0.75, 0.8 + i * 0.42], [1.15, 0.86 + i * 0.42], [1.15, 1 + i * 0.42], [0.75, 1.06 + i * 0.42]], 18);
      g.drum(0, 3.2, 0, 0.8, 4, 16);
      g.drum(0, 4, 0, 0.16, 5.1, 8);
    });
    g.box(0.9, 0.4, -0.5, 1.4, 3, -0.2, 0.05);
    g.box(0.9, 0.4, 0.4, 1.4, 3, 0.7, 0.05);
    g.move({ kind: 'turn', pivot: [1.15, 3, 0], axis: [0, 0, 1] }, () => {
      g.use('brass');
      g.at(turn('x', QUARTER, 1.15, 3, -0.95), () => g.turned(0, 0, [[1.35, -0.16], [1.6, -0.16], [1.6, 0.16], [1.35, 0.16], [1.35, -0.16]], 26));
      for (let i = 0; i < 3; i++) g.at(turn('z', (i * Math.PI) / 3, 1.15, 3, -0.95), () => g.box(-1.4, -0.08, -0.06, 1.4, 0.08, 0.06, 0.02));
      g.at(turn('x', QUARTER, 1.15, 3, 0), () => g.drum(0, -1.1, 0, 0.14, 0.9, 8));
    });
  },
  radiator: (g) => {
    for (let i = 0; i < 9; i++) g.box(-2.85 + i * 0.645, 0.4, -0.42, -2.33 + i * 0.645, 4.6, 0.42, 0.18);
    g.box(-3, 0.75, -0.18, 3, 1.05, 0.18, 0.06);
    g.box(-3, 3.9, -0.18, 3, 4.2, 0.18, 0.06);
    g.use('brass');
    g.tube([[2.9, 0.9, 0], [3.3, 0.9, 0], [3.3, 0, 0]], 0.13, 6);
    g.drum(3.3, 0.9, 0, 0.25, 1.4, 10);
  },
  'garden-bed': (g) => {
    for (const z of [-2.05, 1.85]) g.box(-4, 0, z, 4, 1.9, z + 0.25, 0.06);
    for (const x of [-4, 3.75]) g.box(x, 0, -1.8, x + 0.25, 1.9, 1.85, 0.06);
    g.use('soil');
    g.box(-3.75, 0.2, -1.8, 3.75, 1.65, 1.85, 0.03);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      g.use((i + j) % 3 ? 'leaf' : 'leafDark');
      g.leaves(-3 + i * 1.5, 1.6, -1.2 + j * 1.2, 7, 0.9 + g.random() * 0.6, 0.55, 1.3);
    }
    g.use('iron');
    for (const x of [-3.7, 3.7]) g.box(x - 0.09, 1.8, -0.09, x + 0.09, 5.2, 0.09, 0.02);
    g.box(-3.8, 5.1, -0.35, 3.8, 5.3, 0.35, 0.04);
    g.use('rose', 0.7);
    g.box(-3.5, 5, -0.22, 3.5, 5.12, 0.22, 0.03);
  },
  synth: (g) => {
    g.use('iron');
    for (const s of [-1, 1]) g.tube([[s * 2.8, 0, -1.1], [s * -2.2, 3.4, 0.9]], 0.13, 6);
    g.tube([[-2.6, 3.4, 0], [2.6, 3.4, 0]], 0.13, 6);
    g.use('main');
    g.box(-3.6, 3.5, -1.4, 3.6, 4.2, 1.4, 0.1);
    g.use('rubber');
    g.box(-3.3, 4.15, -1.2, 3.3, 4.26, -0.1, 0.03);
    for (let i = 0; i < 9; i++) {
      g.use('brass');
      g.drum(-2.9 + i * 0.5, 4.25, -0.5, 0.13, 4.45, 8, 0.02);
    }
    g.use('violet');
    g.box(1.9, 4.24, -0.95, 3.1, 4.3, -0.35, 0.02);
    for (let i = 0; i < 17; i++) {
      g.use('enamel');
      g.box(-3.3 + i * 0.39, 4.15, 0, -2.94 + i * 0.39, 4.32, 1.25, 0.02);
      if (![2, 6].includes(i % 7) && i < 16) {
        g.use('rubber');
        g.box(-3.05 + i * 0.39, 4.3, 0, -2.83 + i * 0.39, 4.44, 0.75, 0.02);
      }
    }
  },
  arcade: (g) => {
    g.use('main');
    const side = [[-1.9, 0], [1.6, 0], [1.6, 3.6], [1.9, 4.3], [0.5, 5], [0.1, 7.8], [1.4, 8.5], [1.4, 9.6], [-1.9, 9.6]];
    for (const x of [-1.9, 1.7]) g.at(turn('y', -QUARTER, x + 0.1, 0, 0), () => g.slab(side, [], -0.1, 0.1, 0.03));
    g.use('iron');
    g.box(-1.75, 0.1, -1.8, 1.75, 3.7, 1.45, 0.03);
    g.box(-1.75, 3.6, -1.8, 1.75, 9.5, -0.2, 0.03);
    g.at(turn('x', 0.5, 0, 3.95, 1), () => g.box(-1.75, -0.1, -0.7, 1.75, 0.1, 0.9, 0.03));
    g.at(turn('x', -0.14, 0, 6.3, 0.05), () => {
      g.use('rubber');
      g.box(-1.6, -1.35, -0.1, 1.6, 1.35, 0.02, 0);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
        g.use(j === 2 ? 'rose' : j ? 'violet' : 'cool', 0.8);
        const [x, y] = [-1.2 + i * 0.55, 0.9 - j * 0.42];
        g.face([x, y - 0.13, 0.04], [x + 0.32, y - 0.13, 0.04], [x + 0.32, y + 0.13, 0.04], [x, y + 0.13, 0.04], [0, 0, 1]);
      }
      g.use('warm');
      g.face([-0.2, -1.1, 0.04], [0.2, -1.1, 0.04], [0.2, -0.9, 0.04], [-0.2, -0.9, 0.04], [0, 0, 1]);
    });
    g.use('amber', 0.8);
    g.box(-1.65, 8.6, 1.2, 1.65, 9.45, 1.36, 0.03);
    g.use('brass');
    g.tube([[-0.9, 4.1, 1.05], [-0.9, 4.8, 1.05]], 0.07, 6);
    g.ball(-0.9, 4.9, 1.05, 0.2, 0.2, 0.2, 8);
    for (let i = 0; i < 3; i++) {
      g.use(['rose', 'cool', 'amber'][i], 0.7);
      g.drum(0.3 + i * 0.45, 4.02, 1.1 - i * 0.05, 0.15, 4.22, 8, 0.03);
    }
  },
  workbench: (g) => {
    g.box(-4.4, 4.3, -1.9, 4.4, 4.8, 1.9, 0.08);
    g.use('iron');
    for (const x of [-4, 4]) for (const z of [-1.5, 1.5]) g.box(x - 0.2, 0, z - 0.2, x + 0.2, 4.3, z + 0.2, 0.04);
    g.box(-4, 1.1, -1.6, 4, 1.35, 1.6, 0.04);
    g.use('grey');
    g.box(-4.3, 4.8, -1.85, 4.3, 8.6, -1.65, 0.03);
    g.use('steel');
    for (const [x, h] of [[-3.3, 1.7], [-2.6, 1.3], [-1.9, 1.9]]) g.box(x - 0.1, 7.9 - h, -1.66, x + 0.1, 7.9, -1.54, 0.03);
    g.use('rust');
    g.box(2.2, 4.8, -0.9, 3.8, 5.7, 0.4, 0.08);
    g.use('brass');
    g.tube([[-0.5, 4.8, -1.2], [-0.3, 7.2, -1], [0.9, 7.6, 0.1]], 0.09, 6);
    g.use('warm');
    g.at(turn('z', -0.4, 1, 7.4, 0.15), () => g.turned(0, 0, [[0.5, -0.35], [0.2, 0.25], [0, 0.25]], 12));
    g.use('grey');
    g.box(-2.6, 4.8, -0.3, -1, 4.95, 0.8, 0.02);
    pilots(g, -2.3, 4.95, 0.3, ['green', 'cool']);
  },
  kettle: (g) => {
    g.box(-1.2, 0, -1, 1.2, 0.4, 1, 0.08);
    g.box(-1.2, 0.3, -1, 1.2, 3, -0.2, 0.1);
    g.box(-1.2, 2.3, -0.4, 1.2, 3, 0.9, 0.1);
    g.use('steel');
    g.drum(0, 0.4, 0.4, 0.55, 1.6, 14);
    g.use('rubber');
    g.tube([[0.5, 1.4, 0.4], [0.95, 1.3, 0.4], [0.95, 0.75, 0.4], [0.5, 0.65, 0.4]], 0.07, 5);
    pilots(g, -0.85, 2.65, 0.9, ['amber']);
  },
  socket: (g) => {
    g.box(-0.7, 1.6, 0, 0.7, 3.2, 0.22, 0.06);
    g.use('rubber');
    for (const y of [2, 2.75]) g.at(turn('x', QUARTER, 0, y, 0.22), () => g.drum(0, -0.02, 0, 0.27, 0.03, 12, 0.005));
    g.use('green');
    g.box(0.45, 2.33, 0.2, 0.55, 2.43, 0.26, 0);
  },
  bollard: (g) => {
    g.box(-0.42, 0, -0.42, 0.42, 4, 0.42, 0.06);
    g.box(-0.48, 4.6, -0.48, 0.48, 5, 0.48, 0.06);
    g.use('warm');
    g.box(-0.36, 3.98, -0.36, 0.36, 4.62, 0.36, 0.03);
  },
  turbine: (g) => {
    g.turned(0, 0, [[0.8, 0], [0.8, 0.3], [0.38, 0.5], [0.24, 17.2], [0, 17.2]], 12);
    g.box(-0.4, 17, -0.6, 0.4, 17.8, 1.5, 0.15);
    g.box(-0.06, 17.2, -2.6, 0.06, 18.6, -0.6, 0.02);
    g.move({ kind: 'turn', pivot: [0, 17.4, 1.7], axis: [0, 0, 1] }, () => {
      g.use('enamel', 0.9);
      for (let i = 0; i < 3; i++) {
        g.at(turn('z', (i / 3) * Math.PI * 2, 0, 17.4, 1.7), () => {
          for (const s of [1, -1]) {
            g.face([-0.3, 0.2, -0.1], [0.3, 0.2, 0.12], [0.42, 1.6, 0.14], [-0.34, 1.6, -0.14], [-0.3 * s, 0, 0.95 * s]);
            g.face([-0.34, 1.6, -0.14], [0.42, 1.6, 0.14], [0.1, 6.4, 0.02], [-0.1, 6.4, -0.02], [-0.3 * s, 0, 0.95 * s]);
          }
        });
      }
      g.use('grey');
      g.ball(0, 17.4, 1.75, 0.4, 0.4, 0.55, 10);
    });
  },
  core: (g) => {
    // The thing in the middle of the house that everything else is for.
    g.use('iron');
    g.drum(0, 0, 0, 2, 0.6, 24);
    g.use('main');
    g.turned(0, 0, [[1.7, 0.6], [1.5, 1], [1.1, 1.3], [1.1, 1.6], [0, 1.6]], 24);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      g.tube([[Math.cos(a) * 1.3, 1.2, Math.sin(a) * 1.3], [Math.cos(a) * 1.75, 3.2, Math.sin(a) * 1.75], [Math.cos(a) * 1.55, 5.8, Math.sin(a) * 1.55], [Math.cos(a) * 0.7, 7.3, Math.sin(a) * 0.7], [0, 7.5, 0]], 0.13, 6);
    }
    g.use('cool');
    g.ball(0, 4.1, 0, 0.75, 1.5, 0.75, 14);
    g.move({ kind: 'turn', pivot: [0, 4.1, 0], axis: [0, 1, 0] }, () => {
      g.use('brass');
      for (const [r, t] of [[1.2, 0.35], [1.42, -0.5]]) {
        g.at(turn('x', t, 0, 4.1, 0), () => g.tube(Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * Math.PI * 2) * r, 0, Math.sin((i / 24) * Math.PI * 2) * r]), 0.06, 5));
      }
    });
  },
  fridge: (g) => {
    g.box(-1.9, 0.2, -1.8, 1.9, 9.6, 1.5, 0.22);
    g.box(-1.85, 0.4, 1.45, 1.85, 5.9, 1.8, 0.16);
    g.box(-1.85, 6.05, 1.45, 1.85, 9.45, 1.8, 0.16);
    g.use('brass');
    for (const [a, b] of [[3.8, 5.5], [6.4, 7.8]]) g.box(-1.6, a, 1.78, -1.42, b, 2.05, 0.05);
    g.use('cool', 0.6);
    g.box(0.8, 8.4, 1.78, 1.5, 8.7, 1.83, 0.01);
  },
  duct: (g) => {
    g.box(-8, -2.4, -1, 8, -0.4, 1, 0.08);
    for (let x = -6; x <= 6; x += 4) g.box(x - 0.18, -2.52, -1.12, x + 0.18, -0.3, 1.12, 0.04);
    g.use('rubber');
    for (const x of [-3.9, 0, 3.9]) for (let i = 0; i < 4; i++) g.box(x - 1.1, -2.46, -0.75 + i * 0.42, x + 1.1, -2.38, -0.55 + i * 0.42, 0);
    g.use('iron');
    for (const x of [-7, 7]) g.box(x - 0.06, -0.5, -0.06, x + 0.06, 0, 0.06, 0);
  },
  telescope: (g) => {
    g.use('woodDark');
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      g.tube([[0, 5, 0], [Math.cos(a) * 1.7, 0, Math.sin(a) * 1.7]], 0.14, 6);
    }
    g.use('main');
    g.drum(0, 4.8, 0, 0.3, 5.7, 10);
    g.at(turn('x', -0.85, 0, 5.9, 0), () => g.at(turn('x', QUARTER), () => {
      g.turned(0, 0, [[0, -2.6], [0.3, -2.6], [0.34, -1.4], [0.5, -1.3], [0.52, 1.2], [0.68, 1.3], [0.7, 3], [0.56, 3], [0.5, 2.7]], 16);
      g.use('glass');
      g.drum(0, 2.6, 0, 0.55, 2.75, 14, 0.01);
    }));
    pilots(g, -0.05, 5.2, 0.28, ['rose']);
  },
  aquarium: (g) => {
    g.box(-3.6, 0, -1.4, 3.6, 2.6, 1.4, 0.08);
    g.use('rubber');
    for (const y of [2.6, 7.3]) g.box(-3.6, y, -1.4, 3.6, y + 0.3, 1.4, 0.05);
    g.use('water');
    g.box(-3.5, 2.8, -1.3, 3.5, 7.3, 1.3, 0.05);
    g.use('soil', 2.4);
    g.box(-3.4, 2.8, -1.2, 3.4, 3.3, 1.2, 0.15);
    for (const x of [-2.6, -1.1, 0.7, 2.4]) {
      g.use(x > 0 ? 'leaf' : 'leafDark');
      g.leaves(x, 3.2, (g.random() - 0.5) * 1.2, 6, 1.7, 0.28, 2.2);
    }
    g.use('cool', 0.8);
    g.box(-3.2, 7.15, -0.4, 3.2, 7.28, 0.4, 0.02);
    g.move({ kind: 'turn', pivot: [0, 5.2, 0], axis: [0, 1, 0] }, () => {
      for (const [x, y, z, look] of /** @type {Array<[number, number, number, string]>} */ ([[0.9, 5.3, 0, 'amber'], [-0.7, 4.7, 0.5, 'rose'], [0.1, 6, -0.8, 'amber']])) {
        g.use(look, 0.6);
        g.ball(x, y, z, 0.12, 0.17, 0.32, 7);
      }
    });
  },
};

/** @param {string} key @param {Pen} g */
export function drawComponent(key, g) {
  SHAPES[key]?.(g);
}
