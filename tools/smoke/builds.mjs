import { LOTS, lampOf } from '../../public/shared/land.js';
import { BY_KEY, MAT, STOREY, decodeBuild, draft } from '../../public/shared/pieces.js';

const wire = (p) => [p.t, p.m, Math.round(p.x * 16), Math.round(p.y * 16), Math.round(p.z * 16), p.turn, p.tint];

/** Houses: who may touch them, what stands, what survives. */
export async function run(check, { join, sleep, restart }) {
  let ada = await join('a'.repeat(32), 'Ada');
  let bo = await join('b'.repeat(32), 'Bo');
  const lot = ada.welcome.land.mine;
  const l = LOTS[lot];
  const b = draft();
  b.put('foundation', 0, 0, 0, { m: MAT.CONCRETE });
  const [ground] = b.pieces;
  const add = (bot, ps, k = 1, s) => bot.send({ type: 'piece_add', lot, k, ps: ps.map((p) => (p && p.t ? wire(p) : p)), s });

  ada.at(l.x, 0, l.z + 20);
  bo.at(l.x, 0, l.z + 24);
  await sleep(100);
  add(ada, [ground]);
  await sleep(150);
  check('nobody builds before their lamp is lit', ada.last('piece_no')?.why === 'lot' && !ada.last('piece_add'));

  const lamp = lampOf(lot);
  ada.at(lamp.x + 8, 0, lamp.z + 8);
  await sleep(80);
  ada.send({ type: 'lamp_light' });
  await sleep(700);
  ada.at(l.x, 0, l.z + 20);
  await sleep(400);
  check('your own lot arrives empty', ada.last('build')?.lot === lot && !ada.last('build').build);
  check('and whoever stands near gets it too', bo.last('build')?.lot === lot);

  add(ada, [ground], 6);
  await sleep(150);
  check('a first house needs an account', ada.last('piece_no')?.k === 6 && ada.last('piece_no').why === 'account' && !ada.last('piece_add'));
  await ada.keep();
  add(ada, [ground], 7, [0]);
  await sleep(150);
  const put = bo.last('piece_add');
  check('a piece lands for everyone near', put?.ids[0] === 0 && put.k === 7 && put.by === ada.welcome.id);
  add(ada, [ground], 8);
  await sleep(120);
  check('not twice in one place', ada.last('piece_no')?.why === 'taken');

  const wall = { ...ground, t: BY_KEY.wall.id, m: MAT.TIMBER, y: 2, z: 8 };
  const boPid = bo.welcome.wallet.pid;
  const plinth = { ...ground, x: -32 };
  add(bo, [plinth], 9);
  await sleep(120);
  const gift = ada.last('piece_add');
  check('strangers may add, and everyone knows who', gift?.by === bo.welcome.id && gift.guest?.[0] === boPid && gift.guest[1] === 'Bo' && ada.count('piece_add') === 2);
  const sent = bo.count('build');
  bo.send({ type: 'piece_del', lot, ids: [0] });
  bo.send({ type: 'piece_del', lot, ids: [gift.ids[0], 0] });
  await sleep(150);
  check('but not take anything', !ada.last('piece_del'));
  bo.send({ type: 'piece_paint', lot, id: 0, m: ground.m, tint: 3 });
  await sleep(500);
  check('or paint it', !ada.last('piece_paint'));
  check('and a refusal shows them the house as it stands', bo.count('build') === sent + 1 && decodeBuild(bo.last('build').build)[0]?.t === ground.t);
  bo.send({ type: 'piece_paint', lot, id: gift.ids[0], m: ground.m, tint: 2 });
  bo.send({ type: 'piece_del', lot, ids: gift.ids });
  await sleep(150);
  check('only what they put there', ada.last('piece_paint')?.id === gift.ids[0] && ada.last('piece_del')?.ids[0] === gift.ids[0] && ada.count('piece_del') === 1);

  add(ada, [{ ...wall, y: 90 }], 10);
  await sleep(120);
  check('nothing hangs in the air', ada.last('piece_no')?.why === 'support');
  add(ada, [{ ...ground, x: 400 }], 11);
  await sleep(120);
  check('or stands on somebody else’s ground', ada.last('piece_no')?.why === 'lot');
  const n = ada.count('piece_add');
  for (const bad of [[1, 2], null, 'x', [1e9, 1, 0, 0, 0, 0, 0], [ground.t, 99, 0, 0, 0, 0, 0], [ground.t, ground.m, 0.5, 0, 0, 0, 0], [ground.t, ground.m, 0, -9999, 0, 0, 0], ['__proto__', 1, 0, 0, 0, 0, 0]]) add(ada, [bad], 12);
  ada.send({ type: 'piece_add', lot: '__proto__', ps: [[]] });
  ada.send({ type: 'piece_del', lot, ids: ['constructor', -1, 1.5, null] });
  ada.send({ type: 'wire_add', lot, a: 0, b: 0, slack: 1 });
  ada.send({ type: 'door', lot, id: '__proto__', open: true });
  await sleep(200);
  check('nonsense is refused', ada.count('piece_add') === n && ada.count('piece_del') === 1 && !ada.last('wire_add') && !ada.last('door'));

  // A room with a door, a floor above it, a generator and a lamp.
  const r = draft();
  const at = [r.put('wall', 0, 2, -8, { m: MAT.TIMBER }), r.put('floor', 0, 2 + STOREY, 0, { m: MAT.TIMBER }), r.put('doorway', 0, 2, 8, { m: MAT.TIMBER })];
  r.put('door', 0, 2, 8);
  r.put('generator', -4, 2, 0);
  r.put('lamp', 4, 2, 0);
  add(ada, r.pieces, 13);
  await sleep(200);
  const room = ada.last('piece_add');
  check('a room goes up at once', at.length === 3 && room.ids.length === 6);
  const [, , , door, gen, bulb] = room.ids;
  ada.send({ type: 'wire_add', lot, a: gen, b: bulb, slack: 2 });
  ada.send({ type: 'wire_add', lot, a: bulb, b: gen, slack: 2 });
  bo.send({ type: 'door', lot, id: door, open: true });
  await sleep(200);
  check('one cable joins two machines', ada.count('wire_add') === 1);
  check('anyone may open a door', ada.last('door')?.id === door && ada.last('door').open);

  // What a stranger may add: a little, out of the way, joined to nothing of yours.
  const bulbs = BY_KEY.lamp.id;
  add(bo, [{ ...ground, t: bulbs, m: r.pieces[5].m, x: 0, y: 2, z: 4 }], 20);
  await sleep(120);
  check('a stranger can’t block a door', bo.last('piece_no')?.k === 20 && bo.last('piece_no').why === 'way');
  add(bo, [{ ...ground, x: lamp.x - l.x, z: 56 }], 21);
  await sleep(120);
  check('or crowd the lamp', bo.last('piece_no')?.k === 21 && bo.last('piece_no').why === 'way');
  add(bo, [{ ...ground, x: -4, y: 4, z: -8 }], 30);
  await sleep(120);
  check('or bury your things', bo.last('piece_no')?.k === 30 && bo.last('piece_no').why === 'way');
  add(bo, [{ ...ground, x: 80 }], 22);
  await sleep(120);
  check('or build off the lot', bo.last('piece_no')?.k === 22 && bo.last('piece_no').why === 'lot');
  add(bo, [{ ...wall, x: -32, y: 60 }], 23);
  await sleep(120);
  check('or hang things in the air', bo.last('piece_no')?.k === 23 && bo.last('piece_no').why === 'support');

  add(bo, [plinth, ...[-6, -2, 2, 6].map((x) => ({ ...ground, t: bulbs, m: r.pieces[5].m, x: -32 + x, y: 2, z: 0 }))], 24);
  await sleep(150);
  const theirs = ada.last('piece_add').ids;
  add(bo, [{ ...ground, t: bulbs, m: r.pieces[5].m, x: -32, y: 2, z: 5 }], 25);
  await sleep(120);
  check('four machines each, no more', theirs.length === 5 && bo.last('piece_no')?.k === 25 && bo.last('piece_no').why === 'guest');
  bo.send({ type: 'wire_add', lot, a: theirs[1], b: gen, slack: 2 });
  bo.send({ type: 'wire_add', lot, a: gen, b: theirs[2], slack: 2 });
  bo.send({ type: 'wire_del', lot, i: ada.last('wire_add').i });
  await sleep(150);
  check('a stranger’s cables leave your power alone', ada.count('wire_add') === 1 && !ada.last('wire_del'));
  bo.send({ type: 'wire_add', lot, a: theirs[1], b: theirs[2], slack: 2 });
  await sleep(120);
  check('and may join their own things', ada.count('wire_add') === 2);

  add(ada, [{ ...wall, x: -32, z: 8 }], 26);
  await sleep(120);
  const dels = ada.count('piece_del');
  bo.send({ type: 'piece_del', lot, ids: [theirs[0]] });
  await sleep(120);
  check('nobody pulls your wall down by taking back what it stands on', ada.count('piece_del') === dels);

  const spots = [];
  for (const z of [-40, -56]) for (let x = -56; x <= 56; x += 16) spots.push({ ...ground, x, z });
  for (const x of [32, 48, 56, 24]) spots.push({ ...ground, x, z: x > 40 ? 0 : -20 });
  add(bo, spots.slice(0, 20), 27);
  await sleep(150);
  const rest = ada.last('piece_add');
  check('twenty-four pieces each', rest.k === 27 && rest.ids.length === 19);
  ada.send({ type: 'piece_del', lot, ids: rest.ids });
  await sleep(150);
  check('the owner clears a stranger’s things away in one go', ada.last('piece_del')?.ids.length === 19);
  add(bo, [spots[0]], 28);
  await sleep(120);
  check('and they don’t come straight back', bo.last('piece_no')?.k === 28 && bo.last('piece_no').why === 'guest');

  const cy = await join('c'.repeat(32), 'Cy');
  cy.at(l.x, 0, l.z + 24);
  await sleep(700);
  check('a stranger isn’t told who else has been', cy.last('build')?.lot === lot && !cy.last('build').guests.length && !cy.last('build').crew.length);
  add(cy, [{ ...ground, x: 48, z: -40 }], 29);
  await sleep(150);
  const cys = cy.last('piece_add').ids[0];

  // Crew: letting them in is all it takes.
  ada.send({ type: 'crew_add', id: bo.welcome.id });
  await sleep(120);
  add(bo, [{ ...ground, x: 16 }, { ...ground, x: 16, z: 16 }], 14);
  await sleep(150);
  const his = bo.last('piece_add');
  check('people you let in may build', his?.by === bo.welcome.id && his.ids.length === 2 && !his.guest);
  bo.send({ type: 'piece_paint', lot, id: 0, m: ground.m, tint: 3 });
  await sleep(120);
  check('paint what is yours', ada.last('piece_paint')?.id === 0 && ada.last('piece_paint').tint === 3);
  add(ada, [{ ...ground, x: 32, z: 16 }], 15);
  await sleep(120);
  const hers = ada.last('piece_add').ids;
  bo.send({ type: 'piece_del', lot, ids: hers });
  await sleep(120);
  check('and take it away', ada.last('piece_del')?.ids[0] === hers[0] && ada.last('piece_del').by === bo.welcome.id);
  cy.send({ type: 'piece_del', lot, ids: his.ids });
  await sleep(120);
  check('a stranger still may not', ada.last('piece_del').by === bo.welcome.id);

  for (let i = 0; i < 80; i++) add(ada, [{ ...ground, x: -48 + (i % 7) * 16, z: 24 + 16 * Math.floor(i / 7) }], 100 + i);
  await sleep(300);
  check('a flood of pieces is held back', ada.count('piece_add') < 60);

  await sleep(2300);
  await restart();
  ada = await join('a'.repeat(32), 'Ada');
  ada.at(l.x, 0, l.z + 20);
  await sleep(700);
  const back = ada.last('build');
  const pieces = decodeBuild(back?.build);
  check('the house survives a restart', pieces[room.ids[1]]?.y === 2 + STOREY && back.wires.filter(Boolean).some(([a, b]) => a === gen && b === bulb) && back.crew[0]?.[1] === 'Bo');

  await sleep(1200);
  ada.send({ type: 'piece_del', lot, ids: [room.ids[0], room.ids[2]] });
  await sleep(200);
  check('what loses its walls comes down', ada.last('piece_del')?.fell.includes(room.ids[1]));

  const again = await join('c'.repeat(32), 'Cy');
  again.at(l.x, 0, l.z + 24);
  await sleep(700);
  check('and who added what', back.guests.some(([, name, ids]) => name === 'Cy' && ids[0] === cys) && again.last('build')?.guests[0]?.[2][0] === cys);
  again.send({ type: 'piece_del', lot, ids: [cys] });
  await sleep(150);
  check('so they can still take it back', ada.last('piece_del')?.ids[0] === cys && ada.last('piece_del').by === again.welcome.id);

  bo = await join('b'.repeat(32), 'Bo');
  bo.at(l.x + 1100, 0, l.z);
  await sleep(2600);
  check('from far away it is only a shape', bo.last('shapes')?.list.some(([i]) => i === lot) && !bo.last('build'));
}
