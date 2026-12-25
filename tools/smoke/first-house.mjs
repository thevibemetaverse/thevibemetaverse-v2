/** The outline that leads somebody through their first house has to end in a house, whichever way round they lay the ground. */
import { BY_KEY, PIECES, Structure, packTurn, quantize } from '../../public/shared/pieces.js';
import { nextSpot, spotsFor } from '../../public/shared/first-house.js';

const ORDER = ['foundation', 'foundation', 'wall', 'wall', 'wall', 'window', 'doorway', 'door', 'wall', 'roof-half', 'roof-half', 'roof-half', 'roof-half', 'generator', 'lamp'];

/** @param {(name: string, ok: boolean, detail?: unknown) => void} check */
export async function run(check) {
  const lay = (ground) => {
    const pieces = ground.map(([x, z, turn = 0]) => quantize({ t: BY_KEY.foundation.id, m: 3, x, y: 0, z, turn: packTurn(turn), tint: 0 }));
    const missed = [];
    for (const key of ORDER.slice(ground.length)) {
      const t = BY_KEY[key].id;
      const s = new Structure(pieces);
      const spot = nextSpot(s, t, PIECES[t].mats[0]);
      if (!spot) { missed.push(key); continue; }
      const p = quantize({ t, m: PIECES[t].mats[0], tint: 0, ...spot });
      if (!(s.test(p) > 0) || s.taken(p)) missed.push(`${key} falls`);
      pieces.push(p);
    }
    const s = new Structure(pieces);
    const sides = pieces.filter((p) => PIECES[p.t].group === 'wall' && !PIECES[p.t].door);
    const apart = new Set(sides.map((p) => `${p.x},${p.z}`)).size;
    return { missed, count: s.count, apart, sides: sides.length };
  };
  for (const [name, ground] of Object.entries({
    'from nothing': [], 'side by side': [[0, 0], [16, 0]], 'one behind the other': [[0, 0], [0, 16]], backwards: [[0, 16], [0, 0]], 'turned round': [[40, -24, 6], [40, -8, 6]],
  })) {
    const r = lay(ground);
    check(`first house, ${name}: every piece has a place and stands`, !r.missed.length && r.count === ORDER.length, r);
    check(`first house, ${name}: six different sides`, r.sides === 6 && r.apart === 6, r);
  }
  const apart = new Structure([[0, 0], [40, 40]].map(([x, z]) => quantize({ t: BY_KEY.foundation.id, m: 3, x, y: 0, z, turn: 0, tint: 0 })));
  check('first house: ground laid apart gets no advice rather than wrong advice', spotsFor(apart, BY_KEY.wall.id).length === 0);
}
