import { readFileSync } from 'fs';
import { join as path } from 'path';
import { lampOf } from '../../public/shared/land.js';

/** Keeping a home, and opening it from somewhere else. */
export async function run(check, { join, sleep, restart, dataDir }) {
  const pass = 'correct horse battery';
  const ada = await join('a'.repeat(32), 'Ada');
  const lamp = lampOf(ada.welcome.land.mine);
  ada.at(lamp.x, 0, lamp.z);
  await sleep(80);
  ada.send({ type: 'lamp_light' });
  ada.send({ type: 'account_make', name: 'Ada', pass: 'short' });
  await sleep(150);
  check('weak passwords are refused', ada.last('account')?.why === 'pass');
  ada.send({ type: 'account_make', name: 'Ada', pass });
  await sleep(400);
  check('a home can be kept', ada.last('account')?.ok && ada.last('account').name === 'Ada');

  const eve = await join('e'.repeat(32), 'Eve');
  eve.send({ type: 'account_make', name: 'aDA', pass });
  await sleep(300);
  check('a name can be kept once', eve.last('account')?.why === 'taken');
  eve.send({ type: 'account_open', name: 'Ada', pass: 'incorrect horse' });
  await sleep(300);
  const wrong = eve.last('account')?.why;
  eve.send({ type: 'account_open', name: 'constructor', pass: 'incorrect horse' });
  await sleep(300);
  check('a wrong password and an unknown name look the same', wrong === 'wrong' && eve.last('account')?.why === 'wrong');

  const phone = await join('p'.repeat(32), 'Phone');
  phone.send({ type: 'account_open', name: 'ada', pass });
  await sleep(400);
  check('the right one opens it', phone.last('account')?.ok && phone.last('account').moved);
  const back = await join('p'.repeat(32), 'Ada');
  check('and it is the same person, with the same home', back.welcome.wallet.pid === ada.welcome.wallet.pid && back.welcome.land.lit && back.welcome.account === 'Ada');

  await restart();
  const files = ['accounts', 'profiles'].map((f) => readFileSync(path(dataDir, `${f}.json`), 'utf8')).join('');
  check('no password or token is ever written down', !files.includes(pass) && !files.includes('p'.repeat(32)) && !files.includes('a'.repeat(32)));
  const later = await join('p'.repeat(32), 'Ada');
  check('it survives a restart', later.welcome.wallet.pid === ada.welcome.wallet.pid);
  later.send({ type: 'account_end' });
  await sleep(150);
  const out = await join('p'.repeat(32), 'Phone');
  check('signing out makes that browser itself again', out.welcome.wallet.pid === phone.welcome.wallet.pid && !out.welcome.account);
  for (let i = 0; i < 12; i++) {
    out.send({ type: 'account_open', name: 'Ada', pass: `guess number ${i}` });
    await sleep(120);
  }
  check('guessing is slowed down', out.count('account') < 9);
}
