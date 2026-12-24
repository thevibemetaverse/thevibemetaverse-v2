// @ts-check
/**
 * Tiny event bus. Modules announce things here instead of importing each other.
 * Event names and payloads are documented in docs/ARCHITECTURE.md.
 */

/** @type {Map<string, Set<(payload: any) => void>>} */
const listeners = new Map();

/**
 * @param {string} event
 * @param {(payload: any) => void} cb
 * @returns {() => void} unsubscribe
 */
export function on(event, cb) {
  let set = listeners.get(event);
  if (!set) listeners.set(event, (set = new Set()));
  set.add(cb);
  return () => set.delete(cb);
}

/** @param {string} event @param {any} [payload] */
export function emit(event, payload) {
  const set = listeners.get(event);
  if (!set) return;
  for (const cb of set) {
    try {
      cb(payload);
    } catch (err) {
      console.error(`[bus] "${event}" listener failed:`, err);
    }
  }
}
