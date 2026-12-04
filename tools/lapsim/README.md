# Lap simulator

The real car physics (`ecosystem/js/car.js`) driven round a track's real terrain by a pursuit controller, with the race's
own gate timing. It is how the Raceway's floor (22.914 s) was found, and it is the tool for setting a new track's floor and
speed limits. It runs in node with no browser and no bundler. A lap takes about 20 ms.

## Files

- `car-node.mjs`: `loadStepCar()` reads `car.js`, swaps the `three`, `build.js`, `GLTFLoader`, `freeze.js` and `post.js`
  imports for stubs, points the `./` imports at this checkout's `ecosystem/js/`, writes it to the OS temp directory and imports
  it. The physics text is never edited, and nothing generated is committed. Each call returns a fresh copy with its own collider list.
- `sim.mjs`: `makeSim({ track, props, physics })` returns `{ runLap, pathFrom, ghostPath, project }`. `track` must be the one the terrain is configured for (`trackDef()`); any other throws, so a floor is never measured on the wrong height field.
  - `runLap(latFn, { thrFn, look, dt, startBack, startSpeed, log })` returns `{ ms, valid, reason, path, crossings, hits, wallHits }`. `latFn(s)` is the
    path's lateral offset (right of travel positive) at `s`; `thrFn(s)` the throttle there (on at 0.5 and up; off is a lift, a coast:
    there is no brake channel). Full throttle by default, so every line recorded before the throttle channel runs as it did.
    A lap still running after `slowAfter` s is given up as too slow: 35 by default, 70 on a lap over 1,000 m (Circuito Enzo's),
    and the run stops at `maxT` s, 5 past it. The car starts on the level its start's lap distance puts it on at a bridge deck
    (terrain.js `placeLevel`, as race.js places a car), so a lap started on the deck starts on it.
    `log` records the path while the lap runs, `logAll` from the first frame; each row is
    `[t, s, lat, speed, dirt, air, boost, x, z, up, wall, y, level, heading]`.
    `wallHits` counts the wall contacts that begin during the lap; a floor is a clean lap (none).
  - `pathFrom(ctrl, DS)` makes a `latFn` from control offsets every `DS` m (Catmull-Rom). `throttleFrom(thr, DS)` makes a `thrFn`
    from one value per control point (a step: each holds for `DS` m around its point). `ghostPath(trace)` makes a `latFn` from a recorded lap.
  - `inletJump(speed, { wi, dt })` is the water jump alone: a straight approach on the centreline at exactly `speed` (the tops
    pinned there) from the first walls' end (the hairpin's exit) to the ramp, or from 30 m before it on a track without
    walls, returning the landing distance past the lip and whether it lands wet. The run-up was 30 m until lagoon-v2, whose
    ramp sits 2 m past the walls: a 30 m run-up started inside the hairpin and the 95% and 100% runs never took off.
  - `exitJump(v0, { dt })` is the jump from the hairpin's exit: the car on the centreline at the first walls' end
    (`track.walls[0].to`), heading along the track at `v0`, full throttle on the car's own physics, stepped to the landing or
    6 s. It returns `{ lip, past, wet, boost }`: `lip` the speed on the take-off frame, `past` metres past the lip at landing,
    `wet` and `boost` as `inletJump`'s. A track without an inlet or walls throws.
  - Colliders are `trackBoxes(track)` from `walls-math.js` (the tyre walls and, on a bridged track, the deck's parapets and piers, each on the level it blocks) plus the gantry posts, so the tool and the world agree on them.
    With `solids: "world"` (the default since 12 Nov 2026) they also hold `worldSolids(track)` within `reach` (50 m) of the
    centreline: the track's stands (`stands.js standBoxes`), Circuito Enzo's dressing (`enzo-dress-math.js dressBoxes`: the
    tower, the arch's feet, the cypresses), the board's legs (`raceway-math.js boardLegBoxes`) and, on the hub, the trees
    (`trees.js worldTreeSpots`, laid out clear of the raceway colliders as the runner lays them; `treeDensity: 0.5` keeps the
    phone and low tiers' half). `sim.world` lists them with their `kind`. `solids: "track"` is the walls and gantry alone, as
    every floor before then was searched; the Raceway's and the Lagoon's floor lines run inside 18 m, where nothing else
    stands, and replay to the same ms either way (`qa/lapsim-solids-unit.mjs`).
  - `props: "cleared"` removes the bales, crate stacks and cones. This is the floor's convention: the record holders' laps
    were driven with the props knocked out of the way, and the floor must be a time a clean lap can approach. `props: "placed"` puts
    the Raceway's props back (the Raceway only: no other track has props) (they cost about 1.3 s on the leader's line, and a bale hit can break the line outright).
  - `physics` overrides the car's feel: `{ dirt: { top, pull, turn }, tarmac: { top, pull, turn, turnHigh, vLow, vHigh }, graze: { min, headOn, nudge } }`,
    any subset. `makeSim` resolves it once (`resolvePhysics`) and hands the resolved object to every `stepCar`; `sim.physics` is that object.
    `opt.mjs` and `analyse.mjs` take `--physics file.json` (an overrides object) and write the resolved physics under `physics` in their output;
    `analyse --write` records it in `results/<track>.json`.
- `opt.mjs`: the hill-climb over the lateral offsets and the throttle (a quarter of the moves lift or restore a run of 1 to 12
  control points). Each wall hit scores a second, so the best line is clean when a clean one exists; `DONE` says if it is not.
  The climb itself is `climb(sim, line, { rng, iters, amp, clamp, keepOn })`, exported for `targets.mjs`. `clamp` (`--clamp`,
  18 m by default) bounds every lateral offset; a line file records the clamp it was searched in. The moves come from
  `seeded(rng)`, mulberry32 since 12 Nov 2026: the LCG before it collapsed every seed onto one 10,466-draw cycle
  (`qa/opt-rng-unit.mjs`), so climbs before then with different seeds largely replayed the same moves. Their recorded lines
  are still valid laps; a seeded climb now moves differently.
- `post-body.mjs`: `postedLap(sim, r)` is the body the page posts for a lap (`race.js`: splits, the 10 Hz trace in the track's
  frame, thinned to 600 samples); `peakWindow(trace)` its fastest second as the worker measures it; `maxSpeedFor(avg, peak)`
  the trace speed limit a floor sets. The worker re-drives every floor fixture through its own lap check with them
  (copilot-watch `test/floor-laps.test.js`).
- `targets.mjs`: `lapTargets(sim, line)`, design 7.3's difficulty targets for a line (Circuito Enzo, Task 9): `centrelineGap`
  (the centreline at full throttle against the line, or `invalid`), `liftPlaces` (the line's lifts, merged when under 30 m
  apart, that cost: a 400-iteration climb from the line with that place held flat still scores more than 50 ms worse
  than the same climb from the line itself, the noise between two such climbs), `usesRampAndLift` (it flies off a ramp, and one of those places is one the centreline at full
  throttle copes with), and the "not tedious" numbers `minSpeed` and `longestLift`. `results/targets.md` is the record:
  how each is measured, the Lagoon's figures and every layout round of Circuito Enzo.
- `review-lap.mjs`: the lap review (competition Task 8). `node tools/lapsim/review-lap.mjs <standings.json | ghost.json | body.json> [--track <id>]`
  checks each posted lap's 10 Hz trace against the car's physics and the track and prints one line per lap: PASS, or FAIL with
  the first failing check, where and by how much ("needs a look"), and flags (`under_floor`, `no_splits`, `wide_line`,
  `fast_entry`). A PASS means the car could have driven it; the header states what is not caught and by how much. Its tests,
  `qa/review-lap-unit.mjs`, run in two modes:
  - default (in the suite, under a minute): a seeded sample of honest laps driven on the real car, the fixed-position fake
    search, each lap's stored fastest fake (`qa/fixtures/comp/fakes/`) replayed just under its measured limit (must pass)
    and 0.3% faster (must fail), and every bound pinned from both sides (`qa/fixtures/comp/review-pins.json`: each check's
    windows, the envelope and the entry on the real and honest laps; a 1% loosening or tightening of any bound fails it,
    and `LAPSIM_WRITE_PINS=1` re-records them after a deliberate change);
  - `LAPSIM_SLOW=1 WATCH_DIR=../copilot-watch pnpm exec node --test qa/review-lap-unit.mjs` (about 6 minutes): the full honest
    counts (566 laps) and the long re-sampling fake search, asserting each lap's limit. `LAPSIM_WRITE_FAKES=1` with it rewrites
    the stored fakes. Run it after any change to the review, the car's physics, the terrain or a track's layout, and before a
    competition opens.
- `analyse.mjs`: `--targets` (about a minute) prints `lapTargets` and, with `--write`, records it under `targets`; splits, the per-sector table (time, centreline speed, the line's min and max), the lifts, wall hits, sector diffs against a ghost, path length, grass and air time, sensitivity to lookahead, frame rate, start
  speed and props, an SVG map, and `--write`.
- `cut.mjs`: `node tools/lapsim/cut.mjs --track <id>` prints both ratios. `cutLine(track, { wallsAsGates })` returns `{ L, ratio, path }`, the shortest polyline through the gate windows. With
  `wallsAsGates` (the default) each wall section also counts as a 4.5 m window every 6 m. `ratio` is `L` over the lap length.
- `results/<track>.json`: what `analyse.mjs --write` recorded. `results/realfi.json` is the Raceway's; `results/enzo.json`
  Circuito Enzo's, with its `targets`.

## Commands

`--track <name>` is one of the hub's tracks, by its id or the id's name before the version (`realfi` is the Raceway, `lagoon`
the Lagoon, `lagoon-v2`). The tool configures the terrain for the hub, every track in its place, and makes that track the
active one (`sim.mjs` `trackForCli`), so `--track lagoon` measures the Lagoon on the hub's height field, where it sits
northeast past Collateral (tracks-in-world, 7 Nov 2026). Its heights, walls and jumps are the venue page's moved as a whole,
and its reference laps replay there to the ms (`qa/lapsim-unit.mjs`).

```
node tools/lapsim/opt.mjs --track realfi --seed <ghost.json|centreline|ctrl.json> --rng 11 --iters 4000 --out out.json [--amp 0.5]
node tools/lapsim/analyse.mjs --track realfi --line out.json [--ghost ghost.json] [--svg out.svg] [--write] [--dt 60]
node tools/lapsim/cut.mjs --track lagoon
```

`--seed` is a ghost file (`{ ghost: { trace } }`), the word `centreline`, or a line file (`{ ctrl, DS, look }`). The optimiser
writes the best line to `--out` every 250 iterations. 500 iterations take about 11 s, and 4000 take several minutes.

A ghost can be a lap straight from a board (`/race/ghost`, or a row of the competition board): its trace is in the track's own
frame, and `opt.mjs seedLine` converts it (`ghostTrace`) and holds it inside `--clamp`. `sim.ghostPath` projects each sample
near the one before, so Circuito Enzo's crossing cannot put a sample on the other lobe (before 4 Dec 2026 both broke a seed from
Enzo's board: `qa/lapsim-ghost-unit.mjs`). A seed from a driven lap replays well short of that lap at full throttle (about 1.3 s
on Enzo's floor line, chased as a target): it is a start for the climb, not a replay. On Enzo, 500 iterations take about 50 s.

`--dt` is the lap's step as frames per second (60 by default, the floor's convention). On a track with an inlet, analyse also
sweeps the jump at shares of tarmac top at 1/60 and 1/30 (wet or dry, metres past the lip) and `--write` records it under `inlet`.
A track with walls and an inlet also gets the exit sweep, `exitJump` from 0, 5, 8, 10, 12, 15, 20 and 23 m/s at both steps,
recorded under `inlet.exit` with `from` (the walls' end), `lipDist` (the lip's distance past it) and each step's `wadesUpTo`
(the highest start speed that lands wet).

`--write` records `floorMs` (the analysed line's time), `limits.maxSpeed` (the lap's average centreline speed times 1.08, or the
floor lap's fastest second plus 0.5 m/s when that is higher, rounded to 0.1: `post-body.mjs` `maxSpeedFor`; the fastest second is
`peakWindow` of the trace the page would post for the lap, `postedLap`, measured as the worker measures it; recorded under
`speeds` with the average. The average alone set it until 12 Nov 2026, when Circuito Enzo's floor lap, whose ramp boost carries
onto tarmac at 36 m/s for about 4 s, was refused by the worker for speed. On the Raceway's and the Lagoon's floor laps the rule
gives the values they were recorded with: `qa/lapsim-limits-unit.mjs`) and `limits.segMaxSpeed` (the fastest sector's centreline speed times 1.15, rounded to 0.1). A sector's centreline speed is its
centreline distance (the gaps between gate `s` values, and the lap length less the last gate's `s` for the final sector) over its time.

The SVG is written as SVG only. To get a PNG, render it by hand:

```
qlmanage -t -s 2000 -o . out.svg
```

## Fixtures

`qa/fixtures/lapsim/ghost-ninja1-23034.json` is Ninja1's real 23.034 lap. `qa/fixtures/lapsim/line-realfi-22914.json` is the 22.914
floor line (108 control points at 6 m). `qa/lapsim-unit.mjs` pins them: the replay lands within 60 ms of the real lap, the floor
line within 40 ms of 22.914, the centreline flat out is 26.725 s, the three ramps are worth about 1.5 s, and the cut ratio is 87%.
If a pin moves, `car.js`, the terrain or the wall maths changed.

`qa/fixtures/lapsim/line-lagoon-29694.json` is the Lagoon's floor line on lagoon-v2 (142 control points at 6 m, with its
throttle): the best clean lap of three optimiser runs from the centreline at 4000 iterations on the relaid layout of 6 Nov 2026
(rng 7 29.694, rng 11 29.980, rng 3 30.603, all clean, with the crest walled; the floor is the best clean lap). The pins: it
replays within 50 ms of 29.694 with no wall hits, it lifts below 27 m/s for Turn 1, it lands the jump dry, its offset spans 3 m or more across the walled
kink, the brow holds it 1.5 m or more above the flat at the crest's peak (walls along the crest keep it on the road there), the inlet's straight approach lands wet at 85% of
tarmac top and dry at 92% at 1/60 and 1/30, and from the hairpin's exit (`exitJump`) it wades from 0 and clears from 20.

## Fragility worth knowing

A line tuned to the millisecond is sensitive: a different lookahead, 1/120 s steps or another start speed can turn a 22.9 s
lap into a missed checkpoint. `analyse.mjs` prints that sensitivity on purpose. Treat the floor as the time at `look 9`, 1/60 s,
24 m/s.

`qa/fixtures/lapsim/line-enzo-39359.json` is Circuito Enzo's floor line (197 control points at 6 m, with its throttle): the
best clean lap of a longer run on the layout of 11 Nov 2026 (16 climbs of 30,000 iterations in two stages, all clean: stage 1
from the previous best 39.417 to 39.471 and from the centreline 39.408 to 39.990, stage 2 from the two fastest 39.359 to
39.417). The earlier six runs (best 39.482) disagreed by up to 1.2 s; the longer run is closer to converged, but the floor is
still the best found: `results/targets.md` has every round.
`qa/lapsim-unit.mjs` pins its replay to the ms, clean, and the recorded targets against the Lagoon's.

Copies (final review C1, 12 Nov 2026). `path-match.mjs` is a byte copy of copilot-watch `src/path-match.js` (a test in each repo
ties them): how closely one lap's path follows another's. The worker refuses a copy with it; `review-lap.mjs` prints each lap's
closest other lap in the file and raises `near_copy` at a looser threshold. `runLap`'s `steerLag` models a driver's reaction time
for the measurements of honest chases.

