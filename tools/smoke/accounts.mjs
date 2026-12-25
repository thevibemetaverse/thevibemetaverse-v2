import { readFileSync } from 'fs';
import { join as path } from 'path';
import { lampOf } from '../../public/shared/land.js';

/** Keeping a home, and opening it from somewhere else. */
export async function run(check, { join, sleep, restart, dataDir, port }) {
  const pass = 'correct horse battery';
  /** Send, then wait for the reply itself: hashing a password takes as long as the machine needs. */
  const ask = async (/** @type {any} */ who, /** @type {object} */ msg) => {
    const had = who.count('account');
    who.send(msg);
    for (let i = 0; i < 100 && who.count('account') === had; i++) await sleep(50);
  };
  const ada = await join('a'.repeat(32), 'Ada');
  const lamp = lampOf(ada.welcome.land.mine);
  ada.at(lamp.x, 0, lamp.z);
  await sleep(80);
  ada.send({ type: 'lamp_light' });
  await ask(ada, { type: 'account_make', name: 'Ada', pass: 'short' });
  check('weak passwords are refused', ada.last('account')?.why === 'pass');
  await ask(ada, { type: 'account_make', name: 'Ada', pass });
  check('a home can be kept', ada.last('account')?.ok && ada.last('account').name === 'Ada');

  const eve = await join('e'.repeat(32), 'Eve');
  await ask(eve, { type: 'account_make', name: 'aDA', pass });
  check('a name can be kept once', eve.last('account')?.why === 'taken');
  await ask(eve, { type: 'account_open', name: 'Ada', pass: 'incorrect horse' });
  const wrong = eve.last('account')?.why;
  await ask(eve, { type: 'account_open', name: 'constructor', pass: 'incorrect horse' });
  check('a wrong password and an unknown name look the same', wrong === 'wrong' && eve.last('account')?.why === 'wrong');

  const phone = await join('p'.repeat(32), 'Phone');
  await ask(phone, { type: 'account_open', name: 'ada', pass });
  check('the right one opens it', phone.last('account')?.ok && phone.last('account').moved);
  check('and says what they go by, so the new browser does not rename them', phone.last('account').called === 'Ada');
  const back = await join('p'.repeat(32), 'Ada');
  check('and it is the same person, with the same home', back.welcome.wallet.pid === ada.welcome.wallet.pid && back.welcome.land.lit && back.welcome.account === 'Ada');

  const cleared = await join('a'.repeat(32), 'Made Up', { madeUp: true });
  check('a name made up by a browser that forgot yours does not replace it', cleared.welcome.name === 'Ada');
  const renamed = await join('a'.repeat(32), 'Ada L');
  check('a name you chose does', renamed.welcome.name === 'Ada L');

  const remember = (/** @type {any} */ body, type = 'application/json') => fetch(`http://localhost:${port}/remember`, { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
  const kept = (await remember({ token: 'a'.repeat(32) })).headers.get('set-cookie') ?? '';
  check('the browser gets a cookie that lasts', kept.startsWith(`vibe_token=${'a'.repeat(32)};`) && /Max-Age=31536000/.test(kept) && /SameSite=Lax/.test(kept));
  const refused = [await remember({ token: 'x; Domain=evil' }), await remember({}), await remember({ token: 'a'.repeat(32) }, 'text/plain')];
  check('nothing else can be put in it, and no other site can set it', refused.every((r) => r.status === 400 && !r.headers.get('set-cookie')));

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
