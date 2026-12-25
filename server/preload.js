import { readFile } from 'fs/promises';
import { dirname, join, posix } from 'path';
import { fileURLToPath } from 'url';

/**
 * There is no bundler, so a browser would find the game's files a few at a time, each naming the next. This reads the
 * same imports once and lists every file the page needs to start, so they can all be asked for at the same moment.
 * Files behind `import()` are left out on purpose: those wait until they matter.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IMPORT = /^\s*(?:import|export)\s(?:[^'"();]*?\sfrom\s*)?['"]([^'"]+)['"]/gm;

const fileOf = (/** @type {string} */ url) => join(ROOT, url.startsWith('/vendor/portals/') ? '' : 'public', url);

/** @param {string} name @param {string} from @param {Record<string, string>} map - the page's import map */
function resolve(name, from, map) {
  if (name.startsWith('/')) return name;
  if (name.startsWith('.')) return posix.join(posix.dirname(from), name);
  if (map[name]) return map[name];
  const folder = Object.keys(map).find((k) => k.endsWith('/') && name.startsWith(k));
  return folder ? map[folder] + name.slice(folder.length) : null;
}

/** Every file reached from `entry` without `import()`, nearest first. @param {string} page - the HTML @param {string} entry */
export async function startupFiles(page, entry) {
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(page)?.[1] ?? '{}').imports ?? {};
  const found = new Set([entry]);
  for (let wave = [entry]; wave.length;) {
    const next = await Promise.all(wave.map(async (url) => {
      const source = await readFile(fileOf(url), 'utf8').catch(() => '');
      return [...source.matchAll(IMPORT)].map((m) => resolve(m[1], url, map));
    }));
    wave = /** @type {string[]} */ ([...new Set(next.flat())].filter((url) => url && !found.has(url)));
    for (const url of wave) found.add(url);
  }
  return [...found];
}

/** The page with a hint for each of those files it doesn't already mention. @param {string} page */
export async function withStartupHints(page, entry = '/modules/game.js') {
  const files = (await startupFiles(page, entry)).filter((url) => !page.includes(`rel="modulepreload" href="${url}"`));
  return page.replace('</head>', () => `${files.map((url) => `  <link rel="modulepreload" href="${url}">`).join('\n')}\n</head>`);
}
