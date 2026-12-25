import { LAMP_REACH, PAIR, RING, RING_MS, aboutPole, isNight, starAngle } from '../../public/shared/wonder.js';
import { lampOf, segmentAt } from '../../public/shared/land.js';

/**
 * What the world notices about people who aren't asking it for anything: who has stopped, where, facing what.
 * It only reads what movement and signals already say; there are no messages to send it, so nothing to forge.
 *
 * Server → client: welcome.wonder { away, now, stars, shades } · wonder {pairs, ring, perch} · wonder_star {stars} · wonder_shade {lot, list}
 */

const TICK_MS = 500;
const HOUR = 3_600_000;
const MAX_STARS = 90;
const MAX_SHADED = 400;
/** Arms out this long before anything else takes an interest, alone and touching someone. */
const PERCH_MS = 30_000;
const PERCH_LINKED_MS = 15_000;
const STAR_MS = 7_000;
const SHADE_MS = 8_000;
const SHADES_KEPT = 2;

const round = (v) => Math.round(v * 100) / 100;

/** @typedef {{ at: number, who: string, p: number[][] }} Star p: directions on the sky, in the order they're joined */
/** @typedef {{ x: number, z: number, ry: number, arms: 0 | 1, at: number, pid: string }} Shade x, z: from the lamp */

export function register(hub) {
  const store = hub.openStore('wonder', { stars: /** @type {Star[]} */ ([]), shades: /** @type {Record<string, Shade[]>} */ ({}) });
  const { stars, shades } = store.data;
  let now = { pairs: [], ring: null, perch: {} };
  let told = JSON.stringify(now);

  const publicStar = ({ at, p }) => ({ at, p });
  const publicShades = (lot) => shades[lot].map(({ x, z, ry, arms }) => [x, z, ry, arms]);

  /** Milliseconds this person has stood where they are, looking the same way. */
  function stillFor(c, t) {
    const s = c.still;
    if (!s || c.moving || c.flags || Math.hypot(c.x - s.x, c.z - s.z) > 0.7 || Math.abs(c.y - s.y) > 0.7 || Math.abs(Math.sin((c.ry - s.ry) / 2)) > 0.12) {
      c.still = { x: c.x, y: c.y, z: c.z, ry: c.ry, at: t };
      return 0;
    }
    return t - s.at;
  }

  const looksAt = (a, b) => {
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return (Math.sin(a.ry) * (b.x - a.x) + Math.cos(a.ry) * (b.z - a.z)) / d > 0.86;
  };

  /** Two people who have been looking at each other for a while. */
  function findPairs(still) {
    const list = still.filter((c) => c.stillMs > PAIR.stillMs && !c.signalAt).sort((a, b) => a.x - b.x);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length && list[j].x - list[i].x < PAIR.max; j++) {
        const [a, b] = [list[i], list[j]];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < PAIR.min || d > PAIR.max || Math.abs(a.y - b.y) > 4 || !looksAt(a, b) || !looksAt(b, a)) continue;
        out.push([round((a.x + b.x) / 2), round((a.z + b.z) / 2)]);
      }
    }
    return out;
  }

  // -- The forty stones --

  let ring = { closeAt: 0, fall: 0, back: 0 };

  function onTheStones(t) {
    /** @type {Set<number>} */
    const held = new Set();
    let people = 0;
    for (const c of hub.clients.values()) {
      if (!c.signalAt || c.y > 4) continue;
      const dx = c.x - RING.x;
      const dz = c.z - RING.z;
      const d = Math.hypot(dx, dz);
      if (Math.abs(d - RING.r) > RING.near) continue;
      // In someone's footprints, whichever way round.
      if (Math.abs(Math.sin(c.ry) * dx + Math.cos(c.ry) * dz) / d < 0.6) continue;
      people++;
      held.add((Math.round((Math.atan2(dz, dx) / (Math.PI * 2)) * RING.slots) + RING.slots) % RING.slots);
    }
    const enough = people >= 2;
    if (ring.fall) {
      if (!ring.back && (!enough || t > ring.fall + RING_MS.hold)) ring.back = t;
      if (ring.back && t > ring.back + RING_MS.rest) ring = { closeAt: 0, fall: 0, back: 0 };
    } else if (!enough) ring.closeAt = 0;
    else if (!ring.closeAt) ring.closeAt = t;
    else if (t > ring.closeAt + RING_MS.close) ring.fall = t;
    return held.size || (ring.fall && (!ring.back || t < ring.back + 8_000)) ? { held: [...held].sort((a, b) => a - b), ...ring } : null;
  }

  // -- Overhead --

  const inRing = (c) => Math.abs(Math.hypot(c.x - RING.x, c.z - RING.z) - RING.r) < RING.near;

  /** People in a row, end to end, so the line between them doesn't cross itself. */
  function inOrder(people) {
    const left = [...people];
    const mid = { x: left.reduce((n, c) => n + c.x, 0) / left.length, z: left.reduce((n, c) => n + c.z, 0) / left.length };
    const far = (c) => Math.hypot(c.x - mid.x, c.z - mid.z);
    left.sort((a, b) => far(b) - far(a));
    const row = [left.shift()];
    while (left.length) {
      const end = row[row.length - 1];
      left.sort((a, b) => Math.hypot(a.x - end.x, a.z - end.z) - Math.hypot(b.x - end.x, b.z - end.z));
      row.push(left.shift());
    }
    return { row, mid };
  }

  function hang(people, t) {
    const { row, mid } = inOrder(people);
    // Hand, head, hands, head, hand.
    const half = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, up: 0 });
    const last = row.length - 1;
    const marks = [half(row[0], row[1], -0.5)];
    row.forEach((c, i) => marks.push({ x: c.x, z: c.z, up: 0.05 }, i < last ? half(c, row[i + 1], 0.5) : half(c, row[i - 1], -0.5)));
    const reach = Math.max(...marks.map((c) => Math.hypot(c.x - mid.x, c.z - mid.z)));
    const scale = Math.min(0.017, 0.3 / reach);
    // Low over whatever the first of them is looking at.
    const { ry } = row[0];
    const f = [Math.sin(ry) * 0.9135, 0.4067, Math.cos(ry) * 0.9135];
    const r = [-Math.cos(ry), 0, Math.sin(ry)];
    const u = [-Math.sin(ry) * 0.4067, 0.9135, -Math.cos(ry) * 0.4067];
    const turn = starAngle(t);
    const p = marks.map((c) => {
      const dx = c.x - mid.x;
      const dz = c.z - mid.z;
      const a = (dx * r[0] + dz * r[2]) * scale;
      const b = (dx * Math.sin(ry) + dz * Math.cos(ry)) * scale + c.up;
      const v = [0, 1, 2].map((i) => f[i] + r[i] * a + u[i] * b);
      const l = Math.hypot(...v);
      return aboutPole(v.map((n) => n / l), turn).map((n) => Math.round(n * 1e4) / 1e4);
    });
    const who = row.map((c) => c.profile.pid).sort().join();
    // The same people have one between them. It moves to wherever they last stood.
    const before = stars.findIndex((s) => s.who === who);
    if (before >= 0) stars.splice(before, 1);
    const star = { at: t, who, p };
    stars.push(star);
    if (stars.length > MAX_STARS) stars.shift();
    store.save();
    hub.broadcast({ type: 'wonder_star', stars: stars.map(publicStar) });
  }

  function lookUp(t) {
    if (!isNight(t)) return;
    const seen = new Set();
    for (const c of hub.clients.values()) {
      if (!c.signalAt) { c.hung = false; continue; }
      if (seen.has(c) || c.hung || t - c.signalAt < STAR_MS || inRing(c)) continue;
      const people = hub.land.chain(c).slice(0, 24);
      for (const p of people) seen.add(p);
      if (people.length < 2 || people.some((p) => t - p.signalAt < STAR_MS || p.hung)) continue;
      for (const p of people) p.hung = true;
      hang(people, t);
    }
  }

  // -- Under the lamps --

  function rememberShade(c, t) {
    const lot = segmentAt(c.x, c.z);
    const lamp = lot >= 0 && hub.land.lots[lot] ? lampOf(lot) : null;
    const near = lamp && c.y < 4 && Math.hypot(c.x - lamp.x, c.z - lamp.z) < LAMP_REACH;
    if (near && c.stillMs > SHADE_MS) {
      // Arms out counts for as long as they stay put.
      const same = c.shade?.lot === lot && Math.hypot(c.x - lamp.x - c.shade.x, c.z - lamp.z - c.shade.z) < 1;
      c.shade = { lot, x: round(c.x - lamp.x), z: round(c.z - lamp.z), ry: round(c.ry % (Math.PI * 2)), arms: c.signalAt || (same && c.shade.arms) ? 1 : 0, at: t, pid: c.profile.pid };
    } else if (c.shade && (!lamp || lot !== c.shade.lot || Math.hypot(c.x - lamp.x - c.shade.x, c.z - lamp.z - c.shade.z) > 13)) leaveShade(c);
  }

  function leaveShade(c) {
    const { lot, ...shade } = c.shade;
    c.shade = null;
    shades[lot] = [...(shades[lot] ?? []).filter((s) => s.pid !== shade.pid && Math.hypot(s.x - shade.x, s.z - shade.z) > 1.6), shade].slice(-SHADES_KEPT);
    const lotsKept = Object.keys(shades);
    if (lotsKept.length > MAX_SHADED) delete shades[lotsKept.sort((a, b) => shades[a].at(-1).at - shades[b].at(-1).at)[0]];
    store.save();
    hub.broadcast({ type: 'wonder_shade', lot, list: publicShades(lot) });
  }

  // -- Every half second --

  hub.every(TICK_MS, () => {
    if (!hub.clients.size) return;
    const t = hub.now();
    const still = [];
    const perch = {};
    const day = !isNight(t);
    for (const c of hub.clients.values()) {
      c.stillMs = stillFor(c, t);
      rememberShade(c, t);
      if (c.stillMs) still.push(c);
      if (!c.signalAt || !day) { c.perchAt = 0; continue; }
      if (!c.perchAt) {
        const held = Math.min(c.stillMs, t - c.signalAt);
        if (held > PERCH_MS || (held > PERCH_LINKED_MS && hub.land.chain(c).length > 1)) c.perchAt = t;
      } else if (!c.stillMs) c.perchAt = 0;
      if (c.perchAt) perch[c.id] = c.perchAt;
    }
    lookUp(t);
    now = { pairs: findPairs(still), ring: onTheStones(t), perch };
    const s = JSON.stringify(now);
    if (s === told) return;
    told = s;
    hub.broadcast({ type: 'wonder', ...now });
  });

  hub.onJoin((client, welcome) => {
    const { lastSeen } = client.profile;
    const gone = lastSeen ? hub.now() - lastSeen : 0;
    welcome.wonder = {
      away: gone < 20 * HOUR ? 0 : Math.max(1, Math.floor(gone / (24 * HOUR))),
      now,
      stars: stars.map(publicStar),
      shades: Object.keys(shades).map((lot) => [Number(lot), publicShades(lot)]),
    };
  });
  hub.onLeave((client) => { if (client.shade) leaveShade(client); });
}
