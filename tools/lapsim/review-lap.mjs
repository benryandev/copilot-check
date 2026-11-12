#!/usr/bin/env node
// The lap review (competition Task 8, 12 Nov 2026): a posted lap's 10 Hz trace checked against the car's physics (car.js,
// car-math.js, boost-math.js, jump-math.js) and the track (its gates, ramps, surfaces, walls and the world's solids, as the lap
// simulator builds them). The worker already refuses laps on shape, checkpoint order by the splits, a speed ceiling and path
// length (copilot-watch src/race.js parseTime, parseTrace). This is the slower, stricter look an organiser runs on the few laps
// that win something, before paying.
//
//   node tools/lapsim/review-lap.mjs <standings.json | ghost.json | body.json> [--track <id>]
//
// What a PASS means: nothing in the trace is beyond what the car could do there. The car could have driven it. It does not
// mean a person drove it: a program steering the real physics (the lap simulator itself, or a bot in the page) posts a lap
// that passes, and so does a lap replayed from someone else's trace under another name. The owner accepts this (Task 8 brief).
// What a FAIL means: some window of the trace is past what the car can do, after allowing for what the sampling can hide. It
// is evidence for the organiser to inspect, with where and by how much ("needs a look"), not a verdict on its own.
//
// Frames. A trace is posted in the track's own frame (track-math.js traceSample). Every check here runs in the world
// (traceToWorld), because the surfaces, the ramps, the bridge deck's levels, the walls and the world's solids are all world
// lookups (terrain.js, sim.mjs). The move is rigid (a turn and a shift), so distances, speeds and accelerations are the same in
// either frame; headings shift by the place's turn, which traceToWorld applies.
//
// Sampling. The page takes a sample on the first frame at least 100 ms after the last (race.js raceTick), positions rounded to
// 0.1 m and headings to 0.01 rad, and the game's clock is the sum of the physics steps (each at most 1/30 s), so a gap is
// 100 to about 134 ms and the clock and the motion agree. Sample 0 is stamped t 0 (the line crossing) but placed where the
// car is at the end of that frame, and the last sample is stamped the lap's ms (the crossing) but placed at the end of the
// finish frame: both can be a frame's travel ahead of their time, so the speed and acceleration windows leave them out.
// Derivatives come from windows (1 s for speed, 0.5 s for acceleration, braking and turning), never from one 0.1 s step.
//
// Jumps. The car can be in the air, and boosted after a landing, only off a ramp (the track's `ramps`), and the boost is
// earned: it counts only when the trace goes over the ramp, a step of it on the ramp's footprint (laid as terrain.js lays it)
// running up it. A lap that skirts a ramp has the ground's limits there. Past the lip, for the longest flight (at the boost
// cap, down twice the ramp's height) and the longest boost (1.6 s), the car may hold its take-off speed in the air or, once it
// can have landed (BOOST_MIN_AIR), be boosted to the cap of the surface under it (dirt 28, tarmac 36), with 2.6 × pull and no
// braking bound. No other place on the three tracks puts the floor laps in the air.
//
// The residual gap, not caught: above its top the car eases down at only 1 m/s² with the throttle held (car.js), so the
// envelope allows a boosted speed to fall back slowly, and a faked lap that went over the ramp may hold the envelope through
// the boost and the ease-down whether or not its car could have reached it. On Circuito Enzo the earned boost is worth at most
// 24.7 m over 8.3 s against a lap with no boost, and its floor lap already uses all but 3.5 m of it: a fake holding the
// envelope there gains at most about 3.5 m, 0.11 s (5.8 s of track past the ramp and round the last corner). On the Lagoon the
// same figure is 10.6 m (0.40 s), on the Raceway 8.0 m over its three ramps (0.31 s), against each floor lap.
//
// Tolerances. Each check's bound is the car's own limit plus what the sampling can add, worked out where the check is made:
// the rounding of positions (0.1 m), headings (0.01 rad) and times (1 ms), the bow of the arc the car drove from the chord
// between two samples (from the recorded turn), and for the solids a frame's travel (car.js resolves one box a frame, so a car
// in contact can end a frame inside a wall's radius). No margin sits on top (MARGIN, each 0, with the measured worst case
// beside it): every real lap is inside every bound. The real laps: the three floor laps as the page would post them
// (tools/lapsim/post-body.mjs over qa/fixtures/lapsim/line-*.json) and three human laps from the boards (the Raceway's 23.034
// and 23.022, the Lagoon's 30.091; qa/fixtures/lapsim, qa/fixtures/comp). There is no human lap on Circuito Enzo yet: its
// tolerances rest on its simulated floor lap and the other tracks' human laps.
//
// Left out, and why:
// - Vertical motion (the trace has no height): air time, landing and the ramp-face hit are inferred from the ramp zones only.
// - Throttle and steering inputs: not posted; the checks bound what any input could do.
// - The knockable props (the Raceway's bales, crates and cones): not solid, so not in the solids check; each takes 8% of the
//   speed on contact, so the brake check gives way by them.
// - Hard braking on a human lap: none of the human laps brakes hard; the brake bound (the car's 34 m/s², more above the top
//   and in water) is tried on simulated stops only (33.7 against 35.3 on the Lagoon's tarmac).
// - The trees only desktop draws: a phone player's car meets half the hub's trees (trees.js half), so only that half counts.
// - A wide line: legal (the owner's ruling, 12 Nov 2026), so only the flag `wide_line` (WIDE_LINE), never a fail.
// - A spin: car.js has no slip (the car always moves along its heading), so there is none to check or test. Hard braking, a
//   reverse and a wall scrape are tested on laps driven on the real physics (qa/review-lap-unit.mjs).
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeSim, trackForCli } from "./sim.mjs";
import { traceToWorld } from "../../ecosystem/js/track-math.js";
import { trackBoxes } from "../../ecosystem/js/walls-math.js";
import { onTarmac, onDirt, onWater, racewayWeight, besideTarmac, placeLevel, bankLevel, deckAt } from "../../ecosystem/js/terrain.js";
import { topShare, turnRate, steerSurface, easeRate, EASE_NET, BRAKE_WATER, DEFAULT_PHYSICS, GRAZE, GRAVITY } from "../../ecosystem/js/car-math.js";
import { BOOST_CAP, BOOST_MIN_AIR, boostedTop } from "../../ecosystem/js/boost-math.js";
import { takeoffVy } from "../../ecosystem/js/jump-math.js";

const here = dirname(fileURLToPath(import.meta.url));
const P = DEFAULT_PHYSICS;
const CAR_R = 1.6; // car.js CAR_R: pushOut keeps the car's centre this far from every box
const BRAKE = 34; // car.js BRAKE, m/s²: the brake pedal (and the push out of a reverse)
const MAX_REVERSE = 9; // car.js MAX_R, m/s
const BOOST_PULL = 2.6; // car.js: a boosted car on the throttle gains pull × 1.6 and then pull again each step
const BOOST_SECONDS = 1.6; // boost-math.js boostFor: the longest boost a landing pays
const SAMPLE_MS = 100, FRAME_MAX_MS = 1000 / 30; // race.js TRACE_MS; runner.js caps a step at 1/30 s
const TRACE_MAX = 600; // race.js and the worker: a trace is thinned to at most 600 samples
const ROUND_POS = 0.05, ROUND_H = 0.005; // traceSample: 0.1 m and 0.01 rad, so at most half of each off
const POS2 = 2 * Math.SQRT2 * ROUND_POS; // m: the most rounding moves the difference of two positions (0.141)
const YAW_ACC = 20 * 2.2; // rad/s²: car.js eases steer toward the input at 10/s (input -1 to 1: 20/s) times the turn rate (2.2 at most)

// The margins (see the header). Each check's bound is the physics plus the rounding the sampling can add (worked out where the
// check is made). No margin sits on top (the lead's ruling, 12 Nov 2026: the bound is principled; the brief's 10% was for
// measured limits). "worst" is the largest excess over the bound among the six real laps (negative: inside it), in the check's
// units, and the lap that set it.
export const MARGIN = {
  speed: 0, //    m/s  worst -0.052 (ninja1 23.034, boosted off the first ramp): inside the envelope, no margin
  accel: 0, //    m/s² worst -8.16 (Enzo floor, 13.5 against the tarmac pull 20 + rounding 1.3)
  brake: 0, //    m/s² worst -34.8 (no real lap brakes hard); simulated stops: 33.7 against 35.3 (Lagoon tarmac), 31.1 against 35.2 (dirt)
  lateral: 0, //  m/s² worst -4.89 (Raceway floor, 54.7 against 59.6 at 26.7 m/s on dirt)
  heading: 0, //  rad  worst -0.036 (Enzo floor, 0.053 against 0.089 on a 3 m step)
  solids: 0, //   m    worst -0.82 (Enzo floor); a simulated wall scrape ends frames 0.17 m inside, against 0.52 (frame travel)
  gates: 0, //    m    worst -0.035 (Enzo floor, gate 2 crossed 0.051 m outside its half width against 0.086 of rounding and bow)
  splits: 0, //   ms   worst -3.46 (ninja1 23.034, gate 2: split 11.013 s, the trace's crossing 11.015 s, against 5.5)
};
// A wide line is legal (the owner: cutting across grass is the drivers' to find, and the gates force the route), so it is a
// flag, never a fail: `wide_line` past this far beyond the road's edge. Worst real 18.875 m (Enzo floor, 24.9 m off the
// centreline on a half of 6), × 1.1.
export const WIDE_LINE = 20.8;

const NAME = (id) => id.split("-")[0];
/** The track's floor (tools/lapsim/results/<name>.json floorMs), or null when none is recorded. */
export function floorMsOf(id) {
  const f = resolve(here, "results", `${NAME(id)}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).floorMs ?? null : null;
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
  const nWalls = trackBoxes(track).length;
  const solids = sim.colliders.map((b, i) => Object.assign(Object.create(null), b, { kind: b.kind ?? (i < nWalls ? (b.level !== undefined ? "deck" : "wall") : i < nWalls + 2 ? "gantry" : "solid") }));
  // Each ramp's footprint as terrain.js placeJump lays a track's ramp: from the centreline point at its `s`, shifted to its
  // side, along the tangent there (the same numbers the world's jumpAt reads)
  const ramps = (track.ramps ?? []).map((r) => {
    const p = track.at(r.s), off = r.side * (track.half - r.width / 2 - 0.2);
    return { s: r.s, ox: p.x + p.rx * off, oz: p.z + p.rz * off, fx: p.fx, fz: p.fz, rx: p.rx, rz: p.rz, length: r.length, width: r.width, height: r.height };
  });
  const ctx = { track, sim, solids, ramps, floorMs: floorMsOf(id), stands: solids.filter((b) => b.kind === "stand") };
  ctx.review = (body, opt) => review(ctx, body, opt);
  cache.set(id, ctx);
  return ctx;
}

/** Review one lap `{ ms, splits?, trace }` on track `id` (or a reviewer). Resolves to { pass, flags, fails }: each fail is
 * { check, at: { t, s, ... }, value, limit, count } for the worst window of that check (count: how many windows failed). */
export async function reviewLap(track, body, opt) {
  const ctx = typeof track === "string" ? await reviewer(track) : track;
  if (typeof track !== "string") await trackForCli(ctx.track.id);
  return review(ctx, body, opt);
}

// The longest a car can be in the air off `ramp` (s): leaving the lip at the boost cap with the face's climb (jump-math.js
// takeoffVy), coming down twice the ramp's height (the lip stands one height over the bank; the second is slack for ground
// lower than the bank, the Lagoon's water)
const flightMax = (ramp) => { const vy = takeoffVy(BOOST_CAP.tarmac, ramp); return (vy + Math.sqrt(vy * vy + 2 * GRAVITY * 2 * ramp.height)) / GRAVITY; };

// Distance from (x, z) to an oriented box (as car.js pushOut measures it)
function boxDist(k, x, z) {
  const dx = x - k.cx, dz = z - k.cz, lx = dx * k.c - dz * k.s, lz = dx * k.s + dz * k.c;
  const ex = Math.max(0, Math.abs(lx) - k.hx), ez = Math.max(0, Math.abs(lz) - k.hz);
  return ex > 0 || ez > 0 ? Math.hypot(ex, ez) : -Math.min(k.hx - Math.abs(lx), k.hz - Math.abs(lz));
}

/** The review itself. With opt.measure, also returns `worst`: per check, the largest excess over its bound before the margin
 * (the physics plus the rounding), where, and the value and bound there: how the margins were set, and how far a tampered lap
 * goes past them. */
export function review(ctx, body, { measure = false, wideLine: wideLimit = WIDE_LINE } = {}) {
  const { track, sim, solids, ramps } = ctx;
  const flags = [], items = {}; // items[check]: [{ value, bound, at }]
  let wideLine = null, U = null, used = [], S = []; // filled in below; `out` reads them
  const put = (check, value, bound, at) => (items[check] ??= []).push({ value, bound, at });
  const out = (fails) => {
    const res = { pass: fails.length === 0, flags, fails };
    if (wideLine) res.wideLine = wideLine; // { t, s, off: metres from the centreline }
    if (measure) { res.worst = worstOf(items); res.envelope = U; res.rampsUsed = used.map((u) => ({ s: u.r.s, t: S[u.to].t })); res.samples = S; }
    return res;
  };
  if (ctx.floorMs && Number.isFinite(body?.ms) && body.ms < ctx.floorMs) flags.push("under_floor");
  const raw = body?.trace;
  if (!Array.isArray(raw) || raw.length < 10 || !raw.every((p) => Array.isArray(p) && p.length === 4 && p.every(Number.isFinite)) || !Number.isFinite(body.ms))
    return out([{ check: "trace", at: null, value: Array.isArray(raw) ? raw.length : 0, limit: 10, count: 1, note: "no trace (or no time) to review" }]);
  const tr = raw.map((p) => traceToWorld(track, p)), n = tr.length, ms = body.ms;

  // ---- each sample: lap distance, offset, level, surface, top, pull, steering surface ----
  let hint = -1;
  S = tr.map(([t, x, z, h]) => {
    const pr = sim.project(x, z, hint); hint = pr.i;
    const dk = deckAt(x, z), level = dk ? placeLevel(x, z, pr.s) : 0, meets = dk ? level : bankLevel(x, z);
    const tarmac = onTarmac(x, z, level), dirt = onDirt(x, z, level), wet = onWater(x, z);
    const surface = tarmac ? "tarmac" : dirt ? "dirt" : "grass";
    const top = (tarmac ? P.tarmac.top : P.dirt.top) * topShare(dirt, dirt ? 1 : racewayWeight(x, z), false); // wet only lowers it: left out (the car may be flying over)
    return { t, x, z, h, s: pr.s, lat: pr.lat, level, meets, tarmac, wet, zone: false, lip: undefined, boostAt: Infinity, top, pull: tarmac ? P.tarmac.pull : P.dirt.pull,
      steer: steerSurface(surface, surface === "grass" && besideTarmac(x, z, level)) };
  });
  const at = (i, extra) => ({ t: S[i].t, s: Math.round(S[i].s), ...extra });

  // ---- the ramps the lap went over: the boost is earned, not given by the place ----
  // A step goes over a ramp when a point of it (every 0.25 m) lies on the ramp's footprint and the step runs up the ramp (its
  // direction along the ramp's). Only then, from the sample before it until the lip's sample + the longest flight + the
  // longest boost, may the car be in the air (holding its speed) or boosted (the boost cap, 2.6 × pull, no braking bound).
  // A lap that skirts a ramp has the ground's limits there. A boost earned near the end of the lap carries over the line into
  // the start, as a flying lap's previous lap would have earned it at the same place.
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
  for (const u of used) {
    const end = S[u.to].t + (flightMax(u.r) + BOOST_SECONDS) * 1000;
    // the earliest a boost can start: a landing after BOOST_MIN_AIR in the air, the lip passed no sooner than the sample before
    const boostAt = S[u.to - 1].t + BOOST_MIN_AIR * 1000;
    const mark = (q, shift) => { S[q].zone = true; if (q > u.to || q < u.from) { S[q].lip = u.to; S[q].boostAt = boostAt - shift; } };
    for (let q = u.from; q < n && S[q].t <= end; q++) mark(q, 0);
    for (let q = 0; q < u.from && S[q].t <= end - ms; q++) mark(q, ms); // carried over the line
  }
  const dist = (q) => Math.hypot(S[q + 1].x - S[q].x, S[q + 1].z - S[q].z); // step q: sample q to q + 1
  const turn = (q) => Math.abs(wrap(S[q + 1].h - S[q].h)); // the heading's change over step q
  const sag = (q) => (dist(q) * turn(q)) / 8; // how far the arc the car drove can bow from the step's chord
  const L = (j, k) => { let d = 0; for (let q = j; q < k; q++) d += dist(q); return d; };
  // The most the rounding can move a speed measured over the path from sample j to k: the two ends' positions (POS2 m) and
  // times (1 ms), and in a bend each point between, whose error no longer cancels between its two steps (half POS2 times the
  // turn of the path there)
  const dv = (j, k, v) => { let bend = 0; for (let q = j + 1; q < k; q++) bend += turn(q - 1) / 2 + turn(q) / 2; return (POS2 + (POS2 / 2) * bend + v * 0.001) / ((S[k].t - S[j].t) / 1000); };

  // ---- ends and sampling: t 0 first, the lap's ms last, every gap a sample's worth (a thinned lap: k of them) ----
  if (tr[0][0] !== 0) put("ends", Math.abs(tr[0][0]), 0, at(0, { what: "first sample's time" }));
  if (tr[n - 1][0] !== ms) put("ends", Math.abs(tr[n - 1][0] - ms), 0, at(n - 1, { what: "last sample's time against ms" }));
  const thin = Math.max(1, Math.ceil((Math.floor(ms / SAMPLE_MS) + 2) / TRACE_MAX));
  const gapMax = thin * (SAMPLE_MS + FRAME_MAX_MS) + 1;
  for (let i = 1; i < n; i++) {
    const g = tr[i][0] - tr[i - 1][0];
    if (g <= 0) put("sampling", Infinity, 0, at(i, { what: "time not increasing" }));
    else if (i < n - 1) put("sampling", g, gapMax, at(i, { what: "gap ms" })); // the last is the finish, any part of a gap
  }

  // ---- checkpoints, the finish and the splits: each step crossed against each gate as race.js raceTick crosses it ----
  const N = sim.N, cross = []; let next = 1, finish = null;
  for (let i = 1; i < n && !finish; i++) {
    const a0 = S[i - 1], b0 = S[i];
    for (const g of sim.gates) {
      const a = (a0.x - g.x) * g.fx + (a0.z - g.z) * g.fz, b = (b0.x - g.x) * g.fx + (b0.z - g.z) * g.fz;
      if (a < 0 === b < 0) continue;
      const u = a / (a - b), mx = a0.x + (b0.x - a0.x) * u, mz = a0.z + (b0.z - a0.z) * u;
      const off = Math.abs((mx - g.x) * g.rx + (mz - g.z) * g.rz) - g.w;
      if (off > MARGIN.gates + 2) continue; // far outside this gate's window: the step meets the gate's line somewhere else
      const fwd = b > a, t = a0.t + (b0.t - a0.t) * u, bound = POS2 / 2 + sag(i - 1);
      if (g.i === 0) {
        if (fwd && next > N) { finish = { i }; put("gates", off, bound, at(i, { gate: 0 })); }
        else if (fwd) put("checkpoints", 1, 0, at(i, { what: `crossed the line before checkpoint ${next}` }));
      } else if (fwd && g.i === next) { cross.push({ gate: g.i, i, t, u }); put("gates", off, bound, at(i, { gate: g.i })); next++; }
      else if (!fwd && g.i === next - 1) { cross.pop(); next--; }
    }
  }
  if (next <= N) put("checkpoints", 1, 0, at(n - 1, { what: `checkpoint ${next} never crossed` }));
  else if (!finish) put("checkpoints", 1, 0, at(n - 1, { what: "the trace does not end across the line" }));
  else if (finish.i !== n - 1) put("checkpoints", 1, 0, at(finish.i, { what: `the line crossed ${n - 1 - finish.i} samples before the end` }));
  if (!Array.isArray(body.splits)) flags.push("no_splits");
  else if (body.splits.length !== N) put("checkpoints", 1, 0, at(0, { what: `${body.splits.length} splits for ${N} checkpoints` }));
  else for (const c of cross) {
    // The split is when the car crossed; the trace says when the step's chord crossed, timed as if the speed held across the
    // step. Those differ by the rounding of the positions and the bow of the arc (over the speed) and by the speed's change
    // over the step (pull or boost, at most an eighth of a · T² of position), with 1 ms of rounding of the times.
    const q = c.i - 1, T = (S[c.i].t - S[q].t) / 1000, v = Math.max(1, dist(q) / T), pull = S[q].zone || S[c.i].zone ? S[q].pull * BOOST_PULL : Math.max(S[q].pull, S[c.i].pull);
    const bound = 1 + (1000 * (POS2 / 2 + sag(q) + (Math.max(pull, BRAKE) * T * T) / 8)) / v;
    put("splits", Math.abs(body.splits[c.gate - 1] - c.t), bound, at(c.i, { gate: c.gate, split: body.splits[c.gate - 1], crossing: Math.round(c.t) }));
  }

  // ---- the speed envelope ----
  // U[i]: the most the car can be doing at sample i. The surface's top; above the top of where it is, it eases down at EASE_NET
  // (1 m/s²: car.js gives the throttle's pull back against the pull + 1 ease). On a ramp the ground's limits hold; past the
  // lip of a ramp the lap went over, the car either still flies at its take-off speed (U at the lip's sample) or, once it can
  // have landed after BOOST_MIN_AIR in the air, is boosted to the boost cap of the surface under it (boostedTop: dirt 28,
  // tarmac 36), whichever is higher. Run twice round
  // the lap, so the start inherits the end's (a flying lap begins where the last one ended).
  U = new Array(n);
  let u = BOOST_CAP.tarmac;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
    const c = S[i], dt = i > 0 ? (S[i].t - S[i - 1].t) / 1000 : (S[1].t - S[0].t) / 1000;
    const boosted = c.t >= c.boostAt ? boostedTop(c.top, c.tarmac ? "tarmac" : "dirt") : 0;
    const cap = c.lip !== undefined ? Math.max(U[c.lip] ?? BOOST_CAP.tarmac, boosted, c.top) : c.top;
    u = Math.max(cap, u - EASE_NET * dt);
    U[i] = u;
  }

  // ---- a wide line (a flag only) and the solids: every sample, and the path between them every 0.5 m ----
  let wide = 0;
  for (let i = 0; i < n; i++) { put("corridor", Math.abs(S[i].lat), track.half, at(i, { lat: +S[i].lat.toFixed(1) })); if (Math.abs(S[i].lat) > Math.abs(S[wide].lat)) wide = i; }
  wideLine = Math.abs(S[wide].lat) - track.half > wideLimit ? at(wide, { off: +Math.abs(S[wide].lat).toFixed(1) }) : null;
  if (wideLine) flags.push("wide_line");
  const near = new Array(n).fill(Infinity); // the clearance from the nearest solid of sample i and of the step that ends there
  for (let i = 0; i < n; i++) {
    const a = S[i > 0 ? i - 1 : 0], b = S[i], steps = i > 0 ? Math.max(1, Math.ceil(dist(i - 1) / 0.5)) : 1, bow = i > 0 ? sag(i - 1) : 0;
    // the speed there, no more than the envelope allows (a trace through a solid at a speed no car makes earns no allowance)
    const vStep = Math.min(Math.max(i > 0 ? dist(i - 1) / ((b.t - a.t) / 1000) : 0, i < n - 1 ? dist(i) / ((S[i + 1].t - b.t) / 1000) : 0), U[i]);
    for (let k = i > 0 ? 1 : 0; k <= steps; k++) {
      const f = i > 0 ? k / steps : 1, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, meets = f < 0.5 ? a.meets : b.meets;
      // A sample is the car's centre to the rounding; a point between two may be off the arc by the step's bow as well. In
      // contact the car can end a frame inside a box by up to that frame's travel (car.js pushOut resolves one box a frame:
      // 0.14 m at 12.8 m/s in the simulator, a wall scrape on the Lagoon), and a frame is at most 1/30 s.
      const bound = POS2 / 2 + (f < 1 ? bow : 0) + (vStep * FRAME_MAX_MS) / 1000;
      for (const box of solids) {
        if (x < box.minX - CAR_R - 2 || x > box.maxX + CAR_R + 2 || z < box.minZ - CAR_R - 2 || z > box.maxZ + CAR_R + 2) continue;
        if (box.level !== undefined && box.level !== meets) continue;
        const d = boxDist(box, x, z);
        if (d - CAR_R < near[i]) near[i] = d - CAR_R;
        if (d < CAR_R) put("solids", CAR_R - d, bound, { t: Math.round(a.t + (b.t - a.t) * f), s: Math.round(b.s), kind: box.kind });
      }
    }
  }
  const touches = (j, k, r = 1) => { for (let q = j; q <= k; q++) if (near[q] < r) return true; return false; };
  // A ramp's face or side stops the car outright however the car meets it (car.js: the climb rule's speed × -0.25, the ramp
  // face hit), so within 3 m of any ramp's footprint braking has no bound
  const byRamp = (q) => ramps.some((r) => { const x = S[q].x - r.ox, z = S[q].z - r.oz, u = x * r.fx + z * r.fz, v = x * r.rx + z * r.rz; return u > -3 && u < r.length + 3 && Math.abs(v) < r.width / 2 + 3; });
  // a knockable prop (the Raceway's) takes 8% of the speed on contact (sim.mjs): within reach of one, braking has no bound
  const rampNear = (j, k) => { for (let q = j; q <= k; q++) if (byRamp(q)) return true; return false; };
  const byProp = (j, k) => { for (let q = j; q <= k; q++) for (const p of sim.props) if (Math.hypot(S[q].x - p.x, S[q].z - p.z) < CAR_R + p.r + 3) return true; return false; };

  // ---- speed over each 1 s window, against the envelope (U, worked out above) ----
  for (let i = 2, j = 1; i < n - 1; i++) {
    while (j < i && S[i].t - S[j].t > 1000) j++;
    if (S[i].t - S[j].t < 800) continue;
    const v = L(j, i) / ((S[i].t - S[j].t) / 1000);
    let top = 0; for (let q = j; q <= i; q++) top = Math.max(top, U[q]);
    put("speed", v, top + dv(j, i, v), at(i, { from: S[j].t }));
  }

  // ---- forward acceleration and braking, 0.5 s either side ----
  const sideOf = (i, dir) => { let k = i; while (k + dir >= 1 && k + dir <= n - 2 && Math.abs(S[k].t - S[i].t) < 450) k += dir; return k; };
  for (let i = 2; i < n - 2; i++) {
    const j = sideOf(i, -1), k = sideOf(i, 1);
    if (S[i].t - S[j].t < 400 || S[k].t - S[i].t < 400) continue;
    const tb = (S[i].t - S[j].t) / 1000, tf = (S[k].t - S[i].t) / 1000, vb = L(j, i) / tb, vf = L(i, k) / tf, mid = (tb + tf) / 2, a = (vf - vb) / mid;
    const noise = (dv(j, i, vb) + dv(i, k, vf)) / mid;
    let pull = 0, zone = false, wet = false, above = false;
    for (let q = j; q <= k; q++) { pull = Math.max(pull, S[q].pull); zone ||= S[q].zone; wet ||= S[q].wet; above ||= U[q] > S[q].top; }
    const where = at(i, { v: +vb.toFixed(1), to: +vf.toFixed(1) });
    if (a >= 0) put("accel", a, (zone ? pull * BOOST_PULL : pull) + noise, where);
    // the brake, and above the top the ease down on top of it (pull + 1), in water its drag; a wall hit or a ramp's face can
    // stop the car at any rate, and a prop takes 8% a hit, so a window by a solid, a prop, a ramp or in a ramp's zone has no bound
    else if (!zone && !touches(j, k) && !byProp(j, k) && !rampNear(j, k)) put("brake", -a, BRAKE + (wet ? BRAKE_WATER : above ? easeRate(pull, false) : 0) + noise, where);
  }

  // ---- turning: speed times yaw rate over 0.5 s, against speed times the surface's turn rate ----
  for (let i = 1; i < n - 1; i++) {
    const j = sideOf(i, -1), k = sideOf(i, 1);
    if (S[k].t - S[j].t < 400) continue;
    const T = (S[k].t - S[j].t) / 1000, v = L(j, k) / T, w = Math.abs(wrap(S[k].h - S[j].h)) / T;
    // The most the car can turn: the steering surface's rate at the slowest step's speed (tarmac turns less at speed; dirt is
    // flat), times traction (all of it from 8 m/s) at the fastest step's; by a solid a graze turns it a nudge more, twice
    let vmin = Infinity, vmax = 0, dirtSteer = false;
    for (let q = j; q < k; q++) { const vq = dist(q) / ((S[q + 1].t - S[q].t) / 1000); vmin = Math.min(vmin, vq); vmax = Math.max(vmax, vq); }
    for (let q = j; q <= k; q++) dirtSteer ||= S[q].steer === "dirt";
    const wAllow = turnRate(dirtSteer ? "dirt" : "tarmac", vmin, P) * Math.min(1, vmax / 8) + (touches(j, k) ? (2 * GRAZE.nudge) / T : 0);
    const noise = (v * 2 * ROUND_H) / T + dv(j, k, v) * w;
    put("lateral", v * w, v * wAllow + noise, at(i, { v: +v.toFixed(1), yaw: +w.toFixed(2) }));
  }

  // ---- heading against the path: each step's direction against the mean of its two ends' headings ----
  for (let i = 1; i < n; i++) {
    const a = S[i - 1], b = S[i], d = dist(i - 1);
    if (d < 0.5 || touches(i, i, 0.5)) continue; // too short to read a direction from rounded positions; or pushed by a solid
    const travel = Math.atan2(-(b.x - a.x), -(b.z - a.z)), mean = a.h + wrap(b.h - a.h) / 2, T = (b.t - a.t) / 1000;
    let err = Math.abs(wrap(travel - mean));
    if (err > Math.PI / 2 && d / T <= MAX_REVERSE + 1) err = Math.PI - err; // reversing
    // The car moves along its heading (car.js: no slip), so the chord's direction is the heading's mean over the step; the mean
    // of the two ends is off that by at most yaw acceleration × T² / 12. Plus the rounding of two positions and the headings.
    const bound = Math.atan2(POS2, d) + ROUND_H + (YAW_ACC * T * T) / 12;
    put("heading", err, bound, at(i, { step: +d.toFixed(1) }));
  }

  // ---- the fails: per check, the worst window past its bound + margin ----
  const fails = [];
  for (const check of ORDER) {
    const list = items[check] ?? [], m = MARGIN[check] ?? 0;
    const over = list.filter((it) => it.value - it.bound > m);
    if (!over.length) continue;
    const w = over.reduce((p, q) => (q.value - q.bound > p.value - p.bound ? q : p));
    fails.push({ check, at: w.at, value: round(w.value), limit: round(w.bound + m), count: over.length });
  }
  return out(fails);
}
export const ORDER = ["ends", "sampling", "checkpoints", "splits", "gates", "solids", "speed", "accel", "brake", "lateral", "heading"];
const round = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
function worstOf(items) {
  const w = {};
  for (const [check, list] of Object.entries(items)) {
    const top = list.reduce((p, q) => (q.value - q.bound > p.value - p.bound ? q : p));
    w[check] = { excess: round(top.value - top.bound), value: round(top.value), bound: round(top.bound), at: top.at, n: list.length };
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
  if (Array.isArray(j?.rows)) return { track: j.track ?? trackArg ?? COMP_TRACK[j.comp], rows: j.rows };
  if (Array.isArray(j?.trace)) return { track: j.track ?? trackArg, rows: [{ rank: 1, name: j.name ?? "lap", ms: j.ms, splits: j.splits, trace: j.trace }] };
  throw new Error("not a standings answer, a ghost or a lap body");
}
const describe = (f) => {
  const at = f.at ? Object.entries(f.at).map(([k, v]) => `${k} ${v}`).join(", ") : "";
  return `${f.check}${at ? ` at ${at}` : ""}: ${f.value} against ${f.limit}${f.count > 1 ? ` (${f.count} windows)` : ""}${f.note ? `, ${f.note}` : ""}`;
};
export async function main(argv) {
  const ti = argv.indexOf("--track"), trackArg = ti >= 0 ? argv[ti + 1] : undefined;
  const file = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--track");
  if (!file) { console.error("usage: node tools/lapsim/review-lap.mjs <standings.json | ghost.json | body.json> [--track <id>]"); return 2; }
  const { track, rows } = lapsOf(JSON.parse(readFileSync(file, "utf8")), trackArg);
  if (trackArg && trackArg !== track) console.log(`--track ${trackArg} ignored: the file says ${track}`);
  if (!track) { console.error("no track id in the file: pass --track <id>"); return 2; }
  const ctx = await reviewer(track);
  console.log(`${track}: floor ${fmt(ctx.floorMs)}${track === "enzo-v1" ? "; no human lap on this track yet, its tolerances rest on the floor lap and the other tracks' human laps" : ""}`);
  if (rows.some((r) => !Array.isArray(r.splits))) console.log("splits: missing for some laps in the file; those laps are reviewed without the split check (flag no_splits)");
  for (const r of rows) {
    const res = review(ctx, { ms: r.ms, splits: r.splits, trace: r.trace });
    const flag = (f) => (f === "wide_line" && res.wideLine ? `wide_line ${res.wideLine.off} m off the centreline at s ${res.wideLine.s}, t ${res.wideLine.t}` : f);
    const flags = res.flags.length ? ` [${res.flags.map(flag).join(", ")}]` : "";
    const why = res.pass ? "" : ` first: ${describe(res.fails[0])}${res.fails.length > 1 ? `; also ${res.fails.slice(1).map((f) => f.check).join(", ")}` : ""}; needs a look`;
    console.log(`#${r.rank} ${r.name} ${fmt(r.ms)} ${res.pass ? "PASS" : "FAIL"}${flags}${why}`);
  }
  console.log("A FAIL is evidence for the organiser to inspect, not a verdict. A PASS means the car could have driven it, not that a person did.");
  return 0; // a review that ran: its verdicts are in the lines
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
