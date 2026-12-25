import { publicName } from '../../server/names.js';

/** Names are held to what messages on the ground are, wherever they come in. */
export async function run(check, { join, sleep }) {
  const kept = ['Isis', 'Titus', 'Cassandra', 'Dickson', 'Hancock', 'Assunta', 'Phuc', 'Fanny', 'Randy', 'Cumberbatch', 'Essex', 'Nigel', 'Raven 22', 'xX_Wolf_Xx', 'Dr. Who', 'J.R.', 'Zoë', '李小龙', 'Мария', 'محمد', '김민수', '']
    .filter((n) => publicName(n, 20) !== n);
  check('ordinary names are left alone', !kept.length, kept);
  const slipped = ['fuck', 'F_u_c_k', 'sh1t head', 'Hitler', 'n1gger', 'Isis fuck', 'buy.com', 'me@a.co', '555 123 4567 89'].filter((n) => publicName(n, 20) !== null);
  check('bad ones and ways to reach people are not', !slipped.length, slipped);

  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  await sleep(100);
  bo.send({ type: 'name', name: 'sh1thead' });
  await sleep(150);
  check('a refused name goes no further', bo.last('named')?.ok === false && bo.last('named').name === 'Bo' && !ada.count('player_name'));
  bo.send({ type: 'name', name: 'Borealis' });
  await sleep(150);
  check('another one does', bo.last('named')?.ok === true && ada.last('player_name')?.name === 'Borealis');

  const cy = await join('c'.repeat(32), 'Fuckface');
  await sleep(150);
  check('nor can one be brought in at the door', ada.last('player_joined')?.name === '' && cy.last('named')?.ok === false);
  bo.ws.close();
  await sleep(200);
  const again = await join('b'.repeat(32), 'Fuckface');
  await sleep(150);
  check('someone known keeps the name they had', ada.last('player_joined')?.name === 'Borealis' && again.last('named')?.name === 'Borealis');
  const forgot = await join('b'.repeat(32), 'Kit', { madeUp: true });
  await sleep(150);
  check('or has it given back when their browser forgot it', forgot.welcome.name === 'Borealis' && !forgot.count('named'));
}
