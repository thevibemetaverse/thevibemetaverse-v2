/**
 * End-to-end server checks against a throwaway instance: node tools/smoke-server.mjs
 * Starts its own server on a spare port with a temp DATA_DIR, plays a few bots, restarts it, checks what survived.
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import WebSocket from 'ws';
import { ZONES } from '../public/modules/constants.js';
import { WORLD_LIMIT } from '../public/shared/land.js';
import { plotFrame } from '../public/shared/plots-codec.js';

const PORT = Number(process.env.SMOKE_PORT) || 5000 + (process.pid % 4000); // several checkouts may test at once
const dir = mkdtempSync(join(tmpdir(), 'vibe-smoke-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

function check(name, ok, got) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) { failures++; if (process.env.WHY) console.log(JSON.stringify(got)); }
}

async function startServer() {
  const proc = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => proc.stdout.on('data', (d) => String(d).includes('running') && r()));
  return proc;
}

async function stopServer(proc) {
  const gone = new Promise((r) => proc.on('exit', r));
  proc.kill('SIGTERM');
  await gone;
}

/** @param {string} token @param {string} name @param {object} [hello] anything else to say hello with */
function join_(token, name, hello = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    const log = [];
    const bot = {
      ws, log, welcome: null,
      send: (m) => ws.send(JSON.stringify(m)),
      at: (x, y, z) => bot.send({ type: 'state', x, y, z, ry: 0, moving: true, flags: 0 }),
      last: (type) => log.findLast((m) => m.type === type),
      count: (type) => log.filter((m) => m.type === type).length,
      /** A name and a password, which a first house needs. */
      async keep() {
        const had = bot.count('account');
        bot.send({ type: 'account_make', name: `${name} ${bot.welcome.wallet.pid.slice(0, 6)}`, pass: 'only for the test' });
        for (let i = 0; i < 100 && bot.count('account') === had; i++) await sleep(50);
        if (!bot.last('account')?.ok) throw new Error(`no account for ${name}: ${bot.last('account')?.why}`);
      },
    };
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      log.push(m);
      if (m.type === 'welcome') {
        bot.welcome = m;
        resolve(bot);
      }
    });
    ws.on('error', reject);
    ws.on('open', () => bot.send({ type: 'hello', token, name, ...hello }));
  });
}

let server;

async function core() {
  server = await startServer();
  try {
    const ada = await join_('a'.repeat(32), 'Ada');
    const bo = await join_('b'.repeat(32), 'Bo');
    await sleep(100);

    check('welcome carries a wallet and features', ada.welcome.wallet?.pid && ada.welcome.progress && ada.welcome.plots && ada.welcome.race && ada.welcome.fish);
    check('others are announced', ada.last('player_joined')?.name === 'Bo');

    bo.at(9e9, 'x', 5);
    await sleep(200);
    const snap = ada.last('snap')?.p.find(([id]) => id === bo.welcome.id);
    check('positions are clamped and sanitised', snap && snap[1] === WORLD_LIMIT && Number.isFinite(snap[2]));

    ada.send({ type: 'chat', text: 'hello <b>world</b>\u202e' });
    await sleep(200);
    check('chat is relayed as plain text', bo.last('chat')?.text.startsWith('hello <b>world</b>') && !bo.last('chat').text.includes('\u202e'));
    for (let i = 0; i < 20; i++) ada.send({ type: 'chat', text: `spam ${i}` });
    await sleep(300);
    check('chat is rate limited', bo.count('chat') < 8);

    for (const type of ['buy', 'equip', 'plot_edit', 'plot_claim', 'dust', 'friend', 'race_ring', 'fish_cast', 'star', 'echo', 'lantern_release']) {
      ada.send({ type });
      ada.send({ type, id: '__proto__', p: '__proto__', e: [{}], pid: {}, i: -1, slot: 'constructor', n: 1e99, x: null });
    }
    ada.ws.send('{"type":');
    ada.ws.send('null');
    await sleep(300);
    const before = ada.count('pong');
    ada.send({ type: 'ping' });
    await sleep(200);
    check('malformed input is survived', ada.count('pong') === before + 1);
    check('nothing was given away for free', !ada.last('wallet') && !ada.log.some((m) => m.type === 'reward' && m.dust > 30));

    const plot = plotFrame(7);
    ada.at(plot.x, 0, plot.z);
    await sleep(100);
    ada.send({ type: 'plot_claim', p: 7 });
    await sleep(300);
    check('a plot can be claimed', bo.last('plot')?.plot.owner === ada.welcome.wallet.pid);
    bo.at(plot.x, 0, plot.z);
    await sleep(100);
    bo.send({ type: 'plot_claim', p: 7 });
    await sleep(200);
    check('a taken plot cannot', bo.last('plot_no')?.why === 'taken');
    bo.send({ type: 'plot_heart', p: 7 });
    await sleep(200);
    check('hearts reach the owner', ada.last('plot_loved')?.n === 1);

    ada.at(ZONES.PLAZA.x, 0, ZONES.PLAZA.z);
    await sleep(100);
    const flood = await join_('f'.repeat(32), 'Flood');
    for (let i = 0; i < 1500; i++) flood.send({ type: 'ping' });
    await sleep(600);
    check('flooders are disconnected', flood.ws.readyState !== WebSocket.OPEN);

    const crowd = await Promise.all(Array.from({ length: 60 }, (_, i) => join_(`c${i}`.padEnd(32, '0'), `Crowd${i}`)));
    await sleep(300);
    check('sixty players behind one address all get in', crowd.every((c) => c.ws.readyState === WebSocket.OPEN));

    await stopServer(server);
    check('everyone is told before the server goes away', ada.count('updating') === 1);
    server = await startServer();
    const again = await join_('a'.repeat(32), 'Ada');
    check('identity survives a restart', again.welcome.wallet.pid === ada.welcome.wallet.pid);
    check('homes survive a restart', again.welcome.plots[7].owner === ada.welcome.wallet.pid && again.welcome.plots[7].hearts === 1);
  } finally {
    await stopServer(server);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Every feature keeps its own checks in tools/smoke/<name>.mjs and gets a fresh world to run them in. */
async function feature(name) {
  const { run } = await import(`./smoke/${name}.mjs`);
  server = await startServer();
  try {
    await run(check, {
      join: join_, sleep, port: PORT, dataDir: dir,
      /** `between` runs while nothing is, to put other files in place. */
      restart: async (between) => { await stopServer(server); await between?.(); server = await startServer(); },
    });
  } finally {
    await stopServer(server);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** With no name, run them all side by side, each in its own process. */
async function all() {
  const names = readdirSync(new URL('./smoke/', import.meta.url)).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4));
  rmSync(dir, { recursive: true, force: true });
  await Promise.all(['core', ...names].map((name) => new Promise((done) => {
    const proc = spawn('node', [fileURLToPath(import.meta.url), name], { env: { ...process.env, SMOKE_PORT: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('exit', (code) => {
      console.log(`-- ${name}\n${out.trimEnd()}`);
      if (code) failures++;
      done(undefined);
    });
  })));
}

const only = process.argv[2];
await (!only ? all() : only === 'core' ? core() : feature(only));
console.log(failures ? `${failures} failed` : 'all good');
process.exit(failures ? 1 : 0);
