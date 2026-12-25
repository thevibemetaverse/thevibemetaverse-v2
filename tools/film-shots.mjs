/**
 * The film, shot by shot. `cam` keys are [seconds, eye x, y, z, look x, y, z, field of view], relative to what `setup` returns.
 */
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

/** @type {Record<string, any>} */
export const shots = {
  /** The famous view, then it lets go. */
  picture: {
    query: '', settle: 0.2, seconds: 5.2,
    setup: async (g) => { await g.wait(2500); await g.run(1, 1 / 30, 'none'); await g.wait(1000); await g.run(1, 1 / 30, 'none'); },
    each: async (g, i) => { if (i === 66) await g.page.keyboard.down('KeyW'); if (i === 69) await g.page.keyboard.up('KeyW'); },
  },
  /** Alone on a patch of grass, arms out, and the street arrives. */
  lamp: {
    query: '', settle: 0.2, seconds: 8.5,
    setup: async (g) => {
      await g.wait(2000); await g.run(1, 1 / 30, 'none'); await g.wait(600); await g.press('KeyW'); await g.run(5, 1 / 30, 'none');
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
    cam: [[0, -84, 30, 112, 0, 16, 0, 42], [8, 84, 44, 106, 2, 20, -4, 42]],
    each: async (g, i) => { if (i > 6 && i < 226) await g.eval((n) => window.__raise(n), i < 40 ? 1 : 3); },
  },
  /** The same home at night: the cables go in, one after another. */
  wired: {
    data: `${DATA}/data-house`, query: 'ref=x&time=0.68&weather=clear', token: 'q'.repeat(32), name: 'Ada', seconds: 5,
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
        window.__wire = (/** @type {number} */ i) => { if (all[i]) h.wire(all[i], i); };
      });
      await g.run(2, 1 / 30, 'none');
      return [at.x, 0, at.z];
    },
    cam: [[0, 62, 17, 88, 0, 14, 0, 44], [5, 30, 15, 92, 2, 16, 0, 44]],
    each: async (g, i) => { if (i >= 24 && i % 2 === 0) await g.eval((n) => window.__wire(n), (i - 24) / 2); },
  },
  /** Neon Ward in the rain, walking. */
  ward: {
    query: 'ref=x&time=0.7', seconds: 5,
    setup: async (g) => { await ward(g, 1500, 0.4, 318); await g.look(0, 0.1); await g.page.keyboard.down('KeyW'); await g.run(0.6, 1 / 30, 'none'); },
    cam: [[0, 1503, 4.2, 332, 1500, 11, 280, 46], [5, 1502, 5, 278, 1500, 13, 220, 46]],
    each: async (g) => g.look(0, 0.1),
  },
  club: {
    query: 'ref=x&time=0.7', seconds: 6,
    setup: async (g) => { await ward(g, 1400, 0.4, -212); await g.run(3, 1 / 30, 'none'); await room(g, 8.2); await g.page.keyboard.down('KeyT'); await g.run(0.8, 1 / 30, 'none'); await room(g, 7.6); },
    cam: [[0, 1400, 9, -183, 1400, 9, -250, 58], [6, 1400, 13, -196, 1400, 9, -250, 58]],
    each: async (g, i, t) => room(g, 7.6 + t / 2),
  },
  /** Off the roof, over the street. */
  glide: {
    query: 'ref=x&time=0.7', seconds: 5,
    setup: async (g) => { await ward(g, 1500, 130, 120); await g.look(0, 0.1); await g.page.keyboard.down('Space'); await g.page.keyboard.down('KeyW'); await g.run(1, 1 / 30, 'none'); },
    each: async (g) => g.look(0.15, 0.22),
  },
  lake: {
    query: 'ref=x&time=0.47&weather=clear', seconds: 4,
    setup: async (g) => { await g.tp(-140, 0.8, 95.6, -Math.PI / 2); await g.run(2, 1 / 30, 'none'); },
    cam: [[0, -122, 7, 103, -170, 8, 92, 46], [4, -126, 8.5, 107, -172, 8, 90, 46]],
  },
  mesa: {
    query: 'ref=x&time=0.45&weather=clear', seconds: 4,
    setup: async (g) => { await g.tp(-1330, 1, 24, -Math.PI / 2); await g.run(3, 1 / 30, 'none'); await g.wait(2500); await g.run(1, 1 / 30, 'none'); await g.look(Math.PI / 2, 0.1); await g.page.keyboard.down('KeyW'); await g.run(0.5, 1 / 30, 'none'); },
    cam: [[0, -1318, 14, 44, -1420, 16, 20, 48], [4, -1330, 20, 48, -1430, 17, 18, 48]],
    each: async (g) => g.look(Math.PI / 2, 0.1),
  },
  /** How big he is. */
  head: {
    query: 'ref=x&time=0.72&weather=clear', seconds: 6,
    setup: async (g) => { await g.tp(0, 1, -1330, Math.PI); await g.run(3, 1 / 30, 'none'); await g.wait(3000); await g.run(2, 1 / 30, 'none'); await g.look(0, 0.05); await g.page.keyboard.down('KeyW'); await g.run(0.5, 1 / 30, 'none'); },
    cam: [[0, 0, 7, -1312, 0, 12, -1500, 50], [2.5, 0, 9, -1316, 0, 60, -1600, 54], [6, 0, 14, -1322, 0, 210, -1850, 62]],
    each: async (g) => g.look(0, 0.05),
  },
  /** Everything at once, from the Green at night. */
  skyline: {
    query: 'ref=x&time=0.7&weather=clear', seconds: 7,
    setup: async (g) => { await g.tp(170, 1, 34, Math.PI / 2); await g.run(3, 1 / 30, 'none'); await g.page.keyboard.down('KeyT'); await g.run(1, 1 / 30, 'none'); },
    cam: [[0, 140, 7, 42, 206, 24, 32, 46], [7, 128, 12, 46, 206, 30, 31, 46]],
  },
};
