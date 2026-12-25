import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'fs';
import { rename, writeFile } from 'fs/promises';
import { join } from 'path';

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), 'data');
const SAVE_DEBOUNCE_MS = 2_000;

/**
 * Tiny JSON-file persistence. Everything lives in memory; `save()` schedules a
 * debounced, atomic (write + rename) flush to `DATA_DIR/<name>.json`.
 *
 * If the directory can't be written (read-only container) the store keeps
 * working in memory and logs once — the world never goes down over a disk.
 *
 * @template T
 * @typedef {{ data: T, save: () => void, flushSync: () => void }} Store
 */

/** @type {Map<string, Store<any>>} */
const stores = new Map();
let diskOk = true;

/** Saves from before homes had lots are copied to v1/ once, before anything can write to them. */
function keepOriginals() {
  const from = readdirSync(DATA_DIR).filter((f) => f.endsWith('.json'));
  if (!from.includes('plots.json') || from.includes('land.json') || existsSync(join(DATA_DIR, 'v1'))) return;
  // Under another name until it's complete, so a copy cut short is made again.
  const tmp = join(DATA_DIR, 'v1.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp);
  for (const f of from) copyFileSync(join(DATA_DIR, f), join(tmp, f));
  renameSync(tmp, join(DATA_DIR, 'v1'));
}

function diskFailed(err) {
  if (diskOk) console.warn('[store] persistence disabled (memory only):', err.message);
  diskOk = false;
}

try {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  keepOriginals();
} catch (err) {
  diskFailed(err);
}

const isPlain = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Lists stay lists and maps stay maps; plain values may change type between versions. @param {any} a @param {any} b */
const sameShape = (a, b) => (Array.isArray(b) ? Array.isArray(a) : isPlain(b) ? isPlain(a) : true);

/**
 * @template T
 * @param {string} name - file-safe store name
 * @param {T} defaults - shape used when no file exists yet
 * @returns {Store<T>}
 */
export function openStore(name, defaults) {
  const existing = stores.get(name);
  if (existing) return existing;

  const file = join(DATA_DIR, `${name}.json`);
  let data = structuredClone(defaults);
  try {
    if (existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (!isPlain(saved)) throw new Error('not a save');
      const wrong = Object.keys(defaults).filter((key) => Object.hasOwn(saved, key) && !sameShape(saved[key], defaults[key]));
      if (wrong.length) {
        // Readable but damaged: keep the parts that make sense, and a copy of how it was.
        console.error(`[store] ${name}.json has unusable ${wrong.join(', ')}; keeping a copy`);
        copyFileSync(file, `${file}.corrupt-${Date.now()}`);
        for (const key of wrong) delete saved[key];
      }
      data = { ...data, ...saved };
    }
  } catch (err) {
    // Keep the unreadable file for inspection instead of overwriting it.
    console.error(`[store] ${name}.json is unreadable, starting fresh:`, err.message);
    try {
      renameSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      /* ignore */
    }
  }

  let timer = null;
  let writing = false;
  let dirty = false;

  async function flush() {
    timer = null;
    if (!diskOk) return;
    if (writing) {
      dirty = true;
      return;
    }
    writing = true;
    try {
      const tmp = `${file}.tmp`;
      await writeFile(tmp, JSON.stringify(store.data));
      await rename(tmp, file);
    } catch (err) {
      diskFailed(err);
    }
    writing = false;
    if (dirty) {
      dirty = false;
      store.save();
    }
  }

  const store = {
    data,
    save() {
      if (!timer) timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
    },
    flushSync() {
      if (!diskOk) return;
      if (timer) clearTimeout(timer);
      timer = null;
      try {
        const tmp = `${file}.sync.tmp`;
        writeFileSync(tmp, JSON.stringify(store.data));
        renameSync(tmp, file);
      } catch (err) {
        diskFailed(err);
      }
    },
  };
  stores.set(name, store);
  return store;
}

/** Flush every store synchronously — call on shutdown so deploys don't lose data. */
export function flushAllStores() {
  for (const s of stores.values()) s.flushSync();
}
