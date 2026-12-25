import { Structure, draft } from '../../public/shared/pieces.js';
import { scorePower } from '../../public/shared/power.js';
import { COMES, DUSK, FirstLamp, GOES, STAYS, eveningAhead, hasLamp, isDay } from '../../public/shared/evening.js';

/** The evening your first lamp brings: when it comes, how the sky moves, and that it only happens once. */
export async function run(check, { join, sleep, restart }) {
  // -- The sky --
  const DAY = 20 * 60;
  const HALF = DAY * 0.64; // sunrise to sunset
  const LONG = COMES + STAYS + GOES;
  const wrong = [];
  for (const from of [0, 0.1, 0.25, 0.4, 0.49]) {
    const clock = (s) => from + (s / HALF) * 0.5;
    let last = from;
    for (let s = 0; s <= LONG + 5; s += 0.1) {
      const seen = clock(s) + eveningAhead(clock(s), from, s);
      if (seen < clock(s) - 1e-9 || seen > Math.max(DUSK, clock(s)) + 1e-9) wrong.push(`${from} at ${s.toFixed(1)}: ${seen}`);
      if (Math.abs(seen - last) > 0.0125) wrong.push(`${from} jumps at ${s.toFixed(1)}`);
      last = seen;
    }
    if (Math.abs(eveningAhead(clock(COMES), from, COMES) + clock(COMES) - DUSK) > 1e-6) wrong.push(`${from} isn't dusk when it should be`);
    if (eveningAhead(clock(LONG), from, LONG) !== 0) wrong.push(`${from} never gives the sky back`);
  }
  check('evening comes, stays and gives the sky back without a jump', !wrong.length, wrong.slice(0, 3));
  check('past midnight there is nothing left of it', eveningAhead(0.01, 0.45, 60) === 0 && eveningAhead(0.2, 0.2, NaN) === 0);
  check('by night the sky is left alone', isDay(0.25) && !isDay(0.52) && !isDay(0.75) && !isDay(0.98));

  // -- The lamp --
  const b = draft();
  b.put('foundation', 0, 0, 0);
  const generator = b.put('generator', -4, 2, 0);
  const lamp = b.put('lamp', 5, 2, 5);
  const s = new Structure(b.pieces);
  const slot = (p, key) => (Number.isInteger(p) ? p : s.pieces.findIndex((q) => q && q.t === key));
  const wire = [slot(generator, 160), slot(lamp, 168), 1];
  const type = (i) => s.pieces[i]?.t;
  check('a lamp counts once it has power, and a generator alone does not', !hasLamp(scorePower(s, [], { wires: [] }), type) && hasLamp(scorePower(s, [], { wires: [wire] }), type));

  // -- Whose, and when --
  const play = (...looks) => { const w = new FirstLamp(); return looks.map((o) => { if (o.touch !== undefined) w.touch(o.touch); return w.look({ lit: false, had: false, here: true, now: 0, ...o }); }).join('|'); };
  check('it comes when you connect your first lamp', play({}, { lit: true, touch: 9.9, now: 10 }) === '|show');
  check('and never twice', play({}, { lit: true, touch: 9.9, now: 10, had: true }) === '|');
  check('a home that already had light only remembers', play({ lit: true }) === 'quiet' && play({ lit: true }, {}, { lit: true, touch: 9.9, now: 10 }) === 'quiet||quiet');
  check('nor does light that came back by itself bring it', play({}, { lit: true, touch: 1, now: 60 }) === '|quiet');
  check('nor one that comes on while you are away or in the opening', play({}, { lit: true, touch: 9.9, now: 10, here: false }) === '|quiet');

  // -- Once in a player's life --
  const token = 'e'.repeat(32);
  const eve = await join(token, 'Eve');
  eve.send({ type: 'story', id: 'first_evening' });
  await sleep(150);
  await restart();
  const back = await join(token, 'Eve');
  const other = await join('f'.repeat(32), 'Fay');
  check('the server remembers whose has been', back.welcome.story.flags.includes('first_evening') && !other.welcome.story.flags.includes('first_evening'));
}
