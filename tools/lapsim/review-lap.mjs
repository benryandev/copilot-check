#!/usr/bin/env node
// The lap review (competition Task 8, 12 Nov 2026): a posted lap's 10 Hz trace checked against the car's physics (car.js,
// car-math.js, boost-math.js, jump-math.js) and the track (its gates, ramps, surfaces, walls and the world's solids, as the lap
// simulator builds them). The worker already refuses laps on shape, checkpoint order by the splits, a speed ceiling and path
// length (copilot-watch src/race.js parseTime, parseTrace). This is the slower, stricter look an organiser runs on the few laps
// that win something, before paying.
//
//   node tools/lapsim/review-lap.mjs <standings.json | ghost.json | body.json> [--track <id>] [--board <board.json>]
//
// Its tests, qa/review-lap-unit.mjs, run in two modes. By default (in the suite, under a minute): a seeded sample of each honest
// set (laps driven on the real car), the fixed-position fake search, the claimed-entry search on a coarse grid, for each lap
// its stored fastest fake (qa/fixtures/comp/fakes) replayed just under the measured limit (passes) and 0.3% faster (fails),
// and every bound pinned from both sides: each check's windows, the envelope and the entry fingerprinted on the real laps,
// honest stops, a reverse, a scrape and two run-ups either side of fast_entry's proof (qa/fixtures/comp/review-pins.json),
// so loosening or tightening any bound by 1% fails it. LAPSIM_WRITE_PINS=1 re-records the pins after a deliberate change.
// With LAPSIM_SLOW=1 (about 6 minutes): the full honest counts and the long re-sampling fake search, asserting the per-lap
// limits in the table below; add LAPSIM_WRITE_FAKES=1 to rewrite the stored fakes from it. Run the slow mode after any change
// to this file, car.js, car-math.js, boost-math.js, terrain.js or a track's layout, and before the competition opens.
//
// What a PASS means: nothing in the trace is beyond what the car could do there. The car could have driven it. It does not
// mean a person drove it: a program steering the real physics (the lap simulator itself, or a bot in the page) posts a lap
// that passes. The owner accepts this (Task 8 brief). A lap replayed from someone else's trace is a different matter (final
// review C1): the worker refuses a lap whose path matches another device's row (path-match.mjs, a byte copy of copilot-watch
// src/path-match.js: both ways, 95% of samples within 0.3 m), and here every lap is compared with every other lap in the file
// (rows and the standings' others): the closest is printed, and near_copy is raised at a looser 95% within 0.75 m, naming the
// lap posted first. Measured (final-fix-report.md): honest chases of the ghost on the real car stay at or under 87% within
// 0.75 m; a copy wobbled sideways by 0.5 m gets past the worker and is flagged here; by 1 m it is flagged by neither.
// Round 2: two tight signals as well, one way from the reviewed lap: the share of its samples within 0.05 m of the other path
// (the worker refuses at 50%, near_copy at 45%) and its longest stretch within 0.1 m (200 m, 150 m), so a lap that copies most
// of another exactly and drives its own line for a little, or splices two laps, is caught; the flag says which signal fired
// and where the copied stretch runs. --board <file> (GET /comp/board) compares each lap with every row on the board.
// Not caught: a copy of a lap that has since left the board (replaced by its driver's faster lap): the original is nowhere.
// On Circuito Enzo the worker counts an IPv6 address by its /64, so posts from one /64 share the post budget even while the
// track is closed.
// What a FAIL means: some window of the trace is past what the car can do, after allowing for what the sampling can hide. It
// is evidence for the organiser to inspect, with where and by how much ("needs a look"), not a verdict on its own.
//
// Frames. A trace is posted in the track's own frame (track-math.js traceSample). Every check here runs in the world
// (traceToWorld), because the surfaces, the ramps, the bridge deck's levels, the walls and the world's solids are all world
// lookups (terrain.js, sim.mjs). The move is rigid (a turn and a shift), so distances, speeds and accelerations are the same in
// either frame; headings shift by the place's turn, which traceToWorld applies.
//
// Sampling. The page takes a sample on the first frame at least 100 ms after the last (race.js raceTick), stamped to the ms,
// positions rounded to 0.1 m and headings to 0.01 rad; the game's clock is the sum of the physics steps (each at most 1/30 s),
// so a gap is 100 to about 134 ms (a thinned lap: k times that) and the clock and the motion agree. A gap under 100 ms is a
// fail. Sample 0 is stamped t 0 (the line crossing) but placed where the car is at the end of that frame, and the last sample
// is stamped the lap's ms (the crossing) but placed at the end of the finish frame: each can be a frame's travel past its
// time, so the last step is allowed a frame more than its gap. At the line, rounding can put either a few centimetres
// behind it: the line is moved back by the rounding of one position (0.07 m) for the start and finish, and a finish frame
// that comes just after a sample (that sample within the rounding of the line, the last gap no more than a frame) finishes
// on the last step. Nothing more than the rounding is given, so a lap cannot start or finish short.
//
// Speed. The envelope U is the most the car can be doing at each sample, tied to the lap's own state: from the sample before,
// by the car's rules (below its top it gains at most its pull; above every top it loses EASE_NET, 1 m/s² with the throttle
// held, and never gains; in the air it holds), and no more than the trace's own speed over the steps before it allows (the
// mean plus half a window's pull, or over every top the mean less the fall since). Each step's surface is the most generous
// the car can have been on during it, within the rounding of its path. The distance over every span of steps (each single
// step, the first and last included, up to the whole lap) may not pass what U lets the car cover in it, plus the rounding of
// the span's two ends: 0.14 m over one step, the same over the lap. The lap's entry speed is read from its own first steps
// (a run-up is the normal case: most top laps cross the line at speed, often still boosted from a ramp before it), capped at
// the most the car can do anywhere (the boost cap, 36 m/s), and eases down from there as it would mid-lap.
//
// Jumps. The car can be in the air, and boosted after a landing, only off a ramp (the track's `ramps`), and the boost is
// earned: it counts only when the trace goes over the ramp, a step of it on the ramp's footprint (laid as terrain.js lays it)
// running up it. A lap that skirts a ramp has the ground's limits there. Past the lip the car may hold its take-off speed in
// the air or, once it can have landed (BOOST_MIN_AIR, 0.35 s), be boosted to the cap of the surface under it (dirt 28, tarmac
// 36) at 2.6 × pull, with no braking bound. The window closes at the longest flight (at the boost cap, down twice the ramp's
// height) plus the longest boost (1.6 s), or sooner where the trace shows the landing: the first step provably faster than
// the take-off speed (speed holds in the air), plus the boost that air time pays (boostFor). No other place on the three
// tracks puts a lap in the air (the reviewer drove 25 lines per track: none flew off anything but a ramp).
//
// Turning. Each step on its own surface and at its own speed: the heading's change over every span up to 0.6 s against the
// turn each step allows (the steering surface's rate at the lowest speed the step can have had, times traction).
//
// What is not caught (fix round 3, 12 Nov 2026). A slower-than-perfect lap can always be re-timed into a faster lap the car
// could have driven on the same path: the throttle and the landing are not in the trace, so where the driver lifted, or landed
// late, a copy can claim the throttle held and the earliest landing, and no check of the path can tell that from driving. So
// a fake built from an honest lap passes some way under it. Measured by the two adversaries in qa/review-lap-unit.mjs, each
// fake passing the review and the worker's own check: the fixed-position re-timing (shorten single gaps) and the re-sampling
// (re-time the path along its length with a claimed entry and a speed-up per 20 m segment, sample it every 100 ms, then
// re-time it again), the fastest of the two:
//
//                                    unflagged PASS          with fast_entry (a flag means look)
//   Circuito Enzo floor 38.963       38.666  0.76%            38.059  2.32%
//   Circuito Enzo flying lap 38.958  38.669  0.74%            37.869  2.80% (the re-review's: a claimed 35 m/s entry, then
//                                                              20 m speed-ups and gap shaving; 75 ms above the server's
//                                                              minimum for enzo-v1, 37.794)
//   Lagoon floor 29.694              29.280  1.39%            29.280  1.39%
//   Lagoon flying lap 29.701         29.624  0.26%            29.424  0.93%
//   Raceway floor 22.914             22.672  1.06%            22.244  2.92%
//   Raceway flying lap 23.856        23.526  1.38%            22.823  4.33%
//   Raceway human 23.034             22.582  1.96%            22.362  2.92%
//   Raceway human 23.022             22.719  1.32%            22.377  2.80%
//   Lagoon human 30.091              29.756  1.11%            29.756  1.11%
//
// So, unflagged, a fake can pass about 0.3% to 1.4% under a floor-quality or flying lap and up to about 2% under a human lap;
// on Circuito Enzo about 0.75% under the best laps we can drive. These are what two searches found, not a proof that nothing
// faster passes. With the flag allowed, a claimed run-up can take a fake further (up to 4.3% here): fast_entry means look.
// What remains, and why a 10 Hz trace of rounded positions cannot remove it:
// - Over a surface's top the car eases at 1 m/s² with the throttle held and faster without; the throttle is not posted.
// - After a ramp the trace has no height: until a speed rise shows the landing, the car may have landed and be boosting from
//   0.35 s past the lip.
// - The entry is read from the lap's own first steps (a run-up is the normal case): unflagged, it is granted no more than a
//   flying lap round the track carries (on Enzo 31.25 m/s, where honest flying laps cross at 30.7 to 30.9), so an unflagged
//   claimed entry gains at most what claiming that approach gains (44 ms on the Enzo floor lap); anything over it is flagged.
// - Each end may be a frame (up to 1/30 s) short, and every bound carries the rounding of the samples.
//
// Bounds. Each check's bound is the car's own limit plus what the sampling can add, worked out where the check is made: the
// rounding of positions (0.1 m), headings (0.01 rad) and times (1 ms), the bow of the arc the car drove from the chord between
// two samples (from the recorded turn), and for the solids a frame's travel at the envelope's speed (car.js resolves one box
// a frame, so a car in contact can end a frame inside a wall's radius). No margin sits on top. The real laps: the three floor
// laps as the page would post them (tools/lapsim/post-body.mjs over qa/fixtures/lapsim/line-*.json) and three human laps from
// the boards (the Raceway's 23.034 and 23.022, the Lagoon's 30.091; qa/fixtures/lapsim, qa/fixtures/comp), plus laps driven
// on the real car in the test (every frame rate from 30 to 144 Hz and an uneven mix, many start phases, standing starts,
// stops, reverses, a scrape, flying laps). There is no human lap on Circuito Enzo yet.
//
// Left out, and why:
// - Vertical motion (the trace has no height): air time, landing and the ramp-face hit are inferred from the ramp windows only.
// - Throttle and steering inputs: not posted; the checks bound what any input could do.
// - The knockable props (the Raceway's bales, crates and cones): not solid, so not in the solids check; each takes 8% of the
//   speed on contact, so the brake check gives way by them.
// - Hard braking on a human lap: none of the human laps brakes hard; the brake bound (the car's 34 m/s², more above the top
//   and in water) is tried on simulated stops only (33.7 against 35.3 on the Lagoon's tarmac).
// - The trees only desktop draws: a phone player's car meets half the hub's trees (trees.js half), so only that half counts.
// - A wide line: legal (the owner's ruling, 12 Nov 2026), so only the flag `wide_line` (WIDE_LINE), never a fail.
// - A spin: car.js has no slip (the car always moves along its heading), so there is none to check or test.
// - Where the entry speed came from: the trace starts at the line, so a run-up's speed is taken as the first steps show it.
//   Unflagged, the grant is capped at what a flying lap round this track carries; a lap whose first steps prove it faster
//   (over every top since the line, where the speed only falls) gets its own entry, up to the boost cap, and fast_entry. An
//   honest run-up from off the track entering just over that approach can be capped and fail speed; measured (the final
//   re-review, 217 run-ups at fixed speeds from 10 and 25 m before the line): on Circuito Enzo from 0 to 0.75 m/s over its
//   approach (31.2), on the Raceway 0.25 to 1 m/s over (24.3), on the Lagoon 0.5 to 1.2 m/s over (30.0); further over, the
//   first steps prove it and it is flagged instead. The CLI says so on a speed fail that starts in the lap's first second.
// - Long laps (thinned, gaps of a second or more): the chord-based gate and solids checks lose their meaning; such a lap is
//   not in a top five.
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeSim, trackForCli } from "./sim.mjs";
import { traceToWorld } from "../../ecosystem/js/track-math.js";
import { trackBoxes } from "../../ecosystem/js/walls-math.js";
import { onTarmac, onDirt, onWater, racewayWeight, besideTarmac, placeLevel, bankLevel, deckAt, groundHeight } from "../../ecosystem/js/terrain.js";
import { topShare, turnRate, steerSurface, easeRate, EASE_NET, BRAKE_WATER, WATER_DRAG, DEFAULT_PHYSICS, GRAZE, GRAVITY } from "../../ecosystem/js/car-math.js";
import { BOOST_CAP, BOOST_MIN_AIR, boostedTop, boostFor } from "../../ecosystem/js/boost-math.js";
import { loadStepCar } from "./car-node.mjs";
import { takeoffVy } from "../../ecosystem/js/jump-math.js";
import { pathMatch, isCopy, tightOf, NEAR_D, NEAR_SHARE, NEAR_TIGHT, NEAR_RUN, TIGHT_D, RUN_D } from "./path-match.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const P = DEFAULT_PHYSICS;
// From the car's own modules, so they cannot drift: CAR_R is car.js's export (read through loadStepCar into each reviewer, as
// car.js imports three.js and cannot load in node unstubbed); the brake is car.js's BRAKE, which car.js does not export: it
// is BRAKE_WATER / WATER_DRAG (car-math.js, water drags at WATER_DRAG times the brake); the longest boost is boostFor at any
// air time (boost-math.js).
const BRAKE = BRAKE_WATER / WATER_DRAG; // 34 m/s²: the brake pedal (and the push out of a reverse)
const BOOST_SECONDS = boostFor(Infinity, true, false); // 1.6 s
// Not exported anywhere, so copied with their source:
const MAX_REVERSE = 9; // car.js MAX_R (module-private), m/s
const BOOST_PULL = 2.6; // car.js stepCar: a boosted car on the throttle gains pull × 1.6, then pull again, each step
const STEER_RATE = 10; // car.js stepCar: steer eases toward the input at dt × 10 (input −1 to 1, so at most 20/s of steer)
const SAMPLE_MS = 100, TRACE_MAX = 600; // race.js TRACE_MS and TRACE_MAX (module-private)
const FRAME_MAX_MS = 1000 / 30; // runner.js caps a step at 1/30 s (Math.min(raw, 1 / 30))
const ROUND_POS = 0.05, ROUND_H = 0.005; // traceSample: 0.1 m and 0.01 rad, so at most half of each off
const POS2 = 2 * Math.SQRT2 * ROUND_POS; // m: the most rounding moves the difference of two positions (0.141)
const YAW_ACC = 2 * STEER_RATE * Math.max(P.dirt.turn, P.tarmac.turn); // rad/s²: the steer's fastest change times the highest turn rate (44)

// The bounds carry no margin (the lead's ruling, 12 Nov 2026). The worst case among the six real laps, as excess over the bound
// (negative: inside it), after fix round 2:
//   speed    -0.065 m/s over a span (ninja1 23.034, off the first ramp)     accel   -0.58 m/s² (ninja1, over a top: -1 bound)
//   brake    -34.8 m/s² (no real lap brakes hard)                           turning -0.02 rad/s (Raceway floor, 2.20 against 2.22)
//   heading  -0.036 rad (Enzo floor)                                        solids  -0.86 m (Lagoon floor)
//   gates    -0.035 m (Enzo floor)                                          splits  -3.46 ms (ninja1)
//   sampling  0 ms (a gap of exactly 100 ms, Raceway floor)
// A wide line is legal (the owner: cutting across grass is the drivers' to find, and the gates force the route), so it is a
// flag, never a fail: `wide_line` past this far beyond the road's edge. Worst real 18.875 m (Enzo floor, 24.9 m off the
// centreline on a half of 6), × 1.1.
export const WIDE_LINE = 20.8;

const NAME = (id) => id.split("-")[0];
/** The bar a lap is judged against (under_floor): the track's best known lap (bestMs in tools/lapsim/results/<name>.private.json,
 * the organiser's private record, kept on the organiser's machine and out of the repo) or, with none, its floor (floorMs,
 * the one that ships); null when neither is recorded. */
export function floorMsOf(id) {
  const r = resultsOf(id);
  return r?.bestMs ?? r?.floorMs ?? null;
}
/** tools/lapsim/results/<name>.json with <name>.private.json laid over it when present (not with LAPSIM_PRIVATE=0), or null. */
function resultsOf(id) {
  const f = resolve(here, "results", `${NAME(id)}.json`), p = resolve(here, "results", `${NAME(id)}.private.json`);
  if (!existsSync(f)) return null;
  const priv = process.env.LAPSIM_PRIVATE !== "0" && existsSync(p);  // LAPSIM_PRIVATE=0: the public view (the pinned tests)
  return { ...JSON.parse(readFileSync(f, "utf8")), ...(priv ? JSON.parse(readFileSync(p, "utf8")) : {}) };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const cache = new Map();
/** The review's view of track `id`: the simulator (its projection, gates and colliders), the solids labelled by kind, the
 * ramp zones and the floor. Cached per track. */
export async function reviewer(id) {
  if (cache.has(id)) { await trackForCli(id); return cache.get(id); }
  const track = await trackForCli(id);
  if (track.id !== id) throw new Error(`unknown track ${id}`);
  // treeDensity 0.5: the trees every device meets (a phone draws and collides with half)
  // props "placed": the Raceway's knockable bales, crates and cones, by which the brake check gives way (sim.props)
  const sim = await makeSim({ track, treeDensity: 0.5, props: "placed" });
  const { CAR_R } = await loadStepCar(); // car.js's own export
  const nWalls = trackBoxes(track).length;
  const solids = sim.colliders.map((b, i) => Object.assign(Object.create(null), b, { kind: b.kind ?? (i < nWalls ? (b.level !== undefined ? "deck" : "wall") : i < nWalls + 2 ? "gantry" : "solid") }));
  // Each ramp's footprint as terrain.js placeJump lays a track's ramp: from the centreline point at its `s`, shifted to its
  // side, along the tangent there (the same numbers the world's jumpAt reads)
  const ramps = (track.ramps ?? []).map((r) => {
    const p = track.at(r.s), off = r.side * (track.half - r.width / 2 - 0.2);
    return { s: r.s, ox: p.x + p.rx * off, oz: p.z + p.rz * off, fx: p.fx, fz: p.fz, rx: p.rx, rz: p.rz, length: r.length, width: r.width, height: r.height };
  });
  const ctx = { track, sim, solids, ramps, CAR_R, floorMs: floorMsOf(id), stands: solids.filter((b) => b.kind === "stand") };
  ctx.review = (body, opt) => review(ctx, body, opt);
  cache.set(id, ctx);
  return ctx;
}

/** Review one lap `{ ms, splits?, trace }` on track `id` (or a reviewer). Async, since building a track's reviewer loads the
 * car and the simulator (`reviewer(id)` then `review(ctx, body)` is the same, synchronous). Resolves to { pass, flags, fails }: each fail is
 * { check, at: { t, s, ... }, value, limit, count } for the worst window of that check (count: how many windows failed). */
export async function reviewLap(track, body, opt) {
  const ctx = typeof track === "string" ? await reviewer(track) : track;
  if (typeof track !== "string") await trackForCli(ctx.track.id);
  return review(ctx, body, opt);
}

// The longest a car can be in the air off `ramp` (s): leaving the lip at the boost cap with the face's climb (jump-math.js
// takeoffVy), coming down twice the ramp's height (the lip stands one height over the bank; the second is slack for ground
// lower than the bank, the Lagoon's water)
const flightMax = (ramp) => {
  // a crest of the ground (review's launches): its flight at the lap's own speed onto the ground ahead
  if (ramp.terrain) return ramp.air;
  const vy = takeoffVy(BOOST_CAP.tarmac, ramp); return (vy + Math.sqrt(vy * vy + 2 * GRAVITY * 2 * ramp.height)) / GRAVITY;
};

// Distance from (x, z) to an oriented box (as car.js pushOut measures it)
function boxDist(k, x, z) {
  const dx = x - k.cx, dz = z - k.cz, lx = dx * k.c - dz * k.s, lz = dx * k.s + dz * k.c;
  const ex = Math.max(0, Math.abs(lx) - k.hx), ez = Math.max(0, Math.abs(lz) - k.hz);
  return ex > 0 || ez > 0 ? Math.hypot(ex, ez) : -Math.min(k.hx - Math.abs(lx), k.hz - Math.abs(lz));
}

/** The review itself. With opt.measure, also returns `worst` (per check, the largest excess over its bound, where, and the
 * value and bound there), the envelope and the samples: how the bounds were checked against real laps, and how far a
 * tampered lap goes past them. */
export function review(ctx, body, { measure = false, wideLine: wideLimit = WIDE_LINE } = {}) {
  const { track, sim, ramps } = ctx;
  const flags = [], items = {}; // items[check]: [{ value, bound, at }]
  let wideLine = null, fastEntry = null, entryInfo = null, U = null, envD = null, used = [], S = []; // filled in below; `out` reads them
  const put = (check, value, bound, at) => (items[check] ??= []).push({ value, bound, at });
  const out = (fails) => {
    const res = { pass: fails.length === 0, flags, fails };
    if (wideLine) res.wideLine = wideLine; // { t, s, off: metres from the centreline }
    if (fastEntry) res.fastEntry = fastEntry; // { entry, approach: m/s }
    if (entryInfo) res.entryCap = fastEntry ? null : entryInfo.approach; // m/s: the entry granted is capped at this (unflagged)
    if (measure) {
      res.worst = worstOf(items); res.envelope = U; res.rampsUsed = used.map((u) => ({ s: u.r.s, t: S[u.to].t, ...(u.r.terrain ? { terrain: true } : {}) })); res.samples = S; res.entry = entryInfo;
      // the envelope and the entry fingerprinted as the checks are: the sum of U over the samples and of the distance it allows
      // over the steps (stepped every 5 ms, so the boost windows' timing shows), and the approach, the proof and the grant
      if (U && envD) res.worst.envelope = { excess: 0, n: U.length, sumBound: U.reduce((a, v) => a + v, 0), sumValue: envD.reduce((a, v) => a + v, 0) };
      if (entryInfo) res.worst.entry = { excess: entryInfo.proven - entryInfo.approach, n: fastEntry ? 1 : 0, sumBound: entryInfo.approach, sumValue: entryInfo.granted + entryInfo.proven };
    }
    return res;
  };
  const raw = body?.trace;
  if (!Number.isFinite(body?.ms)) return out([{ check: "trace", at: null, value: null, limit: null, count: 1, note: "cannot be reviewed: the lap has no time" }]);
  if (ctx.floorMs && body.ms < ctx.floorMs) flags.push("under_floor");
  if (!Array.isArray(raw) || raw.length < 10 || !raw.every((p) => Array.isArray(p) && p.length === 4 && p.every(Number.isFinite)))
    return out([{ check: "trace", at: null, value: Array.isArray(raw) ? raw.length : null, limit: null, count: 1, note: "cannot be reviewed: the lap has no usable trace" }]);
  const ms = body.ms, n = raw.length;

  // ---- what the positions alone decide (cached: a re-timed copy of the same path reuses it) ----
  const G = geometry(ctx, raw);
  S = G.S.map((g, i) => ({ ...g, t: raw[i][0], zone: false, lip: undefined, boostAt: Infinity }));
  used = G.used;
  { // the ground's launches (groundCrests): a crest the car can have flown off at this lap's speed there (the step's mean plus
    // its rounding and half a step's pull: the most it can have been doing), rising at over 2 m/s on the way up (car.js)
    const T0 = (q) => Math.max(0.001, (S[q + 1].t - S[q].t) / 1000), launches = [];
    for (const [q, c] of [...G.crests].sort((a, b) => a[0] - b[0])) {
      const v = (G.dist[q] + POS2) / T0(q) + (G.step[q].pull * T0(q)) / 2;
      if (v * v * -c.kappa <= GRAVITY || v * c.up <= 2) continue;
      if (used.some((u) => q >= u.from - 1 && q <= u.to + 1) || launches.some((u) => q <= u.to + 1)) continue;
      // the longest flight: off the crest at v, the speed held, down onto the ground ahead (or past its end)
      // rising as it climbed into the bend (the slope over the 1.5 m before it): the arc leaves the ground's line upward
      const vy = v * Math.max(0, c.rise), g = (dd) => { let i = 1; while (i < c.ahead.length - 1 && c.ahead[i][0] < dd) i++; const [d1, h1] = c.ahead[i - 1], [d2, h2] = c.ahead[i]; return h1 + ((h2 - h1) * Math.min(d2 - d1, Math.max(0, dd - d1))) / Math.max(1e-6, d2 - d1); };
      let air = c.ahead.at(-1)[0] / v;
      // landed once the arc is 2 cm into the ground: where the ground still climbs at the car's own slope the two run together
      for (let t = 0.01; t * v < c.ahead.at(-1)[0]; t += 0.01) if (vy * t - (GRAVITY * t * t) / 2 < g(v * t) - 0.02) { air = t; break; }
      launches.push({ r: { s: S[q].s, terrain: true, air }, from: q, to: Math.min(q + 1, n - 1) });
    }
    if (launches.length) used = [...used, ...launches].sort((a, b) => a.from - b.from);
  }
  const at = (i, extra) => ({ t: S[i].t, s: Math.round(S[i].s), ...extra });
  const SPAN_T = BOOST_CAP.tarmac * 0.001; // m: the two ends' times, each rounded to the ms, at the most speed
  const PLfirst = (j, k) => { let d = 0; for (let q = j; q < k; q++) d += dist[q]; return d; };
  const T = (q) => (S[q + 1].t - S[q].t) / 1000; // step q's gap, s
  const dist = G.dist, turn = G.turn, sag = (q) => (dist[q] * turn[q]) / 8; // the bow of the arc the car drove from step q's chord
  const near = G.near, touches = (j, k, r = 1) => { for (let q = j; q <= k; q++) if (near[q] < r) return true; return false; };
  // the last sample stands at the end of the finish frame but is stamped with the crossing: its step may have run a frame longer
  const Tlong = (q) => T(q) + (q === n - 2 ? FRAME_MAX_MS / 1000 : 0);

  // ---- the ramps the lap went over (G.used): the boost windows, from this lap's own times ----
  for (const u of used) {
    // a crest's flight pays only what car.js pays for its air time (boostFor: none under BOOST_MIN_AIR); a ramp, the most
    let end = S[u.to].t + (flightMax(u.r) + (u.r.terrain ? boostFor(u.r.air, true, false) : BOOST_SECONDS)) * 1000;
    // In the air the speed holds exactly (car.js: no throttle, no ease, in the air), and the car can have gained at most a
    // step's pull on the ramp before the lip. So the first step after the lip provably faster than that (its mean less the
    // rounding) shows the car on the ground by that step's end: the air time is at most that end less the sample before the
    // lip, and the boost lasts boostFor(that air time) from the landing at the latest. The window closes there.
    const ql = u.to - 1, Tl = (S[u.to].t - S[ql].t) / 1000, takeoff = (dist[ql] + POS2) / Tl + G.step[ql].pull * Tl;
    for (let q = u.to; q < n - 1 && S[q + 1].t <= end; q++) {
      const Tq = (S[q + 1].t - S[q].t) / 1000;
      if ((dist[q] - POS2) / Tq - (BOOST_CAP.tarmac * 0.001) / Tq <= takeoff) continue;
      const air = (S[q + 1].t - S[ql].t) / 1000;
      end = Math.min(end, S[q + 1].t + boostFor(air, true, false) * 1000);
      break;
    }
    // The earliest a boost can start: a landing after BOOST_MIN_AIR in the air (car.js pays no boost for less), the lip passed
    // no sooner than the sample before. Not the flight from the lip's full height: a car that clips a ramp's edge meets it
    // partway up and lands sooner (ninja1's 23.034 lands 0.54 s after the third ramp's lip, a full flight would take 0.64 s).
    const boostAt = u.r.terrain && u.r.air < BOOST_MIN_AIR ? Infinity : S[u.to - 1].t + BOOST_MIN_AIR * 1000;
    // windows can overlap (a ramp's and a crest's, 5 Dec 2026): a sample keeps the earliest boost any of them allows
    const mark = (q, shift) => { S[q].zone = true; if (q > u.to || q < u.from) { S[q].lip ??= u.to; S[q].boostAt = Math.min(S[q].boostAt, boostAt - shift); } };
    for (let q = u.from; q < n && S[q].t <= end; q++) mark(q, 0);
    for (let q = 0; q < u.from && S[q].t <= end - ms; q++) mark(q, ms); // carried over the line
  }

  // ---- ends and sampling ----
  // race.js: sample 0 at t 0, then one on the first frame at least 100 ms after the last (stamped to the ms, so every gap is at
  // least 100), the finish stamped with the lap's ms; thinned to 600 by keeping every k-th, so a gap is at most k frames' worth
  if (raw[0][0] !== 0) put("ends", Math.abs(raw[0][0]), 0, at(0, { what: "first sample's time, ms" }));
  if (raw[n - 1][0] !== ms) put("ends", Math.abs(raw[n - 1][0] - ms), 0, at(n - 1, { what: "last sample's time against the lap's ms" }));
  const thin = Math.max(1, Math.ceil((Math.floor(ms / SAMPLE_MS) + 2) / TRACE_MAX));
  const gapMax = thin * (SAMPLE_MS + FRAME_MAX_MS) + 1;
  for (let i = 1; i < n; i++) {
    const g = raw[i][0] - raw[i - 1][0];
    if (g <= 0) put("sampling", Infinity, 0, at(i, { what: "time not increasing" }));
    else if (i < n - 1) { put("sampling", g, gapMax, at(i, { what: "ms gap, against the longest a frame rate allows," })); put("sampling", SAMPLE_MS - g, 0, at(i, { what: `ms short of the page's ${SAMPLE_MS} ms gap, against` })); }
  }

  // ---- checkpoints, the finish and the splits: each step crossed against each gate as race.js raceTick crosses it ----
  // The start and finish line is moved back by the rounding of one position (half POS2): sample 0 stands just past the line
  // (the end of the crossing frame) and the last sample just past it (the end of the finish frame), and rounding can put
  // either up to 0.07 m behind. A sample within that of the line counts as on its far side, so rounding never makes the lap
  // start late or end short, and nothing more than the rounding is given.
  const N = sim.N, cross = []; let next = 1, finish = null;
  const side = (g, p) => (p.x - g.x) * g.fx + (p.z - g.z) * g.fz + (g.i === 0 ? POS2 / 2 : 0);
  if (side(sim.gates.find((g) => g.i === 0), S[0]) < 0) put("checkpoints", 1, 0, at(0, { what: "the first sample is behind the line" }));
  for (let i = 1; i < n && !finish; i++) {
    const a0 = S[i - 1], b0 = S[i];
    for (const g of sim.gates) {
      const a = side(g, a0), b = side(g, b0);
      if (a < 0 === b < 0) continue;
      const u = a / (a - b), mx = a0.x + (b0.x - a0.x) * u, mz = a0.z + (b0.z - a0.z) * u;
      const off = Math.abs((mx - g.x) * g.rx + (mz - g.z) * g.rz) - g.w;
      if (off > 2) continue; // far outside this gate's window: the step meets the gate's line somewhere else
      const fwd = b > a, t = a0.t + (b0.t - a0.t) * u, bound = POS2 / 2 + sag(i - 1);
      if (g.i === 0) {
        if (fwd && next > N) { finish = { i }; put("gates", off, bound, at(i, { gate: 0, what: "m outside the gate" })); }
        else if (fwd) put("checkpoints", 1, 0, at(i, { what: `crossed the line before checkpoint ${next}` }));
      } else if (fwd && g.i === next) { cross.push({ gate: g.i, i, t, u }); put("gates", off, bound, at(i, { gate: g.i, what: "m outside the gate" })); next++; }
      else if (!fwd && g.i === next - 1) { cross.pop(); next--; }
    }
  }
  // The page can take a sample on the frame just before the finish frame, a fraction of a metre short of the line; rounded, it
  // may read just past it. The lap finishes on the last step then: that sample is within the rounding of the line (half POS2
  // behind it, unshifted) and the last gap is no more than a frame
  const finishFrame = () => { const g = sim.gates.find((x) => x.i === 0), d = side(g, S[n - 2]) - POS2 / 2; return d < 0 && raw[n - 1][0] - raw[n - 2][0] <= FRAME_MAX_MS + 1; };
  if (next <= N) put("checkpoints", 1, 0, at(n - 1, { what: `checkpoint ${next} never crossed` }));
  else if (!finish) put("checkpoints", 1, 0, at(n - 1, { what: "the trace does not end across the line" }));
  else if (finish.i !== n - 1 && !(finish.i === n - 2 && finishFrame())) put("checkpoints", 1, 0, at(finish.i, { what: `the line crossed ${n - 1 - finish.i} samples before the end` }));
  if (!Array.isArray(body.splits)) flags.push("no_splits");
  else if (body.splits.length !== N) put("checkpoints", 1, 0, at(0, { what: `${body.splits.length} splits for ${N} checkpoints` }));
  else for (const c of cross) {
    // The split is when the car crossed; the trace says when the step's chord crossed, timed as if the speed held across the
    // step. Those differ by the rounding of the positions and the bow of the arc (over the speed) and by the speed's change
    // over the step (pull or boost, at most an eighth of a · T² of position), with 1 ms of rounding of the times.
    const q = c.i - 1, Tq = T(q), v = Math.max(1, dist[q] / Tq), pull = S[q].zone || S[c.i].zone ? S[q].pull * BOOST_PULL : Math.max(S[q].pull, S[c.i].pull);
    const bound = 1 + (1000 * (POS2 / 2 + sag(q) + (Math.max(pull, BRAKE) * Tq * Tq) / 8)) / v;
    put("splits", Math.abs(body.splits[c.gate - 1] - c.t), bound, at(c.i, { gate: c.gate, split: body.splits[c.gate - 1], crossing: Math.round(c.t), what: "ms between split and trace" }));
  }

  // ---- the speed envelope, tied to the lap's own state ----
  // run(u, q, dt): the most the car can travel over dt from sample q at a speed of at most u, and the most it can then be
  // doing (car.js, stepped every 5 ms on the step's most generous surface, G.step). Below the top it gains at most the pull;
  // above it, with the throttle held, it loses EASE_NET (1 m/s²) and never gains. Past the lip of a ramp the lap went over it
  // may instead hold its speed in the air, and from the earliest landing (boostAt) gain 2.6 × pull up to the boost cap of the
  // surface (boostedTop).
  const run = (u, q, dt) => {
    const a = S[q], b = S[Math.min(q + 1, n - 1)], { top, pull, tarmac } = G.step[Math.min(q, n - 2)];
    const lip = a.lip !== undefined || b.lip !== undefined, boostAt = Math.min(a.boostAt, b.boostAt);
    let d = 0;
    const m = Math.max(1, Math.ceil(dt / 0.005)), h = dt / m;
    for (let k = 0; k < m; k++) {
      const t = a.t + (k * h) * 1000, boosted = lip && t >= boostAt;
      const cap = boosted ? boostedTop(top, tarmac ? "tarmac" : "dirt") : top, acc = boosted ? pull * BOOST_PULL : pull;
      const ground = u < cap ? Math.min(cap, u + acc * h) : Math.max(cap, u - EASE_NET * h);
      const next = lip ? Math.max(u, ground) : ground; // in the air the speed holds
      d += ((u + next) / 2) * h; u = next;
    }
    return [d, u];
  };
  // The trace's own word on speed at sample i, from the steps before it (never from sample 0, whose position is a frame late):
  // - in general, the mean over the m steps before i (with the rounding of two positions and the bend between) plus the most
  //   it can gain, half the window at its pull;
  // - and above every top: when even the last step's speed, less its rounding, is over the highest top anywhere in the m steps
  //   and no boost window touches them, the car was over that top from the window's start to some time in the last step
  //   (getting over a top takes a boost), so its speed only fell, at EASE_NET or faster, and at i it is at most the mean over
  //   the steps before the last less that fall since their middle (whatever it did in the last step, it cannot have climbed
  //   back over where it was).
  const seen = (i) => {
    let best = Infinity, Lb = 0, bend = 0, acc = 0, maxTop = 0, zone = false;
    const lastLow = (dist[i - 1] - POS2) / T(i - 1) - BOOST_CAP.tarmac * 0.001 / T(i - 1);
    for (let m = 1; m <= 8 && i - m >= 1; m++) {
      const q = i - m; Lb += dist[q]; if (m > 1) bend += turn[q + 1] / 2 + turn[q] / 2;
      acc = Math.max(acc, (S[q].zone || S[q + 1].zone ? BOOST_PULL : 1) * G.step[q].pull);
      maxTop = Math.max(maxTop, G.step[q].top); zone ||= S[q].zone || S[q + 1].zone;
      const tau = (S[i].t - S[q].t) / 1000;
      best = Math.min(best, (Lb + POS2 + (POS2 / 2) * bend) / tau + (acc * tau) / 2);
      if (m >= 2 && !zone && lastLow > maxTop) {
        const L2 = Lb - dist[i - 1], tau2 = (S[i - 1].t - S[q].t) / 1000, bend2 = bend - (turn[i - 1] + turn[i - 2]) / 2;
        // and over a top it falls at EASE_NET at least (the throttle held is the slowest it eases): from the window's middle to i
        const mid = (S[i - 1].t + S[q].t) / 2000;
        best = Math.min(best, (L2 + POS2 + (POS2 / 2) * Math.max(0, bend2)) / tau2 + BOOST_CAP.tarmac * 0.001 / tau2 - EASE_NET * (S[i].t / 1000 - mid));
      }
    }
    return best;
  };
  // The entry: a lap begins at the line with whatever speed the run-up gave it (most top laps cross it at speed, often still
  // boosted from a ramp before the line), so it is read from the trace's own first steps, capped at the most the car can do
  // anywhere (the boost cap), and eases down from there as it would mid-lap. Sample 0 is a frame late, so the speed is read at
  // sample 1, from the steps after it: the mean over one, two or three steps with their rounding, plus half the window at
  // EASE_NET (over its top the car falls at least that slowly), the most generous of the three, so a lift at the line stays
  // within the rounding. Sample 0 is then allowed that plus what the hardest braking (the brake and the ease over the top)
  // could have shed over the first gap.
  let entry = 0;
  for (let m = 1, Lf = 0, bend = 0; m <= 3 && 1 + m <= n - 2; m++) {
    Lf += dist[m]; if (m > 1) bend += (turn[m - 1] + turn[m]) / 2;
    const tau = (S[1 + m].t - S[1].t) / 1000;
    entry = Math.max(entry, (Lf + POS2 + (POS2 / 2) * bend + SPAN_T) / tau + (EASE_NET * tau) / 2);
  }
  entry = Math.min(BOOST_CAP.tarmac, entry);
  // One rule for the entry and the flag `fast_entry` (never a fail). The approach is what a flying lap round this track can
  // carry over the line: the envelope along this lap's own end, through the ramps it went over, run twice round from the boost
  // cap (on Circuito Enzo, the ramp's boost at the cap from its earliest landing, easing at 1 m/s² over the 248 m to the line:
  // 31.2 to 31.3 m/s, where honest flying laps cross at 30.7 to 30.9). The entry granted is never above the approach unless
  // the first steps prove the car faster than it, and then the lap is flagged: no claimed entry over the approach passes
  // unflagged. An honest flying lap is never over its approach, so never flagged and never short of its grant.
  // Proof: over every top since the line and outside a boost window, the speed only falls (getting over a top takes a boost),
  // so the car was at least as fast at the line as over any such window: the mean over the steps from sample 1 (one to five,
  // up to half a second), less the rounding of its two ends, when its last step is itself provably over that top.
  let approach = BOOST_CAP.tarmac;
  for (let pass = 0; pass < 2; pass++) for (let q = 0; q < n - 1; q++) approach = run(approach, q, T(q))[1];
  let low = 0;
  for (let m = 1, Lw = 0, maxTop = Math.max(G.step[0].top), zone = S[0].zone || S[1].zone; m <= 5 && 1 + m <= n - 2; m++) {
    const q = m; Lw += dist[q]; maxTop = Math.max(maxTop, G.step[q].top); zone ||= S[q].zone || S[q + 1].zone;
    if (zone || (dist[q] - POS2 - SPAN_T) / T(q) <= maxTop) continue;
    low = Math.max(low, (Lw - POS2 - SPAN_T) / ((S[1 + m].t - S[1].t) / 1000));
  }
  if (low > approach) { flags.push("fast_entry"); fastEntry = { entry: +low.toFixed(1), approach: +approach.toFixed(1) }; }
  else entry = Math.min(entry, approach);
  entryInfo = { granted: entry, approach, proven: low };
  U = new Array(n);
  U[0] = Math.min(BOOST_CAP.tarmac, entry + (BRAKE + easeRate(P.tarmac.pull, false)) * T(0));
  const D = (envD = new Array(n - 1));
  for (let q = 0; q < n - 1; q++) {
    D[q] = run(U[q], q, Tlong(q))[0];
    U[q + 1] = Math.min(run(U[q], q, T(q))[1], q === 0 ? entry : q + 1 < n - 1 ? seen(q + 1) : Infinity);
  }

  // ---- a wide line (a flag only) and the solids: every sample, and the path between them every 0.5 m ----
  let wide = 0;
  for (let i = 0; i < n; i++) { put("corridor", Math.abs(S[i].lat), track.half, at(i, { lat: +S[i].lat.toFixed(1) })); if (Math.abs(S[i].lat) > Math.abs(S[wide].lat)) wide = i; }
  wideLine = Math.abs(S[wide].lat) - track.half > wideLimit ? at(wide, { off: +Math.abs(S[wide].lat).toFixed(1) }) : null;
  if (wideLine) flags.push("wide_line");
  for (const h of G.hits) {
    // A sample is the car's centre to the rounding; a point between two may be off the arc by the step's bow as well. In
    // contact the car can end a frame inside a box by up to that frame's travel (car.js pushOut resolves one box a frame:
    // 0.14 m at 12.8 m/s in the simulator, a wall scrape on the Lagoon), a frame is at most 1/30 s, and the speed is the
    // envelope's (a trace through a solid at a speed no car makes earns no allowance).
    const i = h.i, a = S[i > 0 ? i - 1 : 0], b = S[i];
    const bound = POS2 / 2 + (h.f < 1 ? sag(i - 1) : 0) + (Math.max(U[i], U[i > 0 ? i - 1 : 0]) * FRAME_MAX_MS) / 1000;
    put("solids", h.depth, bound, { t: Math.round(a.t + (b.t - a.t) * h.f), s: Math.round(b.s), kind: h.kind, what: "m inside the car's radius" });
  }
  // A ramp's face or side stops the car outright however the car meets it (car.js: the climb rule's speed × -0.25, the ramp
  // face hit), so within 3 m of any ramp's footprint braking has no bound; nor by a knockable prop (8% a hit, sim.mjs)
  const rampNear = (j, k) => { for (let q = j; q <= k; q++) if (G.byRamp[q]) return true; return false; };
  const byProp = (j, k) => { for (let q = j; q <= k; q++) if (G.byProp[q]) return true; return false; };

  // ---- speed: every span of steps, from one step to the whole lap, against the envelope ----
  // The distance the trace covers from sample j to k may not pass what the envelope lets the car cover in those steps, plus
  // the rounding of the span's two ends (POS2, and their times: SPAN_T) and, in a bend, of each point between (whose error no longer cancels between
  // its two steps). Over one step that allows 0.14 m; over the lap the same 0.14 m and the bends. The first and last steps are
  // in it: the last runs up to a frame longer (Tlong), and sample 0, a frame late, only shortens the first.
  const PL = [0], PD = [0], PB = [0];
  for (let q = 0; q < n - 1; q++) { PL.push(PL[q] + dist[q]); PD.push(PD[q] + D[q]); PB.push(PB[q] + (q > 0 ? (turn[q - 1] + turn[q]) / 2 : 0)); }
  let worstSpan = null, spansOver = 0;
  for (let j = 0; j < n - 1; j++) for (let k = j + 1; k < n; k++) {
    const len = PL[k] - PL[j], allow = PD[k] - PD[j] + POS2 + SPAN_T + (POS2 / 2) * (k - j > 1 ? PB[k - 1] - PB[j] : 0), x = len - allow;
    if (x > 0) spansOver++;
    if (!worstSpan || x > worstSpan.x) worstSpan = { x, j, k, len, allow };
  }
  { const { j, k, len, allow } = worstSpan, tau = Math.max(0.001, (S[k].t - S[j].t) / 1000);
    put("speed", len / tau, allow / tau, at(k, { from: S[j].t, what: "m/s over the span" }));
    items.speed.at(-1).count = spansOver; }

  // ---- forward acceleration and braking, 0.5 s either side ----
  // The first and last samples are in: sample 0 may be a frame late and the last a frame long, which the noise takes in
  const sideOf = (i, dir) => { let k = i; while (k + dir >= 0 && k + dir <= n - 1 && Math.abs(S[k].t - S[i].t) < 450) k += dir; return k; };
  const dvv = (j, k, v) => { let bend = 0; for (let q = j + 1; q < k; q++) bend += turn[q - 1] / 2 + turn[q] / 2; return (POS2 + (POS2 / 2) * bend + v * 0.001) / ((S[k].t - S[j].t) / 1000); };
  const frameEnd = (j, k, v, tau) => (j === 0 || k === n - 1 ? (v * FRAME_MAX_MS) / 1000 / Math.max(0.05, tau - FRAME_MAX_MS / 1000) : 0);
  for (let i = 1; i < n - 1; i++) {
    const j = sideOf(i, -1), k = sideOf(i, 1);
    if (S[i].t - S[j].t < 300 || S[k].t - S[i].t < 300) continue;
    const tb = (S[i].t - S[j].t) / 1000, tf = (S[k].t - S[i].t) / 1000, vb = (PL[i] - PL[j]) / tb, vf = (PL[k] - PL[i]) / tf, mid = (tb + tf) / 2, a = (vf - vb) / mid;
    const noise = (dvv(j, i, vb) + dvv(i, k, vf) + frameEnd(j, i, vb, tb) + frameEnd(i, k, vf, tf)) / mid;
    let pull = 0, zone = false, wet = false, aboveTop = false, maxTop = 0;
    for (let q = j; q <= k; q++) { pull = Math.max(pull, S[q].pull); zone ||= S[q].zone; wet ||= S[q].wet; aboveTop ||= U[q] > S[q].top; maxTop = Math.max(maxTop, S[q].top); }
    const where = at(i, { v: +vb.toFixed(1), to: +vf.toFixed(1), what: "m/s²" });
    // Above every top in the window (both halves' speeds, less their rounding, over the highest top there) and with no boost,
    // the car can only lose speed: -EASE_NET at best. Speed over a top can only come from a boost, so once over, it stays over.
    const over = !zone && vb - dvv(j, i, vb) > maxTop && vf - dvv(i, k, vf) > maxTop;
    if (a >= 0 || over) put("accel", a, (over ? -EASE_NET : zone ? pull * BOOST_PULL : pull) + noise, where);
    // the brake, and above the top the ease down on top of it (pull + 1), in water its drag; a wall hit or a ramp's face can
    // stop the car at any rate, and a prop takes 8% a hit, so a window by a solid, a prop, a ramp or in a ramp's zone has no bound
    if (a < 0 && !zone && !touches(j, k) && !byProp(j, k) && !rampNear(j, k)) put("brake", -a, BRAKE + (wet ? BRAKE_WATER : aboveTop ? easeRate(pull, false) : 0) + noise, where);
  }

  // ---- turning: the heading's change over every span of up to 0.6 s, against the turn each step allows ----
  // Each step on its own steering surface (dirt's rate if any of it steers as dirt, else tarmac's) at its own speed: tarmac
  // turns less the faster it goes, so at the lowest speed the step can have had (its mean less the rounding, less the brake
  // over half the step), and traction (all of it from 8 m/s) at the highest. A graze turns the car a nudge more, twice, by a
  // solid. The two ends' headings are rounded to 0.005 each.
  const allowStep = (q) => {
    const Tq = T(q), vMean = dist[q] / Tq, lo = Math.max(0, vMean - POS2 / Tq - (BRAKE * Tq) / 2), hi = vMean + POS2 / Tq + (G.step[q].pull * BOOST_PULL * Tq) / 2;
    const dirt = G.step[q].dirtSteer;
    return turnRate(dirt ? "dirt" : "tarmac", lo, P) * Math.min(1, hi / 8) * Tlong(q);
  };
  const AS = []; for (let q = 0; q < n - 1; q++) AS.push(allowStep(q));
  for (let j = 0; j < n - 1; j++) {
    let dh = 0, allow = 0, rateMax = 0;
    for (let k = j + 1; k < n && S[k].t - S[j].t <= 600; k++) {
      dh += wrap(S[k].h - S[k - 1].h); allow += AS[k - 1];
      // the two stamps are each rounded to the ms, so the span may have run 1 ms longer than stamped, at the highest rate any of
      // its steps allows (inside the span the steps' roundings cancel)
      rateMax = Math.max(rateMax, AS[k - 1] / Tlong(k - 1));
      const tau = (S[k].t - S[j].t) / 1000, bound = allow + rateMax * 0.001 + 2 * ROUND_H + (touches(j, k) ? 2 * GRAZE.nudge : 0);
      put("turning", Math.abs(dh) / tau, bound / tau, at(k, { from: S[j].t, what: "rad/s" }));
    }
  }

  // ---- heading against the path: each step's direction against the mean of its two ends' headings ----
  for (let i = 1; i < n; i++) {
    const a = S[i - 1], b = S[i], d = dist[i - 1];
    if (d < 0.5 || touches(i, i, 0.5)) continue; // too short to read a direction from rounded positions; or pushed by a solid
    const travel = Math.atan2(-(b.x - a.x), -(b.z - a.z)), mean = a.h + wrap(b.h - a.h) / 2, Tq = Tlong(i - 1);
    let err = Math.abs(wrap(travel - mean));
    if (err > Math.PI / 2 && (d - POS2) / T(i - 1) <= MAX_REVERSE) err = Math.PI - err; // reversing (no faster than MAX_REVERSE, less the step's rounding)
    // The car moves along its heading (car.js: no slip), so the chord's direction is the heading's mean over the step; the mean
    // of the two ends is off that by at most yaw acceleration × T² / 12. Plus the rounding of two positions and the headings.
    const bound = Math.atan2(POS2, d) + ROUND_H + (YAW_ACC * Tq * Tq) / 12;
    put("heading", err, bound, at(i, { step: +d.toFixed(1), what: "rad" }));
  }

  // ---- the fails: per check, the worst window past its bound ----
  const fails = [];
  for (const check of ORDER) {
    const list = items[check] ?? [];
    const over = list.filter((it) => it.value - it.bound > 0);
    if (!over.length) continue;
    const w = over.reduce((p, q) => (q.value - q.bound > p.value - p.bound ? q : p));
    fails.push({ check, at: w.at, value: round(w.value), limit: round(w.bound), count: w.count ?? over.length });
  }
  return out(fails);
}
export const ORDER = ["ends", "sampling", "checkpoints", "splits", "gates", "solids", "speed", "accel", "brake", "turning", "heading"];

// What the positions alone decide, kept for the last path seen on each track (a re-timed copy of it reuses the lookups):
// each sample's lap distance, offset, level, surface, top, pull and steering surface; each step's length and turn; the ramps
// the lap went over; the solid points (inside a car's radius of a box) and each sample's clearance; nearness to ramps and props.
/** The ground's crests under the path (5 Dec 2026): car.js takes a car off wherever the ground falls away faster than it can
 * fall (and it is rising at over 2 m/s), ramp or not. Along each step's chord every 0.5 m, off every ramp's footprint (the
 * ramps have their own windows), the ground's bend over 1.5 m either side: per step, the most downward bend (kappa, 1/m), the
 * steepest rise in the 3 m before it (up), the slope over the 1.5 m before it (rise), and the ground for 60 m on, relative to
 * the crest (ahead: [metres on, height]). Positions only; whether the
 * car flew there depends on its speed, which review() reads from the lap's own times. */
function groundCrests(S, dist, nearRamp) {
  const P = [];
  for (let q = 0; q < S.length - 1; q++) {
    const a = S[q], b = S[q + 1], m = Math.max(1, Math.ceil(dist[q] / 0.5)), d0 = P.length ? P.at(-1).d : 0;
    for (let k = P.length ? 1 : 0; k <= m; k++) {
      const f = k / m, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, level = f < 0.5 ? a.level : b.level;
      P.push({ q: Math.min(q, S.length - 2), d: d0 + dist[q] * f, h: groundHeight(x, z, level), ramp: nearRamp(x, z), edge: a.level !== b.level });
    }
  }
  const out = new Map(), W = 3; // 3 points of 0.5 m: 1.5 m either side
  for (let p = W; p < P.length - W; p++) {
    // not over a ramp, nor where the chord changes level at a bridge deck (the height there is the other layer's, not a bend)
    let skip = false;
    for (let j = p - W; j <= p + W && !skip; j++) skip = P[j].ramp || P[j].edge;
    if (skip) continue;
    const before = (P[p].h - P[p - W].h) / (P[p].d - P[p - W].d), after = (P[p + W].h - P[p].h) / (P[p + W].d - P[p].d);
    const kappa = (after - before) / ((P[p + W].d - P[p - W].d) / 2);
    if (!(kappa < 0) || Math.abs(before) > 1 || Math.abs(after) > 1) continue; // a step no car drives up is not a crest
    let up = 0;
    for (let j = p - 1; j >= 0 && P[p].d - P[j].d <= 3; j--) up = Math.max(up, (P[j + 1].h - P[j].h) / Math.max(1e-6, P[j + 1].d - P[j].d));
    // the ground ahead along the path, relative to the crest, for the flight (review's launches)
    const ahead = [];
    for (let j = p; j < P.length && P[j].d - P[p].d <= 60; j++) ahead.push([P[j].d - P[p].d, P[j].h - P[p].h]);
    const c = out.get(P[p].q);
    if (!c || kappa < c.kappa) out.set(P[p].q, { kappa, up, rise: before, ahead });
  }
  return out;
}

function geometry(ctx, raw) {
  const key = raw.map((p) => `${p[1]},${p[2]},${p[3]}`).join(";");
  if (ctx.geom?.key === key) return ctx.geom;
  const { track, sim, solids, ramps } = ctx, n = raw.length;
  const tr = raw.map((p) => traceToWorld(track, p));
  let hint = -1;
  const S = tr.map(([, x, z, h]) => {
    const pr = sim.project(x, z, hint); hint = pr.i;
    const dk = deckAt(x, z), level = dk ? placeLevel(x, z, pr.s) : 0, meets = dk ? level : bankLevel(x, z);
    const tarmac = onTarmac(x, z, level), dirt = onDirt(x, z, level), wet = onWater(x, z);
    const surface = tarmac ? "tarmac" : dirt ? "dirt" : "grass";
    const top = (tarmac ? P.tarmac.top : P.dirt.top) * topShare(dirt, dirt ? 1 : racewayWeight(x, z), false); // wet only lowers it: left out (the car may be flying over)
    return { x, z, h, s: pr.s, lat: pr.lat, level, meets, tarmac, wet, top, pull: tarmac ? P.tarmac.pull : P.dirt.pull,
      steer: steerSurface(surface, surface === "grass" && besideTarmac(x, z, level)) };
  });
  const dist = [], turn = [];
  for (let q = 0; q < n - 1; q++) { dist.push(Math.hypot(S[q + 1].x - S[q].x, S[q + 1].z - S[q].z)); turn.push(Math.abs(wrap(S[q + 1].h - S[q].h))); }
  // Each step's surface: the most generous the car can have been on during it. Along the chord every 0.5 m and at both ends,
  // and as far either side as the rounding of a position (half POS2) and the arc's bow can put the car: it crosses onto tarmac
  // between two samples that both read dirt or grass, and runs on a road's very edge where a rounded sample reads the grass
  // beside it. The highest top and pull, tarmac if any of it is, dirt's steering if any of it steers as dirt.
  const step = [];
  for (let q = 0; q < n - 1; q++) {
    const a = S[q], b = S[q + 1], m = Math.max(1, Math.ceil(dist[q] / 0.5)), d = Math.max(dist[q], 1e-6);
    const w = POS2 / 2 + (dist[q] * turn[q]) / 8, nx = -(b.z - a.z) / d, nz = (b.x - a.x) / d;
    let top = 0, pull = 0, tarmac = false, dirtSteer = false;
    for (let k = 0; k <= m; k++) for (const o of [-w, 0, w]) {
      const x = a.x + ((b.x - a.x) * k) / m + nx * o, z = a.z + ((b.z - a.z) * k) / m + nz * o, level = k * 2 < m ? a.level : b.level;
      const tm = onTarmac(x, z, level), dirt = onDirt(x, z, level), surface = tm ? "tarmac" : dirt ? "dirt" : "grass";
      top = Math.max(top, (tm ? P.tarmac.top : P.dirt.top) * topShare(dirt, dirt ? 1 : racewayWeight(x, z), false));
      pull = Math.max(pull, tm ? P.tarmac.pull : P.dirt.pull); tarmac ||= tm;
      dirtSteer ||= steerSurface(surface, surface === "grass" && besideTarmac(x, z, level)) === "dirt";
    }
    step.push({ top, pull, tarmac, dirtSteer });
  }
  // The ramps the lap went over: a step with a point (every 0.25 m) on a ramp's footprint (laid as terrain.js lays it, read at
  // the centre as car.js reads it) and running up the ramp. A lap that skirts a ramp has the ground's limits there.
  const used = [];
  for (let i = 1; i < n; i++) {
    const a = S[i - 1], b = S[i], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d < 0.05) continue;
    for (const r of ramps) {
      if (dx * r.fx + dz * r.fz <= 0) continue;
      let on = false;
      for (let k = 0, m = Math.ceil(d / 0.25); k <= m && !on; k++) {
        const x = a.x + (dx * k) / m - r.ox, z = a.z + (dz * k) / m - r.oz, u = x * r.fx + z * r.fz, v = x * r.rx + z * r.rz;
        on = u >= 0 && u <= r.length && Math.abs(v) <= r.width / 2;
      }
      if (!on) continue;
      const last = used.at(-1);
      if (last && last.r === r && last.to >= i - 1) last.to = i; else used.push({ r, from: i - 1, to: i });
    }
  }
  const near = new Array(n).fill(Infinity), hits = [];
  for (let i = 0; i < n; i++) {
    const a = S[i > 0 ? i - 1 : 0], b = S[i], steps = i > 0 ? Math.max(1, Math.ceil(dist[i - 1] / 0.5)) : 1;
    for (let k = i > 0 ? 1 : 0; k <= steps; k++) {
      const f = i > 0 ? k / steps : 1, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, meets = f < 0.5 ? a.meets : b.meets;
      for (const box of solids) {
        if (x < box.minX - ctx.CAR_R - 2 || x > box.maxX + ctx.CAR_R + 2 || z < box.minZ - ctx.CAR_R - 2 || z > box.maxZ + ctx.CAR_R + 2) continue;
        if (box.level !== undefined && box.level !== meets) continue;
        const d = boxDist(box, x, z);
        if (d - ctx.CAR_R < near[i]) near[i] = d - ctx.CAR_R;
        if (d < ctx.CAR_R) hits.push({ i, f, depth: ctx.CAR_R - d, kind: box.kind });
      }
    }
  }
  const nearRamp = (x, z) => ramps.some((r) => { const dx = x - r.ox, dz = z - r.oz, u = dx * r.fx + dz * r.fz, v = dx * r.rx + dz * r.rz; return u > -3 && u < r.length + 3 && Math.abs(v) < r.width / 2 + 3; });
  const byRamp = S.map((p) => nearRamp(p.x, p.z));
  const byProp = S.map((p) => sim.props.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < ctx.CAR_R + q.r + 3));
  const crests = groundCrests(S, dist, nearRamp);
  ctx.geom = { key, S, dist, turn, step, used, near, hits, byRamp, byProp, crests };
  return ctx.geom;
}
const round = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
function worstOf(items) {
  const w = {};
  for (const [check, list] of Object.entries(items)) {
    const top = list.reduce((p, q) => (q.value - q.bound > p.value - p.bound ? q : p));
    const peak = list.reduce((p, q) => (q.value > p.value ? q : p)), fin = (v) => (Number.isFinite(v) ? v : 0);
    w[check] = { excess: round(top.value - top.bound), value: round(top.value), bound: round(top.bound), at: top.at, n: list.length, peak: { value: round(peak.value), bound: round(peak.bound), at: peak.at },
      // a fingerprint of every window of the check, so a change to any bound (either way) moves a number (the tests pin these)
      sumBound: list.reduce((a, q) => a + fin(q.bound), 0), sumValue: list.reduce((a, q) => a + fin(q.value), 0) };
  }
  return w;
}

// ---- the CLI ----
const COMP_TRACK = { "enzo-2026": "enzo-v1" }; // the competition's track (competition design: id enzo-2026, track enzo-v1)
const fmt = (ms) => (Number.isFinite(ms) ? (ms / 1000).toFixed(3) : "?");
// The track: the file's own `track` first (the standings answer carries it since copilot-watch fb9ff86, as do ghosts and lap
// bodies), then --track, then the competition's track by `comp`. Each standings row's `splits` (an array, or null for a lap
// with none) turns the split check on for that row.
function lapsOf(j, trackArg) {
  if (j?.ghost !== undefined) { const g = j.ghost; return { track: j.track ?? trackArg, rows: g ? [{ rank: 1, name: g.name, ms: g.ms, splits: g.splits, trace: g.trace }] : [] }; }
  if (Array.isArray(j?.rows)) return { track: j.track ?? trackArg ?? COMP_TRACK[j.comp], rows: j.rows, others: Array.isArray(j.others) ? j.others : [] };
  if (Array.isArray(j?.trace)) return { track: j.track ?? trackArg, rows: [{ rank: 1, name: j.name ?? "lap", ms: j.ms, splits: j.splits, trace: j.trace }] };
  throw new Error("not a standings answer, a ghost or a lap body");
}
// The closest other lap to `r` among `pool` (the file's rows and others, and every row of --board; path-match.js, the worker's
// own comparison): its share of samples within NEAR_D m both ways (the smaller) and the mean distance. near_copy (`copy`) fires
// on any lap of the pool by the first of: the share both ways past NEAR_SHARE (looser than the worker's refusal, so a copy
// nudged onto the board is still shown), or the tight signals one way from r (tightOf) past NEAR_TIGHT or NEAR_RUN, lower than
// the worker's, which catch a lap that copies most of another and drives its own line for a little, or a splice. `why` says
// which, with where the copied stretch runs; `earlier` names the lap posted first (postedAt).
const same = (a, b) => a === b || (a.name === b.name && a.ms === b.ms && a.postedAt === b.postedAt && a.postedAt !== undefined);
function closestOf(r, pool) {
  if (!Array.isArray(r.trace)) return null;
  let best = null, copy = null;
  for (const o of pool) {
    if (same(o, r)) continue;
    const m = pathMatch(r.trace, o.trace, { d: NEAR_D });
    if (!m) continue;
    const share = Math.min(m.ab, m.ba);
    if (!best || share > best.share || (share === best.share && m.mean < best.mean)) best = { other: o, share, mean: m.mean };
    if (copy) continue;
    const t = tightOf(r.trace, o.trace), where = `the copied stretch runs from ${t.from} to ${t.to} m round the lap`;
    if (t.tight >= NEAR_TIGHT) copy = { other: o, why: `tight: ${Math.round(t.tight * 100)}% of its samples within ${TIGHT_D} m; ${where}` };
    else if (t.run >= NEAR_RUN) copy = { other: o, why: `run: ${t.run} m within ${RUN_D} m; ${where}` };
    else if (isCopy(r.trace, o.trace, { d: NEAR_D, share: NEAR_SHARE })) copy = { other: o, why: `share: ${Math.round(share * 100)}% within ${NEAR_D} m both ways` };
  }
  if (!best) return null;
  if (copy) {
    const a = r.postedAt, b = copy.other.postedAt;
    copy.earlier = !(Number.isFinite(a) && Number.isFinite(b)) ? "which was posted first is not in the file"
      : a === b ? "both posted at the same moment" : `the earlier lap is ${(a < b ? r : copy.other).name}'s`;
  }
  return { ...best, copy };
}
// A fail in words, with its units: the check, the value against its limit, where (seconds into the lap, metres round it)
const describe = (f) => {
  const { what, t, s: sAt, from, ...rest } = f.at ?? {};
  const where = [t !== undefined ? `at ${(t / 1000).toFixed(3)} s` : "", sAt !== undefined ? `${sAt} m round the lap` : "", from !== undefined ? `from ${(from / 1000).toFixed(3)} s` : "",
    ...Object.entries(rest).map(([k, v]) => `${k} ${v}`)].filter(Boolean).join(", ");
  const unit = /^(ms|m\/s²|m\/s|m|rad\/s|rad)\b/.exec(what ?? "")?.[1]; // the limit in the value's own unit (final site review M11)
  return `${f.check} ${f.value} ${what ?? ""}${/against,?$/.test(what ?? "") ? "" : " against"} ${f.limit}${unit ? " " + unit : ""}`.replace(/\s+/g, " ") + (where ? ` (${where})` : "") + (f.count > 1 ? `, ${f.count} windows over` : "");
};
const fail = (msg) => { console.error(msg); return 2; };
export async function main(argv) {
  const ti = argv.indexOf("--track"), trackArg = ti >= 0 ? argv[ti + 1] : undefined;
  const bi = argv.indexOf("--board"), boardArg = bi >= 0 ? argv[bi + 1] : undefined; // GET /comp/board's answer: every row on the board
  const file = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--track" && argv[i - 1] !== "--board");
  if (!file) return fail("usage: node tools/lapsim/review-lap.mjs <standings.json | ghost.json | body.json> [--track <id>] [--board <board.json>]");
  let laps;
  try { laps = lapsOf(JSON.parse(readFileSync(file, "utf8")), trackArg); } catch (e) { return fail(`cannot read ${file}: ${e.code === "ENOENT" ? "no such file" : e.message}`); }
  const { track, rows } = laps;
  if (!track) return fail("no track id in the file: pass --track <id> (a full id, as realfi-v1)");
  if (!/^[a-z0-9]+-v\d+$/.test(track)) return fail(`unknown track "${track}": give its full id, as realfi-v1, lagoon-v3 or enzo-v1`);
  if (trackArg && trackArg !== track) console.log(`--track ${trackArg} ignored: the file says ${track}`);
  let ctx;
  try { ctx = await reviewer(track); } catch { return fail(`unknown track "${track}": give its full id, as realfi-v1, lagoon-v3 or enzo-v1`); }
  const rec = resultsOf(track);
  console.log(`${track}: floor ${fmt(rec?.floorMs ?? ctx.floorMs)}${rec?.bestMs ? `, judged against the best known lap ${fmt(rec.bestMs)} (private)` : ""}${track === "enzo-v1" ? "; no human lap on this track yet, its bounds are the car's and the rounding's, tried on its floor lap and the other tracks' human laps" : ""}`);
  if (rows.some((r) => !Array.isArray(r.splits))) console.log("splits: missing for some laps in the file; those laps are reviewed without the split check (flag no_splits)");
  let board = [];
  if (boardArg) {
    try { board = lapsOf(JSON.parse(readFileSync(boardArg, "utf8")), track).rows; } catch (e) { return fail(`cannot read ${boardArg}: ${e.code === "ENOENT" ? "no such file" : e.message}`); }
    console.log(`--board: each lap is compared with the ${board.length} rows of ${boardArg} as well`);
  }
  const pool = [...rows, ...(laps.others ?? []), ...board].filter((r) => Array.isArray(r.trace));
  for (const r of rows) {
    const res = review(ctx, { ms: r.ms, splits: r.splits, trace: r.trace });
    const near = closestOf(r, pool);
    if (near?.copy) res.flags.push("near_copy");
    const flag = (f) => (f === "wide_line" && res.wideLine ? `wide_line ${res.wideLine.off} m off the centreline at ${res.wideLine.s} m round the lap, ${(res.wideLine.t / 1000).toFixed(3)} s`
      : f === "fast_entry" && res.fastEntry ? `fast_entry: crosses the line at ${res.fastEntry.entry} m/s or more, where a flying lap round this track carries at most ${res.fastEntry.approach}; a run-up from elsewhere, or a claimed one`
      : f === "near_copy" ? `near_copy of ${near.copy.other.name} (${near.copy.why}), ${near.copy.earlier}` : f);
    const flags = res.flags.length ? ` [${res.flags.map(flag).join(", ")}]` : "";
    const head = `#${r.rank} ${r.name} ${fmt(r.ms)}`;
    if (res.fails[0]?.check === "trace") { console.log(`${head} FAIL: ${res.fails[0].note}; needs a look`); continue; }
    // a speed fail whose span starts within the lap's first second: the entry may be the cause
    const sp = res.fails.find((f) => f.check === "speed"), early = sp && res.entryCap != null && (sp.at?.from ?? Infinity) < 1000
      ? `; the entry was capped at ${res.entryCap.toFixed(1)} m/s, the most a flying lap round this track carries over the line, and a run-up from off the track can cause this` : "";
    const why = res.pass ? "" : ` first: ${describe(res.fails[0])}${res.fails.length > 1 ? `; also ${res.fails.slice(1).map((f) => f.check).join(", ")}` : ""}${early}; needs a look`;
    console.log(`${head} ${res.pass ? "PASS" : "FAIL"}${flags}${why}`);
    if (near) console.log(`  closest: ${near.other.name} ${fmt(near.other.ms)}, ${Math.round(near.share * 100)}% within ${NEAR_D} m, mean ${near.mean.toFixed(2)} m`);
  }
  console.log("A FAIL is evidence for the organiser to inspect, not a verdict. A PASS means the car could have driven it, not that a person did.");
  return 0; // a review that ran: its verdicts are in the lines (a lap that cannot be reviewed is a FAIL that needs a look)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(`review failed: ${e.message}`); process.exitCode = 2; });
