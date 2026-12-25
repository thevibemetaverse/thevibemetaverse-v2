/** Shared input hygiene for everything that arrives over the socket. */

const CONTROL_CHARS = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Trim, strip control / bidi-override characters, collapse whitespace, cap length. */
export function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return [...value.slice(0, maxLength * 4).replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()]
    .slice(0, maxLength)
    .join('');
}

export function clampNumber(value, min, max, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Integer in [min, max], or null when the input isn't one. */
export function intInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max ? value : null;
}

// Deliberately short: slurs and the worst of it, matched through common leetspeak.
const BLOCKED = [
  'n[i1!]gg(?:er|a|uh)s?', 'f[a@]gg?[o0]ts?', 'k[i1]kes?', 'ch[i1]nks?', 'sp[i1]cs?', 'tr[a@]nn(?:y|ies)',
  'r[e3]t[a@]rd(?:ed|s)?', 'c[u\\*]nts?', 'kys', 'kill yourself', 'r[a@]p(?:e|ed|ist)', 'n[a@]z[i1]s?', 'h[i1]tler',
];
const BLOCKED_RE = new RegExp(`(?<![a-z])(?:${BLOCKED.join('|')})(?![a-z])`, 'gi');

/** Mask blocked words with stars; everything else passes through untouched. */
export function maskProfanity(text) {
  return text.replace(BLOCKED_RE, (m) => '✶'.repeat(m.length));
}

/** cleanText + maskProfanity — use for anything other players will read. */
export function cleanPublicText(value, maxLength) {
  return maskProfanity(cleanText(value, maxLength));
}

/**
 * Sites whose models everyone's browser may be told to fetch, e.g. `models.example.com`. Empty by default: otherwise one
 * visitor could make everybody else download anything, from a server that then knows all their addresses.
 */
const AVATAR_HOSTS = new Set((process.env.AVATAR_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));

/** Bundled model path or a .glb/.gltf on one of AVATAR_HOSTS; anything else becomes '' (default avatar). */
export function cleanAvatarUrl(value) {
  if (typeof value !== 'string' || value.length > 400) return '';
  if (/^assets\/models\/[\w.-]+\.glb$/.test(value)) return value;
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && AVATAR_HOSTS.has(u.host) && /\.(glb|gltf)$/i.test(u.pathname)) return u.href;
  } catch {
    /* fall through */
  }
  return '';
}
