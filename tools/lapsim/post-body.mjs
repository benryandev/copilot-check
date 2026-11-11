// A simulated lap as the page would post it (ecosystem/js/race.js raceTick and finish): the body of POST /race/time, so the
// worker's own lap check can be run on a floor lap (final review C1, 12 Nov 2026: Circuito Enzo's floor lap was refused for
// speed by limits derived from its average). Also the speed figure the limits are set from.
import { traceSample } from "../../ecosystem/js/track-math.js";

const TRACE_MS = 100, TRACE_MAX = 600; // race.js: a sample every 100 ms of the lap clock, thinned to the worker's cap

/** The body race.js posts for a lap `r` (sim.runLap with log: true) on `sim`'s track: { track, name, ms, splits, trace }.
 * Splits are each checkpoint's first forward crossing in order, rounded to the ms from the start (race.js crossed). The trace
 * opens with the car where it stands on the start frame at t 0, takes a sample each frame once 100 ms have passed since the
 * last (the lap clock as the sim logs it, to the ms), closes on the line at the lap's ms, is thinned to 600 samples, and every
 * sample is in the track's own frame rounded as traceSample rounds it. */
export function postedLap(sim, r, name = "lapsim") {
  if (!r.valid) throw new Error(`postedLap: not a valid lap (${r.reason})`);
  const track = sim.track, t0 = r.crossings.filter((c) => c.i === 0 && c.fwd).at(-2).t; // the crossing that started the timed lap
  const splits = [];
  for (const c of r.crossings) if (c.fwd && c.t > t0 && c.i === splits.length + 1) splits.push(Math.round((c.t - t0) * 1000));
  // [t, s, lat, speed, dirt, air, boost, x, z, up, wall, y, level, heading], logged while a lap runs: the timed lap's rows are
  // those after the last restart of the clock
  let from = 0;
  for (let i = 1; i < r.path.length; i++) if (r.path[i][0] < r.path[i - 1][0]) from = i;
  const rows = r.path.slice(from);
  const h = (p) => p[13] ?? 0;
  const trace = [traceSample(track, 0, rows[0][7], rows[0][8], h(rows[0]))];
  for (const p of rows.slice(1, -1)) if (p[0] - trace[trace.length - 1][0] >= TRACE_MS) trace.push(traceSample(track, p[0], p[7], p[8], h(p)));
  const end = rows[rows.length - 1];
  trace.push(traceSample(track, r.ms, end[7], end[8], h(end)));
  const k = Math.ceil(trace.length / TRACE_MAX);
  const thin = k > 1 ? trace.filter((_, i) => i % k === 0 || i === trace.length - 1) : trace;
  return { track: track.id, name, ms: r.ms, splits, trace: thin };
}

/** The fastest a trace goes over about a second, as the worker measures it (copilot-watch src/race.js parseTrace): for each
 * sample, from the earliest sample at most `windowMs` before it, when that is at least 0.8 × windowMs before; distance over
 * time, in m/s, with no rounding allowance. Returns { speed, at } (at: the window's end, ms into the lap). */
export function peakWindow(trace, windowMs = 1000) {
  let best = { speed: 0, at: null }, win = 0;
  for (let i = 1; i < trace.length; i++) {
    const [tt, x, z] = trace[i];
    while (win < i && tt - trace[win][0] > windowMs) win++;
    if (win < i && tt - trace[win][0] >= windowMs * 0.8) {
      const w = trace[win], v = Math.hypot(x - w[1], z - w[2]) / ((tt - w[0]) / 1000);
      if (v > best.speed) best = { speed: v, at: tt };
    }
  }
  return best;
}

/** The trace speed limit a track's floor line sets (analyse.mjs --write, from 12 Nov 2026): the lap's average centreline speed
 * × 1.08 as before, or the floor lap's fastest second (peakWindow of its posted trace) + 0.5 m/s when that is higher, rounded
 * to 0.1. A ramp's boost carried onto tarmac (Circuito Enzo) holds the car near 36 m/s for seconds, far over the average. */
export const MAX_SPEED_MARGIN = 0.5;
export function maxSpeedFor(avg, peak) {
  const round1 = (v) => Math.round(v * 10) / 10;
  return round1(Math.max(avg * 1.08, peak + MAX_SPEED_MARGIN));
}
