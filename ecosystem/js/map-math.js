// The Map sheet's pure parts (no DOM, no three.js), so node can test them (qa/hud-unit.mjs).

/** One track's group on the Map: its name, the board's top 3, and an offer to post a device best that never made the board.
 * `board` is race.js raceBoard(id) ({ status, top }), `best` the device's best for that track ({ ms, splits, posted }) or null,
 * `fmt` the lap clock format. `note` is the line shown instead of rows (loading, empty, offline); `offline` is true when the board is. */
export function trackMapGroup({ name, board, best, fmt }) {
  const ok = board?.status === "ok", offline = board?.status === "offline";
  const rows = ok ? (board.top ?? []).slice(0, 3).map((r) => ({ name: r.name, time: fmt(r.ms) })) : [];
  const note = rows.length ? null : offline ? "Leaderboard offline" : ok ? "No times yet. Set the first." : "Loading the top 3…";
  return { title: name, rows, offline, note, offer: unpostedBest(best, fmt) ? { text: "Not on the board yet." } : null };
}

/** The device's best when it never made the board and can be posted (it has its splits), with the line the Map shows
 * under the Lap record (6 Nov 2026: a refused lap could only be posted from a finish card). Else null. */
export function unpostedBest(best, fmt) {
  return best && Array.isArray(best.splits) && !best.posted ? { best, text: "Not on the board yet." } : null; // the card above already shows the time
}
