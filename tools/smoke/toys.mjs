import { BALL, DOORS, PLANK, doorAt } from '../../public/shared/toys.js';

/** Three toys: a ball two can finish faster than one, a plank that throws, and a row of doors with one missing. */
export async function run(check, { join, sleep }) {
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  const count = (who, type) => who.log.filter((m) => m.type === type).length;

  ada.send({ type: 'ball_hit', v: [0, 0, 0] });
  await sleep(80);
  check('you have to be there to touch it', !ada.last('ball'));
  /** Stand under wherever it is and head it. */
  const head = async (who) => {
    const m = ada.last('ball');
    const [x, y, z] = m ? m.b : [BALL.x, BALL.r, BALL.z];
    who.at(x, Math.max(0, y - 11), z);
    await sleep(40);
    who.send({ type: 'ball_hit', v: [0, 0, 0] });
    await sleep(110);
  };
  ada.at(BALL.x, 0, BALL.z - 5); bo.at(BALL.x, 0, BALL.z + 5);
  await sleep(60);
  await head(ada);
  check('one touch, one side', bo.last('ball')?.sides === 1);
  await sleep(250); await head(ada);
  check('again before it lands: two', bo.last('ball')?.sides === 2);
  await head(bo);
  check('somebody else counts for more', bo.last('ball')?.sides === 4);
  await sleep(3200);
  check('it falls to bits on the grass', bo.last('ball')?.sides === 0 && bo.log.some((m) => m.type === 'ball' && m.fell));
  for (let i = 0; i < 40 && !(ada.last('ball').sun > 0); i++) await head(i % 2 ? ada : bo);
  check('finished, it goes up and shines', ada.last('ball').sun > 40 && ada.last('ball').sides === BALL.sides);

  ada.at(PLANK.x + PLANK.seat, 6, PLANK.z); bo.at(PLANK.x - PLANK.seat, 1, PLANK.z);
  await sleep(60);
  bo.send({ type: 'plank_land', end: -1, v: 60 });
  await sleep(60);
  check('the end that’s down stays down', !bo.last('plank'));
  ada.send({ type: 'plank_land', end: 1, v: 45 });
  await sleep(80);
  const up = bo.last('plank');
  check('land on one end and the other goes up, fridge and all', up?.down === 1 && up.power > 50 && up.fridge > 40);
  await sleep(((2 * up.fridge) / PLANK.gravity) * 1000 + 100);
  const back = bo.last('plank');
  check('what goes up lands on the plank', back.down === -1 && back.power > up.fridge);

  const first = doorAt(20);
  ada.at(first.x, 0, first.z);
  await sleep(60);
  ada.send({ type: 'door_push', i: 20, dir: 1 });
  await sleep(1500);
  check('the row stops where one’s missing', ada.last('doors')?.to === DOORS.gap - 1 && ada.last('doors').open < 0);
  await sleep(5200);
  check('and they get back up', ada.last('doors')?.dir === 0);
  const gap = doorAt(DOORS.gap);
  bo.at(gap.x, 0, gap.z);
  await sleep(60);
  const before = count(ada, 'doors');
  ada.send({ type: 'door_push', i: 20, dir: 1 });
  await sleep((DOORS.count - 20) * DOORS.step * 1000 + 500);
  check('stand in for it and it carries on', ada.log.some((m) => m.type === 'doors' && m.by === bo.welcome.id) && count(ada, 'doors') > before);
  check('to the last one, which opens', ada.last('doors').open === DOORS.count - 1);
}
