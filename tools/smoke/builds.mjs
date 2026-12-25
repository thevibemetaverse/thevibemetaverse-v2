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

  add(ada, [ground], 7, [0]);
  await sleep(150);
  const put = bo.last('piece_add');
  check('a piece lands for everyone near', put?.ids[0] === 0 && put.k === 7 && put.by === ada.welcome.id);
  add(ada, [ground], 8);
  await sleep(120);
  check('not twice in one place', ada.last('piece_no')?.why === 'taken');

  const wall = { ...ground, t: BY_KEY.wall.id, m: MAT.TIMBER, y: 2, z: 8 };
  add(bo, [wall], 9);
  await sleep(120);
  check('strangers may not build', bo.last('piece_no')?.why === 'lot' && ada.count('piece_add') === 1);
  bo.send({ type: 'piece_del', lot, ids: [0] });
  await sleep(120);
  check('or take anything', !ada.last('piece_del'));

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
  check('nonsense is refused', ada.count('piece_add') === n && !ada.last('piece_del') && !ada.last('wire_add') && !ada.last('door'));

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

  ada.send({ type: 'crew_add', id: bo.welcome.id });
  await sleep(120);
  add(bo, [{ ...ground, x: 16 }], 14);
  await sleep(150);
  const his = bo.last('piece_add');
  check('people you let in may build', his?.by === bo.welcome.id);
  bo.send({ type: 'piece_del', lot, ids: [0] });
  await sleep(120);
  check('but not take what is yours', !ada.last('piece_del'));
  bo.send({ type: 'piece_paint', lot, id: 0, m: ground.m, tint: 3 });
  await sleep(120);
  check('or paint it', !ada.last('piece_paint'));
  bo.send({ type: 'piece_del', lot, ids: his.ids });
  await sleep(120);
  check('only what they put there', ada.last('piece_del')?.ids[0] === his.ids[0]);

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
  check('the house survives a restart', pieces[room.ids[1]]?.y === 2 + STOREY && back.wires.length === 1 && back.crew[0]?.[1] === 'Bo');

  await sleep(1200);
  ada.send({ type: 'piece_del', lot, ids: [room.ids[0], room.ids[2]] });
  await sleep(200);
  check('what loses its walls comes down', ada.last('piece_del')?.fell.includes(room.ids[1]));

  bo = await join('b'.repeat(32), 'Bo');
  bo.at(l.x + 1100, 0, l.z);
  await sleep(2600);
  check('from far away it is only a shape', bo.last('shapes')?.list.some(([i]) => i === lot) && !bo.last('build'));
}
