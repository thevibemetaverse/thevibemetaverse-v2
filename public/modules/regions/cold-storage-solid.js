// @ts-check
import { STEP_UP, addSurface, enterBox, isWall } from '../physics.js';

/**
 * One physics provider for a whole region: boxes, posts, walkways and height fields, looked up by cell.
 * Far from the region it costs a single distance test.
 *
 * @typedef {{ x: number, z: number, hx: number, hz: number, minY: number, maxY: number, cos: number, sin: number, wall: boolean, seen: number }} Box
 * @typedef {{ ax: number, ay: number, az: number, bx: number, by: number, bz: number, half: number, rail: boolean, group: number, hx?: number, hz?: number, cos?: number, sin?: number }} Walk
 * @typedef {{ heightAt: (x: number, z: number, y: number) => number, resolve?: (pos: import('three').Vector3) => void, above?: (x: number, y: number, z: number) => boolean }} Field - above: whether (x, y, z) is under the ground
 */

const CELL = 40;
const RADIUS_IN = 1.1;
/** How finely a line of sight is followed over shaped ground. */
const LOOK_STEP = 2;

/** @param {{ x: number, z: number, r: number }} area */
export function createSolids(area) {
  /** @type {Map<number, { boxes: Box[], walks: Walk[] }>} */
  const cells = new Map();
  /** @type {Field[]} */
  const fields = [];
  const empty = { boxes: /** @type {Box[]} */ ([]), walks: /** @type {Walk[]} */ ([]) };
  const key = (/** @type {number} */ x, /** @type {number} */ z) => Math.floor((x - area.x) / CELL) * 4096 + Math.floor((z - area.z) / CELL);
  const at = (/** @type {number} */ x, /** @type {number} */ z) => cells.get(key(x, z)) ?? empty;
  let groups = 0;
  let looks = 0;

  function spread(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ rx, /** @type {number} */ rz, /** @type {(c: typeof empty) => void} */ put) {
    const seen = new Set();
    for (let i = x - rx; ; i = Math.min(i + CELL, x + rx)) {
      for (let j = z - rz; ; j = Math.min(j + CELL, z + rz)) {
        const k = key(i, j);
        if (!seen.has(k)) {
          seen.add(k);
          let c = cells.get(k);
          if (!c) cells.set(k, (c = { boxes: [], walks: [] }));
          put(c);
        }
        if (j >= z + rz) break;
      }
      if (i >= x + rx) break;
    }
  }

  /** How far (x, z) is outside a walkway (negative within) and its height there. */
  const hit = { out: 0, y: 0, nx: 0, nz: 0 };
  function onWalk(/** @type {Walk} */ w, /** @type {number} */ x, /** @type {number} */ z) {
    if (w.hx !== undefined) {
      const dx = x - w.ax;
      const dz = z - w.az;
      const c = /** @type {number} */ (w.cos);
      const s = /** @type {number} */ (w.sin);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const ox = Math.abs(lx) - w.hx;
      const oz = Math.abs(lz) - /** @type {number} */ (w.hz);
      const sideways = ox > oz;
      hit.out = ox > 0 && oz > 0 ? Math.hypot(ox, oz) : Math.max(ox, oz);
      const nx = sideways ? Math.sign(lx) : 0;
      const nz = sideways ? 0 : Math.sign(lz);
      hit.nx = nx * c + nz * s;
      hit.nz = -nx * s + nz * c;
      hit.y = w.ay;
      return hit;
    }
    const dx = w.bx - w.ax;
    const dz = w.bz - w.az;
    const t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / (dx * dx + dz * dz || 1)));
    const ox = x - w.ax - dx * t;
    const oz = z - w.az - dz * t;
    const d = Math.hypot(ox, oz);
    hit.out = d - w.half;
    hit.y = w.ay + (w.by - w.ay) * t;
    hit.nx = d > 1e-4 ? ox / d : 0;
    hit.nz = d > 1e-4 ? oz / d : 0;
    return hit;
  }

  const remove = addSurface({
    heightAt(x, z, y, open) {
      if ((x - area.x) ** 2 + (z - area.z) ** 2 > area.r * area.r) return -Infinity;
      let best = -Infinity;
      for (const f of fields) {
        const h = f.heightAt(x, z, y);
        if (h <= y && h > best) best = h;
      }
      const c = at(x, z);
      for (const b of c.boxes) {
        if (b.maxY > y || b.maxY <= best || (open && !b.wall)) continue;
        const dx = x - b.x;
        const dz = z - b.z;
        if (Math.abs(dx * b.cos - dz * b.sin) <= b.hx && Math.abs(dx * b.sin + dz * b.cos) <= b.hz) best = b.maxY;
      }
      for (const w of c.walks) {
        const o = onWalk(w, x, z);
        if (o.out <= 0 && o.y <= y && o.y > best) best = o.y;
      }
      return best;
    },
    sight(a, e) {
      if ((a.x - area.x) ** 2 + (a.z - area.z) ** 2 > (area.r + CELL) ** 2) return 1;
      const dx = e.x - a.x;
      const dy = e.y - a.y;
      const dz = e.z - a.z;
      const far = Math.hypot(dx, dy, dz);
      let best = 1;
      looks++;
      const steps = Math.ceil(far / LOOK_STEP);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (t > best) break;
        const x = a.x + dx * t;
        const y = a.y + dy * t;
        const z = a.z + dz * t;
        for (const b of at(x, z).boxes) {
          if (!b.wall || b.seen === looks) continue;
          b.seen = looks;
          const ox = a.x - b.x;
          const oz = a.z - b.z;
          const hit = enterBox(ox * b.cos - oz * b.sin, a.y, ox * b.sin + oz * b.cos, dx * b.cos - dz * b.sin, dy, dx * b.sin + dz * b.cos, -b.hx, b.hx, b.minY, b.maxY, -b.hz, b.hz);
          if (hit < best) best = hit;
        }
        if (i > 1) for (const f of fields) if (f.above?.(x, y, z)) return Math.min(best, (i - 1) / steps);
      }
      return best;
    },
    resolve(pos, radius, height) {
      if ((pos.x - area.x) ** 2 + (pos.z - area.z) ** 2 > area.r * area.r) return;
      for (const f of fields) f.resolve?.(pos);
      const c = at(pos.x, pos.z);
      for (const b of c.boxes) {
        if (pos.y + STEP_UP >= b.maxY || pos.y + height <= b.minY) continue;
        const dx = pos.x - b.x;
        const dz = pos.z - b.z;
        const lx = dx * b.cos - dz * b.sin;
        const lz = dx * b.sin + dz * b.cos;
        const ox = b.hx + radius - Math.abs(lx);
        const oz = b.hz + radius - Math.abs(lz);
        if (ox <= 0 || oz <= 0) continue;
        const mx = ox < oz ? ox * Math.sign(lx || 1) : 0;
        const mz = ox < oz ? 0 : oz * Math.sign(lz || 1);
        pos.x += mx * b.cos + mz * b.sin;
        pos.z += -mx * b.sin + mz * b.cos;
      }
      // Handrails: whoever is on a walkway stays on it unless they jump.
      let near = Infinity;
      let nx = 0;
      let nz = 0;
      let rail = false;
      for (const w of c.walks) {
        const o = onWalk(w, pos.x, pos.z);
        if (Math.abs(pos.y - o.y) > 2.6 || o.out >= near) continue;
        near = o.out;
        nx = o.nx;
        nz = o.nz;
        rail = w.rail;
      }
      if (rail && near > -RADIUS_IN && near < 1.2) {
        pos.x -= nx * (near + RADIUS_IN);
        pos.z -= nz * (near + RADIUS_IN);
      }
    },
  });

  return {
    remove,
    /** @param {{ x: number, z: number, w: number, d: number, minY: number, maxY: number, yaw?: number }} b w along x, d along z before turning. @returns {() => void} */
    box({ x, z, w, d, minY, maxY, yaw = 0 }) {
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const b = { x, z, hx: w / 2, hz: d / 2, minY, maxY, cos, sin, wall: isWall(w, d, maxY - minY), seen: 0 };
      const rx = Math.abs(cos) * b.hx + Math.abs(sin) * b.hz + 3;
      const rz = Math.abs(sin) * b.hx + Math.abs(cos) * b.hz + 3;
      /** @type {Box[][]} */
      const lists = [];
      spread(x, z, rx, rz, (c) => { c.boxes.push(b); lists.push(c.boxes); });
      return () => { for (const l of lists) l.splice(l.indexOf(b), 1); };
    },
    /** A path in the air. @param {number[][]} points [x, y, z] @param {number} half @param {boolean} [rail] */
    walk(points, half, rail = true) {
      const group = ++groups;
      for (let i = 1; i < points.length; i++) {
        const [ax, ay, az] = points[i - 1];
        const [bx, by, bz] = points[i];
        const w = { ax, ay, az, bx, by, bz, half, rail, group };
        spread((ax + bx) / 2, (az + bz) / 2, Math.abs(ax - bx) / 2 + half + 3, Math.abs(az - bz) / 2 + half + 3, (c) => c.walks.push(w));
      }
    },
    /** A landing. @param {{ x: number, y: number, z: number, w: number, d: number, yaw?: number, rail?: boolean }} p */
    pad({ x, y, z, w, d, yaw = 0, rail = true }) {
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const item = { ax: x, ay: y, az: z, bx: x, by: y, bz: z, half: 0, rail, group: ++groups, hx: w / 2, hz: d / 2, cos, sin };
      spread(x, z, (w + d) / 2 + 3, (w + d) / 2 + 3, (c) => c.walks.push(item));
    },
    /** @param {Field} f */
    field(f) { fields.push(f); },
  };
}

// -- Shaped ground --

/** Smooth noise, 0..1, no tables. */
export function valueNoise(/** @type {number} */ x, /** @type {number} */ z, seed = 0) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const fz = (z - zi) ** 2 * (3 - 2 * (z - zi));
  const h = (/** @type {number} */ a, /** @type {number} */ b) => {
    let n = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(seed + 7, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const a = h(xi, zi) + (h(xi + 1, zi) - h(xi, zi)) * fx;
  const b = h(xi, zi + 1) + (h(xi + 1, zi + 1) - h(xi, zi + 1)) * fx;
  return a + (b - a) * fz;
}

export function fbm(/** @type {number} */ x, /** @type {number} */ z, octaves = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  for (let o = 0; o < octaves; o++, x = x * 2.03 + 17.1, z = z * 2.03 + 9.7, amp *= 0.5) sum += valueNoise(x, z, seed + o) * amp;
  return sum / (1 - 0.5 ** octaves);
}

/**
 * Sample a height function on a square grid, so the mesh and the feet agree exactly.
 * `skip(x, z)` leaves holes (the insides of buildings). Slopes past `limit` push back.
 * @param {{ x: number, z: number, r: number, cell: number, height: (x: number, z: number) => number, skip?: (x: number, z: number) => boolean, inside?: (x: number, y: number, z: number) => boolean, limit?: number }} o
 */
export function heightGrid({ x: cx, z: cz, r, cell, height, skip, inside, limit = 1.25 }) {
  const n = Math.ceil(r / cell) * 2;
  const side = n + 1;
  const h = new Float32Array(side * side);
  const x0 = cx - (n / 2) * cell;
  const z0 = cz - (n / 2) * cell;
  for (let j = 0, i = 0; j < side; j++) for (let k = 0; k < side; k++, i++) h[i] = height(x0 + k * cell, z0 + j * cell);
  const slope = { x: 0, z: 0 };
  function sample(/** @type {number} */ x, /** @type {number} */ z) {
    const u = (x - x0) / cell;
    const v = (z - z0) / cell;
    const i = Math.floor(u);
    const j = Math.floor(v);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    const fu = u - i;
    const fv = v - j;
    const o = j * side + i;
    // Same diagonal as the triangles in geometry().
    const a = h[o];
    const b = h[o + 1];
    const c = h[o + side];
    const d = h[o + side + 1];
    if (fu + fv <= 1) {
      slope.x = (b - a) / cell;
      slope.z = (c - a) / cell;
      return a + (b - a) * fu + (c - a) * fv;
    }
    slope.x = (d - c) / cell;
    slope.z = (d - b) / cell;
    return d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
  }
  const covers = (/** @type {number} */ x, /** @type {number} */ z) => (x - cx) ** 2 + (z - cz) ** 2 < r * r;
  return {
    sample,
    slope,
    /** @type {Field} */
    field: {
      heightAt(x, z, y) {
        if (!covers(x, z) || inside?.(x, y, z)) return -Infinity;
        const s = sample(x, z);
        return s <= y ? s : -Infinity;
      },
      above: (x, y, z) => covers(x, z) && !inside?.(x, y, z) && sample(x, z) > y,
      resolve(pos) {
        if (!covers(pos.x, pos.z) || inside?.(pos.x, pos.y, pos.z)) return;
        const s = sample(pos.x, pos.z);
        const steep = Math.hypot(slope.x, slope.z);
        if (pos.y < s + 0.6 && steep > limit) {
          const push = Math.min(0.9, 0.3 + (steep - limit) * 0.5) / steep;
          pos.x -= slope.x * push;
          pos.z -= slope.z * push;
          const now = sample(pos.x, pos.z);
          if (pos.y < now) pos.y = Math.min(now, pos.y + 1.2);
        } else if (pos.y < s) pos.y = s;
      },
    },
    /** Position, normal and index arrays; `extra(x, z, y, ny)` fills a vec4 named aGround. */
    geometry(/** @type {typeof import('three')} */ THREE, /** @type {((x: number, z: number, y: number, ny: number) => number[]) | undefined} */ extra) {
      const position = new Float32Array(side * side * 3);
      const normal = new Float32Array(side * side * 3);
      const ground = extra ? new Float32Array(side * side * 4) : null;
      const get = (/** @type {number} */ k, /** @type {number} */ j) => h[Math.max(0, Math.min(n, j)) * side + Math.max(0, Math.min(n, k))];
      for (let j = 0, i = 0; j < side; j++) {
        for (let k = 0; k < side; k++, i++) {
          const x = x0 + k * cell;
          const z = z0 + j * cell;
          position.set([x, h[i], z], i * 3);
          const nx = get(k - 1, j) - get(k + 1, j);
          const nz = get(k, j - 1) - get(k, j + 1);
          const l = 1 / Math.hypot(nx, 2 * cell, nz);
          normal.set([nx * l, 2 * cell * l, nz * l], i * 3);
          if (ground && extra) ground.set(extra(x, z, h[i], 2 * cell * l), i * 4);
        }
      }
      const index = [];
      for (let j = 0; j < n; j++) {
        for (let k = 0; k < n; k++) {
          const x = x0 + (k + 0.5) * cell;
          const z = z0 + (j + 0.5) * cell;
          if (!covers(x, z) || skip?.(x, z)) continue;
          const a = j * side + k;
          index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      if (ground) geo.setAttribute('aGround', new THREE.BufferAttribute(ground, 4));
      geo.setIndex(index);
      return geo;
    },
  };
}

// -- Routes --

/** Nearest point on a polyline: distance, height and how far along. @param {number[][]} route [x, z, y] */
export function nearestOn(route, /** @type {number} */ x, /** @type {number} */ z) {
  let best = Infinity;
  let y = 0;
  let along = 0;
  for (let i = 1; i < route.length; i++) {
    const [ax, az, ay] = route[i - 1];
    const [bx, bz, by] = route[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) {
      best = d;
      y = ay + (by - ay) * t;
      along = i - 1 + t;
    }
  }
  return { d: best, y, along };
}

/** Round a polyline's corners. @param {number[][]} points any width @returns {number[][]} */
export function smoothRoute(points, steps = 6) {
  const out = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const p = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push(p[1].map((_, c) => 0.5 * (2 * p[1][c] + (p[2][c] - p[0][c]) * t
        + (2 * p[0][c] - 5 * p[1][c] + 4 * p[2][c] - p[3][c]) * t * t
        + (3 * p[1][c] - p[0][c] - 3 * p[2][c] + p[3][c]) * t * t * t)));
    }
  }
  return out;
}

/** Walk a [x, y, z] polyline in equal steps. @param {number[][]} points @param {number} gap @param {(p: number[], yaw: number, i: number) => void} each */
export function pace(points, gap, each) {
  let left = 0;
  let i = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    for (; left <= l; left += gap) {
      const t = left / l;
      each([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], Math.atan2(b[0] - a[0], b[2] - a[2]), i++);
    }
    left -= l;
  }
}
