// @ts-check
/**
 * World surfaces the player can stand on. Features register providers; the
 * player controller asks "what's under my feet?" and "am I inside a wall?".
 *
 * @typedef {Object} SurfaceProvider
 * @property {(x: number, z: number, y: number) => number} [heightAt]
 *   Top of the highest surface at (x, z) that is at or below `y`; -Infinity for none.
 *   `y` already includes step-up tolerance.
 * @property {(pos: import('three').Vector3, radius: number, height: number) => void} [resolve]
 *   Push `pos` (feet) out of solid walls, in place.
 * @property {(pos: import('three').Vector3, delta: number) => void} [carry]
 *   Called each frame while this provider's surface is what the player stands on
 *   (moving platforms: apply this frame's platform motion to `pos`).
 * @property {(x: number, y: number, z: number) => boolean} [blocks]
 *   Whether a camera at this point would be inside something. Leave out thin or low things.
 */

/** Ledges up to this tall are walked onto without jumping. */
export const STEP_UP = 2.2;

/** @type {Set<SurfaceProvider>} */
const providers = new Set();

/** @param {SurfaceProvider} p @returns {() => void} unregister */
export function addSurface(p) {
  providers.add(p);
  return () => providers.delete(p);
}

const hit = { y: -Infinity, provider: /** @type {SurfaceProvider | null} */ (null) };

/**
 * Highest walkable surface at or below `y + STEP_UP`. Returns a shared object — read it immediately.
 * @param {number} x @param {number} z @param {number} y
 */
export function surfaceBelow(x, z, y) {
  hit.y = -Infinity;
  hit.provider = null;
  const probe = y + STEP_UP;
  for (const p of providers) {
    if (!p.heightAt) continue;
    const h = p.heightAt(x, z, probe);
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
  return addSurface({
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
  return addSurface({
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

/** How much of the way from `a` to (x, y, z) a camera can back off before it hits a wall, 0..1. @param {{ x: number, y: number, z: number }} a */
export function viewClear(a, x, y, z) {
  const steps = Math.ceil(Math.hypot(x - a.x, y - a.y, z - a.z) / 1.5);
  for (let i = 2; i <= steps; i++) {
    const t = i / steps;
    for (const p of providers) {
      if (p.blocks?.(a.x + (x - a.x) * t, a.y + (y - a.y) * t, a.z + (z - a.z) * t)) return (i - 1) / steps;
    }
  }
  return 1;
}
