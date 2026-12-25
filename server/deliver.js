/** Someone this far behind isn't reading at all, and would fill our memory. */
const MAX_BACKLOG_BYTES = 8 * 1024 * 1024;

/** Send, unless nobody is reading at the other end. @param {import('ws').WebSocket} ws @param {string} raw */
export function deliver(ws, raw) {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > MAX_BACKLOG_BYTES) ws.terminate();
  else ws.send(raw);
}
