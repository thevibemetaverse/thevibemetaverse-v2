/**
 * One job: when the site can't be reached, because it's being updated, show a page that says so and tries again.
 * It keeps that one page and nothing else, and leaves every other request alone, so nobody is ever left on an old version.
 */
const PAGE = '/updating.html';
const KEEP = 'updating-1';
/** A server that hasn't said a word for this long isn't there. */
const WAIT_MS = 20_000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(KEEP).then((c) => c.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('updating-') && k !== KEEP).map((k) => caches.delete(k)))));
});

async function pageOrSorry(request) {
  try {
    const res = await Promise.race([fetch(request), new Promise((_, no) => setTimeout(no, WAIT_MS, new Error('no answer')))]);
    if (![502, 503, 504].includes(res.status)) return res;
  } catch { /* nobody there */ }
  return (await caches.match(PAGE)) ?? Response.error();
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const { origin, pathname } = new URL(request.url);
  if (request.mode === 'navigate' && request.method === 'GET' && origin === location.origin && pathname === '/') e.respondWith(pageOrSorry(request));
});
