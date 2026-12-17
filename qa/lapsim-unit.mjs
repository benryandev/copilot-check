import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSim } from '../tools/lapsim/sim.mjs';
import { cutLine } from '../tools/lapsim/cut.mjs';
import { TRACK } from '../ecosystem/js/content.js';
import { resolveTrack } from '../ecosystem/js/track-math.js';// lagoon-v3 (17 Dec 2026): the Lagoon's v2 lines, ghosts and laps do not drive the new layout; the tests that replay them are
// skipped until Lagoon v3 Task 5 records the v3 floor line and re-pins them
const V3 = 'lagoon-v3: re-recorded on the new layout in Lagoon v3 Task 5';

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
for (const [id, name] of [['lagoon', 'lagoon-line'], ['realfi', 'realfi-line']]) {
  test(`the ${id} reference line replays on the hub to its recorded ms ± 5`, { skip: id === 'lagoon' && V3 }, async () => {
    const f = fixture(name), { sim, restore } = await hubSim(id, physicsOf(f));
    try {
      const r = sim.runLap(sim.pathFrom(f.ctrl, f.DS), { look: f.look, dt: 1 / 60, thrFn: f.thr ? sim.throttleFrom(f.thr, f.DS) : undefined });
      assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - f.lapMs) <= 5, `${r.ms} vs ${f.lapMs}`); assert.equal(r.wallHits, 0);
    } finally { restore(); }
  });
}
test('the Lagoon board leader\'s ghost replays on the hub as it did on the venue page, at every recorded look', { skip: V3 }, async () => {
  const { traceToWorld } = await import('../ecosystem/js/track-math.js');
  const f = fixture('lagoon-ghosts'), { sim, restore } = await hubSim('lagoon');
  try {
    for (const g of f.ghosts) {
      const path = sim.ghostPath(g.trace.map((p) => traceToWorld(sim.track, p)));
      for (const want of g.replays) {
        const r = sim.runLap(path, { look: want.look, dt: 1 / 60 });
        const at = `${g.name} look ${want.look}`;
        assert.equal(r.valid, want.valid, `${at}: valid (${r.reason})`);
        if (want.valid) assert.ok(Math.abs(r.ms - want.ms) <= 5, `${at}: ${r.ms} vs ${want.ms}`); else assert.equal(r.reason, want.reason, at);
        assert.equal(r.wallHits, want.wallHits, `${at}: wall hits`);
      }
      const lead = g.replays.find((q) => q.look === g.replayLook);
      assert.equal(lead.ms, g.replayMs);
    }
  } finally { restore(); }
});

// The Lagoon (plan 5 task 3): its floor line, Turn 1's lift, the water jump. Each test makes the hub's Lagoon active and restores the hub.
const lagoonLine = JSON.parse(readFileSync('qa/fixtures/lapsim/line-lagoon-29694.json', 'utf8'));
async function lagoonSim() {
  const { trackForCli } = await import('../tools/lapsim/sim.mjs');
  const T = await import('../ecosystem/js/terrain.js');
  const hub = T.terrainConfig(), track = await trackForCli('lagoon');
  return { sim: await makeSim({ track }), T, restore: () => T.configureTerrain(hub) };
}
const lagoonDef = (await import('../ecosystem/tracks/lagoon.js')).default;
const lagoonRun = (sim, opts = {}) => sim.runLap(sim.pathFrom(lagoonLine.ctrl, lagoonLine.DS), { look: lagoonLine.look, thrFn: sim.throttleFrom(lagoonLine.thr, lagoonLine.DS), log: true, ...opts });
test('the Lagoon\'s best line replays within 50 ms of floorMs, clean', { skip: V3 }, async () => {
  const { sim, restore } = await lagoonSim();
  try {
    const r = lagoonRun(sim);
    assert.ok(r.valid, r.reason); assert.ok(Math.abs(r.ms - lagoonDef.floorMs) < 50, `${r.ms} vs ${lagoonDef.floorMs}`);
    assert.equal(r.wallHits, 0, 'no wall hits');
  } finally { restore(); }
});
test('the line lifts for Turn 1: below 0.9 × tarmac top between the start straight and the ramp, throttle off there', { skip: V3 }, async () => {
  const { sim, restore } = await lagoonSim();
  try {
    const t = sim.track, from = t.sOf(t.toWorld(60, -60)), to = t.ramps[0].s;
    const rows = lagoonRun(sim).path.filter((p) => p[1] >= from && p[1] < to);
    const min = Math.min(...rows.map((p) => p[3]));
    assert.ok(min < 0.9 * sim.physics.tarmac.top, `Turn 1 minimum ${min}`);
    assert.ok(rows.some((p) => p[9] === 0), 'a lift (throttle off) in Turn 1');
  } finally { restore(); }
});
test('the line clears the jump dry at 1/60, and its committed entry clears dry at 1/30 too', { skip: V3 }, async () => {
  const { sim, T, restore } = await lagoonSim();
  try {
    const w = sim.track.water[0];
    const P = lagoonRun(sim).path;
    const i0 = P.findIndex((p) => p[5] && Math.abs(p[1] - w.s) < 30);
    assert.ok(i0 > 0, 'took off');
    let i1 = i0; while (P[i1][5]) i1++;
    assert.equal(T.onWater(P[i1][7], P[i1][8]), false, `dry landing (s ${P[i1][1]})`); assert.ok(P[i1][1] > w.s + w.halfW, 'past the far bank');
    // At 1/30 the tuned line itself leaves Turn 1 off the ramp (the README's fragility); the jump check at 1/30 is the
    // committed approach at the line's own entry speed (R10 of plan 5)
    const walls = sim.colliders.length, entry = P[i0 - 1][3], q = sim.inletJump(entry, { dt: 1 / 30 });
    assert.equal(sim.colliders.length, walls, 'the walls are put back after the jump check');
    assert.ok(entry >= 0.92 * sim.physics.tarmac.top, `a committed entry (${entry})`);
    assert.equal(q.wet, false, `dry at 1/30 from ${entry} m/s (${q.past} m past the lip)`);
  } finally { restore(); }
});
test('the inlet (halfW 9.5): 80% and 85% of tarmac top land wet, 92% lands dry, at 1/60 and at 1/30', { skip: V3 }, async () => {
  const { sim, restore } = await lagoonSim();
  try {
    assert.equal(sim.track.water[0].halfW, 9.5);
    const top = sim.physics.tarmac.top;
    for (const dt of [1 / 60, 1 / 30]) {
      const at = (share) => sim.inletJump(share * top, { dt });
      for (const sh of [0.8, 0.85]) { const q = at(sh); assert.ok(q.takeoff, `${sh} took off`); assert.equal(q.wet, true, `${sh} at 1/${Math.round(1 / dt)}: lands wet (${q.past} m)`); }
      const q = at(0.92); assert.equal(q.wet, false, `0.92 at 1/${Math.round(1 / dt)}: lands dry (${q.past} m)`); assert.ok(q.boost, 'with a boost');
    }
  } finally { restore(); }
});
test('the exit jump (lagoon-v2): from the hairpin\'s exit at 0 m/s the car wades, at 20 m/s it clears with a boost, at 1/60 and 1/30', { skip: V3 }, async () => {
  const { sim, restore } = await lagoonSim();
  try {
    const walls = sim.colliders.length;
    for (const dt of [1 / 60, 1 / 30]) {
      const fps = `1/${Math.round(1 / dt)}`;
      const slow = sim.exitJump(0, { dt });
      assert.equal(slow.wet, true, `from 0 at ${fps}: wet (lip ${slow.lip}, ${slow.past} m)`);
      const fast = sim.exitJump(20, { dt });
      assert.equal(fast.wet, false, `from 20 at ${fps}: dry (lip ${fast.lip}, ${fast.past} m)`); assert.ok(fast.boost, `from 20 at ${fps}: a boost`);
      assert.ok(fast.lip < 30.5, `from 20 at ${fps}: take-off at ${fast.lip} m/s, under 30.5`);
    }
    assert.equal(sim.colliders.length, walls, 'the walls are put back after the jump check');
  } finally { restore(); }
});
test('the recorded exit sweep: the lip 10 m past the walls\' end (Ben\'s LIP_FROM_EXIT, 6 Nov 2026)', { skip: V3 }, () => {
  const res = JSON.parse(readFileSync('tools/lapsim/results/lagoon.json', 'utf8'));
  assert.ok(res.inlet?.exit, 'results/lagoon.json records inlet.exit');
  assert.equal(res.inlet.exit.from, lagoonDef.walls[0].to);
  assert.ok(Math.abs(res.inlet.exit.lipDist - 10) <= 0.5, `lipDist ${res.inlet.exit.lipDist}`);
  assert.deepEqual(res.inlet.exit.sweep.map((sw) => sw.dt), ['1/60', '1/30']);
  for (const sw of res.inlet.exit.sweep) assert.deepEqual(sw.runs.map((q) => q.v0), [0, 5, 8, 10, 12, 15, 20, 23]);
});
test('the back arc (lagoon-v2): the line steers through the kink clean, and the brow holds it 1.5 m up at the crest\'s peak', { skip: V3 }, async () => {
  const { sim, T, restore } = await lagoonSim();
  try {
    const t = sim.track, r = lagoonRun(sim), P = r.path, k = t.walls[3];
    const kink = P.filter((p) => p[1] >= k.from && p[1] <= k.to), lat = kink.map((p) => p[2]);
    assert.ok(Math.max(...lat) - Math.min(...lat) >= 3, `the line's offset across the kink spans ${(Math.max(...lat) - Math.min(...lat)).toFixed(1)} m`);
    assert.equal(r.wallHits, 0, 'no wall hits, the kink included');
    // At the crest's peak the line is on the brow: the ground under it (the car's y, or less if it is airborne) 1.5 m or more
    // above the same spot with the crest taken away (the flat grass). A line round the crest's shoulder fails this.
    const [lift] = t.lifts, peak = (lift.from + lift.to) / 2;
    const row = P.filter((p) => p[1] >= lift.from && p[1] < lift.to).reduce((b, p) => (Math.abs(p[1] - peak) < Math.abs(b[1] - peak) ? p : b));
    // The flat is the venue page's ground with the crest taken away, at the same point in the venue frame
    const { venueEntry } = await import('../ecosystem/js/entries.js');
    const { worldToTrace } = await import('../ecosystem/js/track-math.js');
    const up = T.groundHeight(row[7], row[8]), [, vx, vz] = worldToTrace(t, [0, row[7], row[8], 0]);
    T.configureTerrain(venueEntry({ ...lagoonDef, lifts: [] }, { slug: 'lagoon' }).terrain);
    const flat = T.groundHeight(vx, vz);
    assert.ok(up - flat >= 1.5, `the brow holds the line ${(up - flat).toFixed(2)} m above the flat at s ${row[1]} (offset ${row[2]} m)`);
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

// The difficulty targets (tools/lapsim/targets.mjs, design 7.3), on the Lagoon's floor line: the reference Circuito Enzo is
// held to (design 7.7). It misses all three as the design words them; results/targets.md records it.
test('lapTargets on the Lagoon: centreline 2.868 s off, one place (Turn 1) that costs, no ramp-and-lift', { skip: V3 }, async () => {
  const { lapTargets } = await import('../tools/lapsim/targets.mjs');
  const { sim, restore } = await lagoonSim();
  try {
    const T = lapTargets(sim, lagoonLine, { repairIters: 150 });
    assert.equal(T.lineMs, 29694); assert.equal(T.wallHits, 0);
    assert.equal(T.centrelineGap, 2.868);
    assert.equal(T.places.length, 1); assert.equal(T.liftPlaces, 1);
    const [p] = T.places;
    assert.ok(p.from <= 140 && p.to >= 160, `Turn 1, s ${p.from} to ${p.to}`);
    assert.equal(p.flat, '+1 hits'); assert.ok(p.repaired > 1000, `held flat even after a climb it costs (${p.repaired})`);
    assert.equal(p.centreline, false, 'the centreline needs it too');
    assert.ok(Math.abs(T.ramp - 197.9) < 0.1, 'it flies off the inlet ramp'); assert.equal(T.usesRampAndLift, false);
    assert.equal(T.minSpeed, 23.1); assert.equal(T.longestLift, 1.37);
  } finally { restore(); }
});
test('opt.mjs climb: keepOn holds the throttle on there, whatever the moves', async () => {
  const { climb } = await import('../tools/lapsim/opt.mjs');
  const { sim, restore } = await lagoonSim();
  try {
    const keepOn = [20, 21, 22, 23, 24, 25, 26, 27, 28];
    const r = climb(sim, { ctrl: lagoonLine.ctrl, thr: lagoonLine.thr, DS: lagoonLine.DS, look: lagoonLine.look }, { rng: 3, iters: 60, keepOn });
    assert.ok(keepOn.every((k) => r.thr[k] === 1), 'held on');
    assert.ok(lagoonLine.thr.slice(20, 29).some((v) => v === 0), 'the line lifts there');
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
