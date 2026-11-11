// The ghost's label and the Ghost setting in Map view. Pure: race.js and runner.js use it, qa/ghost-flags-unit.mjs tests it.
import { armLevel } from "./overpass-math.js";

export const GHOST_KEY = "eco-ghost"; // "off" hides the ghost; anything else (or nothing saved) shows it

/** The tag above the ghost: the driver's name only (the time is on the board, and a long label hid the road). */
export const ghostLabel = (g) => g?.name ?? "";

/** The saved setting read as on or off. */
export const ghostOn = (stored) => stored !== "off";

/** Whether the ghost is drawn: the setting on, no live race hiding it, and the lap clock inside its time plus two seconds. */
export const ghostVisible = ({ pref, liveHidden, elapsed, ms }) => pref && !liveHidden && elapsed != null && elapsed <= ms + 2000;

// ── At a bridge deck ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Where a track crosses itself both arms are under the ghost on the deck's footprint, so its level (overpass-math.js armLevel)
// comes from its lap distance, never from x and z there. Each trace sample's lap distance is found once, when the ghost is
// loaded, by walking the trace forward along the track: sample k is projected onto the centreline only between a little behind
// sample k - 1's distance and as far ahead as the car could have gone since, so the other arm (half a lap away) is never near.
// The first sample is at the line (s = 0). Distances are unwrapped (the last is about the lap's length) and never go back.
const LAP_BACK = 5, LAP_AHEAD = 15, LAP_TOP = 60; // m behind, m ahead plus m/s since the last sample (the car tops out near 30)

/** Lap distance (m from the start line, unwrapped, never decreasing) of each sample of `trace` ([t ms, x, z, h], world
 * coordinates, as the ghost drives it) on `track` (a resolved track: pts, cum, len in the world). */
export function traceLapDistances(track, trace) {
  const { pts, cum, len } = track, n = pts.length - 1; // pts[n] repeats pts[0]
  const out = new Array(trace.length);
  let s = 0;
  for (let k = 0; k < trace.length; k++) {
    const [t, x, z] = trace[k];
    const lo = s - (k ? LAP_BACK : LAP_AHEAD), hi = s + LAP_AHEAD + (k ? (LAP_TOP * Math.max(0, t - trace[k - 1][0])) / 1000 : 0);
    // The segment holding `lo` (its lap and index), then each segment on to `hi`
    let lap = Math.floor(lo / len), w = lo - lap * len, i = 0, hiIdx = n - 1;
    while (i < hiIdx && cum[i + 1] <= w) i++;
    let best = Infinity, bs = s;
    for (;;) {
      const base = lap * len + cum[i];
      if (base > hi) break;
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
      const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
      const d = (x - ax - vx * u) ** 2 + (z - az - vz * u) ** 2;
      if (d < best) { best = d; bs = base + u * Math.sqrt(l2); }
      if (++i === n) { i = 0; lap++; }
    }
    s = k ? Math.max(s, bs) : bs;
    out[k] = s;
  }
  return out;
}

/** Where a recorded ghost is `e` ms into its lap: { x, z, h, s }, held before the first sample and after the last, blended
 * between (the heading the short way round). `s` is its lap distance blended from `lapS` (traceLapDistances), or undefined
 * with none (a world with no deck). */
export function tracePose(tr, lapS, e) {
  if (e <= tr[0][0]) return { x: tr[0][1], z: tr[0][2], h: tr[0][3], s: lapS ? lapS[0] : undefined };
  let lo = 0, hi = tr.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tr[mid][0] <= e) lo = mid; else hi = mid; }
  const a = tr[lo], b = tr[hi];
  const u = b[0] > a[0] ? Math.min(1, (e - a[0]) / (b[0] - a[0])) : 1;
  let dh = b[3] - a[3];
  dh = Math.atan2(Math.sin(dh), Math.cos(dh)); // the short way round
  return { x: a[1] + (b[1] - a[1]) * u, z: a[2] + (b[2] - a[2]) * u, h: a[3] + dh * u, s: lapS ? lapS[lo] + (lapS[hi] - lapS[lo]) * u : undefined };
}

/** The level the ghost `g` (race.js ghostData: deck, len) is drawn on with lap distance `s`: the arm it is on where its own
 * track has a deck, else 0. Never the top surface: in a world with decks a ghost of a track without one is on the ground,
 * even where it passes over another track's footprint. */
export const ghostLevel = (g, s) => (g.deck ? armLevel(g.deck, s, g.len) : 0);
