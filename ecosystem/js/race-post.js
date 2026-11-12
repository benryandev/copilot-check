// Pure helpers for posting laps (no DOM): which lap to offer, the device's best, the wait after a 429, the post's body.
// Tested in qa/race-unit.mjs.
import { isHidden } from "./track-math.js";

/** The copilot-watch worker (race.js, and the sheets that post to it). The page's CSP allows it. */
export const API = "https://copilot-watch.benryan.workers.dev";

/** The line for a lap refused because another device holds this board name on the track (the worker's name_taken). */
export const NAME_TAKEN = "That name is taken on this track. Use a different name on this device.";

// ── A key for a closed board ──
// A closed track's board can be opened by a 16 hex key the worker knows. The page may hold one in its address fragment
// as #key=<16 hex> (never sent to a server) or keep it for the tab under KEY_STORE. Nothing here sends it: a module loaded later installs
// the function that adds it to a request (race.js setBoardKey). With no key every request is built as before.
export const KEY_STORE = "eco-key";
export const KEY_RE = /^[0-9a-f]{16}$/;
/** `#key=<16 lower-case hex>` out of a fragment (location.hash): { key, hash } with the rest of the fragment as it was, or null.
 *  A fragment never reaches a server or a Referer; the query is never read. */
export function takeKey(hash) {
  const parts = String(hash ?? "").replace(/^#/, "").split("&").filter(Boolean);
  const i = parts.findIndex((p) => p.startsWith("key="));
  if (i < 0 || !KEY_RE.test(parts[i].slice(4))) return null;
  const key = parts[i].slice(4);
  parts.splice(i, 1);
  return { key, hash: parts.length ? "#" + parts.join("&") : "" };
}
/** The 16 hex key this page holds: the fragment's (`hash` is location.hash), else `stored` (KEY_STORE), else null. */
export const heldKey = (hash, stored) => takeKey(hash)?.key ?? (typeof stored === "string" && KEY_RE.test(stored) ? stored : null);
/** fetch's init with the key added by `add(init, key)`, or `init` itself (the very object) with no key or no `add`. */
export const keyed = (init, key, add) => (key && add ? add(init, key) : init);

// The body of POST /race/time: the trace goes as stored (its track's frame), the device token when there is one
export function lapPayload({ track, name, entry, device }) {
  const body = { track, name, ms: entry.ms, splits: entry.splits, trace: entry.trace };
  if (device) body.device = device;
  return body;
}

/** The lap's trace closed with the finish frame's sample `fin` ([t ms, x, z, heading]): appended as before, unless the finish falls
 * within a millisecond of the last sample (the finish frame landing on a 10 Hz sample's millisecond), when it replaces that
 * sample, so times stay strictly increasing (the worker refuses a repeated time as bad_trace). A new array; `trace` is untouched. */
export function closeTrace(trace, fin) {
  const last = trace[trace.length - 1];
  return last && fin[0] - last[0] < 1 ? [...trace.slice(0, -1), fin] : [...trace, fin];
}

// The device's best is offered on a slower lap's sheet when it has not been posted yet (a 429 or a missed
// tap left a 24.892 off the board, 1 Nov 2026). Old records saved without splits can't be posted.
// A best set while its board was closed (open: false) is never offered.
export const offerBest = (best, lapMs) =>
  best && Array.isArray(best.splits) && !best.posted && best.open !== false && best.ms < lapMs ? best : null;

// Keep ms, splits and the trace of the best lap, so it can be posted later with its ghost, and the layout it was set on
// (`len`, layoutLen of the track), so a relayout under the same id drops it (loadBest), and whether its board was open
// (`open`, track-math.js boardOpen), so a lap driven while the board was closed is never posted (loadBest, offerBest)
export function recordBest(best, { ms, splits, trace, len, open }) {
  if (best && best.ms <= ms) return best;
  const nb = { ms, splits, trace: trace || null, posted: false };
  if (Number.isFinite(len)) nb.len = len;
  if (typeof open === "boolean") nb.open = open;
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
// A lap driven while its track's board is closed (a hidden track: track-math.js boardOpen) is the driver's time and the
// HUD's best, never one to post (final review I3, 12 Nov 2026): a record carries `open`, its board's state when it was set.
// Records from before that mark have none. The Raceway's and the Lagoon's boards were open before it, so theirs stay good; on
// any other track an unmarked record may have been set while closed, so an open board drops it.
export const OPEN_BEFORE_MARK = ["realfi-v1", "lagoon-v2"];
/** The stored best for track `id` on the layout of length `len` (layoutLen), or null: none, a bad record, or one from
 * another layout (a different `len`, or none on a track that is not in LEGACY_BEST_IDS). With the board `open` (the default),
 * also null for a record set while it was closed (open: false, or unmarked on a track not in OPEN_BEFORE_MARK); with it closed,
 * any record of the layout is shown. The caller may delete a dropped key. */
export function loadBest(read, id, len, { open = true } = {}) {
  const k = bestKey(id);
  if (!k) return null;
  const b = read(k);
  if (!(b && Number.isFinite(b.ms) && b.ms > 0)) return null;
  if (open && !(b.open === true || (b.open === undefined && OPEN_BEFORE_MARK.includes(id)))) return null;
  if (b.len === undefined) return LEGACY_BEST_IDS.includes(id) ? b : null;
  return b.len === len ? b : null;
}
