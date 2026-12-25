/**
 * The film, shot by shot. `cam` keys are [seconds, eye x, y, z, look x, y, z, field of view], relative to what `setup` returns.
 */
import { open } from './play.mjs';

/** Worlds saved from real play: a plot with a big home on it, and the same plot empty. */
const DATA = process.env.FILM_DATA;
const lot = (/** @type {any} */ g) => g.eval(async () => {
  const { home } = await import('/modules/land.js');
  return (await import('/shared/land.js')).LOTS[home.lot];
});
const ward = async (/** @type {any} */ g, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
  await g.tp(1500, 0.4, 300, Math.PI);
  for (let k = 0; k < 24; k++) {
    await g.run(0.5, 1 / 30, 'none');
    await g.wait(150);
    if (await g.eval(() => !!window.__vibe.state.scene.getObjectByName('ward-head'))) break;
  }
  await g.tp(x, y, z, Math.PI);
  await g.run(1.5, 1 / 30, 'none');
};
/** The dance floor, `bars` after a build began. */
const room = (/** @type {any} */ g, /** @type {number} */ bars) => g.eval(async (/** @type {number} */ b) => {
  const c = await import('/modules/regions/club.js');
  const n = await import('/modules/net.js');
  c.room.e = 0;
  c.room.buildAt = n.serverNow() - b * 2000;
}, bars);
const lamp = (/** @type {any} */ g) => g.eval(async () => {
  const { home } = await import('/modules/land.js');
  const l = await import('/shared/land.js');
  return l.lampOf(home.lot);
});

// -- The race round the lamp --

/** Where a sprinter goes, out on the right and back on the left: [x, local v]. */
const TRACK = [[6, 330], [6, 400], [0, 470], [-1, 535], [3, 566], [13, 566], [13, 545], [3, 470], [0, 400], [-2, 330], [-3, 236]];
/**
 * Up to him, through what he says, and then `seconds` into the race.
 * `look` runs in the page every frame: (camera, him, you, t, tall) => void, in local coordinates.
 */
async function legs(/** @type {any} */ g, /** @type {{ seconds?: number, talk?: boolean, stand?: number[], level?: boolean, look: string }} */ { seconds = 0, talk = true, stand = [6, 253], level = false, look }) {
  await g.press('ArrowUp');
  await g.run(5, 1 / 30, 'none');
  await g.eval(async () => { const s = await import('/modules/story.js'); s.setFlag('head_1'); s.setFlag('cold_met'); });
  g.mid = await g.eval(async () => { const p = await import('/modules/regions/cold-storage-plan.js'); return [p.CX, p.CZ]; });
  const [cx, cz] = g.mid;
  await g.tp(cx + 1, 5, cz + 256, Math.PI);
  for (let k = 0; k < 40; k++) {
    await g.run(0.5, 1 / 30, 'none');
    await g.wait(150);
    if (await g.eval(() => !!window.__vibe.state.scene.getObjectByName('sol-small-head'))) break;
  }
  if (talk) {
    for (let k = 0; k < 9; k++) {
      await g.press('KeyE');
      await g.run(1.2, 1 / 30, 'none');
      if (await g.eval(async () => (await import('/modules/story.js')).flag('head_legs'))) break;
    }
  }
  await g.tp(cx + stand[0], 5, cz + stand[1], 0);
  await g.look(Math.PI, 0.1);
  await g.run(1.5, 1 / 30, 'none');
  g.leg = 0;
  if (seconds) {
    await g.page.keyboard.down('ShiftLeft');
    await g.page.keyboard.down('ArrowUp');
    for (let t = 0; t < seconds; t += 1 / 15) { await chase(g); await g.run(1 / 15, 1 / 30, 'none'); }
  }
  if (level) {
    // Shoulder to shoulder, as it is now and then.
    const him = await g.eval(async () => { const p = (await import('/modules/npc.js')).npcById('sol').group.position; return [p.x, p.y, p.z]; });
    await g.tp(him[0] + 11, him[1], him[2] - 5, 0);
    for (let k = 0; k < 3; k++) { await chase(g); await g.run(1 / 15, 1 / 30, 'none'); }
  }
  await g.eval(async ([code, tall, cx, cz]) => {
    const sol = (await import('/modules/npc.js')).npcById('sol');
    const f = (window.__film = { t: 0 });
    const aim = new Function('c', 'him', 'you', 't', 'tall', 'keep', code);
    const keep = {};
    window.__vibe.state.cameraOverride = (/** @type {any} */ c) => {
      const local = (/** @type {any} */ p) => ({ x: p.x - cx, y: p.y, v: p.z - cz });
      const o = aim(c, local(sol.group.position), local(window.__vibe.state.player.position), f.t, tall, keep);
      c.position.set(cx + o[0], o[1], cz + o[2]);
      c.lookAt(cx + o[3], o[4], cz + o[5]);
      c.fov = o[6];
      if (!sol.goal) sol.watching = c.position; // he talks to whoever is filming
      c.updateProjectionMatrix();
    };
  }, [look, g.tall, cx, cz]);
}
async function chase(/** @type {any} */ g) {
  const p = await g.at();
  const [cx, cz] = g.mid;
  while (g.leg < TRACK.length - 1 && Math.hypot(cx + TRACK[g.leg][0] - p.x, cz + TRACK[g.leg][1] - p.z) < 7) g.leg++;
  const [x, v] = TRACK[g.leg];
  await g.look(Math.atan2(cx + x - p.x, cz + v - p.z) + Math.PI);
}
const RACE = { query: 'ref=x&time=0.3&weather=clear' };

/** @type {Record<string, any>} */
export const shots = {
  /** The very large one, then the small one. */
  'run-face': {
    ...RACE, seconds: 4,
    setup: (g) => legs(g, { talk: false, stand: [60, 235], look: `
      if (t < 1.8) return [30, 22, 770 - t * 14, 0, tall ? 330 : 345, 0, tall ? 72 : 56];
      return [him.x + 3, 7.5, him.v + 27 - t * 1.6, him.x + 1, him.y + (tall ? 7 : 6.4), him.v, tall ? 46 : 36];` }),
  },
  'run-talk': {
    ...RACE, seconds: 2.4,
    setup: (g) => legs(g, { stand: [22, 236], look: `return [him.x + (tall ? 2.4 : 4) - t * 0.3, 12.5, him.v + (tall ? 14 : 12) - t * 0.5, him.x + (tall ? 0 : -1.2), 12.6, him.v, 40];` }),
  },
  /** Close, running backwards in front of him. */
  'run-near': {
    ...RACE, seconds: 2.6, each: chase,
    setup: (g) => legs(g, { stand: [9, 226], seconds: 2.2, look: `
      keep.x ??= him.x; keep.x += (him.x - keep.x) * 0.3; keep.y ??= him.y; keep.y += (him.y - keep.y) * 0.2;
      return [keep.x - (tall ? 4 : 6), keep.y + 7.5, him.v + (tall ? 17 : 14), keep.x - (tall ? 0.4 : 1), keep.y + (tall ? 7.8 : 7.6), him.v, tall ? 56 : 46];` }),
  },
  'run-go': {
    ...RACE, seconds: 4.2, each: chase,
    setup: (g) => legs(g, { stand: [7, 221], seconds: 1.5, level: true, look: `
      const v = (him.v + you.v) / 2; keep.v ??= v; keep.v += (v - keep.v) * 0.35; keep.x ??= 0; keep.x += ((him.x + you.x) / 2 - keep.x) * 0.12;
      return [keep.x - 3, him.y + 3.6, keep.v + (tall ? 34 : 27), keep.x, him.y + (tall ? 14 : 9), keep.v, tall ? 62 : 50];` }),
  },
  'run-side': {
    ...RACE, seconds: 3.2, each: chase,
    setup: (g) => legs(g, { stand: [7, 226], seconds: 2.4, look: `
      keep.v ??= him.v; keep.v += (him.v + 1 - keep.v) * 0.35; keep.x ??= him.x; keep.x += (him.x - keep.x) * 0.2; keep.y ??= him.y; keep.y += (him.y - keep.y) * 0.2;
      return [keep.x - (tall ? 19 : 17), keep.y + 6.5, keep.v + 6, keep.x, keep.y + 6.3, keep.v + 3, tall ? 62 : 48];` }),
  },
  'run-lamp': {
    ...RACE, seconds: 3, each: chase,
    setup: (g) => legs(g, { stand: [7, 226], seconds: 5.6, look: `return [19, 3.4, 571, -3, tall ? 9 : 7.5, 549, tall ? 74 : 62];` }),
  },
  'run-back': {
    ...RACE, seconds: 4, each: chase,
    setup: (g) => legs(g, { stand: [7, 226], seconds: 8.2, look: `
      const v = Math.max(him.v, you.v); keep.v ??= v; keep.v += (v - keep.v) * 0.25;
      return [2, him.y + 7 + t * 0.4, keep.v + (tall ? 30 : 26), 2, him.y + (tall ? 20 : 12) + t * 1.5, keep.v - 20, tall ? 70 : 60];` }),
  },
  /** He had you second. */
  'run-end': {
    ...RACE, seconds: 3.2,
    each: async (g, i) => { await chase(g); if (i === 0) { await g.page.keyboard.up('ArrowUp'); await g.page.keyboard.up('ShiftLeft'); } },
    setup: (g) => legs(g, { stand: [7, 226], seconds: 15.5, look: `return [him.x + (tall ? 2 : 4), 12.6, him.v + (tall ? 14 : 12) - t * 0.5, him.x + (tall ? 0 : -1), 12.6, him.v, 40];` }),
  },
  'run-last': {
    ...RACE, seconds: 4,
    setup: (g) => legs(g, { stand: [5, 250], look: `return [-24, 22, 750 + t * 10, 0, tall ? 320 : 340, 0, tall ? 74 : 58];` }),
  },
  /** The famous view, then it lets go. */
  picture: {
    query: '', settle: 0.2, seconds: 5.2,
    setup: async (g) => { await g.wait(2500); await g.run(1, 1 / 30, 'none'); await g.wait(1000); await g.run(1, 1 / 30, 'none'); },
    each: async (g, i) => { if (i === 66) await g.page.keyboard.down('ArrowUp'); if (i === 69) await g.page.keyboard.up('ArrowUp'); },
  },
  /** Alone on a patch of grass, arms out, and the street arrives. */
  lamp: {
    query: '', settle: 0.2, seconds: 8.5,
    setup: async (g) => {
      await g.wait(2000); await g.run(1, 1 / 30, 'none'); await g.wait(600); await g.press('ArrowUp'); await g.run(5, 1 / 30, 'none');
      const L = await lamp(g);
      await g.walkTo(L.x + 17, L.z + 5, 6); await g.press('KeyE', 0.8);
      await g.walkTo(L.x, L.z, 8); await g.press('KeyE', 0.6);
      await g.walkTo(L.x + 3, L.z + 15, 3); await g.look(0, 0.12); await g.run(2, 1 / 30, 'none');
      await g.page.keyboard.down('KeyT');
      const p = await g.at();
      return [p.x, 0, p.z];
    },
    cam: [[0, 3, 5, 34, -1, 10, 0, 42], [8.5, 14, 15, 62, -2, 14, -10, 46]],
    each: async (g, i) => { if (i === 150) await g.page.keyboard.up('KeyT'); },
  },
  /** A big home, piece by piece. */
  house: {
    data: `${DATA}/data-empty`, query: 'ref=x&time=0.34&weather=clear', token: 'q'.repeat(32), name: 'Ada', seconds: 8,
    setup: async (g) => {
      const at = await lot(g);
      await g.tp(at.x + 14, 0.2, at.z + 50, Math.PI);
      await g.run(2, 1 / 30, 'none'); await g.wait(800); await g.run(1, 1 / 30, 'none');
      await g.eval(async () => {
        const { showHomes } = await import('/modules/build-homes.js');
        const { sites, addPieces } = await import('/modules/build-store.js');
        const { home } = await import('/modules/land.js');
        const h = sites.get(home.lot);
        const want = [...showHomes.big.pieces];
        window.__raise = (/** @type {number} */ n) => {
          let put = 0;
          for (let i = 0; i < want.length && put < n; i++) {
            if (h.structure.taken(want[i]) || !h.structure.test(want[i])) continue;
            addPieces(h, [{ ...want[i] }]);
            want.splice(i--, 1);
            put++;
          }
        };
      });
      return [at.x, 0, at.z];
    },
    cam: [[0, -58, 26, 118, 4, 15, 0, 42], [8, 74, 40, 118, 4, 18, -4, 42]],
    camTall: [[0, -46, 38, 168, 4, 24, 0, 54], [8, 58, 52, 168, 4, 24, -4, 54]],
    each: async (g, i) => { if (i > 14) await g.eval((n) => window.__raise(n), i < 60 ? 1 : i < 200 ? 3 : 8); },
  },
  /** The same home at night: the cables go in, one after another. */
  wired: {
    data: `${DATA}/data-house-2`, query: 'ref=x&time=0.6&weather=clear', token: 'q'.repeat(32), name: 'Ada', seconds: 5,
    setup: async (g) => {
      const at = await lot(g);
      await g.tp(at.x + 14, 0.2, at.z + 50, Math.PI);
      await g.run(3, 1 / 30, 'none'); await g.wait(1500); await g.run(2, 1 / 30, 'none');
      await g.eval(async () => {
        const { sites } = await import('/modules/build-store.js');
        const { home } = await import('/modules/land.js');
        const h = sites.get(home.lot);
        const all = h.wires.map((/** @type {any} */ w) => w && [...w]);
        all.forEach((/** @type {any} */ w, /** @type {number} */ i) => w && h.unwire(i));
        const { applyVolume } = await import('/modules/build-light.js');
        window.__wire = (/** @type {number} */ i) => { for (let k = i * 6; k < i * 6 + 6; k++) if (all[k]) h.wire(all[k], k); };
        // The game works the light out over a few frames; a film can wait for it.
        window.__settle = () => {
          h.view.lightWait = Math.min(h.view.lightWait, 0);
          while (h.view.lightJob) {
            const step = h.view.lightJob.next();
            if (step.done) { h.view.lightJob = null; if (step.value) applyVolume(step.value, h.view.house); }
          }
        };
      });
      await g.run(2, 1 / 30, 'none');
      return [at.x, 0, at.z];
    },
    cam: [[0, 72, 15, 84, 4, 15, 0, 44], [5, 46, 14, 88, 2, 16, 0, 44]],
    camTall: [[0, 78, 18, 104, 14, 20, 0, 46], [5, 60, 17, 108, 12, 21, 0, 46]],
    each: async (g, i) => { if (i >= 30 && i % 15 === 0) await g.eval((n) => window.__wire(n), (i - 30) / 15); if (i % 3 === 0) await g.eval(() => window.__settle()); },
  },
  /** Two people, one step apart, and the land between them. */
  links: (() => {
    /** @type {any} */ let b;
    return {
      query: 'ref=x&time=0.66&weather=clear', token: 'q'.repeat(32), name: 'Ada', seconds: 5,
      setup: async (/** @type {any} */ g) => {
        b = await open({ port: g.port, quality: 'low', size: [320, 180], query: 'ref=x&time=0.66&weather=clear', settle: 0.5, token: 'b'.repeat(32), name: 'Bo', browser: g.browser });
        const both = async (/** @type {number} */ s) => { for (let t = 0; t < s; t += 0.1) { await g.run(0.1, 1 / 30, 'none'); await b.run(0.1, 1 / 30, 'none'); await g.wait(30); } };
        const put = (/** @type {any} */ p, /** @type {number} */ x, /** @type {number} */ z) => p.eval(async ([x, z]) => (await import('/modules/player.js')).arrive(x, z, 0), [x, z]);
        const lamp = (/** @type {any} */ p) => p.eval(async () => (await import('/shared/land.js')).lampOf((await import('/modules/land.js')).home.lot));
        for (const p of [g, b]) { const l = await lamp(p); await put(p, l.x + 8, l.z + 8); }
        await both(0.6);
        for (const p of [g, b]) await p.eval(async () => (await import('/modules/net.js')).sendNet({ type: 'lamp_light' }));
        await both(4);
        const e = await g.eval(async () => { const l = (await import('/shared/land.js')).LOTS[(await import('/modules/land.js')).home.lot]; return [l.x, l.minZ + 154]; });
        await put(g, e[0], e[1]); await put(b, e[0] + 9.4, e[1]);
        await both(2);
        return [e[0] + 4.7, await g.eval(() => window.__vibe.state.player.position.y), e[1]];
      },
      cam: [[0, 1.5, 7.6, -13, 0, 6.6, 0, 40], [1.9, 1.2, 8, -17, 0, 7, 0, 42], [5, 0, 15, -40, 0, 9, 30, 50]],
      camTall: [[0, 0.3, 8, -27, 0, 8, 0, 48], [1.9, 0.3, 8.4, -29, 0, 8.4, 0, 50], [5, 0, 17, -44, 0, 9, 30, 62]],
      each: async (/** @type {any} */ g, /** @type {number} */ i) => {
        if (i === 6) await Promise.all([g, b].map((p) => p.page.keyboard.down('KeyT')));
        await b.run(1 / 30, 1 / 30, 'none');
        await g.wait(25);
      },
      done: () => b?.close().catch(() => {}),
    };
  })(),
  /** Neon Ward in the rain, walking. */
  ward: {
    query: 'ref=x&time=0.7', seconds: 5,
    setup: async (g) => { await ward(g, 1500, 0.4, 318); await g.look(0, 0.1); await g.page.keyboard.down('ArrowUp'); await g.run(0.6, 1 / 30, 'none'); },
    cam: [[0, 1503, 4.2, 332, 1500, 11, 280, 46], [5, 1502, 5, 278, 1500, 13, 220, 46]],
    each: async (g) => g.look(0, 0.1),
  },
  club: {
    query: 'ref=x&time=0.7', seconds: 6,
    setup: async (g) => { await ward(g, 1400, 0.4, -212); await g.run(3, 1 / 30, 'none'); await room(g, 8.2); await g.page.keyboard.down('KeyT'); await g.run(0.8, 1 / 30, 'none'); await room(g, 7.25); },
    cam: [[0, 1400, 9, -183, 1400, 9, -250, 58], [6, 1400, 13, -196, 1400, 9, -250, 58]],
    camTall: [[0, 1400, 9, -180, 1400, 12, -250, 72], [6, 1400, 13, -193, 1400, 12, -250, 72]],
    each: async (g, i, t) => room(g, 7.5 + t / 2),
  },
  /** Off the roof, over the street. */
  glide: {
    query: 'ref=x&time=0.7', seconds: 5,
    setup: async (g) => { await ward(g, 1500, 190, 120); await g.look(0, 0.1); await g.page.keyboard.down('Space'); await g.page.keyboard.down('ArrowUp'); await g.run(1, 1 / 30, 'none'); },
    each: async (g) => g.look(0.15, 0.22),
  },
  lake: {
    query: 'ref=x&time=0.47&weather=clear', seconds: 6,
    setup: async (g) => { await g.tp(-140, 0.8, 95.6, -Math.PI / 2); await g.run(2, 1 / 30, 'none'); },
    cam: [[0, -122, 7, 103, -170, 8, 92, 46], [6, -126, 8.5, 107, -172, 8, 90, 46]],
  },
  mesa: {
    query: 'ref=x&time=0.45&weather=clear', seconds: 5,
    setup: async (g) => { await g.tp(-1330, 1, 24, -Math.PI / 2); await g.run(3, 1 / 30, 'none'); await g.wait(2500); await g.run(1, 1 / 30, 'none'); await g.look(Math.PI / 2, 0.1); await g.page.keyboard.down('ArrowUp'); await g.run(0.5, 1 / 30, 'none'); },
    cam: [[0, -1318, 14, 44, -1420, 16, 20, 48], [5, -1330, 20, 48, -1430, 17, 18, 48]],
    each: async (g) => g.look(Math.PI / 2, 0.1),
  },
  /** How big he is. */
  head: {
    query: 'ref=x&time=0.72&weather=clear', seconds: 6,
    setup: async (g) => { await g.tp(0, 1, -1352, Math.PI); await g.run(3, 1 / 30, 'none'); await g.wait(3000); await g.run(2, 1 / 30, 'none'); await g.look(0, 0.05); await g.page.keyboard.down('ArrowUp'); await g.run(0.5, 1 / 30, 'none'); },
    cam: [[0, 0, 7, -1334, 0, 12, -1500, 50], [2.5, 0, 9, -1338, 0, 60, -1600, 54], [6, 0, 14, -1344, 0, 210, -1850, 62]],
    each: async (g) => g.look(0, 0.05),
  },
  /** Everything at once, across the unloaded plain. */
  skyline: {
    query: 'ref=x&time=0.68&weather=clear', seconds: 7,
    setup: async (g) => { await g.tp(640, 1, 40, Math.PI / 2); await g.run(4, 1 / 30, 'none'); await g.look(-Math.PI / 2, 0.1); await g.hold('ArrowUp', 0.5); await g.page.keyboard.down('KeyT'); await g.run(1, 1 / 30, 'none'); const p = await g.at(); return [p.x ?? p[0], p.y ?? p[1], p.z ?? p[2]]; },
    each: async (g) => g.look(-Math.PI / 2, 0.1),
    cam: [[0, -17, 6.5, 0, 20, 12, 0, 46], [7, -34, 11, 0, 20, 17, 0, 40]],
    camTall: [[0, -20, 7, 0, 20, 15, 0, 56], [7, -34, 11, 0, 20, 22, 0, 50]],
  },
};
