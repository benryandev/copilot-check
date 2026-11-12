// The organiser's preview key on this page (race-post.js takePreview, previewOn): ?preview=<16 hex> is kept for the tab in
// sessionStorage and taken out of the address bar (the other parameters stay), once, as the page loads. race.js imports this
// first, so the key is in place before any request. With no key stored, previewKey() is null and nothing changes.
import { takePreview, previewOn, PREVIEW_STORE, PREVIEW_RE } from "./race-post.js";
import { visitorFlags } from "./track-math.js";

let key = null;
const loc = globalThis.location; // none when node imports this for a test: then there is never a key
const taken = loc ? takePreview(loc.search) : null;
if (taken) {
  key = taken.key;
  try { sessionStorage.setItem(PREVIEW_STORE, taken.key); } catch { /* storage blocked: this page load only */ }
  try { history.replaceState(history.state, "", loc.pathname + taken.search + loc.hash); } catch {}
} else if (loc) {
  try { const k = sessionStorage.getItem(PREVIEW_STORE); if (k && PREVIEW_RE.test(k)) key = k; } catch {}
}

/** The key to send for a request about `track`, or null (no key, an open track, or a visitor the track is hidden from). */
export const previewKey = (track) => (previewOn(track, key, visitorFlags()) ? key : null);
/** Whether `track`'s board is opened by the preview for this visitor (track-math.js boardOpen's second argument). */
export const previewed = (track) => previewKey(track) !== null;
