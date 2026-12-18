# Circuito Enzo: the difficulty targets (Task 9, 11 Nov 2026)

Design 7.3 and 7.7: the optimiser finds the floor, then the floor's line is scored on three targets, and Circuito Enzo must
score at least as hard as the Lagoon on each. Every figure here comes from `node tools/lapsim/analyse.mjs --track <id> --line
<line> --targets` (`sim.mjs lapTargets`), at look 9, 1/60 s, 24 m/s start, props cleared (the floor's convention).

## How each target is measured

- **centrelineGap**: the centreline (offset 0) at full throttle, look 9, against the line: its time less the line's, in
  seconds, or `invalid` when the centreline lap misses a gate. A centreline lap with a wall hit still counts as valid here.
  Target: `invalid` or 3 s or more.
- **liftPlaces**: the line's lifts (runs of throttle-off control points, merged when under 30 m apart). A place counts when
  full throttle there loses time, hits a wall or misses a gate even after the line is allowed to adapt: a 400-iteration
  climb from the line with that place held on scores more than 50 ms worse than the same climb from the line itself (the
  repair check below; 50 ms is the noise between two such climbs). Target: 3 or more.
- **usesRampAndLift**: the line flies off the ramp, and one of the counted places is one the centreline at full throttle
  copes with (on the road, no wall contact, from 10 m before the lift to 60 m past it): a lift the obvious line does not need.
- **Not tedious** (decision 3): the line's minimum speed (12 m/s or more) and its longest unbroken lift (about 2.5 s at most).

## The Lagoon (lagoon-v2), the reference

Line `qa/fixtures/lapsim/line-lagoon-29694.json`, floor 29.694 s, clean.

| Target | Lagoon | Design's bar | Met? |
|---|---|---|---|
| centrelineGap | 2.868 s (the centreline is valid at 32.562 s, with 1 wall hit) | invalid or >= 3 s | no |
| liftPlaces | 1 (Turn 1, s 129 to 171: flat there hits a wall; the centreline needs it too) | >= 3 | no |
| usesRampAndLift | false (it jumps the inlet off the ramp at s 197.9, but its one lift is one the centreline needs as well) | true | no |
| min speed / longest lift | 23.1 m/s / 1.37 s | | |

**The Lagoon misses all three targets as the design words them.** By decision 1 the bar for Circuito Enzo is therefore
"at least as hard as the Lagoon" on each: centrelineGap `invalid` or 2.868 s or more; liftPlaces 1 or more; usesRampAndLift
any (the Lagoon's is false). The design's own numbers (3 s, 3 places, true) are still what the layout rounds aim for.

## Rounds

### Round 0: the layout as Task 8 built it (lap 1,215.4 m)

`opt.mjs --seed centreline --iters 4000`, rng 11, 12, 13 (lines in `tools/out/enzo/r0/`, not committed):

| rng | ms | wall hits |
|---|---|---|
| 11 | 41,286 | 0 |
| 12 | 41,325 | 0 |
| 13 | 41,127 | 0 |

Spread 0.198 s. Best (rng 13): centrelineGap `invalid` (the centreline misses gate 1 at Turn 1), liftPlaces 1 (Turn 1,
s 123 to 129, a 0.15 s lift), usesRampAndLift false (it takes the ramp, but its only lift is Turn 1, which the centreline
needs too), min speed 21.6 m/s, longest lift 0.15 s.

At least as hard as the Lagoon on each, but only just, and nowhere near the design's 3 places: the floor line lifts once,
for a sixth of a second.

**The hairpin** is taken flat on the centreline at 26 to 28 m/s, with no wall contact and within 1 m of the centreline. It
is neither slower than 12 m/s nor turned by the walls: it is not a hairpin. Its r 9 arc turns only 82 degrees (the 42.6
degree r 30 arc and a 28 m straight before it), and on dirt the car turns at 2.2 rad/s, a radius of v / 2.2 (12.6 m at
27.7 m/s), so cutting 1 m inside the arc is enough. The car is still bleeding the bridge's tarmac speed there (dirt's top is
24; above it the car eases by only 1 m/s² with the throttle held).

### What makes a lift on this car (probes between rounds 0 and 1, 1,500 iterations each, not kept)

- **x1**: the dirt corners tightened (the hairpin r 30 + r 9 to r 24 + r 7, the esses r 12 to r 9, the south west corner r 20 to
  r 10, the last corner r 18 to r 10). Floor about 42.1 s; still one place (Turn 1). Tighter dirt corners only slow the car.
- **x1b**: Turn 1 r 14, and the south west corner on tarmac (a patch from the esses' end to the corner's exit). Two places: Turn 1
  and the south west corner (flat there costs 175 to 357 ms). The hairpin, still on dirt at a 110 degree r 7, stayed flat.
- Why: on dirt the car turns at 2.2 rad/s at any speed, a radius of v / 2.2 (10.9 m at dirt's top of 24 m/s), so a dirt
  corner of less than about 150 degrees can always be taken flat on a wide line. On tarmac the turn rate falls from 2.2 rad/s
  at 20 m/s to 1.0 at 30 (car-math.js turnRate), a radius of 30 m at tarmac's top, and the car is back at 30 m/s within
  0.3 s of any lift (a pull of 20 m/s²). A lift is a coast at 5 m/s². So a lift decision on this car is a tight tarmac
  corner, not a tight dirt one: the layout rounds move tarmac into the corners that should be decisions, and keep the share
  at 35 to 45% by trimming the arms' tarmac to 35 m either side of the crossing (the rule is 30).
- **The repair check** (`targets.mjs`): x1b's and x2b's lines showed one-control-point "lifts" on the long curve whose removal
  made the lap invalid. They were the optimiser's line tuned round a gate, not a corner that needs a lift. A place now counts
  only when a short climb (400 iterations) from the line with that place held flat still scores worse than the same climb
  from the line itself.

### Round 1: a real hairpin on tarmac, Turn 1 r 15, the south west corner on tarmac (lap 1,212.5 m)

What moved:
- The hairpin is now a 160 degree right that tightens, r 22 for 30 degrees then r 9 for 130, on its own tarmac patch, walled
  both sides as before. Its exit heads back west north west, and a left switchback (r 14) turns the lap down into the esses.
- Turn 1 r 21 to r 15 (still the tarmac sweeper at the end of the start straight).
- Tarmac: the under arm from 35 m before the crossing (was 74 m), the over arm 35 m either side of it (was 61 m and 70 m),
  the hairpin's patch (s 658 to 702) and a patch from the esses' end through the south west corner. 531 m, 43.7%.
- The esses, the south west corner and the north lobe as before.

`opt.mjs --seed centreline --iters 4000`, rng 11, 12, 13 (`tools/out/enzo/r1/`):

| rng | ms | places that cost (repaired, ms) | min speed | longest lift |
|---|---|---|---|---|
| 11 | 40,472 | Turn 1 (+131), hairpin (+1,655); the south west corner not lifted | 18.6 | 1.23 s |
| 12 | 40,999 | Turn 1 (+100), hairpin (+1,584), south west corner (+206) | 16.5 | 1.67 s |
| 13 | 41,510 | hairpin (+1,448), south west corner (+236); Turn 1 repaired to -82 (not needed) | 16.4 | 1.68 s |

Spread 1.04 s: not converged at 4,000 iterations. centrelineGap `invalid` throughout (Turn 1, gate 1). usesRampAndLift
false on all three: they all take the ramp, but each counted lift is one the centreline needs too.

The hairpin is a real decision now (flat there hits its wall; the repaired line loses 1.4 to 1.7 s). Turn 1 at r 15 is
marginal (worth 0.1 s, and one repair found a flat line). The south west corner is a lift on some lines and not others: its
r 10 part turns only 90 degrees, and the r 40 part after it is flat, so a wide line nearly takes it flat.

### Round 2: the south west corner as one 130 degree tarmac corner (lap 1,201.2 m)

What moved:
- The south west corner is now one r 12 arc of 130 degrees (was r 10 for 90 degrees, then r 40 for 42.6), its tarmac patch
  from the esses' end (s 835.5) to just past its exit (s 909.6).
- To fit it inside the world's edge (the run-off's outer edge must stay within 530 m of HQ; the north lobe's far corner is
  already at 503.4 + 26), the esses now end higher: after the switchback, one flick right (r 12, 100 degrees) and one left
  (r 12, 38 degrees), then an 80 m straight west along y = -122 into the corner. The ramp's lip is 100 m before the under pass.
- Tarmac 523 m, 43.5%.

`opt.mjs --seed centreline --iters 4000`, rng 11, 12, 13 (`tools/out/enzo/r2/`):

| rng | ms | wall hits | places that cost (repaired, ms) | min speed | longest lift |
|---|---|---|---|---|---|
| 11 | 40,419 | 0 | hairpin (+1,882), south west corner (+700); Turn 1 repaired to -50 | 16.5 | 1.67 s |
| 12 | 40,834 | 1 (not a floor) | Turn 1 (+67), south west corner (+313) | 17.7 | 0.78 s |
| 13 | 40,869 | 1 (not a floor) | hairpin (+37), south west corner (+679); Turn 1 repaired to -83 | 19.4 | 0.88 s |

The south west corner is a real decision now on every line. Turn 1 at r 15 still is not: two of three repairs take it flat.
Not converged (rng 12 and 13 not even clean at 4,000 iterations).

### Round 3: Turn 1 r 12 (lap 1,202.5 m)

What moved: Turn 1 r 15 to r 12 (it is still the end of the 180 m start straight, taken at about 24 m/s on the floor line),
and its exit gate with it. Nothing else.

`opt.mjs --seed centreline --iters 8000`, rng 11, 12, 13 (`tools/out/enzo/r3/`), then each line on for 6,000 more (rng 111,
112, 113):

| rng | 8,000 | +6,000 | places that cost on the 8,000 line (repaired, ms) |
|---|---|---|---|
| 11 | 40,161 clean | 40,143 clean | Turn 1 (+67), hairpin (+1,817), south west corner (+798): 3 |
| 12 | 40,637, 1 wall hit | 40,537, 1 wall hit | Turn 1 (+17), south west corner (+999) |
| 13 | 40,897, 1 wall hit | 40,864, 1 wall hit | south west corner (+645); Turn 1 repaired to -36 |

rng 12 and 13 brush the hairpin's outer wall (s 679 and 681) and never leave that basin: the climb scores a hit at a second,
and lifting clean there costs more than that before it pays. All three lines still take the ramp. The best clean line has
the design's three places for the first time; usesRampAndLift is false (each counted lift is one the centreline needs too:
it misses gate 1 at Turn 1, hits the hairpin's wall, and runs 26 m wide onto the grass at the south west corner).

Three runs from a better seed (the centreline lifting where the drivable test lifts, s 55 to 110 and 620 to 675) were
stopped at about 4,500 iterations (40,527, 41,298, 40,952) when the ground test below forced one more change.

**The ground's vertex budget** (`qa/ground-unit.mjs`: under 0.82 of a full grid at the phone tier) failed on this layout,
78,338 against 78,294: the south west corner's apex sits 20 m further west in the world than Task 8's corner, and the
ground's detail box (every road point plus 42 m) widens the whole fine grid with it. The budget is a phone performance
limit, so the layout moved, not the test.

### Round 4: the south west corner pulled in, the ramp nearer the crossing (lap 1,181.3 m)

What moved:
- The south west corner's vertex from (-110.4, -120) to (-100, -109), along the under arm's line, and the esses' last
  straight up to meet it (the left flick's vertex (5, -125) to (5, -117)). The corner is still one r 12 arc of 128 degrees
  on tarmac. Its apex is 7 m further east in the world, so the ground's detail box is 7 m narrower, and the ground is
  inside its budget again: 78,076 vertices against 78,294 (Task 8 left 77,814).
- The under arm is shorter (its straight starts 122 m from the crossing), so the ramp moved with it: its lip is 84 m before
  the under pass (was 100), 60 m or more from the embankments (tested), and the gate past its landing 64 m before the pass.
- Tarmac 505 m, 42.8%.

Six runs: the brief's three from the centreline (8,000 iterations), and three from the centreline lifting where the
drivable test lifts (s 55 to 110 and 620 to 675; 16,000, stopped at about 12,500), then the first three polished for 8,000
more at half the move size (rng 211 to 213, stopped at about 4,000) (`tools/out/enzo/r4/`):

| rng | from the centreline | polished | from the lifted centreline |
|---|---|---|---|
| 11 | 39,666 | 39,663 | 40,511 |
| 12 | 39,250 | 39,250 | 39,699 |
| 13 | 39,874 | 39,647 | 40,099 |

All clean. The best, rng 12 (39.250 s): places that cost are the hairpin (+1,886 ms) and the south west corner (+803);
**Turn 1 is not a lift** (its 6 m lift at 29.9 to 29.0 m/s repairs to -1 ms). The line cuts Turn 1's inside across the
grass and passes its exit gate 6.2 m in, 1.3 m off the road (a gate's half-width is the road's plus 1.5 m): cut that way an
r 12 corner is flat at tarmac top. The lap also spends 8.3 s on grass, most of it cutting the long curve's first arc 18 m
inside (grass beside the track is slow to 19.2 m/s only once the car has bled its speed, at 1 m/s²).

So Turn 1 needs what the Lagoon's Turn 1 has: a wall where the cut would go.

### Round 5: Turn 1's inside walled (lap 1,181.3 m, the layout kept)

What moved: a tyre wall on Turn 1's inside only (side -1, s 101.8 to 141.9), as the Lagoon's Turn 1 has. Nothing else.

Six runs, 10,000 iterations each (`tools/out/enzo/r5/`), all clean:

| rng | from the centreline (the brief's) | from the centreline lifting at s 55 to 110 and 620 to 675 |
|---|---|---|
| 11 | 39,759 | 40,322 |
| 12 | **39,482** | 39,872 |
| 13 | 40,206 | 40,641 |

**Not converged.** The brief's three seeds disagree by 0.724 s, all six by 1.159 s, against the 0.3 s the task asks for.
Rounds 3 and 4 showed why: continuing a line for 6,000 to 8,000 more iterations, at full or half move size, gains under
0.25 s and never closes the gap (each seed settles in its own basin: which side of the long curve's grass to cut, how early
to lift for the hairpin). The floor recorded is the best clean lap found, 39.482 s; the true floor may be lower by a few
tenths. minMs is 0.97 of it, 38,298 ms, so a lap could beat the recorded floor by up to 1.18 s before the board refused it.

**The figures** (rng 12, `analyse.mjs --targets --write`, `results/enzo.json`):

| Target | Circuito Enzo | The Lagoon (the bar) | The design's number |
|---|---|---|---|
| centrelineGap | `invalid` (misses gate 1 at Turn 1) | 2.868 s | invalid or >= 3 s: met |
| liftPlaces | 2: the hairpin (s 651 to 681, 26.9 to 19.4 m/s; held flat it hits the wall twice, repaired +1,739 ms) and the south west corner (s 849 to 873, 29.9 to 23.0; repaired +1,103 ms) | 1 | >= 3: **not met** |
| usesRampAndLift | false (the ramp is taken, at s 925.5; both lifts are ones the centreline needs too) | false | true: **not met** |
| min speed | 19.4 m/s (the hairpin) | 23.1 | >= 12: met |
| longest lift | 1.07 s | 1.37 s | <= about 2.5 s: met |

Two more lifts on the line do not count: Turn 1 (s 99 to 105, 29.9 to 28.9 m/s, repaired +8 ms) and s 939 to 957 (+12 ms),
both under the 50 ms the noise between two repair climbs reaches. Even walled inside, Turn 1 at r 12 is near flat: the line
uses the grass on its outside (grass beside tarmac steers as tarmac).

Floor 39.482 s, 1,181.3 m, 30 m/s average; limits maxSpeed 32.3, segMaxSpeed 42.4 (the esses, sector 7, s 703 to 802: 36.84 m/s on this line, times 1.15; it is not the boosted run under the bridge).

## Verdict

(Superseded on lift places by the final fix round below: re-measured with the fixed generator, one place.)

At least as hard as the Lagoon on every target (decision 1's bar): the centreline is no lap at all where the Lagoon's is
2.9 s off, and two real lift decisions against the Lagoon's one, each worth more than a second if fluffed. Not tedious: the
slowest point is 19.4 m/s and no lift is longer than 1.1 s.

Short of the design's own numbers on two: three places, and a ramp-and-lift. What it would take:
- **A third place**: a corner on tarmac that turns more than about 130 degrees (only those force a lift on this car; dirt
  corners never do), walled where the cut would go. Turn 1 is the candidate, but the start straight runs north and the long
  curve must head west, so Turn 1 turns 90 degrees. Making it a lift means a tighter or longer Turn 1 that eats into the
  long curve (design feature 3), or walls on both its sides.
- **A lift the obvious line does not need**: the boost off the ramp lands at 36 m/s, and the last corner (43 degrees) is
  flat even so. A last corner sharp enough to need a lift at 36 m/s but not at 30 would do it; with the start straight
  running north and the under arm north east, it can only turn about 45 degrees, so that means re-angling the north lobe
  (the start straight, the stand, the board and the road from Token all move).
Both are bigger changes than a layout round, and the hairpin and the south west corner already carry the lap.

## Longer run (11 Nov 2026): floor 39.359 s

The six runs above were not converged, so a longer one: 16 climbs of 30,000 iterations in two stages (`opt.mjs`, the same
physics, 1/60 s, look 9). All 16 finished clean (0 wall hits).

| Stage | Start | Results (s) |
|---|---|---|
| 1 | the previous best (39.482) | 39.417, 39.459, 39.464, 39.471 |
| 1 | the centreline | 39.408, 39.541, 39.659, 39.990 |
| 2 | the two fastest of stage 1 | 39.359, 39.408, 39.408, 39.408, 39.417, 39.417 |
| 2 | two fresh centreline starts | 39.565, 39.936 |

The floor is the best, **39.359 s** (`qa/fixtures/lapsim/line-enzo-39359.json`, which replaces `line-enzo-39482.json`), 123 ms
under the old floor. Stage 2 gained only 49 ms on stage 1's best (39.408), and three climbs ended on 39.408, so the lap is
closer to converged than the 1.2 s spread of the first six runs, but it is still the best found, not proved minimal. The fresh
centreline starts (39.565, 39.936) ended above it again.

**Replay.** The fixture replays to 39,359 ms at look 9 and 1/60 s, valid, 0 wall hits (look 7, 8, 10, 11 and 1/30 s miss a
gate, as before; 1/120 s gives 39.392).

**The figures** (`analyse.mjs --targets --write`):

| Target | 39.482 floor | 39.359 floor | The Lagoon (the bar) |
|---|---|---|---|
| centrelineGap | `invalid` | `invalid` (misses gate 1) | 2.868 s |
| liftPlaces | 2 | 3: Turn 1 (s 105 to 123, repaired +68 ms), the hairpin (s 651 to 681, +1,877 ms), the south west corner (s 849 to 873, +472 ms) | 1 |
| usesRampAndLift | false | false (the ramp is taken, at s 925.5; all three lifts are ones the centreline needs too) | false |
| min speed | 19.4 m/s | 19.4 m/s (the hairpin) | 23.1 |
| longest lift | 1.07 s | 1.07 s | 1.37 s |

Turn 1 now counts as a place only because the line lifts there for 18 m (s 105 to 123, 29.9 to 27.4 m/s); held flat it costs
76 ms, and the repair climb recovers it to +68 ms, only just over the 50 ms noise between two repair climbs. Treat the third
place as marginal. The south west corner's cost fell from +1,103 to +472 ms because the new line takes it differently, so that
place is worth less than before.

**Limits.** maxSpeed 32.4 (32.3 before: the lap is faster, so its average centreline speed is higher; the higher value is
kept). segMaxSpeed 42.4, unchanged. Re-measured on the new line: the fastest sector is sector 7, the esses (gates 5 to 6, s 703
to 802, 99 m in 2,684 ms), at 36.89 m/s, times 1.15 is 42.4 (it was 36.84 m/s on the old line). minMs is 0.97 of the floor,
38,178 ms (38,298 before).

**Time off the road is not a defect.** The line spends 7.15 s on grass (dirt, 24 m/s top) and cuts the grass where it is
quicker. The owner has decided this is allowed (Ben, 11 Nov 2026: cutting the grass is allowed), so the floor line's time off
the road is a feature of the lap, not something to remove or penalise.

## Final fix round (12 Nov 2026): floor 38.963 s

The final review found three things wrong with how the 39.359 floor was searched, and all three are fixed:

- **The generator.** `opt.mjs`'s random draws came from an LCG whose product passed 2^53 in a double, so every seed fell into
  one cycle of 10,466 draws within a few thousand draws. The 16 climbs above had different seed lines but largely the same move
  stream. It is now mulberry32 (`qa/opt-rng-unit.mjs`).
- **The corridor.** Every lateral offset was clamped to 18 m, and the 39.359 line sat on the clamp on the long curve. Grass
  cuts are legal, so the climb now takes `--clamp`; this run used 38 m, past the trees' edge (30 m from the centreline).
- **What is solid.** The simulator saw the walls, the deck and the gantry only. It now also meets the stand, the tower, the
  arch's feet, the cypresses, the board's legs and the hub's trees, laid out from the same pure functions the world builds them
  from (`sim.mjs worldSolids`, `qa/lapsim-solids-unit.mjs`).

**Re-measured, the 39.359 line** (the same line, the fixed generator for the repair climbs): liftPlaces **1**, not 3. Held flat
and repaired, Turn 1 costs +50 ms (the bar is more than 50) and the south west corner −63 ms: a short climb found the line
quicker with that corner flat. The hairpin still costs +1,596 ms. The 3 recorded above came partly from the broken generator.

**The run.** 16 climbs of 30,000 iterations in two stages, clamp 38, the world's solids in place, 1/60 s, look 9. All 16 clean.

| Stage | Start | rng | Results (s) |
|---|---|---|---|
| 1 | the 39.359 floor line | 101, 102, 103 (amp 0.5) | 39.113, 39.171, 39.323 |
| 1 | the centreline | 201, 202, 203 | 39.053, 39.114, 39.309 |
| 1 | the centreline with the 39.359 line's lifts | 301, 302 | 39.140, 39.251 |
| 2 | stage 1's best (39.053) | 401, 402, 403 (0.5), 404 (0.5) | **38.963**, 39.050, 39.053, 39.053 |
| 2 | stage 1's second (39.113) | 405, 406, 407 (0.5), 408 (0.5) | 39.060, 39.111, 39.113, 39.113 |

The floor is **38.963 s** (`qa/fixtures/lapsim/line-enzo-38963.json`, which replaces `line-enzo-39359.json`), 396 ms under the
old floor. Stage 2 gained 90 ms on stage 1's best, and five of its eight climbs moved by under 3 ms, so the lap is near a local
optimum of this climb; it is still the best found, not proved minimal.

**The line.** It runs up to 25 m off the centreline (on the long curve, s 221), 7.5 s on grass, a path of about 1,096 m
against the lap's 1,181 (the shortest path through the gate windows is 1,007 m: `cut.mjs`). It takes every gate in order on
both lobes: no cut skips part of the lap. The nearest solid thing it passes is the timing tower, 5.6 m from the car's centre
(the car's radius is 1.6 m); the nearest tree's trunk is 30 m away. Replay: 38,963 ms at look 9 and 1/60 s, clean; 1/120 s gives 38.997, 1/30 s misses checkpoint 2,
and look 7, 8, 10 and 11 do not complete (a line tuned to the millisecond, as before).

**The phone tier.** Phones and low-tier machines draw, and make solid, half the trees. A 2,000-iteration climb from stage 1's
best with the phone's half of the trees found nothing faster than the same climb with all of them (39.053 both): the lines run
inside the trees' 30 m margin, so the trees do not bind the floor.

**The figures** (`analyse.mjs --targets --write`):

| Target | 39.359 floor (re-measured) | 38.963 floor | The Lagoon (the bar) |
|---|---|---|---|
| centrelineGap | `invalid` | `invalid` (misses gate 1) | 2.868 s |
| liftPlaces | 1 (the hairpin) | 1: the hairpin (s 657 to 687, flat it hits the wall, repaired +1,658 ms); the south west corner's lift (s 849 to 867) repairs to −25 ms, so it does not count | 1 |
| usesRampAndLift | false | false (the ramp is taken, at s 925.5) | false |
| min speed | 19.4 m/s | 21.1 m/s (the hairpin) | 23.1 |
| longest lift | 1.07 s | 0.90 s | 1.37 s |

At least as hard as the Lagoon on every target (decision 1's bar), with the margin thinner than the earlier verdict said: one
lift place, as the Lagoon, where the earlier measurement claimed three. The wide line takes Turn 1 flat.

**Limits.** maxSpeed is now max(average × 1.08, the floor lap's fastest second + 0.5): the ramp's boost carries onto the
tarmac and holds the car near 36 m/s for about 4 s, and the worker refused the 39.359 floor lap itself at 32.4 (`bad_trace`,
speed; final review C1). On the 38.963 line: average 30.32 m/s (× 1.08 = 32.7), fastest second 35.80 m/s at 34.4 s, so
maxSpeed **36.3**. segMaxSpeed **43.9** (sector 7, the esses, 99 m in 2,593 ms: 38.2 m/s × 1.15; it was 42.4). minMs **37,794**,
0.97 of the floor (the margin is the owner's and unchanged). The worker runs the floor lap through its own check
(copilot-watch `test/floor-laps.test.js`).

# The Lagoon v3: the difficulty targets (Lagoon v3 Task 5, 18 Dec 2026)

The plan's targets for lagoon-v3: a floor of 22 to 28 s, at least four places where full throttle costs (`liftPlaces`), no
full-throttle stretch over 4.5 s (`longestFlatOut`, new in `targets.mjs`: the spec's "no stretch flat out for more than about
4 s"), the ramp taken and nothing under 8 m/s. Every floor here is at 1/60 with the world's solids in place.

## Round 0: the sketch as Task 4 built it (lap 637.0 m)

The centreline at full throttle is no lap (it meets the walls at T1), so the climb was seeded with the centreline lifted
greedily before each place it went wrong (24.291 s). Before any climb could run, the centreline stopped dead at s 100: a
15 m tyre-wall box across the road (`walls-math.js` grouped the end of one wall with the start of the next; fixed, the Raceway's
and Circuito Enzo's walls unchanged).

Three climbs of 4,000 (rng 11, 12, 13): 20.477, 20.487 and **20.388 s**, clean. Targets on the 20.388 line:

| target | measured | plan |
|---|---|---|
| floor | 20.388 s | 22 to 28 s |
| liftPlaces | 3 (the Pier hairpin, the summit hairpin, T10) | 4 or more |
| longest full-throttle stretch | about 9 s, the summit (s 315) through the kink, the Corkscrew and the jump to T10 (s 561) | 4.5 s |
| min speed | 21.0 m/s | 8 |

Why: the Corkscrew's corners turn 61 to 70° (r 14 to 16) and the road is 12 m wide, so the line opens them out; on dirt the car
turns at a constant 2.2 rad/s right up to dirt's 24 m/s top, so no corner wider than about an 11 m line radius needs a lift
there. The whole lap on tarmac (an experiment, 2,000 iterations) was still flat through the Corkscrew for 7.5 s. Ben chose
option 2: sharpen the Corkscrew within the spec's limits (a vertex moved 10 m at most, a radius cut 3 m at most), wall it both
sides and put it on tarmac.

## Round 1: three sharper Corkscrews (2,500 iterations each from a greedy seed, not kept)

| variant | T7 | T8 | T9 | lap | floor | longest flat out |
|---|---|---|---|---|---|---|
| A | [-78, 74] r 11, 96° | [-70, 35] r 9, 100° | [-98, 34] r 9, 87° | 647.7 m | 21.564 s | 2.95 s |
| B | [-70, 70] r 11, 91° | [-62, 30] r 9, 109° | [-100, 35] r 9, 97° | 649.8 m | 22.221 s | 3.00 s |
| **C** | [-78, 74] r 11, 103° | [-64, 32] r 9, 113° | [-100, 35] r 9, 95° | 654.5 m | 22.490 s | 3.28 s |

C kept: the sharpest and the slowest. Walls both sides of T7 (s 421 to 446), T8 (458 to 480) and T9 (488 to 507); dirt only on
the summit straight (s 328 to 370); every s after the kink carried across by corner (`design/lagoon-v3/build.mjs` in the Strike
repo). T8's legs, 21 m apart at 3.5 and 1 m, showed the hill a step (0.85 m in 0.5 m): `hill-math.js` now leaves a shoulder
free near another piece of road.

## Round 2: layout C (lap 654.5 m), the floor

Three climbs of 4,000 from C's line (rng 11, 12, 13): 21.937, 21.946, 21.754; three more from the 21.754 (rng 21, 22, 23):
21.720, **21.697**, 21.708. The floor is 21.697 s (`line-lagoon-21697.json`, ghost `ghost-lagoon-v3-21697.json`).

| target | measured | plan |
|---|---|---|
| floor | **21.697 s** | 22 to 28 s (ruling: Ben chose option 2 at "about 21 to 22 s") |
| liftPlaces | **3** counted, from seven lift runs: T1 and T1x with T2 (s 45 to 129), the summit hairpin (273 to 315) and the Corkscrew (411 to 495) each count once, being under 30 m apart; T5 (219 to 230) repairs to +49 ms, 1 ms under the noise; T10 (561 to 590) repairs to −113 ms | 4 or more (ruling: 3, seven runs) |
| longestFlatOut | **3.2 s** | 4.5 s |
| ramp | taken (s 532), the jump at 30 m/s, landing s 563 | taken |
| min speed | **19.6 m/s** (T2) | 8 |
| longest lift | 1.9 s | |
| centrelineGap | `invalid` (no lap at full throttle) | |

T10's repair at −113 ms says the floor is not fully converged there (about 0.5%); minMs is 0.97 of the floor. The brow at s 217
holds the car on the ground even at 5 m/s over the floor line (qa/lapsim-unit.mjs), so the lap review meets no brow airtime;
it passes the floor lap with no fails or flags.

**Limits.** Average 30.17 m/s (× 1.08 = 32.6); the floor lap's fastest second 35.28 m/s, carried off the ramp's boost, so
maxSpeed **35.8**; segMaxSpeed **41.2** (sector 10, T10 off the jump, 1.15 × its 35.8); minMs **21,046**.

**The floor line is a knife edge.** At 1/30 or 1/120, at look 8 or 10, or from 21 m/s, it meets a wall. The review tests drive
an honest line instead (`honest-lagoon-v3.json`: the centreline lifted to finish clean at 30 to 144 Hz from 0 to 30 m/s,
26.246 s).
