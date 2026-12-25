/**
 * The film, shot by shot. `cam` keys are [seconds, eye x, y, z, look x, y, z, field of view], relative to what `setup` returns.
 */
const HOUSE = process.env.FILM_HOUSE;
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
    query: 'ref=x&time=0.3', token: 'f'.repeat(32), name: 'Ada', seconds: 8,
    setup: async (g) => {
      const at = await g.eval(async () => {
        const { home } = await import('/modules/land.js');
        const l = await import('/shared/land.js');
        return { ...l.LOTS[home.lot], lamp: l.lampOf(home.lot) };
      });
      await g.eval(async () => { const n = await import('/modules/net.js'); n.sendNet({ type: 'lamp_light' }); });
      await g.wait(500); await g.run(4, 1 / 30, 'none');
      await g.tp(at.x + 14, 0.2, at.z + 52, Math.PI);
      await g.run(1, 1 / 30, 'none');
      await g.eval(async () => {
        const { showHomes } = await import('/modules/build-homes.js');
        const { sites, addPieces } = await import('/modules/build-store.js');
        const { home } = await import('/modules/land.js');
        const h = sites.get(home.lot);
        const want = [...showHomes.big.pieces];
        window.__raise = (/** @type {number} */ n) => {
          const now = [];
          for (let i = 0; i < want.length && now.length < n; i++) {
            if (h.structure.taken(want[i]) || !h.structure.test(want[i])) continue;
            addPieces(h, [{ ...want[i] }]);
            now.push(...want.splice(i--, 1));
          }
          return want.length;
        };
      });
      return [at.x, 0, at.z];
    },
    cam: [[0, -72, 26, 96, 0, 14, 0, 44], [8, 74, 40, 92, 2, 20, -4, 44]],
    each: async (g, i) => { if (i > 8 && i < 225) await g.eval((n) => window.__raise(n), i < 60 ? 1 : 3); },
  },
};
