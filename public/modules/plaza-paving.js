// @ts-check
/** The plaza floor: concentric stone rows from one painted wedge, repeated around the circle. */
import * as THREE from 'three';
import { seededRandom } from './utils.js';

const PAVING_WEDGES = 12;
const WIDTH = 768;
const HEIGHT = 1536;

const CREAM = ['#e6d6b8', '#dccaa8', '#efe2c8', '#d3bf9b'];
const SLATE = ['#5c7486', '#6a8394', '#526a7d'];
const CORAL = ['#d98b6a', '#e09a78', '#cf7f60'];
const TEAL = ['#4fa39b', '#5fb3a8', '#46958f'];
/**
 * Row bands from the fountain outward: [depth in units, stone size (0 = the sun-ray band), palette].
 * @type {[number, number, string[]][]}
 */
const BANDS = [
  [1.1, 1.3, SLATE],
  [5.2, 0, CREAM],
  [0.9, 1.0, TEAL],
  [1.8, 2.4, CREAM],
  [1.8, 2.1, CREAM],
  [0.8, 0.9, CORAL],
  [1.8, 2.5, CREAM],
  [1.8, 2.2, CREAM],
  [1.8, 2.6, CREAM],
  [1.4, 1.6, SLATE],
];

/** @param {number} inner @param {number} outer @param {number} anisotropy */
export function createPavingMesh(inner, outer, anisotropy) {
  const geometry = new THREE.RingGeometry(inner, outer, PAVING_WEDGES * 8, 1).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const columns = PAVING_WEDGES * 8 + 1;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    uv.setXY(i, (i % columns) / 8, 1 - (r - inner) / (outer - inner));
  }
  const map = new THREE.CanvasTexture(paintWedge(inner, outer));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map, color: 0xd8d0c8 }));
  mesh.receiveShadow = true;
  mesh.name = 'plaza-paving';
  return mesh;
}

/** One wedge, inner edge at the top. Rows get more stones as the circle widens. */
function paintWedge(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.fillStyle = '#8f7f69';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const rand = seededRandom(5);
  const perUnit = HEIGHT / (outer - inner);
  let r = inner;
  BANDS.forEach(([depth, size, palette], row) => {
    const y = (r - inner) * perUnit;
    const h = depth * perUnit;
    const arc = ((r + depth / 2) * Math.PI * 2) / PAVING_WEDGES;
    if (size) paintRow(ctx, rand, y, h, Math.max(2, Math.round(arc / size)), palette, row % 2 ? 0.5 : 0, arc);
    else paintStar(ctx, rand, y, h, arc);
    r += depth;
  });
  return canvas;
}

function paintRow(ctx, rand, y, h, count, palette, offset, arc) {
  const w = WIDTH / count;
  // Gaps are in canvas pixels, which are squeezed differently on each axis.
  const gapX = (0.09 / arc) * WIDTH;
  for (let i = 0; i < count; i++) {
    const color = palette[Math.floor(rand() * palette.length)];
    const shade = rand() * 0.1;
    const x = (i + offset) * w;
    // Stones crossing the wedge edge are painted on both sides so the repeat is seamless.
    for (const wrapped of x + w > WIDTH ? [x, x - WIDTH] : [x]) {
      paintStone(ctx, wrapped + gapX, y + 4, w - gapX * 2, h - 8, color, shade);
    }
  }
}

function paintStone(ctx, x, y, w, h, color, shade) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = `rgba(60, 40, 25, ${shade})`;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fillRect(x, y, w, 7);
  ctx.fillStyle = 'rgba(50, 30, 20, 0.2)';
  ctx.fillRect(x, y + h - 7, w, 7);
  ctx.restore();
}

/** Sun rays pointing outward from the fountain, on a bed of small stones. */
function paintStar(ctx, rand, y, h, arc) {
  const rows = 5;
  for (let i = 0; i < rows; i++) {
    paintRow(ctx, rand, y + (h / rows) * i, h / rows, 5, CREAM, i % 2 ? 0.5 : 0, arc);
  }
  const ray = (centre, half, length, light, dark) => {
    for (const [side, fill] of /** @type {[number, string][]} */ ([[-1, light], [1, dark]])) {
      ctx.beginPath();
      ctx.moveTo(centre, y + 3);
      ctx.lineTo(centre + half * side, y + 3);
      ctx.lineTo(centre, y + length);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = '#8f7f69';
      ctx.lineWidth = 5;
      ctx.stroke();
    }
  };
  for (const c of [0, WIDTH]) ray(c, WIDTH * 0.2, h * 0.6, '#5fb3a8', '#3f8f88');
  ray(WIDTH / 2, WIDTH * 0.3, h * 0.96, '#e8a07e', '#c87553');
}
