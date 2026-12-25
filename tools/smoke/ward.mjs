import { BOWL, CLUB, RAMEN, canAdd } from '../../public/shared/ward.js';

/** The club listens only to people inside it; the counter only to its cooks. */
export async function run(check, { join, sleep }) {
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  check('the ward says hello', ada.welcome.ward.club.e === 0 && ada.welcome.ward.ramen.phase === 'idle');

  bo.send({ type: 'ward_state' });
  await sleep(100);
  check('late arrivals can ask', bo.last('club')?.e === 0 && bo.last('ramen')?.phase === 'idle');
  ada.send({ type: 'club_hit' });
  await sleep(700);
  check('nobody moves the club from outside', !ada.last('club'));
  const f = CLUB.floor;
  for (const b of [ada, bo]) b.at(f.x, 0, f.z);
  await sleep(80);
  for (let i = 0; i < 5; i++) {
    for (const b of [ada, bo]) for (let k = 0; k < 6; k++) b.send({ type: 'club_hit' });
    await sleep(500);
  }
  const e = ada.last('club')?.e ?? 0;
  check('dancing together warms the room, mashing does not', e > 0.05 && e < 0.3, `e ${e}`);

  ada.send({ type: 'ramen_in' });
  await sleep(120);
  check('no cooking from across town', !ada.last('ramen'));
  for (const b of [ada, bo]) b.at(RAMEN.x, 0, RAMEN.z);
  await sleep(80);
  ada.send({ type: 'ramen_in' });
  await sleep(120);
  check('an apron starts the evening', ada.last('ramen')?.phase === 'open' && ada.last('ramen').cooks[ada.welcome.id] === 0);
  bo.send({ type: 'ramen_add', part: BOWL.EMPTY });
  ada.send({ type: 'ramen_add', part: BOWL.AMBER });
  ada.send({ type: 'ramen_add', part: 'x' });
  ada.send({ type: 'ramen_add', part: 3 });
  ada.send({ type: 'ramen_shelf', slot: -1 });
  ada.send({ type: 'ramen_serve', seat: 1e9 });
  await sleep(150);
  check('no broth without a bowl, no nonsense, no strangers', ada.last('ramen').cooks[ada.welcome.id] === 0 && !(bo.welcome.id in ada.last('ramen').cooks));
  check('bowls take one broth', !canAdd(BOWL.EMPTY | BOWL.RED, BOWL.AMBER) && canAdd(BOWL.EMPTY | BOWL.RED, BOWL.EGG));

  await sleep(2800);
  const seat = ada.last('ramen').seats.findIndex(Boolean);
  const { want } = ada.last('ramen').seats[seat] ?? {};
  check('a guest sits down hungry', want > 0);
  ada.send({ type: 'ramen_add', part: BOWL.EMPTY });
  await sleep(100);
  ada.send({ type: 'ramen_serve', seat });
  await sleep(150);
  check('an empty bowl is not dinner', ada.last('ramen_no')?.seat === seat && ada.last('ramen').served === 0);
  bo.send({ type: 'ramen_in' });
  await sleep(100);
  ada.send({ type: 'ramen_shelf', slot: 0 });
  await sleep(100);
  bo.send({ type: 'ramen_shelf', slot: 0 });
  await sleep(100);
  check('a bowl passes from hand to hand', bo.last('ramen').cooks[bo.welcome.id] === BOWL.EMPTY && bo.last('ramen').shelf[0] === 0);
  for (let bit = 2; bit <= 64; bit *= 2) if (want & bit) bo.send({ type: 'ramen_add', part: bit });
  await sleep(150);
  bo.send({ type: 'ramen_serve', seat });
  await sleep(150);
  check('the right bowl is', bo.last('ramen').served === 1 && bo.last('ramen').seats[seat].eating);
  for (const b of [ada, bo]) b.at(0, 0, 0);
  await sleep(600);
  check('the counter closes when the cooks wander off', bo.last('ramen').phase === 'closed');
}
