// Pure helpers for posting laps (no DOM): which lap to offer, the device's best, the wait after a 429, the post's body.
// Tested in qa/race-unit.mjs.

// The body of POST /race/time: the trace goes as stored (its track's frame), the device token when there is one
export function lapPayload({ track, name, entry, device }) {
  const body = { track, name, ms: entry.ms, splits: entry.splits, trace: entry.trace };
  if (device) body.device = device;
  return body;
}

// The device's best is offered on a slower lap's sheet when it has not been posted yet (a 429 or a missed
// tap left a 24.892 off the board, 1 Nov 2026). Old records saved without splits can't be posted.
export const offerBest = (best, lapMs) =>
  best && Array.isArray(best.splits) && !best.posted && best.ms < lapMs ? best : null;

// Keep ms, splits and the trace of the best lap, so it can be posted later with its ghost, and the layout it was set on
// (`len`, layoutLen of the track), so a relayout under the same id drops it (loadBest)
export function recordBest(best, { ms, splits, trace, len }) {
  if (best && best.ms <= ms) return best;
  const nb = { ms, splits, trace: trace || null, posted: false };
  if (Number.isFinite(len)) nb.len = len;
  return nb;
}

export const markPosted = (best, ms) => (best && best.ms === ms ? { ...best, posted: true } : best);

// The worker's wait plus half a second, between 1 and 30 s; 10 s when it says nothing
export function retryAfterMs(body, header) {
  const s = Number(body?.retryAfter) || Number(header) || 10;
  return Math.min(30, Math.max(1, s)) * 1000 + 500;
}

/** One set of fireworks per record, however many ways the news arrives (the setter's own post, then the room's
 * echo of it). `seen` is the last celebration {key, at}; returns {fire, seen}. */
export function celebrateOnce(seen, { name, ms }, now, windowMs = 20_000) {
  const key = `${name}|${ms}`;
  if (seen && seen.key === key && now - seen.at < windowMs) return { fire: false, seen };
  return { fire: true, seen: { key, at: now } };
}

// The device token: 16 random bytes as hex, made once and kept in this browser, so two people behind one public
// address (a colleague on the same office wifi, 4 Nov 2026) each get their own row on the board. Null when the
// browser cannot keep it (storage blocked, or a write that vanishes): the worker then keys the row by the address
// alone, as it did before.
export const DEVICE_KEY = "eco-device";
export function deviceToken(store, random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  try {
    const have = store.getItem(DEVICE_KEY);
    if (typeof have === "string" && /^[0-9a-f]{32}$/.test(have)) return have;
    const token = [...random(16)].map((b) => b.toString(16).padStart(2, "0")).join("");
    store.setItem(DEVICE_KEY, token);
    return store.getItem(DEVICE_KEY) === token ? token : null;
  } catch {
    return null;
  }
}

// The device's best lap is kept per track. The key and the load take the track id as an argument, so a world
// configured after import (or with no track at all) gets its own record, and a null id reads as none.
export const bestKey = (id) => (id ? `eco-race-best:${id}` : null);
// A layout's signature: the resolved track's lap length in whole metres. A track can keep its id through a relayout (the
// Lagoon's lap went from 779.6 m to 844.5 m as lagoon-v1, 5 Nov 2026, before it opened; the 6 Nov relay took a new id,
// lagoon-v2, 847.8 m), and a best from the old layout may be one the new
// one cannot beat (0:27.922 under a 29.469 s floor), so a record carries the length it was set on.
export const layoutLen = (track) => (track && Number.isFinite(track.len) ? Math.round(track.len) : null);
// Records from before the signature have no `len`. Only the Raceway had bests then and it has never been relaid (642 m), so
// its unsigned records stay good and no hub player loses a best; on any other track an unsigned record is from an old layout.
export const LEGACY_BEST_IDS = ["realfi-v1"];
/** The stored best for track `id` on the layout of length `len` (layoutLen), or null: none, a bad record, or one from
 * another layout (a different `len`, or none on a track that is not in LEGACY_BEST_IDS). The caller may delete a dropped key. */
export function loadBest(read, id, len) {
  const k = bestKey(id);
  if (!k) return null;
  const b = read(k);
  if (!(b && Number.isFinite(b.ms) && b.ms > 0)) return null;
  if (b.len === undefined) return LEGACY_BEST_IDS.includes(id) ? b : null;
  return b.len === len ? b : null;
}
