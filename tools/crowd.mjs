/** Walk N bots around a running server and report what each one receives: node tools/crowd.mjs [port] [bots] [seconds] */
import WebSocket from 'ws';

const [port = '3000', bots = '50', seconds = '10'] = process.argv.slice(2);
const n = Number(bots);
let bytes = 0, snaps = 0, open = 0;
const gaps = [];
for (let i = 0; i < n; i++) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  let last = 0;
  ws.on('open', () => {
    open++;
    ws.send(JSON.stringify({ type: 'hello', token: `crowd${i}`.padEnd(32, '0'), name: `Bot ${i}` }));
    const start = Math.random() * 6;
    const r = 10 + Math.random() * 60;
    const [cx, cz] = [[0, 48], [66, 102], [170, 60], [-165, 95], [0, -150]][i % 5];
    setInterval(() => {
      const a = start + Date.now() / 4000;
      ws.send(JSON.stringify({ type: 'state', x: cx + Math.cos(a) * r, y: 0, z: cz + Math.sin(a) * r, ry: a, moving: true, flags: 0 }));
    }, 50);
  });
  ws.on('message', (d) => {
    bytes += d.length;
    if (!String(d).startsWith('{"type":"snap"')) return;
    snaps++;
    const now = performance.now();
    if (last) gaps.push(now - last);
    last = now;
  });
  ws.on('close', () => open--);
}
setTimeout(() => { bytes = snaps = gaps.length = 0; }, 3000);
setTimeout(() => {
  gaps.sort((a, b) => a - b);
  const s = Number(seconds);
  console.log({ connected: open, snapsPerSecond: +(snaps / n / s).toFixed(1), kBpsEach: +(bytes / n / s / 1024).toFixed(1), gapP50: Math.round(gaps[gaps.length >> 1]), gapP99: Math.round(gaps[Math.floor(gaps.length * 0.99)]) });
  process.exit(0);
}, 3000 + Number(seconds) * 1000);
