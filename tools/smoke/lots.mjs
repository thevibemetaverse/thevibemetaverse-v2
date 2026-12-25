import { readFileSync, writeFileSync } from 'fs';
import { join as path } from 'path';
import { LOTS, lampOf } from '../../public/shared/land.js';
import { BY_KEY } from '../../public/shared/pieces.js';

const DAY = 86_400_000;

/** A lot with nothing on it, whose owner is a month gone, is somebody else's to have. */
export async function run(check, { join, sleep, restart, dataDir }) {
  const file = (name) => path(dataDir, `${name}.json`);
  const read = (name) => JSON.parse(readFileSync(file(name), 'utf8'));
  const write = (name, data) => writeFileSync(file(name), JSON.stringify(data));
  const token = (c) => c.repeat(32);
  const settle = async (c, name) => {
    const bot = await join(token(c), name);
    const lamp = lampOf(bot.welcome.land.mine);
    bot.at(lamp.x, 0, lamp.z);
    await sleep(80);
    bot.send({ type: 'lamp_light' });
    await sleep(150);
    return { bot, pid: bot.welcome.wallet.pid, lot: bot.welcome.land.mine };
  };
  const gone = await settle('a', 'Gone');
  const built = await settle('b', 'Built');
  const lately = await settle('c', 'Lately');
  const here = await settle('d', 'Here');
  const lost = await settle('e', 'Lost');
  // Gone gave a friend a key before leaving.
  const g = lampOf(gone.lot);
  here.bot.at(g.x, 0, g.z);
  await sleep(100);
  gone.bot.send({ type: 'crew_add', id: here.bot.welcome.id });
  await sleep(150);
  check('five people have five lots', new Set([gone, built, lately, here, lost].map((p) => p.lot)).size === 5);
  await built.bot.keep();
  built.bot.send({ type: 'piece_add', lot: built.lot, k: 1, ps: [[BY_KEY.foundation.id, 3, 0, 0, 0, 0, 0]] });
  await sleep(300);
  check('one of them has built', built.bot.last('piece_add')?.ids?.length === 1, built.bot.last('piece_no'));

  /** Everything `days` ago for these people. */
  const age = (people, days) => () => {
    const land = read('land');
    const profiles = read('profiles');
    for (const { pid } of people) {
      for (const lot of Object.values(land.lots)) if (lot.owner === pid) lot.at = Date.now() - days * DAY;
      for (const p of Object.values(profiles.profiles)) if (p.pid === pid) p.lastSeen = Date.now() - days * DAY;
    }
    return { land, profiles };
  };
  await restart(() => {
    const { land, profiles } = age([gone, built, here, lost], 31)();
    for (const lot of Object.values(land.lots)) if (lot.owner === lately.pid) lot.at = Date.now() - 90 * DAY;
    for (const [key, p] of Object.entries(profiles.profiles)) {
      if (p.pid === lately.pid) p.lastSeen = Date.now() - 29 * DAY;
      if (p.pid === lost.pid) delete profiles.profiles[key];
    }
    write('land', land);
    write('profiles', profiles);
  });
  const back = await join(token('d'), 'Here'); // back before the first look round
  await sleep(2600);
  check('an empty lot is given back', back.last('lot_free')?.i === gone.lot && back.count('lot_free') === 1, back.log.filter((m) => m.type === 'lot_free'));
  check('and its street goes dark for whoever is watching', back.last('street')?.lot === gone.lot && back.last('street').s === null);
  check('someone who is here keeps theirs', back.welcome.land.lit && back.welcome.land.mine === here.lot);

  const newcomer = await settle('f', 'New');
  const owners = Object.fromEntries(newcomer.bot.welcome.land.lots.map((l) => [l.i, l.owner]));
  check('a house, a month not up and a lost record all keep theirs', owners[built.lot] === built.pid && owners[lately.lot] === lately.pid && owners[lost.lot] === lost.pid);
  check('the next person gets it', newcomer.lot === gone.lot && !newcomer.bot.welcome.land.lit && newcomer.bot.last('lot')?.lot.owner === newcomer.pid);
  back.at(g.x, 0, g.z);
  await sleep(900);
  const seen = back.log.findLast((m) => m.type === 'build' && m.lot === gone.lot);
  check('old keys do not open it', seen && seen.crew.length === 0, seen);

  const returned = await join(token('a'), 'Gone');
  const { land } = returned.welcome;
  check('whoever had it comes back to a lit lamp on another', land.lit && land.moved === true && land.mine !== gone.lot && LOTS[land.mine]);
  check('and everyone hears of it', back.last('lot')?.lot.i === land.mine);

  // Nobody took it in the meantime: it's the same lot again.
  await restart(() => {
    const aged = age([gone], 40)();
    write('land', aged.land);
    write('profiles', aged.profiles);
  });
  const watcher = await join(token('d'), 'Here');
  await sleep(2600);
  check('it can happen twice', watcher.last('lot_free')?.i === land.mine);
  const twice = await join(token('a'), 'Gone');
  check('and an untaken lot is still theirs', twice.welcome.land.lit && twice.welcome.land.mine === land.mine && !twice.welcome.land.moved);
}
