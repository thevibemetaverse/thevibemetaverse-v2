// @ts-check
/**
 * World surfaces the player can stand on. Features register providers; the
 * player controller asks "what's under my feet?" and "am I inside a wall?".
 *
 * @typedef {Object} SurfaceProvider
 * @property {(x: number, z: number, y: number, open?: boolean) => number} [heightAt]
 *   Top of the highest surface at (x, z) that is at or below `y`; -Infinity for none.
 *   `y` already includes step-up tolerance. `open`: asked by the camera, which only cares about walls and floors.
 * @property {(pos: import('three').Vector3, radius: number, height: number) => void} [resolve]
 *   Push `pos` (feet) out of solid walls, in place.
 * @property {(pos: import('three').Vector3, delta: number) => void} [carry]
 *   Called each frame while this provider's surface is what the player stands on
 *   (moving platforms: apply this frame's platform motion to `pos`).
 * @property {(from: { x: number, y: number, z: number }, to: { x: number, y: number, z: number }) => number} [sight]
 *   Share of the way from → to before a wall, 0..1. Keeps the camera on your side of it. Keep neither object.
 * @property {boolean} [house] The camera needn't stay above it: it has rooms, or is too small to matter.
 */

/** Ledges up to this tall are walked onto without jumping. */
export const STEP_UP = 2.2;

/** @type {Set<SurfaceProvider>} */
const providers = new Set();
/** The ones a camera can't pass. @type {Set<SurfaceProvider>} */
const walls = new Set();

/** @param {SurfaceProvider} p @returns {() => void} unregister */
export function addSurface(p) {
  providers.add(p);
  if (p.sight) walls.add(p);
  return () => { walls.delete(p); return providers.delete(p); };
}

const hit = { y: -Infinity, provider: /** @type {SurfaceProvider | null} */ (null) };

/**
 * Highest walkable surface at or below `y + STEP_UP`. Returns a shared object — read it immediately.
 * @param {number} x @param {number} z @param {number} y @param {boolean} [open] leave houses out
 */
export function surfaceBelow(x, z, y, open = false) {
  hit.y = -Infinity;
  hit.provider = null;
  const probe = y + STEP_UP;
  for (const p of providers) {
    if (!p.heightAt || (open && p.house)) continue;
    const h = p.heightAt(x, z, probe, open);
    if (h > hit.y && h <= probe) {
      hit.y = h;
      hit.provider = p;
    }
  }
  return hit;
}

/** Terrain / platform height for placing things. Defaults to looking down from the sky. */
export function groundHeightAt(/** @type {number} */ x, /** @type {number} */ z, y = 1e4) {
  const h = surfaceBelow(x, z, y).y;
  return h === -Infinity ? 0 : h;
}

/** @param {import('three').Vector3} pos @param {number} radius @param {number} height */
export function resolveWalls(pos, radius, height) {
  for (const p of providers) p.resolve?.(pos, radius, height);
}

/**
 * Static disc platform (island tops, stage floors).
 * @param {{ x: number, z: number, r: number, y: number }} d
 */
export function addDisc({ x, z, r, y }) {
  const r2 = r * r;
  return addSurface({
    heightAt: (px, pz, maxY) => (y <= maxY && (px - x) ** 2 + (pz - z) ** 2 <= r2 ? y : -Infinity),
  });
}

/**
 * Static axis-aligned box: walkable top, solid sides.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number }} b
 */
export function addBox(b) {
  const wall = isWall(b.maxX - b.minX, b.maxZ - b.minZ, b.maxY - b.minY);
  return addSurface({
    house: !wall,
    sight: wall ? (a, e) => enterBox(a.x, a.y, a.z, e.x - a.x, e.y - a.y, e.z - a.z, b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ) : undefined,
    heightAt: (x, z, y) =>
      b.maxY <= y && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ ? b.maxY : -Infinity,
    resolve(pos, radius, height) {
      if (pos.y + STEP_UP >= b.maxY || pos.y + height <= b.minY) return;
      const left = pos.x - (b.minX - radius);
      const right = b.maxX + radius - pos.x;
      const back = pos.z - (b.minZ - radius);
      const front = b.maxZ + radius - pos.z;
      if (left <= 0 || right <= 0 || back <= 0 || front <= 0) return;
      const m = Math.min(left, right, back, front);
      if (m === left) pos.x -= left;
      else if (m === right) pos.x += right;
      else if (m === back) pos.z -= back;
      else pos.z += front;
    },
  });
}

/**
 * Solid vertical cylinder with a walkable top (trunks, pillars, fountains).
 * @param {{ x: number, z: number, r: number, minY: number, maxY: number }} c
 */
export function addCylinder(c) {
  const wall = c.r > WALL_ACROSS; // a tower, not a tree
  return addSurface({
    house: !wall,
    sight: wall ? (a, e) => {
      const dx = e.x - a.x;
      const dz = e.z - a.z;
      const ox = a.x - c.x;
      const oz = a.z - c.z;
      const k = dx * dx + dz * dz;
      const b = ox * dx + oz * dz;
      const under = b * b - k * (ox * ox + oz * oz - c.r * c.r);
      if (k < 1e-6 || under < 0) return 1;
      const t = (-b - Math.sqrt(under)) / k;
      const y = a.y + (e.y - a.y) * t;
      return t >= 0 && t < 1 && y > c.minY && y < c.maxY ? t : 1;
    } : undefined,
    heightAt: (x, z, y) =>
      c.maxY <= y && (x - c.x) ** 2 + (z - c.z) ** 2 <= c.r * c.r ? c.maxY : -Infinity,
    resolve(pos, radius, height) {
      if (pos.y + STEP_UP >= c.maxY || pos.y + height <= c.minY) return;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const min = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-6) return;
      const k = min / Math.sqrt(d2);
      pos.x = c.x + dx * k;
      pos.z = c.z + dz * k;
    },
  });
}

// -- The camera's side of it --
// Walls, floors and ceilings hold the camera on the player's side. Anything smaller is left to fade (load-field.js):
// a camera that jumps for every lamp post is worse than a lamp post.

/** As wide as this, a solid is a wall. */
const WALL_ACROSS = 7;
/** A solid's sides are felt this far out, so the camera never scrapes along them. */
const WALL_SKIN = 0.9;
/** The camera stops this far short of what it would have hit. */
const VIEW_GAP = 1.1;
const NOWHERE = { x: 0, y: 0, z: 0 };

/** Whether a solid this wide, deep and tall is part of a room and not something standing in it. */
export const isWall = (/** @type {number} */ w, /** @type {number} */ d, /** @type {number} */ h) => (w > d ? w : d) >= WALL_ACROSS && (h > 5 || (w < d ? w : d) >= WALL_ACROSS);

/**
 * Where the line a → a + d enters a box, 0..1, or 1 for never. From inside the box's skin only the box itself counts.
 * @param {number} ax @param {number} ay @param {number} az @param {number} dx @param {number} dy @param {number} dz
 * @param {number} x0 @param {number} x1 @param {number} y0 @param {number} y1 @param {number} z0 @param {number} z1
 */
export function enterBox(ax, ay, az, dx, dy, dz, x0, x1, y0, y1, z0, z1, skin = WALL_SKIN) {
  if (skin && ax > x0 - skin && ax < x1 + skin && ay > y0 - skin && ay < y1 + skin && az > z0 - skin && az < z1 + skin) skin = 0;
  let near = -1;
  let far = 1;
  for (let i = 0; i < 3; i++) {
    const a = i === 0 ? ax : i === 1 ? ay : az;
    const d = i === 0 ? dx : i === 1 ? dy : dz;
    const lo = (i === 0 ? x0 : i === 1 ? y0 : z0) - skin;
    const hi = (i === 0 ? x1 : i === 1 ? y1 : z1) + skin;
    if (d < 1e-6 && d > -1e-6) {
      if (a < lo || a > hi) return 1;
      continue;
    }
    const u = (lo - a) / d;
    const w = (hi - a) / d;
    if (u < w) { if (u > near) near = u; if (w < far) far = w; } else { if (w > near) near = w; if (u < far) far = u; }
    if (near > far) return 1;
  }
  return near >= 0 ? near : 1; // behind us, or we're in it
}

/** @type {Set<{ minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number }>} */
const indoors = new Set();
/** A room with ways out: while you're in it the camera would rather be too, and not hang back in the doorway. @param {{ minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number }} b */
export function addRoom(b) {
  indoors.add(b);
  return () => indoors.delete(b);
}

/** How much of the way from `a` to (x, y, z) is still in the room `a` is in, 0..1. @param {{ x: number, y: number, z: number }} a */
export function roomClear(a, x, y, z) {
  let best = 1;
  for (const b of indoors) {
    if (a.x < b.minX || a.x > b.maxX || a.z < b.minZ || a.z > b.maxZ || a.y < b.minY || a.y > b.maxY) continue;
    if (x > b.maxX) best = Math.min(best, (b.maxX - a.x) / (x - a.x));
    if (x < b.minX) best = Math.min(best, (b.minX - a.x) / (x - a.x));
    if (z > b.maxZ) best = Math.min(best, (b.maxZ - a.z) / (z - a.z));
    if (z < b.minZ) best = Math.min(best, (b.minZ - a.z) / (z - a.z));
    if (y > b.maxY) best = Math.min(best, (b.maxY - a.y) / (y - a.y));
  }
  return best;
}

/** How much of the way from `a` to (x, y, z) a camera can back off before a wall, 0..1. @param {{ x: number, y: number, z: number }} a */
export function viewClear(a, x, y, z) {
  const far = Math.hypot(x - a.x, y - a.y, z - a.z);
  if (far < 0.01) return 1;
  NOWHERE.x = x;
  NOWHERE.y = y;
  NOWHERE.z = z;
  let best = 1;
  for (const p of walls) {
    const seen = /** @type {NonNullable<SurfaceProvider['sight']>} */ (p.sight)(a, NOWHERE);
    if (seen < best) best = seen;
  }
  return best < 1 ? Math.max(0, best - VIEW_GAP / far) : 1;
}
