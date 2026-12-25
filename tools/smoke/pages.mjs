import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join as path } from 'path';
import { fileURLToPath } from 'url';
import { startupFiles } from '../../server/preload.js';

const ROOT = path(fileURLToPath(import.meta.url), '..', '..', '..');

/** What a first visit downloads: nothing missing, nothing that could have waited. */
export async function run(check, { port }) {
  const at = `http://localhost:${port}`;
  const page = await (await fetch(at)).text();
  const asked = [...page.matchAll(/<link rel="(?:modulepreload|preload|stylesheet)" href="([^"]+)"/g)].map((m) => new URL(m[1], `${at}/`).pathname);
  const missing = [];
  for (const url of asked) if (!(await fetch(at + url)).ok) missing.push(url);
  check('every file the page asks for up front exists', asked.length > 50 && !missing.length, missing.join(' '));
  check('the page asks for each of them once', new Set(asked).size === asked.length);
  // Below them, the first visit works and every visit after it, with the files cached, does not start.
  const map = page.indexOf('<script type="importmap">');
  check('the import map comes before every module the page asks for', map > 0 && map < page.search(/<link rel="modulepreload"|<script type="module"/));
  const start = await startupFiles(page, '/modules/game.js');
  check('all the code needed to start is asked for at once', start.every((url) => asked.includes(url)));
  const early = start.filter((url) => /bench|\/lake\/(rod|things|creatures)|regions\/(neon-ward|cold-storage|chip-mesa|default)\.js|DRACO.*wasm/.test(url));
  check('far places and the speed test wait until they matter', !early.length, early.join(' '));

  // A file named in an import that isn't there breaks the game for everyone, and only in a browser.
  const files = readdirSync(path(ROOT, 'public', 'modules'), { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
  const lost = [];
  for (const file of files) {
    const full = path(ROOT, 'public', 'modules', file);
    for (const [, name] of readFileSync(full, 'utf8').matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+\.js)'/g)) {
      if (!existsSync(path(full, '..', name)) || !statSync(path(full, '..', name)).isFile()) lost.push(`${file} → ${name}`);
    }
  }
  check('no import leads nowhere', files.length > 100 && !lost.length, lost.join(', '));
  const kept = (await fetch(`${at}/vendor/three-0.172.0/three.core.min.js`)).headers.get('cache-control');
  check('the engine is kept by the browser, the game is checked for changes', /max-age=2592000/.test(kept ?? '')
    && /max-age=0/.test((await fetch(`${at}/modules/game.js`)).headers.get('cache-control') ?? ''));
}
