import 'dotenv/config';
import compression from 'compression';
import express from 'express';
import { createServer } from 'http';
import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { PORTALS_PRODUCTION_ORIGIN } from './vendor/portals/sdk/network.js';
import { attachMultiplayerWebSocket } from './server/multiplayer-ws.js';
import { withStartupHints } from './server/preload.js';
import { tokenKey } from './server/profiles.js';
import { flushAllStores } from './server/store.js';

/** Ensure the static portal hub (network index) is listed so the metaverse is not the only destination. */
function mergePortalHub(entries, portalsOrigin) {
  const list = Array.isArray(entries) ? [...entries] : [];
  const origin = portalsOrigin.replace(/\/$/, '');
  const hubUrl = `${origin}/`;
  const hubOrigin = new URL(hubUrl).origin;
  const hasHub = list.some((p) => {
    if (!p?.url) return false;
    try {
      const u = new URL(p.url);
      if (u.origin !== hubOrigin) return false;
      const path = u.pathname.replace(/\/$/, '') || '/';
      return path === '/' || path === '/index.html';
    } catch {
      return false;
    }
  });
  if (!hasHub) {
    list.push({
      slug: 'portal-network',
      title: 'Portal Network',
      url: hubUrl,
    });
  }
  return list;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(compression());
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  next();
});

const PORTALS_BASE = (process.env.PORTALS_SERVER || PORTALS_PRODUCTION_ORIGIN).replace(/\/$/, '');
/** The registry is asked once a minute however many people open the game, and never waited for longer than this. */
const PORTALS_FRESH_MS = 60_000;
const PORTALS_WAIT_MS = 5_000;
/** @type {{ at: number, list: Promise<any[]> }} */
let portals = { at: -Infinity, list: Promise.resolve([]) };

async function askForPortals() {
  try {
    const r = await fetch(`${PORTALS_BASE}/portals.json`, { signal: AbortSignal.timeout(PORTALS_WAIT_MS) });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const data = await r.json();
    return mergePortalHub(data, PORTALS_BASE);
  } catch (err) {
    console.warn('Could not reach portals server:', err.message);
    return [];
  }
}

// Before express.static so this is never shadowed by public/portals.json
app.get('/portals.json', async (req, res) => {
  if (Date.now() - portals.at > PORTALS_FRESH_MS) portals = { at: Date.now(), list: askForPortals() };
  // Remove our own entry so we never show a portal back to ourselves
  const self = req.get('host');
  res.json((await portals.list).filter((p) => {
    try { return new URL(p.url).host !== self; } catch { return false; }
  }));
});

const YEAR_MS = 365 * 86_400_000;
const isLocal = (/** @type {string} */ host) => /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
/**
 * Keep a browser's token in a cookie as well as its localStorage. It has to come from here: Safari deletes whatever a page
 * stores by itself after a week without a visit, and the way home with it. The page reads it back (net.js), so no HttpOnly.
 * Only JSON is read, which another site can't send, so nobody can be handed someone else's token.
 */
app.post('/remember', express.json({ limit: '1kb' }), (req, res) => {
  const token = req.body?.token;
  if (!tokenKey(token)) return res.sendStatus(400);
  res.cookie('vibe_token', token, { maxAge: YEAR_MS, sameSite: 'lax', secure: !isLocal(req.get('host') ?? '') }).sendStatus(204);
});

// Vendored libs and models are never edited in place — let browsers keep them.
app.use('/vendor', express.static(join(__dirname, 'public', 'vendor'), { maxAge: '30d' }));
app.use('/assets', express.static(join(__dirname, 'assets'), { maxAge: '7d' }));

/** @type {{ page: string, hinted: Promise<string> }} */
let front = { page: '', hinted: Promise.resolve('') };

/** Link previews need an absolute image address, and only the request knows which domain we're on. */
app.get('/', async (req, res, next) => {
  try {
    const page = await readFile(join(__dirname, 'public', 'index.html'), 'utf8');
    if (page !== front.page) front = { page, hinted: withStartupHints(page) };
    const host = req.get('host') ?? '';
    const local = isLocal(host);
    // TLS ends at the load balancer, so the request itself always looks like plain http.
    const origin = /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `${local ? 'http' : 'https'}://${host}` : '';
    res.set('Cache-Control', 'no-cache').type('html').send((await front.hinted).replace('content="/og.jpg"', `content="${origin}/og.jpg"`));
  } catch (err) {
    next(err);
  }
});
app.use(express.static(join(__dirname, 'public')));
// Portal mesh: always served from vendor/ (separate portals repo is not bundled on deploy).
// If you clone the portals repo beside this app (../portals), that copy wins locally for iteration.
const siblingPortals = join(__dirname, '..', 'portals');
if (existsSync(siblingPortals)) {
  app.use('/vendor/portals', express.static(siblingPortals));
}
app.use('/vendor/portals', express.static(join(__dirname, 'vendor', 'portals')));

const server = createServer(app);
const hub = attachMultiplayerWebSocket(server);

let open = false;
server.listen(PORT, () => {
  open = true;
  console.log(`Server running at http://localhost:${PORT}`);
});

// Something nobody foresaw: write everything down and let the host start us again. Not before we're open, though: a second
// copy that finds the port taken would write yesterday's world over today's.
process.on('uncaughtException', (err) => {
  console.error('[server] stopping after an unexpected error:', err);
  if (open) flushAllStores();
  process.exit(1);
});

// Deploys send SIGTERM; make sure builds, wallets and records hit the disk first.
// Everyone who's in is told first, and gets a moment to hear it (public/modules/updating.js).
const GOODBYE_MS = 150;
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    if (!open) process.exit(0);
    server.close();
    hub.broadcast({ type: 'updating' });
    flushAllStores();
    setTimeout(() => {
      flushAllStores();
      process.exit(0);
    }, GOODBYE_MS);
  });
}
