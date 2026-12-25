// @ts-check
/**
 * What happens when you wire a house up. The same answer on every machine for the same build.
 *
 * A few rules, and the interesting part is where they meet:
 *   1. Cable joins machines into a circuit. A circuit shares what it makes among everything that asks; too little and
 *      everything on it dims together. Lights fixed to the house take power from any circuit close by.
 *   2. Running things get warm, and warmth reaches whatever is near. Too hot, and a machine slows down.
 *   3. Moving air cools, but only if it can get outside. Water soaks heat up. A heat engine turns heat into power.
 *   4. Sun and wind want open sky; wind and signal want height.
 *   5. Some things like each other's company, and do more side by side.
 *   6. Two antennas that can hear each other join their houses, and spare power crosses the street.
 */
import { BY_KEY, PIECES, Structure, insideSolid, isComponent, rotate, unrotate } from './pieces.js';

/** make / need: power. heat: warmth when running. cool: warmth taken away, within `far` units. fixed: takes power from the house. */
const TRAITS = /** @type {Record<string, { make?: number, need?: number, heat?: number, cool?: number, far?: number, fixed?: boolean, light?: number, likes?: string[] }>} */ ({
  generator: { make: 4, heat: 2.4 },
  battery: { heat: 0.2, likes: ['solar', 'turbine'] },
  solar: { make: 3 },
  turbine: { make: 1 },
  'heat-engine': { cool: 1.6, far: 12, likes: ['tank', 'server', 'generator'] },
  screen: { need: 1, heat: 0.4, light: 0.5, likes: ['server', 'arcade'] },
  server: { need: 2, heat: 3, likes: ['screen', 'antenna', 'core'] },
  fan: { need: 0.6, cool: 3.2, far: 15 },
  duct: {},
  antenna: { need: 1, heat: 0.2, likes: ['server', 'telescope'] },
  tank: { cool: 1.6, far: 11 },
  radiator: { cool: 1, far: 12, likes: ['kettle', 'garden-bed'] },
  lamp: { need: 0.4, heat: 0.1, light: 1 },
  pendant: { need: 0.3, fixed: true, light: 1 },
  sconce: { need: 0.2, fixed: true, light: 0.75 },
  neon: { need: 0.2, fixed: true, light: 0.6 },
  'panel-light': { need: 0.4, fixed: true, light: 1.1 },
  bollard: { need: 0.1, fixed: true, light: 0.5 },
  socket: {},
  speaker: { need: 0.6, heat: 0.2, likes: ['synth', 'arcade'] },
  synth: { need: 0.6, heat: 0.3, likes: ['speaker', 'neon'] },
  arcade: { need: 1.2, heat: 0.8, light: 0.4, likes: ['speaker', 'neon', 'screen'] },
  workbench: { need: 0.6, heat: 0.3, likes: ['server', 'kettle'] },
  kettle: { need: 0.5, heat: 0.6, likes: ['workbench', 'fridge'] },
  fridge: { need: 0.6, heat: 1, light: 0.1, likes: ['kettle'] },
  'garden-bed': { need: 0.2, cool: 0.5, far: 9, light: 0.35, likes: ['tank', 'radiator', 'fan'] },
  aquarium: { need: 0.4, cool: 0.4, far: 8, light: 0.5, likes: ['tank', 'garden-bed'] },
  telescope: { need: 0.2, likes: ['antenna'] },
  core: { need: 3, heat: 1, light: 1.2, likes: ['server', 'antenna', 'synth', 'garden-bed', 'heat-engine'] },
});
/** By piece type, for quick reading. @type {Record<number, (typeof TRAITS)[string] & { key: string }>} */
export const COMPONENTS = Object.fromEntries(Object.entries(TRAITS).map(([key, t]) => [BY_KEY[key].id, { key, ...t }]));

/** How far a circuit reaches through the walls to fixed lights, and how far company counts. */
const HOUSE_REACH = 30;
const NEAR = 14;
const WARMTH_REACH = 16;
/** Warmer than this and machines slow down. */
const HOT = 4.2;
/** Distance a signal of strength 1 carries. */
const SIGNAL_REACH = 75;

/**
 * @typedef {{ slot: number, key: string, x: number, y: number, z: number, level: number, heat: number, make: number, need: number, net: number, company: number, air: boolean, sky: boolean }} Part
 * @typedef {{ x: number, z: number, spare: number, signal: number }} Neighbor  position from this lot's centre
 * @typedef {{ parts: Map<number, Part>, make: number, need: number, spare: number, signal: number, life: number, links: number[], lights: number }} Power
 */

/**
 * @param {import('./pieces.js').Build | Structure} build @param {Neighbor[]} [neighbors]
 * @param {{ night?: boolean, wires?: number[][], off?: Set<number> }} [o]
 * @returns {Power}
 */
export function scorePower(build, neighbors = [], { night = false, wires = /** @type {any} */ (build).wires ?? [], off } = {}) {
  const { pieces } = build;
  /** @type {Part[]} */
  const parts = [];
  /** @type {Map<number, Part>} */
  const bySlot = new Map();
  pieces.forEach((p, slot) => {
    if (!p || !isComponent(p.t)) return;
    const c = rotate(p.turn, ...(/** @type {[number, number, number]} */ (PIECES[p.t].centre)));
    const part = { slot, key: COMPONENTS[p.t].key, x: p.x + c[0], y: p.y + c[1], z: p.z + c[2], level: 0, heat: 0, make: 0, need: off?.has(slot) ? 0 : COMPONENTS[p.t].need ?? 0, net: -1, company: 0, air: false, sky: false };
    parts.push(part);
    bySlot.set(slot, part);
  });
  const out = { parts: bySlot, make: 0, need: 0, spare: 0, signal: 0, life: 0, links: /** @type {number[]} */ ([]), lights: 0 };
  if (!parts.length) return out;
  const traits = (/** @type {Part} */ p) => TRAITS[p.key];
  const gap = (/** @type {Part} */ a, /** @type {Part} */ b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  // Circuits.
  const root = new Map(parts.map((p) => [p.slot, p.slot]));
  const find = (/** @type {number} */ s) => {
    while (root.get(s) !== s) s = /** @type {number} */ (root.get(s));
    return s;
  };
  for (const [a, b] of wires) if (root.has(a) && root.has(b)) root.set(find(a), find(b));
  const wired = new Set(wires.flatMap(([a, b]) => (root.has(a) && root.has(b) ? [a, b] : [])));
  for (const p of parts) p.net = find(p.slot);
  const makers = new Set(parts.filter((p) => traits(p).make || p.key === 'heat-engine').map((p) => p.net));
  for (const p of parts) {
    if (!traits(p).fixed || wired.has(p.slot)) continue;
    let best = HOUSE_REACH;
    for (const q of parts) {
      if (traits(q).fixed || !makers.has(q.net) || !(wired.has(q.slot) || traits(q).make)) continue;
      const d = gap(p, q);
      if (d < best) { best = d; p.net = q.net; }
    }
  }

  // Path lights hand it on, one to the next.
  for (let round = 0; round < 6; round++) {
    for (const p of parts) {
      if (p.key !== 'bollard' || makers.has(p.net)) continue;
      const lit = parts.find((q) => q.key === 'bollard' && makers.has(q.net) && gap(p, q) < HOUSE_REACH);
      if (lit) p.net = lit.net;
    }
  }

  // Air and sky.
  const open = openings(build);
  for (const p of parts) {
    if (!['solar', 'turbine', 'antenna', 'fan', 'duct', 'telescope'].includes(p.key)) continue;
    const top = p.key === 'fan' || p.key === 'duct' ? 0 : PIECES[/** @type {import('./pieces.js').Piece} */ (pieces[p.slot]).t].half[1];
    p.sky = open(p.slot, p.x, p.y + top + 0.5, p.z, 0, 1, 0, 60);
    p.air = p.sky || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => open(p.slot, p.x, p.y + 0.6, p.z, dx, 0, dz, 64));
  }
  // A duct carries outside air to a fan that can't reach it.
  for (const p of parts) if (p.key === 'fan' && !p.air) p.air = parts.some((d) => d.key === 'duct' && d.air && gap(p, d) < NEAR);

  const near = (/** @type {Part} */ p, /** @type {string} */ key, reach = NEAR) => parts.some((q) => q !== p && q.key === key && gap(p, q) < reach);

  // Power needs heat to be known and heat needs power, so go round a few times; it settles.
  const linked = new Set();
  for (const p of parts) p.level = 1;
  for (let round = 0; round < 5; round++) {
    for (const p of parts) {
      let warm = 0;
      for (const q of parts) {
        const { heat = 0, cool = 0, far = 0 } = traits(q);
        const d = q === p ? 0 : gap(p, q);
        if (heat && d < WARMTH_REACH) warm += heat * q.level * (1 - d / WARMTH_REACH);
        if (cool && d < far && q !== p) warm -= cool * (q.key === 'fan' ? q.level * (q.air ? 1 : 0.2) : 1) * (1 - (d / far) ** 2);
      }
      p.heat = Math.max(0, warm);
    }
    /** @type {Map<number, { make: number, need: number, stored: boolean, green: boolean }>} */
    const nets = new Map();
    for (const p of parts) {
      let n = nets.get(p.net);
      if (!n) nets.set(p.net, (n = { make: 0, need: 0, stored: false, green: false }));
      const strain = p.heat > HOT ? 1 / (1 + (p.heat - HOT) / 3) : 1;
      p.make = 0;
      if (off?.has(p.slot)) continue;
      if (p.key === 'generator') p.make = 4 * strain;
      if (p.key === 'solar' && p.sky) p.make = night ? 0 : 3;
      if (p.key === 'turbine' && p.sky) p.make = Math.min(5, 1 + p.y / 16);
      if (p.key === 'heat-engine') p.make = Math.min(4, p.heat * 0.8) * (near(p, 'tank') ? 1.4 : 1);
      if (p.key === 'battery') n.stored = true;
      if (p.key === 'solar' || p.key === 'turbine') n.green = true;
      n.make += p.make;
      n.need += p.need;
    }
    // A battery saves the day for the night, and takes the edge off anything else.
    for (const n of nets.values()) if (n.stored) n.make += n.green ? 2.5 : 0.6;
    if (round === 4) {
      for (const n of nets.values()) {
        out.make += n.make;
        out.need += n.need;
        if (n.make > 0) out.spare += Math.max(0, n.make - n.need);
      }
    }
    // Houses in earshot: the circuit holding the antenna gets a share of what they don't use.
    for (const a of parts) {
      if (a.key !== 'antenna' || a.level < 0.15 || !a.sky) continue;
      const servers = parts.filter((q) => q.key === 'server' && q.net === a.net).reduce((s, q) => s + q.level, 0);
      const strength = a.level * (0.7 + a.y / 30 + servers * 0.5 + a.company * 0.2);
      out.signal = Math.max(out.signal, strength);
      const n = /** @type {{ make: number }} */ (nets.get(a.net));
      neighbors.forEach((o, i) => {
        if (o.signal <= 0 || (strength + o.signal) * SIGNAL_REACH < Math.hypot(a.x - o.x, a.z - o.z)) return;
        linked.add(i);
        n.make += 0.5 + Math.min(4, o.spare) * 0.5;
      });
    }
    for (const p of parts) {
      const n = /** @type {{ make: number, need: number }} */ (nets.get(p.net));
      const strain = p.heat > HOT ? 1 / (1 + (p.heat - HOT) / 3) : 1;
      const share = n.make <= 0 ? 0 : n.need > 0 ? Math.min(1, n.make / n.need) : 1;
      p.level = off?.has(p.slot) ? 0 : share * (p.key === 'lamp' || traits(p).fixed ? 1 : strain);
    }
    for (const p of parts) p.company = company(p, parts, gap);
  }
  out.links = [...linked];
  for (const p of parts) {
    if (traits(p).light) out.lights += /** @type {number} */ (traits(p).light) * p.level;
    out.life += p.level * (p.key === 'core' ? 1 + new Set(parts.filter((q) => q.net === p.net && q.level > 0.5).map((q) => q.key)).size * 0.5 : 1) * (1 + p.company * 0.5);
  }
  return out;
}

/** How many different good neighbors a machine has, running and close. @param {Part} p @param {Part[]} parts @param {(a: Part, b: Part) => number} gap */
function company(p, parts, gap) {
  const likes = TRAITS[p.key].likes;
  if (!likes || p.level < 0.15) return 0;
  const met = new Set();
  for (const q of parts) if (q !== p && likes.includes(q.key) && (q.level > 0.15 || q.key === 'tank') && gap(p, q) < NEAR) met.add(q.key);
  // Plants want light and a little warmth too.
  if (p.key === 'garden-bed') {
    if (parts.some((q) => TRAITS[q.key].light && q.level > 0.4 && q !== p && gap(p, q) < NEAR)) met.add('light');
    if (p.heat > 0.6 && p.heat < 3) met.add('warmth');
  }
  return Math.min(3, met.size);
}

/** A ray walker: is the way clear from here for `far` units? Glass lets nothing through but light. @param {import('./pieces.js').Build | Structure} build */
function openings(build) {
  /** @type {Structure | null} */
  let structure = build instanceof Structure ? build : null;
  const q = { t: BY_KEY.socket.id, m: 1, x: 0, y: 0, z: 0, turn: 0, tint: 0 };
  const l = [0, 0, 0];
  return (/** @type {number} */ self, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ dx, /** @type {number} */ dy, /** @type {number} */ dz, /** @type {number} */ far) => {
    structure ??= new Structure(build.pieces);
    let clear = 0;
    let cell = '';
    /** @type {number[]} */
    let around = [];
    for (let d = 1; d <= far; d += 0.9) {
      const px = x + dx * d;
      const py = y + dy * d;
      const pz = z + dz * d;
      const now = `${Math.floor(px / 4)},${Math.floor(py / 4)},${Math.floor(pz / 4)}`;
      if (now !== cell) {
        cell = now;
        Object.assign(q, { x: px, y: py, z: pz });
        around = [...structure.near(q)].filter((i) => i !== self && !PIECES[/** @type {any} */ (structure).pieces[i].t].loose);
      }
      for (const i of around) {
        const p = /** @type {import('./pieces.js').Piece} */ (structure.pieces[i]);
        unrotate(p.turn, px - p.x, py - p.y, pz - p.z, l);
        if (insideSolid(PIECES[p.t], l[0], l[1], l[2], 0.1)) return false;
      }
      clear = d;
    }
    return clear > 0;
  };
}
