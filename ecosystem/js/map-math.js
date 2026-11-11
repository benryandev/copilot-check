// The Map sheet's pure parts (no DOM), so node can test them (qa/hud-unit.mjs, qa/track-enzo-unit.mjs for mapTracks).
import { isHidden, BOARD_CLOSED_NOTE } from "./track-math.js";

/** One track's group on the Map: its name, the board's top 3, and an offer to post a device best that never made the board.
 * `board` is race.js raceBoard(id) ({ status, top }), `best` the device's best for that track ({ ms, splits, posted }) or null,
 * `fmt` the lap clock format. `note` is the line shown instead of rows (loading, empty, offline); `offline` is true when the board is. */
export function trackMapGroup({ name, board, best, fmt }) {
  const ok = board?.status === "ok", offline = board?.status === "offline", closed = board?.status === "closed";
  const rows = ok ? (board.top ?? []).slice(0, 3).map((r) => ({ name: r.name, time: fmt(r.ms) })) : [];
  const note = rows.length ? null : closed ? BOARD_CLOSED_NOTE : offline ? "Leaderboard offline" : ok ? "No times yet. Set the first." : "Loading the top 3…";
  return { title: name, rows, offline, note, offer: !closed && unpostedBest(best, fmt) ? { text: "Not on the board yet." } : null };
}

/** The device's best when it never made the board and can be posted (it has its splits), with the line the Map shows
 * under the Lap record (6 Nov 2026: a refused lap could only be posted from a finish card). Else null. */
export function unpostedBest(best, fmt) {
  return best && Array.isArray(best.splits) && !best.posted ? { best, text: "Not on the board yet." } : null; // the card above already shows the time
}

/** The tracks the Map lists and counts: every track but a hidden one (track-math.js isHidden; `flags` is { local, search }). */
export const mapTracks = (list, flags) => list.filter((t) => !isHidden(t, flags));

/** The racetrack card's line for a visitor at HQ: how many tracks the world holds, in words. Null when there is none. */
export function trackCountLine(n) {
  if (!(n >= 1)) return null;
  if (n === 1) return "There is a racetrack out here";
  const words = ["two", "three", "four", "five", "six", "seven", "eight", "nine"];
  return `There are ${words[n - 2] ?? n} racetracks out here`;
}

/** A district row's count on the Places tab: "1 stop", "6 stops". */
export const placeCount = (n) => `${n} ${n === 1 ? "stop" : "stops"}`;

/** Which tab an arrow, Home or End key moves to from `current` in `tabs` (wrapping), or null for any other key. */
export function nextTab(tabs, current, key) {
  const i = tabs.indexOf(current);
  if (i < 0) return null;
  if (key === "ArrowRight") return tabs[(i + 1) % tabs.length];
  if (key === "ArrowLeft") return tabs[(i - 1 + tabs.length) % tabs.length];
  if (key === "Home") return tabs[0];
  if (key === "End") return tabs[tabs.length - 1];
  return null;
}
