import { FLAME, LAST, SHORTEST, START } from '../../public/shared/run.js';

/** The run from Juno's corner: a clock nobody can fake, a light that has to be fetched, and ghosts of real runs. */
export async function run(check, { join, sleep, restart }) {
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  ada.send({ type: 'run_go' });
  await sleep(120);
  check('no starting from the lawn', !ada.last('run_on'));
  /** Move in steps a person could. */
  const go = async (who, from, to, seconds) => {
    const n = Math.ceil(seconds * 20);
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      who.at(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, from.z + (to.z - from.z) * k);
      await sleep(50);
    }
  };
  ada.at(START.x, 0, START.z);
  bo.at(START.x + 6, 0, START.z);
  await sleep(100);
  ada.send({ type: 'run_go' });
  await sleep(120);
  check('over the chalk, and everyone near knows', bo.last('run_on')?.id === ada.welcome.id);
  ada.at(LAST.x, 0, LAST.z);
  await sleep(200);
  check('nobody gets there by not being in between', bo.last('run_off')?.id === ada.welcome.id && !ada.last('run_done'));

  ada.at(START.x, 0, START.z);
  bo.send({ type: 'run_go' });
  await sleep(100);
  ada.send({ type: 'run_go' });
  await sleep(100);
  // Bo goes straight down the street. Ada goes over the roofs.
  await Promise.all([
    go(bo, { ...START }, { ...LAST }, SHORTEST + 3),
    go(ada, { ...START }, { ...FLAME }, 6).then(() => go(ada, { ...FLAME }, { ...LAST }, SHORTEST - 5)),
  ]);
  await sleep(200);
  check('the lamp by the sofa gives you a light', bo.log.some((m) => m.type === 'run_lit' && m.id === ada.welcome.id));
  const done = bo.last('run_done');
  check('the last lamp wants one', done?.id === ada.welcome.id && !bo.log.some((m) => m.type === 'run_done' && m.id === bo.welcome.id));
  check('the server held the clock', done?.time > SHORTEST && done.time < 22, String(done?.time));
  await restart();
  const again = await join('b'.repeat(32), 'Bo');
  again.send({ type: 'run_ask' });
  await sleep(200);
  const runs = again.last('runs');
  const [ghost] = runs?.ghosts ?? [];
  check('her run is still there tomorrow', runs?.list[0]?.name === 'Ada' && Math.abs(ghost.path.length / 3 - ghost.time * 10) < 3 && ghost.path.every(Number.isFinite));
}
