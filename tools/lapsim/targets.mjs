// Design 7.3's difficulty targets for a line on a track (Circuito Enzo, Task 9), measured the same way on every track so a
// new one can be held to the Lagoon's bar (design 7.7). analyse.mjs --targets prints them and --write records them.
import { climb } from "./opt.mjs";

const REPAIR_ITERS = 400; // the climb that tries to make a place flat: lateral moves and lifts elsewhere, that place held on
// Two such climbs from the same converged line differ by tens of ms (Circuito Enzo's floor line: places repaired to +8 and
// +12 ms), so a place counts only when holding it flat costs more than this
export const NOISE_MS = 50;

/** The targets for `line` ({ ctrl, DS, look, thr }) on `sim`'s track, at 1/60 (the floor's convention):
 * - centrelineGap: seconds between the centreline at full throttle (look 9) and the line, or "invalid";
 * - places: the line's lifts, each a run of throttle-off control points, merged with the next when less than 30 m apart.
 *   `flat` is what full throttle there does to the line as it stands (ms lost, "invalid" or "+N hits"). `repaired` is a
 *   short climb (REPAIR_ITERS, rng 1) from that flat line with the place held on, against the same climb from the line
 *   itself (`control`, so a line that is not fully converged gains the same elsewhere in both): ms more than the control,
 *   or "invalid". A lift the line only keeps because its offsets were tuned round it (a knife-edge gate) is found out this
 *   way. `costs` is true when the repaired line scores more than NOISE_MS worse than the control (slower, a wall hit or no
 *   valid lap).
 *   `centreline` is true when the centreline at full throttle copes there: on the road and off the walls from 10 m before
 *   the lift to 60 m past it;
 * - liftPlaces: the places that cost;
 * - usesRampAndLift: the line flies off a ramp and one of the places that cost is one the centreline copes with (a lift the
 *   obvious line does not need);
 * - minSpeed (m/s) and longestLift (s, the longest unbroken run of throttle-off frames): the "not tedious" numbers;
 * - longestFlatOut (s): the longest unbroken run of full-throttle frames, the spec's "no stretch flat out for more than about
 *   4 s" (Lagoon v3, 18 Dec 2026).
 * The repair climbs move within `clamp` m of the centreline: the corridor the line was searched in (line.clamp, 18 when the
 * line does not say), so a repair never pulls a wide line back inside a narrower corridor. */
export function lapTargets(sim, line, { repairIters = REPAIR_ITERS, clamp = line.clamp ?? 18 } = {}) {
  const { LEN, track } = sim, n = line.ctrl.length, DS = line.DS, half = track.half;
  const thr = line.thr ?? new Array(n).fill(1), lat = sim.pathFrom(line.ctrl, DS);
  const run = (t) => sim.runLap(lat, { look: line.look, thrFn: sim.throttleFrom(t, DS), log: true });
  const best = run(thr);
  if (!best.valid) throw new Error(`lapTargets: the line is not a valid lap (${best.reason})`);
  const cl = sim.runLap(() => 0, { look: 9, log: true });
  // the lifts as runs of control points (cyclic), merged across gaps under 30 m
  const off = thr.map((v) => v < 0.5);
  let runs = [];
  if (off.every(Boolean)) runs = [[0, n - 1]];
  else for (let i = 0; i < n; i++) if (off[i] && !off[(i - 1 + n) % n]) { let j = i; while (off[(j + 1) % n]) j++; runs.push([i, j]); }
  const gap = Math.ceil(30 / DS);
  for (let k = 0; runs.length > 1 && k < runs.length; ) {
    const a = runs[k], kb = (k + 1) % runs.length, b = runs[kb], g = (((b[0] - a[1] - 1) % n) + n) % n;
    if (g >= gap) { k++; continue; }
    runs[k] = [a[0], a[1] + g + 1 + (b[1] - b[0])]; // b folded into a (indices past n wrap when used)
    runs.splice(kb, 1);
    if (kb < k) k--; // the first run was folded into the last: a moved down one
  }
  const control = climb(sim, { ctrl: line.ctrl, thr, DS, look: line.look }, { rng: 1, iters: repairIters, clamp }).ms;
  const inWin = (s, from, to) => (((s - from) % LEN) + LEN) % LEN <= (((to - from) % LEN) + LEN) % LEN;
  const places = runs.map(([i, j]) => {
    const from = (((i * DS - DS / 2) % LEN) + LEN) % LEN, to = (((j * DS + DS / 2) % LEN) + LEN) % LEN;
    const idx = []; for (let k = i; k <= j; k++) idx.push(k % n);
    const t = thr.slice(); for (const k of idx) t[k] = 1;
    const q = run(t);
    const flat = !q.valid ? "invalid" : q.wallHits > best.wallHits ? `+${q.wallHits - best.wallHits} hits` : q.ms - best.ms;
    // A clean line at least as fast with full throttle here, found by a short climb, means the place does not need a lift
    const rep = climb(sim, { ctrl: line.ctrl, thr: t, DS, look: line.look }, { rng: 1, iters: repairIters, clamp, keepOn: idx });
    const rows = cl.path.filter((p) => inWin(p[1], from - 10, to + 60));
    return {
      from: Math.round(from), to: Math.round(to), flat, repaired: rep.ms >= 1e9 ? "invalid" : rep.ms - control,
      costs: rep.ms > control + NOISE_MS, centreline: rows.length > 0 && rows.every((p) => !p[10] && Math.abs(p[2]) <= half),
    };
  });
  const P = best.path;
  let longest = 0, cur = 0, flat = 0, on = 0;
  for (const p of P) { cur = p[9] ? 0 : cur + 1; longest = Math.max(longest, cur); on = p[9] ? on + 1 : 0; flat = Math.max(flat, on); }
  const ramp = (track.ramps ?? []).find((r) => P.some((p) => p[5] && inWin(p[1], r.s, r.s + r.length + 40)));
  const counted = places.filter((p) => p.costs);
  return {
    lineMs: best.ms, wallHits: best.wallHits, controlMs: control,
    centreline: cl.valid ? { ms: cl.ms, wallHits: cl.wallHits } : { reason: cl.reason },
    centrelineGap: cl.valid ? +((cl.ms - best.ms) / 1000).toFixed(3) : "invalid",
    places, liftPlaces: counted.length,
    ramp: ramp ? ramp.s : null, usesRampAndLift: !!ramp && counted.some((p) => p.centreline),
    minSpeed: +Math.min(...P.map((p) => p[3])).toFixed(1), longestLift: +((longest * 1) / 60).toFixed(2), longestFlatOut: +(flat / 60).toFixed(2),
  };
}
