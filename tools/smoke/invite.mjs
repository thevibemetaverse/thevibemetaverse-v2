import { LOTS, lampOf } from '../../public/shared/land.js';
import { BY_KEY, draft } from '../../public/shared/pieces.js';

const wire = (p) => [p.t, p.m, Math.round(p.x * 16), Math.round(p.y * 16), Math.round(p.z * 16), p.turn, p.tint];

/** Links that lead to a friend's lamp, and what the two of you may do in each other's houses. */
export async function run(check, { join, sleep, restart }) {
  const light = async (bot) => {
    const l = lampOf(bot.welcome.land.mine);
    bot.at(l.x, 0, l.z);
    await sleep(80);
    bot.send({ type: 'lamp_light' });
    await sleep(150);
  };
  let ada = await join('a'.repeat(32), 'Ada');
  const adaPid = ada.welcome.wallet.pid;
  const home = ada.welcome.land.mine;
  await light(ada);

  // A few strangers in between, so "the next free lot" and "beside Ada" are different places.
  const others = [];
  for (let i = 0; i < 6; i++) others.push(await join(`o${i}`.padEnd(32, 'x'), `Other${i}`));

  const bo = await join('b'.repeat(32), 'Bo');
  const before = bo.welcome.land.mine;
  bo.send({ type: 'invited_by', pid: adaPid });
  await sleep(150);
  const led = bo.last('invite_host');
  const far = (i) => Math.hypot(LOTS[i].x - LOTS[home].x, LOTS[i].z - LOTS[home].z);
  check('a link leads to the lamp of whoever sent it', led?.lot === home && led.name === 'Ada' && led.id === ada.welcome.id);
  check('the visitor gets their own lot, as near as there is room', led.mine >= 0 && led.mine !== home && far(led.mine) <= far(before) && !others.some((o) => o.welcome.land.mine === led.mine));
  check('the host hears who came', ada.last('invite_arrived')?.name === 'Bo' && ada.last('invite_arrived').lot === home);
  bo.send({ type: 'invited_by', pid: adaPid });
  await sleep(150);
  check('once, not every time', ada.count('invite_arrived') === 1);
  const boLot = led.mine;
  bo.welcome.land.mine = boLot;
  await light(bo);
  check('and the lamp they light there is theirs', ada.last('lot')?.lot.i === boLot && ada.last('lot').lot.name === 'Bo');

  const dee = await join('d'.repeat(32), 'Dee');
  const lots = ada.count('lot');
  for (const pid of [undefined, null, 7, '', 'x', '__proto__', 'constructor', '0123456789', '<script>', 'a'.repeat(5000), [adaPid], { pid: adaPid }]) dee.send({ type: 'invited_by', pid });
  await sleep(200);
  dee.send({ type: 'ping' });
  await sleep(100);
  check('a link to nobody, or worse, leads nowhere', dee.count('pong') === 1 && dee.count('invite_host') > 0 && dee.log.filter((m) => m.type === 'invite_host').every((m) => m.lot === -1 && !m.name));
  check('and disturbs no one', ada.count('invite_arrived') === 1 && ada.count('lot') === lots);

  // ── Each other's houses ──
  await sleep(900);
  const l = LOTS[home];
  ada.at(l.x, 0, l.z);
  bo.at(l.x, 0, l.z + 20);
  await sleep(100);
  const b = draft();
  b.put('foundation', 0, 0, 0);
  b.put('foundation', 16, 0, 0);
  let k = 1;
  ada.send({ type: 'piece_add', lot: home, k: k++, ps: b.pieces.map(wire) });
  await sleep(120);
  const ids = ada.last('piece_add').ids;
  ada.send({ type: 'crew_add', id: bo.welcome.id });
  await sleep(120);
  check('the one let in is told', bo.last('crew')?.crew.some(([pid]) => pid === bo.welcome.wallet.pid));
  bo.send({ type: 'piece_del', lot: home, ids: [ids[1]] });
  await sleep(120);
  check('let in one way, they leave what is yours alone', !ada.last('piece_del'));
  bo.send({ type: 'crew_add', id: ada.welcome.id });
  await sleep(120);
  bo.send({ type: 'piece_del', lot: home, ids: [ids[1]] });
  await sleep(120);
  check('let in both ways, each may change the other’s house', ada.last('piece_del')?.ids[0] === ids[1]);
  ada.send({ type: 'crew_del', pid: bo.welcome.wallet.pid });
  await sleep(120);
  bo.send({ type: 'piece_del', lot: home, ids: [ids[0]] });
  bo.send({ type: 'piece_add', lot: home, k: k++, ps: [[BY_KEY.foundation.id, b.pieces[0].m, 32 * 16, 0, 0, 0, 0]] });
  await sleep(150);
  check('and it can be taken back', ada.count('piece_del') === 1 && bo.last('piece_no')?.why === 'lot');

  // The link works while its owner is away, and after a restart.
  ada.ws.close();
  await sleep(2300);
  await restart();
  const eve = await join('e'.repeat(32), 'Eve');
  eve.send({ type: 'invited_by', pid: adaPid });
  await sleep(150);
  check('the link works while they are out', eve.last('invite_host')?.lot === home && eve.last('invite_host').id === null && eve.last('invite_host').name === 'Ada');
  ada = await join('a'.repeat(32), 'Ada');
  ada.send({ type: 'invited_by', pid: adaPid });
  await sleep(150);
  check('your own link is the way home', ada.last('invite_host')?.lot === home && ada.last('invite_host').mine === home);
}
