import { BIOME, LOTS, TILE, arrivalOf, lampOf, lotAt, segmentAt, signalTiles } from '../../public/shared/land.js';

/** Lamps, lots and growing the world. */
export async function run(check, { join, sleep, restart }) {
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  const mine = ada.welcome.land.mine;
  check('newcomers are lent different lots', mine === 0 && bo.welcome.land.mine === 1 && !ada.welcome.land.lit);
  check('lot math agrees with itself', lotAt(LOTS[9].x, LOTS[9].z) === 9 && segmentAt(lampOf(9).x, lampOf(9).z) === 9 && segmentAt(arrivalOf(9).x, arrivalOf(9).z) === 9);

  ada.send({ type: 'lamp_light' });
  await sleep(150);
  check('a lamp cannot be lit from afar', !ada.last('land'));

  const signal = async (bots, ms = 1700) => {
    for (const b of bots) b.send({ type: 'signal', on: true });
    await sleep(ms);
    bots[0].send({ type: 'signal_done' });
    await sleep(200);
    for (const b of bots) b.send({ type: 'signal', on: false });
  };
  const lamp = lampOf(mine);
  ada.at(lamp.x + 8, 0, lamp.z + 8);
  await sleep(80);
  await signal([ada]);
  check('nobody grows the world before their street exists', !ada.last('land'));

  ada.send({ type: 'lamp_light' });
  await sleep(150);
  const street = ada.last('land');
  check('lighting it loads the street for everyone', street?.tiles.length > 100 && bo.last('land')?.tiles.length === street.tiles.length);
  check('and the lot is theirs', bo.last('lot')?.lot.owner === ada.welcome.wallet.pid);

  // Just past the far edge of the street.
  ada.at(lamp.x, 0, LOTS[mine].minZ + 160 - 4);
  await sleep(80);
  await signal([ada], 600);
  check('a short signal does nothing', ada.last('land') === street);
  await signal([ada]);
  const grown = ada.last('land');
  check('a full one loads a little ground', grown !== street && grown.tiles.length === signalTiles(1) * 3 && grown.pid === ada.welcome.wallet.pid);
  check('grass, unless you carry something else', grown.tiles[2] === BIOME.GREEN);
  await signal([ada]);
  check('and then it rests', ada.last('land') === grown);

  const boLamp = lampOf(1);
  bo.at(boLamp.x, 0, boLamp.z);
  await sleep(80);
  bo.send({ type: 'lamp_light' });
  await sleep(5000);
  const at = { x: lamp.x + 64, z: LOTS[mine].minZ + 160 - 4 };
  ada.at(at.x, 0, at.z);
  bo.at(at.x + 9, 0, at.z);
  await sleep(100);
  const before = ada.count('land');
  await signal([ada, bo]);
  const both = ada.log.filter((m) => m.type === 'land').slice(before);
  check('fingertips together load far more', both.reduce((n, m) => n + m.tiles.length / 3, 0) === signalTiles(2) && signalTiles(2) > 2 * signalTiles(1));
  check('and both own some of it', new Set(both.map((m) => m.pid)).size === 2);
  check('new ground touches old ground', Math.abs(both[0].tiles[0] * TILE - at.x) < 200);

  await restart();
  const again = await join('a'.repeat(32), 'Ada');
  check('the land survives a restart', again.welcome.land.lit && again.welcome.land.mine === mine && again.welcome.land.own.length >= signalTiles(1) + 1);
}
