import { readFileSync, writeFileSync } from 'fs';
import { LOTS, lampOf } from '../../public/shared/land.js';
import { BY_KEY, MAT, PIECES, draft } from '../../public/shared/pieces.js';
import { PAY, SEAM, SEAMS, START, priceOf, rateOf, roomIn, seamAt } from '../../public/shared/tokens.js';
import { scorePower } from '../../public/shared/power.js';

const wire = (p) => [p.t, p.m, Math.round(p.x * 16), Math.round(p.y * 16), Math.round(p.z * 16), p.turn, p.tint];
const cost = (ps) => ps.reduce((n, p) => n + priceOf(p.t, p.m), 0);

/** What building costs, what taking it down gives back, and where more comes from. */
export async function run(check, { join, sleep, restart, dataDir }) {
  check('everything has a price', Object.values(PIECES).every((d) => d.mats.every((m) => Number.isInteger(priceOf(d.id, m)) && priceOf(d.id, m) > 0)));
  const first = ['foundation', 'foundation', 'wall', 'wall', 'wall', 'window', 'doorway', 'door', 'wall', 'roof-half', 'roof-half', 'roof-half', 'roof-half', 'generator', 'lamp']
    .reduce((n, key) => n + priceOf(BY_KEY[key].id, BY_KEY[key].mats[0]), 0);
  check(`a first house leaves more than half to spend (${first} of ${START})`, first < START / 2);

  let ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  const have = (bot) => bot.last('tokens')?.n ?? bot.welcome.tokens.n;
  check('everyone starts with the same', have(ada) === START && have(bo) === START);
  const lot = ada.welcome.land.mine;
  const l = LOTS[lot];
  const lamp = lampOf(lot);
  ada.at(lamp.x, 0, lamp.z);
  await sleep(80);
  ada.send({ type: 'lamp_light' });
  await ada.keep();
  ada.at(l.x, 0, l.z);
  bo.at(l.x, 0, l.z + 10);
  await sleep(700);
  let k = 1;
  const add = async (bot, ps) => { bot.send({ type: 'piece_add', lot, k: k++, ps: ps.map(wire) }); await sleep(150); return bot.last('piece_add')?.ids; };

  const b = draft();
  b.put('foundation', 0, 0, 0, { m: MAT.CONCRETE });
  b.put('wall', 0, 2, 8, { m: MAT.TIMBER });
  b.put('floor', 0, 20, 0, { m: MAT.TIMBER });
  b.put('wall', 0, 2, -8, { m: MAT.TIMBER });
  const up = await add(ada, [b.pieces[0], b.pieces[1], b.pieces[3], b.pieces[2]]);
  check('building costs what it says', up.length === 4 && have(ada) === START - cost(b.pieces));
  ada.send({ type: 'piece_del', lot, ids: [up[0]] });
  await sleep(150);
  check('taking it down gives all of it back, whatever falls included', ada.last('piece_del').fell.length === 3 && have(ada) === START);

  const plinth = draft();
  plinth.put('foundation', -32, 0, 0, { m: MAT.CONCRETE });
  await add(ada, [b.pieces[0]]);
  const ids = await add(bo, plinth.pieces);
  check('a visitor pays for what they add', have(bo) === START - cost(plinth.pieces) && have(ada) === START - priceOf(b.pieces[0].t, b.pieces[0].m));
  const before = have(ada);
  ada.send({ type: 'piece_del', lot, ids });
  await sleep(150);
  check('and gets it back when the owner clears it', have(bo) === START && have(ada) === before);

  // Machines, and running out.
  const m = draft();
  const gen = m.put('generator', -4, 2, 0);
  const rack = m.put('server', 4, 2, 0);
  const spot = (i) => ({ ...b.pieces[0], x: -56 + (i % 7) * 16, z: 32 + 16 * Math.floor(i / 7) });
  const mids = await add(ada, m.pieces);
  ada.send({ type: 'wire_add', lot, a: mids[gen], b: mids[rack], slack: 2 });
  await sleep(2400);
  const r = ada.last('racks');
  check('a rack with power makes tokens', r?.lot === lot && r.rate > 0.2 && r.room === roomIn(1) && !bo.last('racks'));
  const dark = scorePower({ pieces: m.pieces, wires: [] });
  check('and without it, none', rateOf(dark) === 0);
  await sleep(300);
  for (let i = 0; i < 14; i += 7) await add(ada, Array.from({ length: 7 }, (_, j) => spot(i + j)));
  const cores = draft();
  for (let i = 0; i < 6; i++) cores.put('core', -48 + i * 16, 2, 32);
  await add(ada, cores.pieces);
  check('nobody spends what they don’t have', have(ada) >= 0 && have(ada) < priceOf(BY_KEY.core.id, MAT.IRON) && ada.last('piece_add').ids.length < 6);
  await add(ada, [cores.pieces[5]]);
  check('and is told why', ada.last('piece_no')?.why === 'tokens');

  // Loose ground.
  const [seam, other] = SEAMS;
  check('loose ground is where both sides think it is', SEAMS.every((s) => seamAt(s.id)?.x === s.x) && !seamAt('g999') && !seamAt('__proto__') && !seamAt(3));
  let had = have(bo);
  bo.send({ type: 'seam', id: seam.id });
  await sleep(120);
  check('you have to be there', have(bo) === had);
  bo.at(seam.x, 0, seam.z);
  await sleep(100);
  for (let i = 0; i < 3; i++) bo.send({ type: 'seam', id: seam.id });
  await sleep(150);
  check('working faster gets no more', have(bo) === had + SEAM.WORTH && bo.last('seam').left === SEAM.PIECES - 1);
  ada.at(seam.x + 4, 0, seam.z);
  await sleep(100);
  had = have(ada);
  ada.send({ type: 'seam', id: seam.id });
  await sleep(120);
  check('two at it get more each', have(ada) === had + SEAM.WORTH + 1 && ada.last('seam').left === SEAM.PIECES - 1);
  for (let i = 1; i < SEAM.PIECES + 1; i++) { await sleep(SEAM.WORK_MS); bo.send({ type: 'seam', id: seam.id }); }
  await sleep(150);
  had = have(bo);
  check('until there’s nothing left', bo.last('seam').left === 0 && had <= START + SEAM.PIECES * (SEAM.WORTH + 1));
  for (const id of [null, 'g0x', {}, 'l99999', '__proto__']) bo.send({ type: 'seam', id });
  bo.send({ type: 'rack_take', lot });
  await sleep(150);
  check('nonsense and other people’s racks pay nothing', have(bo) === had);

  // Sol's race pays once.
  const paid = have(ada);
  for (const id of ['head_1', 'head_legs', 'head_run', 'head_run']) ada.send({ type: 'story', id });
  await sleep(200);
  const won = have(ada) - paid;
  check('winning a race pays, once', won === PAY.SOL, won);

  const kept = have(ada);
  // An hour goes by while nobody's there.
  await restart(() => {
    const file = `${dataDir}/lots/${lot}.json`;
    const save = JSON.parse(readFileSync(file, 'utf8'));
    (save.data ?? save).racks.at -= 3_600_000;
    writeFileSync(file, JSON.stringify(save));
  });
  ada = await join('a'.repeat(32), 'Ada');
  check('and all of it is still yours after a restart', ada.welcome.tokens.n === kept && ada.welcome.tokens.seams[seam.id]?.[0] === SEAM.PIECES - 1 && !ada.welcome.tokens.seams[other.id]);
  ada.at(l.x, 0, l.z);
  await sleep(700);
  const full = ada.last('racks').n;
  ada.send({ type: 'rack_take', lot });
  await sleep(150);
  check('what the racks made meanwhile is there to take', full > 10 && full <= roomIn(1) && have(ada) === kept + Math.floor(full), full);
  ada.send({ type: 'rack_take', lot });
  await sleep(150);
  check('once', have(ada) === kept + Math.floor(full));
}
