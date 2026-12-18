import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { makeSim } from '../tools/lapsim/sim.mjs';
import { cutLine } from '../tools/lapsim/cut.mjs';
import { TRACK } from '../ecosystem/js/content.js';
import { resolveTrack } from '../ecosystem/js/track-math.js';

const ghost = JSON.parse(readFileSync('qa/fixtures/lapsim/ghost-ninja1-23034.json', 'utf8')).ghost;
const line = JSON.parse(readFileSync('qa/fixtures/lapsim/line-realfi-22914.json', 'utf8'));
test('the leader\'s lap replays within 50 ms of the real 23.034 with the bales cleared', async () => {
  const sim = await makeSim({ props: 'cleared' });
  const r = sim.runLap(sim.ghostPath(ghost.trace), { look: 9 });
  assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - 23034) < 50, `${r.ms}`);
});
test('the recorded floor line runs within 40 ms of 22.914', async () => {
  const sim = await makeSim({ props: 'cleared' });
  const r = sim.runLap(sim.pathFrom(line.ctrl, line.DS), { look: line.look });
  assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - 22914) < 40, `${r.ms}`);
});
test('bales in place make the same line slower by at least half a second', async () => {
  const cleared = await makeSim({ props: 'cleared' }), placed = await makeSim({ props: 'placed' });
  const a = cleared.runLap(cleared.ghostPath(ghost.trace), { look: 9 }), b = placed.runLap(placed.ghostPath(ghost.trace), { look: 9 });
  assert.ok(!b.valid || b.ms - a.ms > 500, `${a.ms} vs ${b.ms}`); assert.ok(b.hits.length >= 6);
});
test('the centreline flat out is 26.7 s and the three ramps are worth about 1.5 s', async () => {
  const sim = await makeSim({ props: 'cleared' });
  const flat = sim.runLap(() => 0, { look: 9 }).ms;
  const ramps = sim.runLap((s) => (s > 50 && s < 82 ? -3.1 : (s > 240 && s < 274) || (s > 423 && s < 457) ? 3.1 : 0), { look: 9 }).ms;
  assert.ok(Math.abs(flat - 26725) < 100, `${flat}`); assert.ok(flat - ramps > 1300 && flat - ramps < 1700, `${flat - ramps}`);
});
test('the Raceway\'s cut ratio is 87%', () => {
  const c = cutLine(TRACK, { wallsAsGates: false });
  assert.ok(Math.abs(c.ratio - 0.87) < 0.01, `${c.ratio}`);
});
test('the simulator\'s gates are terrain\'s raceGates, each at its own half-width', async () => {
  const { raceGates } = await import('../ecosystem/js/terrain.js');
  const sim = await makeSim({ props: 'cleared' });
  assert.deepEqual(sim.gates.map((g) => [g.i, g.s, g.w]), raceGates.map((g) => [g.i, g.s, g.w]));
});
test('makeSim refuses a track the terrain is not configured for', async () => {
  await assert.rejects(makeSim({ track: resolveTrack({ id: 'tiny-v1', half: 6, points: [[-40, -20], [40, -20], [40, 20], [-40, 20]], gates: [{ s: 60 }] }) }), /tiny-v1.*realfi-v1|realfi-v1.*tiny-v1/);
});
test('makeSim resolves physics once and an override reaches the step', async () => {
  const sim = await makeSim({ physics: { dirt: { top: 20 } } });
  assert.equal(sim.physics.resolved, true); assert.equal(sim.physics.dirt.top, 20);
  const r = sim.runLap(() => 0, { startSpeed: 20, maxT: 12 });
  assert.ok(Math.max(...r.path.map((p) => p[3])) <= 20 * 1.2 + 1e-6, 'never past a boosted 20');
});
test('the throttle channel: full by default (the floor line has none), a lift coasts, and wall hits are counted', async () => {
  const sim = await makeSim({ props: 'cleared' });
  const lat = sim.pathFrom(line.ctrl, line.DS);
  const a = sim.runLap(lat, { look: line.look }), b = sim.runLap(lat, { look: line.look, thrFn: sim.throttleFrom(new Array(line.ctrl.length).fill(1), line.DS) });
  assert.equal(a.ms, b.ms, 'all-ones throttle is the default'); assert.equal(a.wallHits, 0, 'the floor line is clean');
  const lift = sim.runLap(() => 0, { look: 9, log: true, thrFn: (s) => (s > 100 && s < 130 ? 0 : 1) });
  const off = lift.path.filter((p) => p[9] === 0);
  assert.ok(off.length > 20 && off.every((p) => p[1] >= 99 && p[1] <= 131), `throttle off only over s 100 to 130 (${off.length} frames)`);
  assert.ok(off.at(-1)[3] < off[0][3] - 0.5, `the car coasts down (${off[0][3]} to ${off.at(-1)[3]})`);
  const { wallSpots } = await import('../ecosystem/js/walls-math.js');
  const w = wallSpots(sim.track).find((p) => p.s > 100); // the first tyre wall past s 100: drive at it, centre elsewhere
  const into = sim.runLap((s) => (Math.abs(s - w.s) < 12 ? w.side * (sim.track.half + 4) : 0), { look: 9 });
  assert.ok(into.wallHits > 0, `hits counted (${into.wallHits}, wall at s ${w.s})`);
});
test('trackForCli configures the hub and makes the named track the active one; realfi, lagoon and enzo are all hub tracks', async () => {
  const { trackForCli } = await import('../tools/lapsim/sim.mjs');
  const T = await import('../ecosystem/js/terrain.js');
  const { TRACKS } = await import('../ecosystem/js/content.js');
  const hub = T.terrainConfig();
  try {
    const t = await trackForCli('lagoon');
    assert.equal(t, TRACKS.find((x) => x.key === 'lagoon').track, 'the placed Lagoon, not a venue');
    assert.equal(T.trackDef(), t); assert.equal(T.terrainConfig(), hub, 'the hub setup, no venue entry');
    assert.deepEqual(T.tracks().map((x) => x.id), ['realfi-v1', 'lagoon-v3', 'enzo-v1']);
    assert.equal((await trackForCli('enzo')).id, 'enzo-v1'); assert.equal(T.trackDef().id, 'enzo-v1');
    const r = await trackForCli('realfi');
    assert.equal(r.id, 'realfi-v1'); assert.equal(T.trackDef(), r);
    T.configureTerrain({ ...hub, track: null }); // any other world: trackForCli puts the hub back
    assert.equal((await trackForCli('lagoon')).id, 'lagoon-v3'); assert.equal(T.terrainConfig(), hub);
    await assert.rejects(trackForCli('nowhere'), /unknown track "nowhere"/);
  } finally { T.configureTerrain(hub); }
});

// The reference laps (tracks-in-world Task 3 fixtures) replay on the hub setup to the ms recorded on the setup they were
// made on, within 5 ms: the Lagoon's optimiser line and its board leader's ghost (recorded on the venue page's setup), and
// RealFi's line. Like with like: each at the look, step and physics it was recorded at. The ghost's trace is in the venue
// frame (the trace frame), so it is moved onto the placed track before the simulator reads it (ruling R2).
const fixture = (name) => JSON.parse(readFileSync(`qa/fixtures/${name}.json`, 'utf8'));
const physicsOf = (f) => { const { resolved, ...p } = f.physics ?? {}; return p; };
async function hubSim(id, physics = {}) {
  const { trackForCli } = await import('../tools/lapsim/sim.mjs');
  const T = await import('../ecosystem/js/terrain.js');
  const hub = T.terrainConfig(), track = await trackForCli(id);
  return { sim: await makeSim({ track, physics }), restore: () => T.configureTerrain(hub) };
}
// The Raceway's reference line (tracks-in-world Task 3) replays on the hub to the ms recorded on the setup it was made on.
// The Lagoon's reference line and board ghosts were lagoon-v2's (the venue page's); v3's reference is its floor line, below.
for (const [id, name] of [['realfi', 'realfi-line']]) {
  test(`the ${id} reference line replays on the hub to its recorded ms ± 5`, async () => {
    const f = fixture(name), { sim, restore } = await hubSim(id, physicsOf(f));
    try {
      const r = sim.runLap(sim.pathFrom(f.ctrl, f.DS), { look: f.look, dt: 1 / 60, thrFn: f.thr ? sim.throttleFrom(f.thr, f.DS) : undefined });
      assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - f.lapMs) <= 5, `${r.ms} vs ${f.lapMs}`); assert.equal(r.wallHits, 0);
    } finally { restore(); }
  });
}

// The Lagoon v3 (Lagoon v3 Task 5, 18 Dec 2026): its floor line from the optimiser, the difficulty targets, the water jump
// from T9's exit, and the brow at Turn 5. Each test makes the hub's Lagoon active and restores the hub.
const lagoonRes = existsSync('tools/lapsim/results/lagoon.json') ? JSON.parse(readFileSync('tools/lapsim/results/lagoon.json', 'utf8')) : null;
const lagoonLine = lagoonRes ? JSON.parse(readFileSync(`qa/fixtures/lapsim/line-lagoon-${lagoonRes.floorMs}.json`, 'utf8')) : null;
async function lagoonSim() {
  const { trackForCli } = await import('../tools/lapsim/sim.mjs');
  const T = await import('../ecosystem/js/terrain.js');
  const hub = T.terrainConfig(), track = await trackForCli('lagoon');
  return { sim: await makeSim({ track }), T, restore: () => T.configureTerrain(hub) };
}
const lagoonDef = (await import('../ecosystem/tracks/lagoon.js')).default;
const lagoonRun = (sim, opts = {}) => sim.runLap(sim.pathFrom(lagoonLine.ctrl, lagoonLine.DS), { look: lagoonLine.look, thrFn: sim.throttleFrom(lagoonLine.thr, lagoonLine.DS), log: true, ...opts });
// The walls the jump's run-up starts from: the last listed walls ending before the ramp (T9's, s 481 to 497)
const runUpWall = () => lagoonDef.walls.filter((w) => w.to <= lagoonDef.ramps[0].s).reduce((b, w) => (w.to > b.to ? w : b));
test('the Lagoon v3 floor line replays to results/lagoon.json\'s floorMs, clean, and the module carries that floor and its limits', async () => {
  assert.ok(lagoonRes, 'tools/lapsim/results/lagoon.json (analyse.mjs --targets --write)');
  assert.equal(lagoonRes.id, 'lagoon-v3');
  const { sim, restore } = await lagoonSim();
  try {
    const r = lagoonRun(sim);
    assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - lagoonRes.floorMs) <= 5, `${r.ms} vs ${lagoonRes.floorMs}`);
    assert.equal(r.wallHits, 0, 'a clean lap');
    assert.equal(lagoonDef.floorMs, lagoonRes.floorMs); assert.deepEqual(lagoonDef.limits, lagoonRes.limits);
  } finally { restore(); }
});
// The plan's targets (Lagoon v3 Task 5): no full-throttle stretch over 4.5 s (the spec's "no stretch flat out for more than
// about 4 s"), the ramp taken, nothing under 8 m/s, a 22 to 28 s floor and four places where full throttle costs. Two are
// held as measured on the sharpened Corkscrew (rulings, 18 Dec): the floor 21.697 s (Ben chose option 2 at "about 21 to 22 s"),
// and 3 places that cost, because lifts under 30 m apart count as one: the line lifts in seven runs (T1, T1x and T2, T5, the
// summit hairpin, T7, T8 and T9, T10), the Pier hairpin with T2 and the Corkscrew's three each one place
test('the Lagoon v3 targets: floor 21 to 28 s, three or more places that cost (seven lifts), no flat-out stretch over 4.5 s, the ramp taken, 8 m/s or more', async () => {
  const T = lagoonRes?.targets;
  assert.ok(T, 'results/lagoon.json records targets (analyse.mjs --targets --write)');
  assert.equal(T.lineMs, lagoonRes.floorMs); assert.equal(T.wallHits, 0);
  assert.ok(lagoonRes.floorMs >= 21000 && lagoonRes.floorMs <= 28000, `floor ${lagoonRes.floorMs}`);
  assert.ok(T.liftPlaces >= 3, `liftPlaces ${T.liftPlaces}`);
  let runs = 0; lagoonLine.thr.forEach((v, i, a) => { if (v < 0.5 && a[(i - 1 + a.length) % a.length] >= 0.5) runs++; });
  assert.ok(runs >= 7, `the line lifts in ${runs} runs`);
  assert.ok(T.longestFlatOut <= 4.5, `longestFlatOut ${T.longestFlatOut} s`);
  assert.equal(T.ramp, lagoonDef.ramps[0].s, 'the floor line flies off the ramp');
  assert.ok(T.minSpeed >= 8, `minSpeed ${T.minSpeed}`);
});
test('lapTargets measures longestFlatOut: the longest unbroken run of full-throttle frames, in seconds, as recorded', async () => {
  const { lapTargets } = await import('../tools/lapsim/targets.mjs');
  const { sim, restore } = await lagoonSim();
  try {
    const T = lapTargets(sim, lagoonLine, { repairIters: 20 });
    let run = 0, longest = 0; for (const p of lagoonRun(sim).path) { run = p[9] ? run + 1 : 0; longest = Math.max(longest, run); }
    assert.equal(T.longestFlatOut, +(longest / 60).toFixed(2));
    for (const k of ['lineMs', 'centrelineGap', 'minSpeed', 'longestLift', 'longestFlatOut', 'ramp']) assert.deepEqual(T[k], lagoonRes.targets[k], k);
  } finally { restore(); }
});
test('the line clears the jump dry at 1/60, and its committed entry clears dry at 1/30 too', async () => {
  const { sim, T, restore } = await lagoonSim();
  try {
    const w = sim.track.water[0];
    const P = lagoonRun(sim).path;
    const i0 = P.findIndex((p) => p[5] && Math.abs(p[1] - w.s) < 30);
    assert.ok(i0 > 0, 'took off');
    let i1 = i0; while (P[i1][5]) i1++;
    assert.equal(T.onWater(P[i1][7], P[i1][8]), false, `dry landing (s ${P[i1][1]})`); assert.ok(P[i1][1] > w.s + w.halfW, 'past the far bank');
    const walls = sim.colliders.length, entry = P[i0 - 1][3], q = sim.inletJump(entry, { dt: 1 / 30 });
    assert.equal(sim.colliders.length, walls, 'the walls are put back after the jump check');
    assert.ok(entry >= 0.92 * sim.physics.tarmac.top, `a committed entry (${entry})`);
    assert.equal(q.wet, false, `dry at 1/30 from ${entry} m/s (${q.past} m past the lip)`);
  } finally { restore(); }
});
// v2 pinned 85% wet too; on v3 (the lip at the near bank, the far bank 19.5 m on) the dry share is 88% at 1/60, and at 1/30
// the coarser landing frame puts 85% 0.1 m past the bank (results/lagoon.json inlet.sweep records every share)
test('the inlet (halfW 9.5): 80% of tarmac top lands wet, 92% lands dry, at 1/60 and at 1/30', async () => {
  const { sim, restore } = await lagoonSim();
  try {
    assert.equal(sim.track.water[0].halfW, 9.5);
    const top = sim.physics.tarmac.top;
    for (const dt of [1 / 60, 1 / 30]) {
      const at = (share) => sim.inletJump(share * top, { dt });
      for (const sh of [0.8]) { const q = at(sh); assert.ok(q.takeoff, `${sh} took off`); assert.equal(q.wet, true, `${sh} at 1/${Math.round(1 / dt)}: lands wet (${q.past} m)`); }
      const q = at(0.92); assert.equal(q.wet, false, `0.92 at 1/${Math.round(1 / dt)}: lands dry (${q.past} m)`); assert.ok(q.boost, 'with a boost');
    }
  } finally { restore(); }
});
// v3's run-up (Lagoon v3 Task 4's ruling): tarmac from T9's exit, 26 m to the lip, enough to reach the inlet's 92% from rest
test('the exit jump (lagoon-v3): from T9\'s exit on tarmac the car clears the inlet dry from any speed, 0 m/s included, at 1/60 and 1/30', async () => {
  const { sim, restore } = await lagoonSim();
  try {
    const walls = sim.colliders.length;
    for (const dt of [1 / 60, 1 / 30]) for (const v0 of [0, 10, 20]) {
      const q = sim.exitJump(v0, { dt }), at = `from ${v0} at 1/${Math.round(1 / dt)}`;
      assert.ok(q.lip >= 0.92 * sim.physics.tarmac.top, `${at}: take-off at ${q.lip} m/s`);
      assert.equal(q.wet, false, `${at}: dry (${q.past} m past the lip)`);
    }
    assert.equal(sim.colliders.length, walls, 'the walls are put back after the jump check');
  } finally { restore(); }
});
test('the recorded exit sweep starts at T9\'s walls\' end, 26 m before the lip, and lands dry from every speed', () => {
  assert.ok(lagoonRes?.inlet?.exit, 'results/lagoon.json records inlet.exit');
  const { exit } = lagoonRes.inlet, ramp = lagoonDef.ramps[0];
  assert.equal(exit.from, runUpWall().to);
  assert.ok(Math.abs(exit.lipDist - (ramp.s + ramp.length - runUpWall().to)) <= 0.5, `lipDist ${exit.lipDist}`);
  assert.deepEqual(exit.sweep.map((sw) => sw.dt), ['1/60', '1/30']);
  for (const sw of exit.sweep) { assert.deepEqual(sw.runs.map((q) => q.v0), [0, 5, 8, 10, 12, 15, 20, 23]); assert.equal(sw.wadesUpTo, null, `${sw.dt}: never wades`); }
});
// The simulator sets the car down on the ground where it starts: on the hill too (it set y only on a bridge deck, so a lap or a
// jump check started up the Lagoon v3's hill began under the ground and was flung into the air)
test('a lap, an inlet check or an exit check started on the hill starts on the ground, not under it', async () => {
  const { sim, T, restore } = await lagoonSim();
  try {
    for (const s of [217, 300, 497]) {
      const r = sim.runLap(() => 0, { startBack: sim.LEN - s, startSpeed: 0, maxT: 0.1, logAll: true }), p = r.path[0];
      assert.ok(T.groundHeight(p[7], p[8]) > 0.1, `the hill lifts s ${s}`);
      assert.ok(Math.abs(p[11] - T.groundHeight(p[7], p[8])) < 0.05 && !p[5], `s ${s}: y ${p[11]} on the ground, not in the air`);
    }
    const q = sim.inletJump(0.8 * sim.physics.tarmac.top); // from T9's exit, where the ground is still 0.2 m up
    assert.ok(q.past > 0, `the take-off is the ramp's, not the start's (${q.past} m past the lip)`);
  } finally { restore(); }
});
// Review Focus 2: the brow at s 217 runs straight into Turn 5. A car 5 m/s faster than the floor line over it (the line's own
// steering and throttle) never sinks into the ground and never goes NaN; if it misses Turn 5 it ends at rest, on the ground.
test('the brow: 5 m/s over the floor line, the car stays on or over the ground, nothing is NaN, and a missed Turn 5 ends at rest on the ground', async () => {
  const { sim, T, restore } = await lagoonSim();
  try {
    const brow = lagoonDef.profile.reduce((b, k) => (k[1] > b[1] ? k : b))[0], from = brow - 20;
    const base = lagoonRun(sim).path.reduce((b, p) => (Math.abs(p[1] - from) < Math.abs(b[1] - from) ? p : b));
    const fast = { startBack: sim.LEN - from, startSpeed: base[3] + 5, maxT: 6, logAll: true };
    const check = (r, label) => {
      for (const p of r.path) {
        assert.ok(p.every((v) => Number.isFinite(v)), `${label}: a finite frame at s ${p[1]}`);
        const g = T.groundHeight(p[7], p[8]);
        assert.ok(p[11] >= g - 0.05, `${label}: y ${p[11]} under the ground ${g.toFixed(2)} at s ${p[1]}`);
      }
    };
    const r = lagoonRun(sim, fast); check(r, 'driving on');
    const t5 = r.path.filter((p) => p[1] >= 218 && p[1] <= 243);
    const missed = !t5.length || t5.some((p) => Math.abs(p[2]) > sim.track.half + 1);
    if (missed) { // lift at the brow and let it run out: it ends at rest, on the ground
      const out = lagoonRun(sim, { ...fast, thrFn: (s) => (s > brow - 1 && s < brow + 200 ? 0 : 1), maxT: 20 }); check(out, 'coasting off');
      const end = out.path.at(-1);
      assert.ok(end[3] < 0.5, `at rest (${end[3]} m/s)`); assert.ok(Math.abs(end[11] - T.groundHeight(end[7], end[8])) < 0.05, 'on the ground');
    }
    // and the crest holds the car down even then: no frame in the air over the brow (the lap review meets no brow airtime;
    // a profile that launches the car here is a change to look at, Lagoon v3 Task 5 ruling)
    assert.equal(r.path.filter((p) => p[5] && p[1] >= brow - 15 && p[1] <= brow + 25).length, 0, 'no air over the brow');
    console.log(`# the brow at ${base[3] + 5} m/s: Turn 5 ${missed ? 'missed' : 'made'}`);
  } finally { restore(); }
});
// The floor lap as the page would post it (post-body.mjs postedLap), kept as the Lagoon v3 ghost fixture. It carries no throttle,
// so unlike the Raceway's ghosts it cannot be re-driven flat out (the Corkscrew needs lifts): it is checked as the floor lap
// itself, its time and splits the results file's and every sample where the floor run was at that time, within 7.5 cm (a
// trace stores its coordinates to 0.1 m: half of that in x and z is 7.1 cm)
test('the Lagoon v3 floor ghost is the floor lap as posted: its time, its splits, and its trace on the floor run', async () => {
  const g = JSON.parse(readFileSync(`qa/fixtures/lapsim/ghost-lagoon-v3-${lagoonRes.floorMs}.json`, 'utf8')).ghost;
  assert.equal(g.ms, lagoonRes.floorMs); assert.deepEqual(g.splits, lagoonRes.splits.slice(0, -1));
  const { traceToWorld } = await import('../ecosystem/js/track-math.js');
  const { sim, restore } = await lagoonSim();
  try {
    const P = lagoonRun(sim).path;
    let worst = 0;
    for (const q of g.trace) {
      const [, x, z] = traceToWorld(sim.track, q), row = P.reduce((b, p) => (Math.abs(p[0] - q[0]) < Math.abs(b[0] - q[0]) ? p : b));
      if (Math.abs(row[0] - q[0]) < 9) worst = Math.max(worst, Math.hypot(row[7] - x, row[8] - z));
    }
    assert.ok(g.trace.length > 150 && worst < 0.075, `${g.trace.length} samples, worst ${worst.toFixed(3)} m off the floor run`);
  } finally { restore(); }
});

// Circuito Enzo (Task 9): the lap really goes over the deck on the over arm and under it on the under arm, and a lap started
// on the deck starts on it (the start state seeds car.js s.level from the lap distance, terrain.js placeLevel)
async function enzoSim() {
  const { trackForCli } = await import('../tools/lapsim/sim.mjs');
  const T = await import('../ecosystem/js/terrain.js');
  const hub = T.terrainConfig(), track = await trackForCli('enzo');
  return { sim: await makeSim({ track }), T, deck: T.decks.find((d) => d.track === track.id), restore: () => T.configureTerrain(hub) };
}
test('Circuito Enzo: the lap passes over the deck at its over pass and under it at its under pass (heights along the lap)', async () => {
  const { sim, deck, restore } = await enzoSim();
  try {
    const r = sim.runLap(() => 0, { look: 9, thrFn: (s) => ((s >= 55 && s <= 110) || (s >= 620 && s <= 675) ? 0 : 1), log: true }); // lifting for Turn 1 and the hairpin (qa/track-enzo-unit.mjs LIFTS)
    assert.ok(r.valid, r.reason);
    const near = (s0) => r.path.filter((p) => Math.abs(p[1] - s0) < 4);
    const over = near(deck.sOver), under = near(deck.sUnder);
    assert.ok(over.length && under.length, 'the lap logs both passes');
    for (const p of over) { assert.equal(p[12], 1, `level 1 on the over pass (s ${p[1]})`); assert.ok(p[11] > deck.deckY - 0.5, `on the deck at s ${p[1]}: y ${p[11]}`); }
    for (const p of under) { assert.equal(p[12], 0, `level 0 on the under pass (s ${p[1]})`); assert.ok(p[11] < deck.deckY - 3, `under the deck at s ${p[1]}: y ${p[11]}`); }
  } finally { restore(); }
});
test('Circuito Enzo: a lap started on the deck starts on it, and one started under it starts under it', async () => {
  const { sim, deck, restore } = await enzoSim();
  try {
    for (const [s, level] of [[deck.sOver, 1], [deck.sUnder, 0]]) {
      const r = sim.runLap(() => 0, { look: 9, startBack: sim.LEN - s, maxT: 0.5, log: true, logAll: true });
      const p = r.path[0];
      assert.equal(p[12], level, `started at s ${s.toFixed(0)} on level ${p[12]}`);
      assert.ok(level ? p[11] > deck.deckY - 0.5 : p[11] < deck.deckY - 3, `y ${p[11]}`);
    }
  } finally { restore(); }
});

test('opt.mjs climb: keepOn holds the throttle on there, whatever the moves', async () => {
  const { climb } = await import('../tools/lapsim/opt.mjs');
  const { sim, restore } = await lagoonSim();
  try {
    const i = lagoonLine.thr.findIndex((v) => v === 0), keepOn = Array.from({ length: 9 }, (_, k) => i + k); // the line's first lift and on
    const r = climb(sim, { ctrl: lagoonLine.ctrl, thr: lagoonLine.thr, DS: lagoonLine.DS, look: lagoonLine.look }, { rng: 3, iters: 60, keepOn });
    assert.ok(keepOn.every((k) => r.thr[k] === 1), 'held on');
    assert.ok(i >= 0, 'the line lifts there');
  } finally { restore(); }
});

test('opt.mjs climb: clamp bounds every lateral offset (18 m unless a corridor is given)', async () => {
  const { climb } = await import('../tools/lapsim/opt.mjs');
  // A stand-in simulator that scores a line by how wide it runs, so the climb pushes every point as far out as it may
  const fake = { pathFrom: (c) => c, throttleFrom: () => null, runLap: (c) => ({ valid: true, wallHits: 0, ms: 1e6 - c.reduce((a, v) => a + Math.abs(v), 0) }) };
  const line = { ctrl: new Array(60).fill(0), thr: new Array(60).fill(1), DS: 6, look: 9 };
  const wide = (r) => Math.max(...r.ctrl.map(Math.abs));
  const a = climb(fake, line, { rng: 5, iters: 3000 }), b = climb(fake, line, { rng: 5, iters: 3000, clamp: 38 }), c = climb(fake, line, { rng: 5, iters: 3000, clamp: 3 });
  assert.ok(Math.abs(wide(a) - 18) < 1e-9, `18 m by default (${wide(a)})`);
  assert.ok(wide(b) > 18 && wide(b) <= 38, `38 m when asked (${wide(b)})`);
  assert.ok(Math.abs(wide(c) - 3) < 1e-9, `3 m when asked (${wide(c)})`);
});

// Circuito Enzo's floor (Task 9): the recorded floor line replays to results/enzo.json's floorMs, clean, and the difficulty
// targets recorded there (tools/lapsim/targets.mjs, design 7.3) are at least the Lagoon's (design 7.7). The Lagoon, measured
// the same way, misses all three as the design words them (centrelineGap 2.868 s, 1 place, no ramp-and-lift:
// results/targets.md), so by decision 1 of Task 9 its figures are the bar. Circuito Enzo's (results/enzo.json): centreline invalid,
// the places that cost (the hairpin at least), the ramp taken but no lift the centreline copes without.
const enzoRes = JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8'));
const enzoLine = JSON.parse(readFileSync(`qa/fixtures/lapsim/line-enzo-${enzoRes.floorMs}.json`, 'utf8'));
const enzoDef = (await import('../ecosystem/tracks/enzo.js')).default;
test('Circuito Enzo: the floor line replays to results/enzo.json\'s floorMs, clean, and the module carries that floor', async () => {
  const { sim, restore } = await enzoSim();
  try {
    const r = sim.runLap(sim.pathFrom(enzoLine.ctrl, enzoLine.DS), { look: enzoLine.look, thrFn: sim.throttleFrom(enzoLine.thr, enzoLine.DS), log: true });
    assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - enzoRes.floorMs) <= 5, `${r.ms} vs ${enzoRes.floorMs}`);
    assert.equal(r.wallHits, 0, 'a clean lap');
    assert.equal(enzoDef.floorMs, enzoRes.floorMs);
    assert.ok(enzoRes.floorMs >= 38000 && enzoRes.floorMs <= 47000, `floor ${enzoRes.floorMs}`);
    // not tedious (decision 3): no corner under 12 m/s on the floor line, no lift longer than 2.5 s
    assert.ok(Math.min(...r.path.map((p) => p[3])) >= 12, 'minimum speed 12 m/s');
    let run = 0, longest = 0; for (const p of r.path) { run = p[9] ? 0 : run + 1; longest = Math.max(longest, run); }
    assert.ok(longest / 60 <= 2.5, `longest lift ${(longest / 60).toFixed(2)} s`);
    // the centreline at full throttle is no lap, or 3 s or more off the floor
    const cl = sim.runLap(() => 0, { look: 9 });
    assert.ok(!cl.valid || cl.ms - enzoRes.floorMs >= 3000, `centreline ${cl.valid ? cl.ms : cl.reason}`);
  } finally { restore(); }
});
// The bar is decision 1's (results/targets.md): at least the Lagoon's figure on each target, liftPlaces 1 or more. This asserted
// 2 or more while the floor line measured 3 places; re-measured with the optimiser's fixed generator (12 Nov 2026) the 39.359
// line counts 1 (held flat and repaired, Turn 1 costs +50 ms and the south west corner -63 ms), and so does the 38.963 floor
// (the hairpin), so it holds the Lagoon's bar.
test('Circuito Enzo: the recorded targets are at least the Lagoon\'s: centreline invalid or 2.868 s off, at least its one place, the ramp taken', () => {
  const T = enzoRes.targets;
  assert.ok(T, 'results/enzo.json records targets (analyse.mjs --targets --write)');
  assert.equal(T.lineMs, enzoRes.floorMs); assert.equal(T.wallHits, 0);
  assert.ok(T.centrelineGap === 'invalid' || T.centrelineGap >= 2.868, `centrelineGap ${T.centrelineGap}`);
  assert.ok(T.liftPlaces >= 1, `liftPlaces ${T.liftPlaces} (the Lagoon 1)`);
  assert.equal(T.ramp, enzoDef.ramps[0].s, 'the floor line flies off the ramp'); // usesRampAndLift: false, as the Lagoon's
  assert.ok(T.minSpeed >= 12, `minSpeed ${T.minSpeed}`); assert.ok(T.longestLift <= 2.5, `longestLift ${T.longestLift}`);
});
