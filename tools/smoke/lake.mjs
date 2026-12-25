import { DOCK_POSITION } from '../../public/modules/constants.js';
import { KINDS, isWater, risesAt, rollKind, skyAt } from '../../public/shared/lake.js';
import { LOTS } from '../../public/shared/land.js';

/** The lake decides what bites and when; things pass from hand to hand and stay where they are put. */
export async function run(check, { join, sleep, restart }) {
  const noon = skyAt(0, 'day');
  const night = skyAt(0, 'night');
  const many = (sky, rise) => Array.from({ length: 600 }, () => KINDS[rollKind(sky, rise, 0.6)].sort);
  check('by day it is mostly fish, by night mostly not', many(noon, '').filter((s) => s === 'fish').length > 420 && many(night, '').filter((s) => s === 'fish').length < 300);
  check('a rise is worth casting to', many(night, 'glow').filter((s) => s !== 'fish').length > 500);
  const rises = Array.from({ length: 400 }, (_, i) => risesAt(1e12 + i * 36_000, night)).flat();
  check('rises are in open water', rises.length > 200 && rises.every((r) => isWater(r.x, r.z, 0)));

  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  const [A, B] = [ada.welcome.id, bo.welcome.id];
  const D = DOCK_POSITION;
  const spot = { x: D.x - 26, z: D.z };
  const until = async (test, ms = 24_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (test()) return true;
    return false;
  };
  ada.send({ type: 'line_cast', ...spot });
  await sleep(150);
  check('no casting from across the world', !ada.last('line'));
  ada.at(D.x - 4, 0.6, D.z);
  bo.at(D.x - 4, 0.6, D.z + 5);
  await sleep(100);
  ada.send({ type: 'line_cast', x: D.x, z: D.z });
  ada.send({ type: 'line_cast', x: 'x', z: null });
  await sleep(100);
  check('no casting onto the pier', !ada.last('line'));
  await sleep(1100);
  ada.send({ type: 'line_cast', ...spot });
  await sleep(150);
  check('the other person sees the line', bo.last('line')?.id === A && bo.last('line').x === spot.x);
  ada.send({ type: 'line_land' });
  ada.send({ type: 'line_strike' });
  await sleep(300);
  check('nothing comes up before it bites', !ada.last('thing') && !ada.last('line_fight'));

  /** Fish until a thing is in hand. */
  async function hook(who, id) {
    for (let tries = 0; tries < 6; tries++) {
      const n = who.count('line_take');
      if (!(await until(() => who.count('line_take') > n))) return false;
      who.send({ type: 'line_strike' });
      await sleep(150);
      if (who.last('line_fight')?.id === id) return true;
    }
    return false;
  }
  async function haul(who, id) {
    const n = who.log.filter((m) => m.type === 'thing' && m.caught).length;
    who.send({ type: 'line_at', x: spot.x, z: spot.z + 3, t: 0.7 });
    who.send({ type: 'line_land' });
    return until(() => who.log.filter((m) => m.type === 'thing' && m.caught && m.held === id).length > n, 6_000);
  }
  check('it bites, and striking hooks it', await hook(ada, A));
  ada.send({ type: 'line_land' });
  await sleep(150);
  check('nothing heavy comes up in an instant', !ada.last('thing'));
  bo.send({ type: 'line_help', id: A, on: true });
  await sleep(120);
  check('someone can take hold too', ada.last('line_help')?.by === B && ada.last('line_help').on);
  check('it comes ashore into your hands', (await haul(ada, A)) && KINDS[ada.last('thing').k] && bo.last('thing')?.held === A);
  const { id } = ada.last('thing');

  bo.send({ type: 'thing_take', id });
  await sleep(120);
  check('nobody takes it out of your hands', bo.last('thing').held === A);
  ada.send({ type: 'thing_give', id, to: B });
  await sleep(120);
  check('but you can hand it over', bo.last('thing').held === B);
  bo.send({ type: 'thing_put', id, x: D.x, y: 1.5, z: D.z + 4, r: 1 });
  await sleep(120);
  check('and put it down', ada.last('thing').held === '' && ada.last('thing').x === D.x);
  ada.send({ type: 'thing_put', id, x: 0, y: 0, z: 0, r: 0 });
  ada.send({ type: 'thing_take', id: '__proto__' });
  ada.send({ type: 'thing_let', id, x: spot.x, z: spot.z });
  await sleep(120);
  check('only the hands it is in may move it', ada.last('thing').x === D.x && !ada.last('thing_gone')?.how.includes('let'));

  // Home with it.
  const lot = LOTS[ada.welcome.land.mine];
  ada.send({ type: 'thing_take', id });
  await sleep(120);
  check('picked up again', ada.last('thing').held === A);
  ada.at(lot.x - 34, 0, lot.z + 74);
  await sleep(120);
  ada.send({ type: 'lamp_light' });
  await sleep(150);
  ada.at(lot.x, 0, lot.z);
  await sleep(120);
  ada.send({ type: 'thing_put', id, x: lot.x + 2, y: 0.9, z: lot.z, r: 0 });
  await sleep(150);
  check('at home it is yours to keep', ada.last('thing').own === ada.welcome.wallet.pid);
  bo.at(lot.x, 0, lot.z);
  await sleep(120);
  bo.send({ type: 'thing_take', id });
  await sleep(150);
  check('nobody carries it out of your house', bo.last('thing').held === '');
  await restart();
  const again = await join('a'.repeat(32), 'Ada');
  again.at(lot.x, 0, lot.z);
  await sleep(120);
  again.send({ type: 'things_ask' });
  await sleep(200);
  check('it is still there after a restart', again.last('things')?.list.some((o) => o.id === id && o.own === again.welcome.wallet.pid));
  again.send({ type: 'thing_take', id });
  await sleep(120);
  again.at(D.x - 4, 0.6, D.z);
  await sleep(120);
  again.send({ type: 'thing_let', id, x: D.x - 10, z: D.z });
  await sleep(150);
  check('and it can go back in the water', again.last('thing_gone')?.how === 'let');
}
