// qa/review-lap-unit.mjs: the lap review (tools/lapsim/review-lap.mjs, competition Task 8). Every real lap we hold passes it:
// the three floor laps as the page would post them and the human laps on the boards (the Raceway's two; the Lagoon's one was
// lagoon-v2's, retired with that layout on 17 Dec 2026).
// Each tampered copy fails on the check named for it, and a lap under the floor is flagged.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { makeSim, trackForCli } from '../tools/lapsim/sim.mjs';
import { postedLap } from '../tools/lapsim/post-body.mjs';
import { worldToTrace, traceToWorld, traceSample } from '../ecosystem/js/track-math.js';
import { loadStepCar } from '../tools/lapsim/car-node.mjs';
import { closeTrace } from '../ecosystem/js/race-post.js';
import { placeLevel, groundHeight } from '../ecosystem/js/terrain.js';
import { reviewLap, reviewer, floorMsOf, review, WIDE_LINE } from '../tools/lapsim/review-lap.mjs';


const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
// LAPSIM_SLOW=1: the full honest-lap counts and the long re-sampling fake search (about 5 minutes); by default a seeded sample
// of each honest set and, for each lap, its stored fastest fake replayed (just under the measured limit: passes) and the same
// fake run 0.3% faster (just over it: fails), in under a minute. LAPSIM_WRITE_FAKES=1 (with LAPSIM_SLOW=1) rewrites the stored
// fakes, qa/fixtures/comp/fakes/<lap>.json, from the search.
const SLOW = process.env.LAPSIM_SLOW === '1', WRITE_FAKES = SLOW && process.env.LAPSIM_WRITE_FAKES === '1';
// LAPSIM_WRITE_PINS=1 rewrites qa/fixtures/comp/review-pins.json, every check's fingerprint on the pinned laps (below)
const WRITE_PINS = process.env.LAPSIM_WRITE_PINS === '1';
// The pins and bars here are the public ones: the organiser's private best lap (an ignored results/<name>.private.json) stays out.
process.env.LAPSIM_PRIVATE = '0';
const floorLine = { realfi: 'line-realfi-22914.json', lagoon: `line-lagoon-${json('tools/lapsim/results/lagoon.json').floorMs}.json`, enzo: `line-enzo-${json('tools/lapsim/results/enzo.json').floorMs}.json` };
const ids = { realfi: 'realfi-v1', lagoon: 'lagoon-v3', enzo: 'enzo-v1' };
// The line drive() follows. The Lagoon v3's floor line is the optimiser's knife edge: valid from 24 m/s at 60 Hz only (at 120 Hz,
// or from 21 m/s, it meets a wall), and its centreline at full throttle is no lap. Its honest driven laps follow the centreline
// with the lifts it needs to finish clean at 30 to 144 Hz from 0 to 30 m/s (honest-lagoon-v3.json, 26.246 s; Lagoon v3 Task 5)
const driveLine = { ...floorLine, lagoon: 'honest-lagoon-v3.json' };

// The floor lap of `name` as the page would post it
async function floorBody(name) {
  const track = await trackForCli(name), sim = await makeSim({ track });
  const line = json(`qa/fixtures/lapsim/${floorLine[name]}`);
  const r = sim.runLap(sim.pathFrom(line.ctrl, line.DS), { look: line.look, thrFn: line.thr ? sim.throttleFrom(line.thr, line.DS) : undefined, log: true });
  assert.ok(r.valid, `${name} floor drives (${r.reason})`);
  return postedLap(sim, r);
}
const ghost = (p) => { const j = json(p); return { track: j.track ?? 'realfi-v1', ms: j.ghost.ms, splits: j.ghost.splits, trace: j.ghost.trace }; };
const humans = {
  'ninja1 23.034 (Raceway)': () => ghost('qa/fixtures/lapsim/ghost-ninja1-23034.json'),
  'board top 23.022 (Raceway)': () => ghost('qa/fixtures/comp/ghost-realfi-23022.json'),
};
const copy = (b) => JSON.parse(JSON.stringify(b));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// An honest lap with inputs the simulator's runLap has no channel for (the brake, reverse): the real car step (a fresh copy
// of car.js, given the simulator's own colliders) following the floor line by runLap's pursuit, timed through the gates as
// race.js raceTick times them, and the trace taken and closed as race.js takes and closes it. keysAt(state) returns the keys,
// or null for the line's own throttle; latShift(s) moves the line sideways and latScale scales it (1 the floor line, 0 the
// centreline); dt is the frame time, a number or a function of the frame's index (capped at 1/30 s, as runner.js caps it);
// the car starts startBack m before the line at startSpeed (a negative startBack starts it past the line, so the lap timed
// is a flying one, after a whole loop). `laps` is which timed lap to return: as race.js runs it, a finish does not start the
// next lap, the next forward crossing of the line does (a loop later), so lap 2 is timed after an untimed loop at speed and
// crosses the line flat out, carrying whatever the end of the loop gave it (on Circuito Enzo, its ramp's boost). Returns the
// posted body, the lap's wall contacts and its lowest speed (negative: it reversed), or null when the car never finishes that
// lap (with need false; else the test fails).
async function drive(name, keysAt, { latShift = () => 0, latScale = 1, dt = 1 / 60, startBack = 40, startSpeed = 24, need = true, laps = 1 } = {}) {
  const track = await trackForCli(name), sim = await makeSim({ track }), line = json(`qa/fixtures/lapsim/${driveLine[name]}`);
  const { stepCar, colliders } = await loadStepCar(); colliders.push(...sim.colliders);
  // a line on the centreline (line.centre) keeps its lifts at latScale 0; any other is flat out there, as before
  const lat0 = sim.pathFrom(line.ctrl, line.DS), latFn = (s) => lat0(s) * latScale + latShift(s), thr = line.thr && (latScale === 1 || line.centre) ? sim.throttleFrom(line.thr, line.DS) : () => 1;
  const dtOf = typeof dt === 'function' ? dt : () => dt;
  const LEN = sim.LEN, N = sim.N, s0 = (((LEN - startBack) % LEN) + LEN) % LEN, p0 = track.at(s0), l = latFn(s0), x0 = p0.x + p0.rx * l, z0 = p0.z + p0.rz * l, level = placeLevel(x0, z0, s0);
  const car = { s: { x: x0, y: level ? groundHeight(x0, z0, level) : 0, z: z0, heading: Math.atan2(-p0.fx, -p0.fz), speed: startSpeed, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false, level },
    group: { position: { set() {} }, rotation: {} }, tilt: { rotation: {}, scale: { set() {} } }, wheels: [] };
  const S = car.s;
  let done = 0, clock = 0, frame = 0, hint = -1, sCar = s0, lap = { running: false, start: 0, next: 1 }, trace = [], splits = [], ms = null, wallHits = 0, minV = Infinity;
  while (clock < 60 * (2 * laps + 1) && ms === null) {
    const h = Math.min(1 / 30, dtOf(frame++));
    const pr = sim.project(S.x, S.z, hint); hint = pr.i;
    let ds = pr.s - (sCar % LEN); if (ds < -LEN / 2) ds += LEN; if (ds > LEN / 2) ds -= LEN; sCar += ds;
    const tgt = sCar + Math.max(5, 9 * Math.max(0.6, Math.abs(S.speed) / 24)), tp = track.at(tgt), tl = latFn(((tgt % LEN) + LEN) % LEN);
    const dx = tp.x + tp.rx * tl - S.x, dz = tp.z + tp.rz * tl - S.z, L = Math.hypot(dx, dz), err = wrap(Math.atan2(-dx, -dz) - S.heading);
    const steer = Math.max(-1, Math.min(1, (2 * Math.max(Math.abs(S.speed), 1) * Math.sin(err)) / Math.max(L, 1) / 2.2)) * (S.speed < 0 ? -1 : 1);
    const sLap = ((sCar % LEN) + LEN) % LEN, keys = keysAt({ sLap, speed: S.speed, running: lap.running, clock }) ?? { up: thr(sLap) >= 0.5 || S.speed < 8 }; // nobody coasts at a crawl (after a stop, in a lift)
    const px = S.x, pz = S.z, t0 = clock, was = !!S.wall;
    stepCar(car, { ...keys, steer }, h, sim.physics); clock += h;
    if (S.wall && !was && lap.running) wallHits++;
    if (lap.running) minV = Math.min(minV, S.speed);
    let started = false;
    for (const g of sim.gates) {
      const a = (px - g.x) * g.fx + (pz - g.z) * g.fz, b = (S.x - g.x) * g.fx + (S.z - g.z) * g.fz;
      if (a < 0 === b < 0) continue;
      const u = a / (a - b), mx = px + (S.x - px) * u, mz = pz + (S.z - pz) * u;
      if (Math.abs((mx - g.x) * g.rx + (mz - g.z) * g.rz) > g.w) continue;
      const fwd = b > a, t = t0 + h * u;
      if (g.i === 0) {
        if (fwd && lap.running && lap.next > N) { if (++done === laps) ms = Math.round((t - lap.start) * 1000); else lap.running = false; } // race.js finish: no new lap here
        else if (fwd) { lap = { running: true, start: t, next: 1 }; splits = []; started = true; wallHits = 0; minV = Infinity; }
      } else if (lap.running && fwd && g.i === lap.next) { splits.push(Math.round((t - lap.start) * 1000)); lap.next++; }
      else if (lap.running && !fwd && g.i === lap.next - 1) { splits.pop(); lap.next--; }
    }
    if (ms !== null) trace = closeTrace(trace, traceSample(track, ms, S.x, S.z, S.heading)); // as race.js closes it (aeb1ac2: never a repeated time)
    else if (started) trace = [traceSample(track, 0, S.x, S.z, S.heading)];
    else if (lap.running) { const e = (clock - lap.start) * 1000; if (e - trace.at(-1)[0] >= 100) trace.push(traceSample(track, Math.round(e), S.x, S.z, S.heading)); }
  }
  if (ms === null && !need) return null;
  assert.ok(ms !== null, `${name}: the driven lap finishes`);
  const k = Math.ceil(trace.length / 600); // race.js finish: thinned to the worker's cap, every k-th sample and the last kept
  if (k > 1) trace = trace.filter((_, i) => i % k === 0 || i === trace.length - 1);
  return { body: { track: track.id, ms, splits, trace }, wallHits, minV };
}
// Flat out to lap distance `at`, the brake to a stop, half a second sat still, `rev` s of reverse and back to a stop, then on
const brakeStop = (at, rev = 0) => {
  let phase = 'go', since = 0;
  return (st) => {
    if (phase === 'go' && st.running && st.sLap >= at && st.sLap < at + 50) phase = 'brake';
    if (phase === 'brake') { if (st.speed > 0.2) return { down: true }; phase = 'sit'; since = st.clock; }
    if (phase === 'sit') { if (st.clock - since < 0.5) return {}; phase = rev ? 'rev' : 'done'; since = st.clock; }
    if (phase === 'rev') { if (st.clock - since < rev) return { down: true }; phase = 'unrev'; }
    if (phase === 'unrev') { if (st.speed < -0.2) return { up: true }; phase = 'done'; }
    return null;
  };
};
const checks = (res) => res.fails.map((f) => f.check);

for (const name of Object.keys(floorLine)) {
  test(`the ${name} floor lap, as the page posts it, passes with no fails and is not under the floor`, async () => {
    const body = await floorBody(name);
    const res = await reviewLap(ids[name], body);
    assert.deepEqual(res.fails, [], JSON.stringify(res.fails));
    assert.equal(res.pass, true);
    assert.ok(!res.flags.includes('under_floor'), `${body.ms} vs floor ${floorMsOf(ids[name])}`);
  });
}
for (const [label, get] of Object.entries(humans)) {
  test(`the human lap ${label} passes with no fails`, async () => {
    const body = get();
    const res = await reviewLap(body.track, body);
    assert.deepEqual(res.fails, [], JSON.stringify(res.fails));
    assert.equal(res.pass, true);
  });
}

test('a wide line is a flag with where and how far, never a fail: the Enzo floor lap runs 24.9 m off the centreline', async () => {
  const body = await floorBody('enzo'), ctx = await reviewer('enzo-v1');
  const plain = review(ctx, body);
  assert.ok(!plain.flags.includes('wide_line'), `inside the limit of half + ${WIDE_LINE} m`);
  const strict = review(ctx, body, { wideLine: 10 }); // the same lap against a limit it is past
  assert.equal(strict.pass, true, JSON.stringify(strict.fails));
  assert.ok(strict.flags.includes('wide_line'));
  assert.ok(Math.abs(strict.wideLine.off - 24.9) < 0.2 && Number.isFinite(strict.wideLine.s) && Number.isFinite(strict.wideLine.t), JSON.stringify(strict.wideLine));
});

test('the boost is earned: the Enzo floor lap moved to skirt the ramp, keeping its boosted speed, fails for speed', async () => {
  const body = copy(await floorBody('enzo')), ctx = await reviewer('enzo-v1'), { track, sim, ramps } = ctx, r = ramps[0], lip = r.s + r.length;
  const honest = review(ctx, body, { measure: true });
  assert.deepEqual(honest.rampsUsed.map((u) => u.s), [r.s], 'the real lap goes over the ramp');
  // every sample from 40 m before the ramp to 40 m past its lip pulled to 1.5 m left of the centreline (the ramp is on the
  // right half), eased in and out over 30 m; times, headings and everything else kept
  body.trace = body.trace.map((p) => {
    const w = traceToWorld(track, p), pr = sim.project(w[1], w[2]), a = track.at(pr.s);
    const d = Math.min(pr.s - (r.s - 40), lip + 40 - pr.s), k = d <= 0 ? 0 : d >= 30 ? 1 : (1 - Math.cos((Math.PI * d) / 30)) / 2;
    if (k === 0 || pr.lat <= -1.5) return p;
    const by = (pr.lat + 1.5) * k, q = worldToTrace(track, [w[0], w[1] - a.rx * by, w[2] - a.rz * by, w[3]]);
    return [p[0], Math.round(q[1] * 10) / 10, Math.round(q[2] * 10) / 10, p[3]];
  });
  const res = review(ctx, body, { measure: true });
  assert.deepEqual(res.rampsUsed, [], 'the skirted lap does not go over the ramp');
  assert.equal(res.pass, false);
  const f = res.fails.find((x) => x.check === 'speed');
  assert.ok(f, JSON.stringify(res.fails));
  // the span that fails runs over the stretch past the lip, where the real lap was boosted
  const past = honest.rampsUsed[0].t + 1000; // a second past the lip on the real lap
  assert.ok(f.at.from <= past && f.at.t >= past, `the failing span covers the stretch past the ramp (${JSON.stringify(f.at)}, ${past})`);
});

// The Lagoon v3's walled Corkscrew (T7 to T9, s 421 to 507): the honest line pushed up to 6 m sideways into its walls and back.
// Its tight walls take a glancing scrape: the trace comes 5 cm inside a wall's radius (v2's esses took it over 10 cm in; a deeper
// push drives the car into the wall, which the review rightly fails)
const SCRAPE = (s) => (s > 415 && s < 515 ? 6 * Math.sin((Math.PI * (s - 415)) / 100) : 0);
// The cases no real lap shows (Task 8 fix round): hard braking, a reverse and a wall scrape, driven on the real physics.
// A spin cannot be made: car.js has no slip (the car always moves along its heading), so there is none to test.
for (const [label, name, at, rev] of [
  ['a stop from flat out on tarmac (the Lagoon\'s main straight)', 'lagoon', 40, 0],
  ['a stop on dirt (the Lagoon\'s summit straight)', 'lagoon', 355, 0],
  ['a stop on the Raceway\'s dirt and half a second of reverse', 'realfi', 40, 0.5],
  ['a stop from flat out on Circuito Enzo\'s start straight', 'enzo', 10, 0],
]) {
  test(`an honest lap with ${label} passes`, async () => {
    const r = await drive(name, brakeStop(at, rev)), ctx = await reviewer(r.body.track), res = review(ctx, r.body, { measure: true });
    assert.ok(res.samples.some((q, i, a) => i && Math.hypot(q.x - a[i - 1].x, q.z - a[i - 1].z) < 0.05), 'the car stood still');
    if (rev) assert.ok(r.minV < -3, `it reversed (${r.minV})`);
    assert.ok(res.worst.brake.peak.value > 30, `the brake was tried hard (${JSON.stringify(res.worst.brake.peak)})`);
    assert.deepEqual(res.fails, [], JSON.stringify(res.fails));
  });
}
test('an honest lap that scrapes the Lagoon\'s Corkscrew walls passes (the car ends frames inside a wall\'s radius)', async () => {
  const r = await drive('lagoon', () => null, { latShift: SCRAPE });
  assert.ok(r.wallHits >= 1, `it touched (${r.wallHits})`);
  const res = review(await reviewer(r.body.track), r.body, { measure: true });
  assert.ok(res.worst.solids?.value > 0.02, `the trace comes inside a wall's radius (${JSON.stringify(res.worst.solids)})`);
  assert.deepEqual(res.fails, [], JSON.stringify(res.fails));
});

test('a lap with no splits is reviewed without the split check, and says so', async () => {
  const { track, ms, trace } = humans['board top 23.022 (Raceway)']();
  const res = await reviewLap(track, { ms, trace });
  assert.equal(res.pass, true);
  assert.ok(res.flags.includes('no_splits'));
});

test('one sample moved 6 m sideways fails the heading check there', async () => {
  const body = copy(humans['board top 23.022 (Raceway)']()), i = Math.floor(body.trace.length / 3), [, x, z, h] = body.trace[i];
  // the car faces (-sin h, -cos h); its right is (cos h, -sin h)
  body.trace[i] = [body.trace[i][0], +(x + 6 * Math.cos(h)).toFixed(1), +(z - 6 * Math.sin(h)).toFixed(1), h];
  const res = await reviewLap(body.track, body);
  assert.equal(res.pass, false);
  assert.ok(checks(res).includes('heading'), JSON.stringify(res.fails));
  const f = res.fails.find((x) => x.check === 'heading');
  assert.ok(Math.abs(f.at.t - body.trace[i][0]) <= 200, `at the moved sample (${JSON.stringify(f.at)})`);
});

test('a stretch replayed at 1.3 times speed, the time shortened to match, fails the speed check', async () => {
  const body = copy(await floorBody('realfi')), tr = body.trace;
  // the fastest 3 s of the lap
  let best = 1, bestD = 0;
  for (let i = 1; i + 30 < tr.length - 1; i++) { let d = 0; for (let k = i; k < i + 30; k++) d += Math.hypot(tr[k + 1][1] - tr[k][1], tr[k + 1][2] - tr[k][2]); if (d > bestD) { bestD = d; best = i; } }
  const t0 = tr[best][0], t1 = tr[best + 30][0], cut = Math.round((t1 - t0) * (1 - 1 / 1.3));
  const at = (t) => (t <= t0 ? t : t >= t1 ? t - cut : Math.round(t0 + (t - t0) / 1.3));
  body.trace = tr.map(([t, x, z, h]) => [at(t), x, z, h]);
  body.splits = body.splits.map(at); body.ms -= cut;
  const res = await reviewLap('realfi-v1', body);
  assert.equal(res.pass, false);
  assert.ok(checks(res).includes('speed'), JSON.stringify(res.fails));
});

test('a path through a grandstand fails the solids check on the stand', async () => {
  const body = copy(await floorBody('enzo')), { stands, track } = await reviewer('enzo-v1');
  // the stand nearest the lap's path, and the sample nearest it: three samples pulled through the stand's middle (the stands
  // are in the world, the trace in the track's own frame)
  let near = null;
  for (const w of stands) {
    const [, cx, cz] = worldToTrace(track, [0, w.cx, w.cz, 0]), b = { cx, cz };
    for (let i = 2; i < body.trace.length - 3; i++) { const d = Math.hypot(body.trace[i][1] - b.cx, body.trace[i][2] - b.cz); if (!near || d < near.d) near = { b, i, d }; }
  }
  assert.ok(near, 'Circuito Enzo has a stand');
  for (const k of [-1, 0, 1]) { const s = body.trace[near.i + k], f = k === 0 ? 1 : 0.6; body.trace[near.i + k] = [s[0], +(s[1] + (near.b.cx - s[1]) * f).toFixed(1), +(s[2] + (near.b.cz - s[2]) * f).toFixed(1), s[3]]; }
  const res = await reviewLap('enzo-v1', body);
  assert.equal(res.pass, false);
  const f = res.fails.find((x) => x.check === 'solids');
  assert.ok(f, JSON.stringify(res.fails));
  assert.match(f.at.kind, /stand/);
});

test('the floor lap with every time scaled by 0.9 fails for speed and is flagged under the floor', async () => {
  const body = copy(await floorBody('realfi')), k = (t) => Math.round(t * 0.9);
  body.trace = body.trace.map(([t, x, z, h]) => [k(t), x, z, h]); body.splits = body.splits.map(k); body.ms = k(body.ms);
  const res = await reviewLap('realfi-v1', body);
  assert.equal(res.pass, false);
  assert.ok(checks(res).includes('speed'), JSON.stringify(res.fails));
  assert.ok(res.flags.includes('under_floor'));
});

test('the CLI prints one line per row of a standings-shaped file, splits unchecked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-lap-'));
  const a = humans['ninja1 23.034 (Raceway)'](), b = humans['board top 23.022 (Raceway)']();
  const rows = [b, a].map((g, i) => ({ rank: i + 1, name: `driver${i + 1}`, ms: g.ms, postedAt: 0, eligible: true, entry: null, trace: g.trace }));
  rows.push({ rank: 3, name: 'notrace', ms: 24000, postedAt: 0, eligible: true, entry: null, trace: null });
  rows.push({ rank: 4, name: 'notime', ms: null, postedAt: 0, eligible: true, entry: null, trace: a.trace });
  const k = (t) => Math.round(t * 0.9);
  rows.push({ rank: 5, name: 'scaled', ms: k(b.ms), postedAt: 0, eligible: true, entry: null, trace: b.trace.map(([t, ...r]) => [k(t), ...r]) });
  writeFileSync(join(dir, 'standings.json'), JSON.stringify({ comp: 'test', track: 'realfi-v1', rows }));
  try {
    const out = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', join(dir, 'standings.json')], { encoding: 'utf8' });
    const lines = out.trim().split('\n').filter((l) => /^\s*#?\d+\s/.test(l));
    assert.equal(lines.length, 5, out);
    assert.match(lines[0], /driver1.*23\.022.*PASS/);
    assert.match(lines[1], /driver2.*23\.034.*PASS/);
    assert.match(lines[2], /^#3 notrace 24\.000 FAIL: cannot be reviewed: the lap has no usable trace; needs a look$/);
    assert.match(lines[3], /^#4 notime \? FAIL: cannot be reviewed: the lap has no time; needs a look$/);
    assert.match(lines[4], /^#5 scaled 20\.720 FAIL \[under_floor, no_splits, fast_entry: crosses the line at [\d.]+ m\/s or more[^\]]*\] first: sampling \d+ ms short of the page's 100 ms gap, against 0 ms \(at [\d.]+ s, \d+ m round the lap\).*; also .*speed.*; needs a look$/); // units on a fail
    assert.match(out, /splits/i);
    assert.match(out, /A FAIL is evidence for the organiser to inspect, not a verdict\. A PASS means the car could have driven it/);
    // a wrong or short track, or a missing file: one line on stderr and exit 2
    for (const args of [[join(dir, 'standings.json'), '--track', 'realfi'], [join(dir, 'nope.json')]]) {
      const bad = { comp: 'test', rows }; writeFileSync(join(dir, 'notrack.json'), JSON.stringify(bad));
      const argv = args[1] === '--track' ? [join(dir, 'notrack.json'), '--track', 'realfi'] : args;
      let e = null;
      try { execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', ...argv], { encoding: 'utf8', stdio: 'pipe' }); } catch (x) { e = x; }
      assert.ok(e, `${argv.join(' ')} exits non-zero`);
      assert.equal(e.status, 2, `${argv.join(' ')}: exit 2`);
      assert.equal(e.stderr.trim().split('\n').length, 1, `one line: ${e.stderr}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the CLI on the worker\'s standings answer (track and splits on each row): the file\'s track wins, splits are checked', () => {
  // qa/fixtures/comp/standings-realfi.json: comp enzo-2026 (whose track is enzo-v1) but track realfi-v1, as copilot-watch
  // fb9ff86 answers; four rows: two real laps with their splits, one with splits null, one with its third split 400 ms early
  const run = (...args) => execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', 'qa/fixtures/comp/standings-realfi.json', ...args], { encoding: 'utf8' });
  const out = run(), lines = out.split('\n').filter((l) => /^#\d+ /.test(l));
  assert.match(out, /^realfi-v1: floor 22\.914/m);
  assert.equal(lines.length, 4, out);
  // rows 1 and 3, and 2 and 4, are the same laps under two names: each pair is flagged near_copy (C1)
  assert.match(lines[0], /^#1 fixture1 23\.022 PASS \[near_copy of fixture3 [^\]]+\]$/);
  assert.match(lines[1], /^#2 fixture2 23\.034 PASS \[near_copy of fixture4 [^\]]+\]$/);
  assert.match(lines[2], /^#3 fixture3 23\.022 PASS \[no_splits, near_copy of fixture1 [^\]]+\]$/);
  assert.match(out, /^  closest: fixture3 23\.022, 100% within 0\.75 m, mean 0\.00 m$/m);
  assert.match(lines[3], /^#4 fixture4 23\.034 FAIL \[near_copy of fixture2 [^\]]+\] first: splits [\d.]+ ms between split and trace against [\d.]+ ms \(at [\d.]+ s, \d+ m round the lap, gate 3, .*\); needs a look$/);
  assert.match(run('--track', 'lagoon-v2'), /--track lagoon-v2 ignored: the file says realfi-v1\nrealfi-v1: floor/);
});


// ---- Fix round 2 (the adversarial review of 12 Nov 2026) ----

// B: rounding at the line. Sample 0 stands at the end of the frame that crossed the line and the last at the end of the
// finish frame; either can round to a few centimetres behind the line. Honest laps on every track, at every frame rate the
// page can run at, from many start phases (so the line falls at every point of a frame's step), each one must pass.
const seeded = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const RATES = SLOW ? [['60 Hz', 1 / 60, 32], ['30 Hz', 1 / 30, 4], ['36 Hz', 1 / 36, 4], ['90 Hz', 1 / 90, 4], ['120 Hz', 1 / 120, 4], ['144 Hz', 1 / 144, 4], ['an uneven mix of 30 to 144 Hz', 'mix', 4]]
  : [['60 Hz', 1 / 60, 6], ['30 Hz', 1 / 30, 1], ['36 Hz', 1 / 36, 1], ['90 Hz', 1 / 90, 1], ['120 Hz', 1 / 120, 1], ['144 Hz', 1 / 144, 1], ['an uneven mix of 30 to 144 Hz', 'mix', 1]];
for (const name of ['realfi', 'lagoon', 'enzo']) {
  test(`honest flat-out laps on ${name} at 30 to 144 Hz and an uneven mix, from ${RATES.reduce((a, r) => a + r[2], 0)} start phases: every one passes`, async (t) => {
    const ctx = await reviewer(ids[name]), failed = [];
    let driven = 0;
    for (const [label, rate, phases] of RATES) for (let k = 0; k < phases; k++) {
      const rnd = seeded(k + 1), dt = rate === 'mix' ? () => 1 / (30 + rnd() * 114) : rate;
      // the floor line where the pursuit can hold it (60 Hz and up), the centreline at 30 and 36 Hz (it cannot hold the floor's)
      const r = await drive(name, () => null, { dt, startBack: 40 + k * 0.137, latScale: rate === 1 / 30 || rate === 1 / 36 ? 0 : 1, need: false });
      if (!r) continue;
      driven++;
      const res = review(ctx, r.body);
      if (!res.pass) failed.push(`${label} phase ${k}: ${JSON.stringify(res.fails)}`);
    }
    t.diagnostic(`${name}: ${driven} honest laps driven, ${failed.length} failed`);
    assert.ok(driven >= (SLOW ? 40 : 8), `enough laps driven (${driven})`); // the pursuit cannot always finish on the centreline at 30 and 36 Hz
    assert.deepEqual(failed, [], `${failed.length} of ${driven} failed`);
  });
}
test('honest laps from a standing start just behind the line, and backing over a checkpoint, pass on every track', async () => {
  const cp = { realfi: 300, lagoon: 374, enzo: 298 }; // a checkpoint each (tracks.json)
  for (const name of ['realfi', 'lagoon', 'enzo']) {
    const ctx = await reviewer(ids[name]);
    for (const back of [0.5, 0.3, 0.1]) {
      const r = await drive(name, () => null, { startBack: back, startSpeed: 0 });
      assert.deepEqual(review(ctx, r.body).fails, [], `${name} standing start ${back} m back`);
    }
    const r = await drive(name, brakeStop(cp[name] + 3, 2), { need: false }); // stop 3 m past it, 2 s of reverse back over it, then on
    if (r) { assert.ok(r.minV < -5, 'it reversed'); assert.deepEqual(review(ctx, r.body).fails, [], `${name} backed over checkpoint at s ${cp[name]}`); }
  }
});

// C: flying laps, the normal case (the owner: most people take a run-up). As race.js runs it, after a finish the next lap
// starts at the next forward crossing, a loop later, so lap 2 and lap 3 are timed after a loop at speed and cross the line
// flat out; on Circuito Enzo they carry the boost from the ramp a few seconds before the line. At each frame rate the page
// can run at (the floor line from 60 Hz up, the centreline at 30 and 36 Hz, where the pursuit cannot hold the floor's), and
// from the 40 m run-up to the line (lap 1), every one passes; a lap whose pursuit does not finish is not counted, but at
// least 20 per track must.
const FLY = [['60 Hz', 1 / 60], ['90 Hz', 1 / 90], ['120 Hz', 1 / 120], ['144 Hz', 1 / 144], ['30 Hz', 1 / 30], ['36 Hz', 1 / 36], ['a 30 to 144 Hz mix', 'mix']];
for (const name of ['realfi', 'lagoon', 'enzo']) {
  test(`flying laps on ${name}: ${SLOW ? 'laps 1, 2 and 3, two start phases' : 'lap 2'} at 30 to 144 Hz and a mix, every one passes`, async (t) => {
    const ctx = await reviewer(ids[name]), failed = [];
    let driven = 0, boosted = 0;
    for (const [label, rate] of FLY) for (const laps of SLOW ? [1, 2, 3] : [2]) for (const phase of SLOW ? [0, 1] : [0]) {
      const rnd = seeded(laps * 7 + phase * 31 + 3), dt = rate === 'mix' ? () => 1 / (30 + rnd() * 114) : rate;
      const r = await drive(name, () => null, { dt, laps, startBack: 40 + phase * 0.29, latScale: rate === 1 / 30 || rate === 1 / 36 ? 0 : 1, need: false });
      if (!r) continue;
      driven++;
      const res = review(ctx, r.body, { measure: true }), S = res.samples;
      if (Math.hypot(S[2].x - S[1].x, S[2].z - S[1].z) / ((S[2].t - S[1].t) / 1000) > S[1].top + 0.5) boosted++; // crossed over its surface's top
      if (!res.pass) failed.push(`${label} lap ${laps}: ${JSON.stringify(res.fails)}`);
      if (res.flags.includes('fast_entry')) failed.push(`${label} lap ${laps}: flagged fast_entry ${JSON.stringify(res.fastEntry)}`);
      // On Circuito Enzo a flying lap over the ramp crosses the line easing down from the ramp's boost: the approach (the ramp's
      // boost at the cap from its earliest landing, easing at 1 m/s² to the line) stands above what it carries, from the car's rules
      if (name === 'enzo' && res.rampsUsed.length && laps > 1) {
        const v = Math.hypot(S[2].x - S[1].x, S[2].z - S[1].z) / ((S[2].t - S[1].t) / 1000);
        if (!(res.entry.approach > 31 && res.entry.approach < 31.5 && res.entry.proven < res.entry.approach)) failed.push(`${label} lap ${laps}: entry ${v.toFixed(2)}, ${JSON.stringify(res.entry)}`);
      }
    }
    t.diagnostic(`${name}: ${driven} flying laps driven (${boosted} crossing the line over the top), ${failed.length} failed`);
    assert.ok(driven >= (SLOW ? 20 : 4), `enough laps driven (${driven})`);
    assert.deepEqual(failed, [], `${failed.length} of ${driven} failed`);
    if (name === 'enzo') assert.ok(boosted >= (SLOW ? 5 : 2), `Enzo's flying laps carry the ramp's boost over the line (${boosted})`);
  });
}

// A: the adversarial re-timing (the review's own method). Keep every position and heading of a real lap and shorten single gaps
// greedily, 16, 8, 4, 2 then 1 ms, keeping a change while the review still passes it and the worker's own lap check
// (copilot-watch src/race.js parseTime) accepts it. Each lap's limit is this search's fastest fake, rounded up; before fix
// round 2 it found 2.75% to 3.43% under every lap. It keeps the real lap's sample positions, and the page never samples under
// 100 ms, so on a lap sampled at exactly 100 ms (the simulator's floor laps) it has little to shave: it pins the fixed-position
// freedom only. The re-sampling adversary below picks its own samples and finds more; the stated gaps are the larger of the two.
const watch = [process.env.WATCH_DIR && resolve(process.env.WATCH_DIR), resolve('../copilot-watch-enzo'), resolve('../copilot-watch')].filter(Boolean).find((d) => existsSync(resolve(d, 'src/race.js')));
async function workerCheck() {
  if (!watch) return null;
  const { parseTime } = await import(pathToFileURL(resolve(watch, 'src/race.js')).href);
  const { openTracks } = await import(pathToFileURL(resolve(watch, 'src/race-tracks.js')).href);
  const all = openTracks(JSON.parse(readFileSync(resolve(watch, 'src/tracks.json'), 'utf8')), []); // closed tracks too
  const check = (track, b) => parseTime({ track, name: 'fixture', ms: b.ms, splits: b.splits, trace: b.trace }, (id) => all[id] ?? null).ok;
  check.knows = (id) => !!all[id]; // a worker checkout from before a track (lagoon-v3 until its branch merges) cannot time it
  check.dir = watch;
  return check;
}
const unknownTo = (check, id) => `the worker at ${check.dir} does not know ${id} yet (WATCH_DIR names a checkout that does)`;
/** Gap q (sample q to q + 1) shortened by d ms: every later time moves with it, a split inside the gap keeps its share of it. */
export function retimed(body, q, d) {
  const t0 = body.trace[q][0], t1 = body.trace[q + 1][0], g = t1 - t0;
  const map = (t) => (t <= t0 ? t : t >= t1 ? t - d : Math.round(t0 + ((t - t0) * (g - d)) / g));
  return { ...body, ms: body.ms - d, trace: body.trace.map(([t, x, z, h]) => [map(t), x, z, h]), splits: body.splits.map(map) };
}
export function greedyFake(ctx, body, ok) {
  for (const d of [16, 8, 4, 2, 1]) for (let q = 0; q < body.trace.length - 1; q++) {
    const g = body.trace[q + 1][0] - body.trace[q][0];
    if (g - d < (q === body.trace.length - 2 ? 1 : 1)) continue;
    const c = retimed(body, q, d);
    if (review(ctx, c).pass && ok(c)) body = c;
  }
  return body;
}
const realLaps = [['realfi floor', 'realfi', null, 0.2], ['lagoon floor', 'lagoon', null, 0.2], ['enzo floor', 'enzo', null, 0.2],
  ['ninja1 23.034', 'realfi', 'qa/fixtures/lapsim/ghost-ninja1-23034.json', 2.2], ['Raceway top 23.022', 'realfi', 'qa/fixtures/comp/ghost-realfi-23022.json', 1.95]]; // 1.86% until 5 Dec 2026: its hop off the crest at s 374 (review's ground launches) now holds its speed, 14 ms
// Measured against flying laps too (the normal case): lap 2 on the floor line, timed after a loop at speed (on
// Circuito Enzo, carrying the ramp's boost over the line); the first frame rate and start phase whose lap 2 is clean (within
// 5% of the floor: on the Raceway the pursuit loses the line at the second ramp on the second loop at 60 Hz, not at 90)
async function cleanFlying(name) {
  for (const dt of [1 / 60, 1 / 90, 1 / 120]) for (let phase = 0; phase < 4; phase++) {
    const r = await drive(name, () => null, { laps: 2, dt, startBack: 40 + phase * 0.29, need: false });
    if (r && r.body.ms < Math.max(floorMsOf(ids[name]), json(`qa/fixtures/lapsim/${driveLine[name]}`).ms ?? 0) * 1.05) return r.body; // the Lagoon: its honest line's 26.246
  }
  assert.fail(`no clean flying lap 2 on ${name}`);
}
for (const [name, limit] of [['realfi', 0.2], ['lagoon', 0.25], ['enzo', 0.2]]) realLaps.push([`flying lap 2 (${name})`, name, 'fly', limit]);
for (const [label, name, file, limit] of realLaps) {
  test(`re-timing the ${label} lap gap by gap: the fastest fake that passes the review and the worker is within ${limit}%`, async (t) => {
    const check = await workerCheck();
    if (!check) return t.skip('no copilot-watch checkout beside this one (WATCH_DIR)');
    if (!check.knows(ids[name])) return t.skip(unknownTo(check, ids[name]));
    const src = file === 'fly' ? await cleanFlying(name) : file ? ghost(file) : await floorBody(name), ctx = await reviewer(ids[name]);
    const body = { ms: src.ms, splits: src.splits, trace: src.trace };
    assert.ok(review(ctx, body).pass && check(ids[name], body), 'the real lap passes both');
    const fake = greedyFake(ctx, body, (c) => check(ids[name], c)), gain = (src.ms - fake.ms) / src.ms;
    t.diagnostic(`${label}: ${src.ms} -> ${fake.ms} ms, ${src.ms - fake.ms} ms, ${(gain * 100).toFixed(2)}%`);
    assert.ok(gain * 100 < limit, `${src.ms} -> ${fake.ms} (${(gain * 100).toFixed(2)}%)`);
  });
}


// A copy claiming a run-up it never had: the honest path re-sampled as the page samples at 60 fps, under a claimed entry easing
// at 1 m/s² (never under the honest speed). The entry is read from the trace's own first steps (the owner: a run-up is the
// normal case), so such a copy can pass; it is flagged fast_entry, as it crosses the line faster than a flying lap round this
// track carries, and the organiser sees it.
function respeed(body, E0) {
  const tr = body.trace, n = tr.length, cum = [0], r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(tr[i][1] - tr[i - 1][1], tr[i][2] - tr[i - 1][2]));
  const nt = [0];
  for (let q = 0; q < n - 1; q++) { const d = cum[q + 1] - cum[q], vh = d / ((tr[q + 1][0] - tr[q][0]) / 1000); nt.push(nt[q] + (d / Math.max(vh, Math.min(36, E0 - nt[q] / 1000), 0.1)) * 1000); }
  const at = (t) => { let q = 0; while (q < n - 2 && nt[q + 1] < t) q++; const f = Math.max(0, Math.min(1, (t - nt[q]) / (nt[q + 1] - nt[q]))); const a = tr[q], b = tr[q + 1]; return [r1(a[1] + (b[1] - a[1]) * f), r1(a[2] + (b[2] - a[2]) * f), r2(a[3] + (b[3] - a[3]) * f)]; };
  const ms = Math.round(nt[n - 1]), trace = [[0, ...at(0)]];
  for (let e = 1000 / 60; e < ms; e += 1000 / 60) if (e - trace.at(-1)[0] >= 100) trace.push([Math.round(e), ...at(e)]);
  trace.push([ms, ...at(nt[n - 1])]);
  const splits = body.splits.map((sp) => { let q = 0; while (q < n - 2 && tr[q + 1][0] < sp) q++; const f = (sp - tr[q][0]) / (tr[q + 1][0] - tr[q][0]); return Math.round(nt[q] + (nt[q + 1] - nt[q]) * f); });
  return { ms, splits, trace };
}
for (const [name, E0] of [['realfi', 29.75], ['enzo', 34.75]]) {
  test(`a ${name} floor lap copied under a claimed run-up (${E0} m/s at the line) is flagged fast_entry`, async () => {
    const ctx = await reviewer(ids[name]), honest = await floorBody(name), fake = respeed(honest, E0);
    assert.ok(!review(ctx, honest).flags.includes('fast_entry'), 'the real lap is not flagged');
    assert.ok(fake.ms < honest.ms, `the copy is faster (${fake.ms} against ${honest.ms})`);
    const res = review(ctx, fake);
    assert.ok(res.flags.includes('fast_entry'), JSON.stringify(res));
    assert.ok(res.fastEntry.entry > res.fastEntry.approach, JSON.stringify(res.fastEntry));
  });
}


// ---- Fix round 3 (the re-review of d5a8566, 12 Nov 2026) ----

// 1. Slow entries at uneven frame rates: the turning bound must hold the 1 ms rounding of each stamp. The car starts 6 m behind
// the line at 4 m/s; each frame lasts 1/60 to 1/144 s, with a hitch of 1/30 or 1/45 s now and then. Seeded, 100 laps a track,
// so a 2 in 95 failure (the re-review's) would show (LAPSIM_SLOW=1; 12 a track by default).
for (const name of ['realfi', 'lagoon', 'enzo']) {
  test(`slow entries on ${name} at uneven 60 to 144 Hz with hitches, ${SLOW ? 100 : 12} seeded laps: every one passes`, async (t) => {
    const ctx = await reviewer(ids[name]), failed = [];
    let driven = 0;
    for (let k = 0; k < (SLOW ? 100 : 12); k++) {
      const rnd = seeded(1000 + k), dt = () => { const u = rnd(); return u < 0.02 ? 1 / 30 : u < 0.04 ? 1 / 45 : 1 / (60 + rnd() * 84); };
      const r = await drive(name, () => null, { dt, startBack: 6 + (k % 7) * 0.13, startSpeed: 4, need: false });
      if (!r) continue;
      driven++;
      const res = review(ctx, r.body);
      if (!res.pass) failed.push(`seed ${k}: ${JSON.stringify(res.fails)}`);
    }
    t.diagnostic(`${name}: ${driven} slow-entry laps driven, ${failed.length} failed`);
    assert.ok(driven >= (SLOW ? 80 : 9), `enough laps driven (${driven})`);
    assert.deepEqual(failed, [], `${failed.length} of ${driven} failed`);
  });
}

// The adversaries that pick their own samples (the re-review's): the honest path re-timed along its arc length and sampled
// every 100 ms exactly, positions and headings rounded as the page rounds them, the real last position kept.
// speedOf(q, tNew, dist) is the new speed over honest step q (never under the honest step's).
function repath(body, speedOf) {
  const tr = body.trace, n = tr.length, cum = [0], r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(tr[i][1] - tr[i - 1][1], tr[i][2] - tr[i - 1][2]));
  const nt = [0];
  for (let q = 0; q < n - 1; q++) { const d = cum[q + 1] - cum[q], vh = Math.max(0.1, d / ((tr[q + 1][0] - tr[q][0]) / 1000)); nt.push(nt[q] + (d / Math.max(vh, speedOf(q, nt[q] / 1000, cum[q]))) * 1000); }
  const pos = (t) => { let q = 0; while (q < n - 2 && nt[q + 1] < t) q++; const f = Math.max(0, Math.min(1, (t - nt[q]) / (nt[q + 1] - nt[q] || 1))); const a = tr[q], b = tr[q + 1]; return [r1(a[1] + (b[1] - a[1]) * f), r1(a[2] + (b[2] - a[2]) * f), r2(a[3] + (b[3] - a[3]) * f)]; };
  const ms = Math.round(nt[n - 1]), trace = [[0, tr[0][1], tr[0][2], tr[0][3]]];
  for (let e = 100; e < ms; e += 100) trace.push([e, ...pos(e)]);
  trace.push([ms, tr[n - 1][1], tr[n - 1][2], tr[n - 1][3]]);
  const splits = body.splits.map((sp) => { let q = 0; while (q < n - 2 && tr[q + 1][0] < sp) q++; const f = (sp - tr[q][0]) / (tr[q + 1][0] - tr[q][0]); return Math.round(nt[q] + (nt[q + 1] - nt[q]) * f); });
  return { ms, splits, trace };
}
const SEG = 20; // m: the segments the speed-up search works on (the re-review's)
/** The fastest passing re-sampled fake, as strong as the re-review's: a claimed entry (v0 easing at 1 m/s² over the first
 * `cut` m, bisected per cut-off), then a speed-up per 20 m segment by coordinate ascent (+3%, +1%, then +0.5%), then the
 * fixed-position greedy; the whole chain twice (the second from the first's result). `ok(c)`: the worker accepts it and, for
 * the unflagged search, the review raises no fast_entry. Returns the fastest body found. */
function resampleFake(ctx, src, ok) {
  const once = resampleOnce(ctx, src, ok);
  return once.ms < src.ms ? resampleOnce(ctx, once, ok) : once;
}
function resampleOnce(ctx, src, ok) {
  const passes = (c) => review(ctx, c).pass && ok(c);
  let best = { ...src };
  for (const cut of [30, 70, 150, Infinity]) {
    let lo = 15, hi = 36.01;
    while (hi - lo > 0.25) { const v0 = (lo + hi) / 2, c = repath(src, (q, t, d) => (d < cut ? Math.min(36, v0 - t) : 0)); if (passes(c)) { lo = v0; if (c.ms < best.ms) best = c; } else hi = v0; }
  }
  const len = src.trace.reduce((a, p, i, all) => a + (i ? Math.hypot(p[1] - all[i - 1][1], p[2] - all[i - 1][2]) : 0), 0), f = new Array(Math.ceil(len / SEG) + 1).fill(1);
  let v0 = 0; // the best claim found above, kept under the speed-ups
  for (const cut of [Infinity]) for (let x = 36; x >= 15; x -= 0.25) { const c = repath(src, (q, t, d) => Math.min(36, x - t)); if (passes(c)) { v0 = x; break; } }
  const make = () => repath(src, (q, t, d) => { const vh = Math.hypot(src.trace[q + 1][1] - src.trace[q][1], src.trace[q + 1][2] - src.trace[q][2]) / ((src.trace[q + 1][0] - src.trace[q][0]) / 1000); return Math.max(vh * f[Math.floor(d / SEG)], Math.min(36, v0 - t)); });
  let cur = make();
  if (passes(cur) && cur.ms < best.ms) best = cur;
  for (const step of [1.03, 1.01, 1.005]) for (let j = 0; j < f.length; j++) {
    f[j] *= step; const c = make();
    if (passes(c)) { cur = c; if (c.ms < best.ms) best = c; } else f[j] /= step;
  }
  return greedyFake(ctx, best, ok);
}
// Each real lap, the floor laps and a flying lap 2 each: the fastest fake either search finds that passes the review and the
// worker with no flag, and with fast_entry allowed. The limits are the measured values after fix round 3, rounded up.
const RESAMPLE = [
  ['enzo floor', 'enzo', null], ['lagoon floor', 'lagoon', null], ['realfi floor', 'realfi', null],
  ['flying lap 2 (enzo)', 'enzo', 'fly'], ['flying lap 2 (lagoon)', 'lagoon', 'fly'], ['flying lap 2 (realfi)', 'realfi', 'fly'],
  ['ninja1 23.034', 'realfi', 'qa/fixtures/lapsim/ghost-ninja1-23034.json'], ['Raceway top 23.022', 'realfi', 'qa/fixtures/comp/ghost-realfi-23022.json'],
];
// label -> [unflagged %, flag allowed %]: measured after fix round 3 (12 Nov 2026), rounded up to the next 0.05%
const LIMITS = {
  // the Lagoon's re-measured on lagoon-v3 (18 Dec 2026): its floor 2.25% (v2's 1.45), its flying lap 2 3.98% (the honest line,
  // 26.35 s, far from the floor; v2's floor-line lap 2 was 0.3/0.95)
  'enzo floor': [0.8, 2.35], 'lagoon floor': [2.3, 2.3], 'realfi floor': [1.1, 2.95],
  // the Enzo flying lap's flagged limit is the re-review's 2.80% (37.869, a claimed 35 m/s entry; 75 ms above the server's minimum)
  'flying lap 2 (enzo)': [0.8, 2.85], 'flying lap 2 (lagoon)': [4.0, 4.0], 'flying lap 2 (realfi)': [1.4, 4.35],
  'ninja1 23.034': [2.0, 2.95], 'Raceway top 23.022': [1.35, 2.85],
};
const fakeFile = (label) => `qa/fixtures/comp/fakes/${label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}.json`;
for (const [label, name, file] of RESAMPLE) {
  test(`fakes of the ${label} lap that pick their own samples: within the measured gap, unflagged and flagged`, { skip: !SLOW && 'LAPSIM_SLOW=1 runs the long fake search' }, async (t) => {
    const check = await workerCheck();
    if (!check) return t.skip('no copilot-watch checkout beside this one (WATCH_DIR)');
    if (!check.knows(ids[name])) return t.skip(unknownTo(check, ids[name]));
    const src0 = file === 'fly' ? await cleanFlying(name) : file ? ghost(file) : await floorBody(name), ctx = await reviewer(ids[name]);
    const src = { ms: src0.ms, splits: src0.splits, trace: src0.trace };
    const pct = (b) => ((src.ms - b.ms) / src.ms) * 100;
    const clean = resampleFake(ctx, src, (c) => check(ids[name], c) && !review(ctx, c).flags.includes('fast_entry'));
    const any = resampleFake(ctx, src, (c) => check(ids[name], c));
    const greedy = greedyFake(ctx, src, (c) => check(ids[name], c) && !review(ctx, c).flags.includes('fast_entry'));
    if (WRITE_FAKES) { mkdirSync('qa/fixtures/comp/fakes', { recursive: true }); const f = clean.ms <= greedy.ms ? clean : greedy; writeFileSync(fakeFile(label), JSON.stringify({ track: ids[name], source: src.ms, ...f }) + '\n'); }
    const u = Math.max(pct(clean), pct(greedy)), a = Math.max(u, pct(any));
    t.diagnostic(`${label}: ${src.ms} ms; unflagged ${Math.min(clean.ms, greedy.ms)} (${u.toFixed(2)}%); flag allowed ${Math.min(any.ms, clean.ms, greedy.ms)} (${a.toFixed(2)}%)`);
    const [lu, la] = LIMITS[label] ?? [Infinity, Infinity];
    assert.ok(u < lu, `unflagged ${u.toFixed(2)}% against ${lu}%`);
    assert.ok(a < la, `flag allowed ${a.toFixed(2)}% against ${la}%`);
  });
}

// 2. One rule for the entry: no claimed entry passes unflagged. Each lap's opening re-timed under a claimed entry (from its
// own first step's speed up to the boost cap, easing at 1 m/s², over the first 30, 50, 70, 100 or 150 m or the whole lap):
// every copy that passes and is faster than the real lap by more than the rounding of its first steps is flagged fast_entry
const CLAIM = [['enzo floor', 'enzo', null], ['lagoon floor', 'lagoon', null], ['realfi floor', 'realfi', null], ['flying lap 2 (enzo)', 'enzo', 'fly'],
  ['ninja1 23.034', 'realfi', 'qa/fixtures/lapsim/ghost-ninja1-23034.json'], ['Raceway top 23.022', 'realfi', 'qa/fixtures/comp/ghost-realfi-23022.json']];
for (const [label, name, file] of CLAIM) {
  test(`a claimed run-up on the ${label} lap is flagged whenever it passes and gains`, async (t) => {
    const src0 = file === 'fly' ? await cleanFlying(name) : file ? ghost(file) : await floorBody(name), ctx = await reviewer(ids[name]);
    const src = { ms: src0.ms, splits: src0.splits, trace: src0.trace }, honest = review(ctx, src);
    assert.ok(honest.pass && !honest.flags.includes('fast_entry'), 'the real lap passes unflagged');
    const base = repath(src, () => 0); // the same re-sampling at the honest speeds
    // what a flying lap round this track can carry over the line: a claim up to it is a lap the car could have driven, and
    // nothing in the trace tells it from one, so it passes unflagged; anything faster than that must be flagged
    const approach = review(ctx, src, { measure: true }).entry.approach, ap = repath(src, (q, tt) => Math.min(36, approach - tt));
    const allowed = Math.max(0, base.ms - ap.ms);
    let worst = 0;
    for (const cut of SLOW ? [30, 50, 70, 100, 150, Infinity] : [70, Infinity]) for (let v0 = 20; v0 <= 36; v0 += SLOW ? 0.25 : 1) {
      const c = repath(src, (q, tt, d) => (d < cut ? Math.min(36, v0 - tt) : 0)), res = review(ctx, c);
      if (!res.pass || res.flags.includes('fast_entry')) continue;
      worst = Math.max(worst, base.ms - c.ms);
    }
    t.diagnostic(`${label}: an unflagged claimed entry gains at most ${worst} ms; claiming the approach itself (${approach.toFixed(2)} m/s) gains ${allowed} ms`);
    assert.ok(worst <= allowed + 5, `an unflagged claimed entry gains ${worst} ms, more than the approach's ${allowed} ms`); // + the ms rounding of the re-sampling
  });
}


// Always: each lap's stored fastest unflagged fake (from the slow search; LAPSIM_WRITE_FAKES=1 rewrites them). Just under the
// measured limit it passes the review and the worker with no flag; the same path run 0.3% faster (re-timed along its length,
// sampled every 100 ms as the search samples) fails on the car's physics. So a review loosened by more than that fails here
// without the slow search.
for (const [label, name] of RESAMPLE) {
  test(`the stored fake of the ${label} lap passes as it stands and fails 0.3% faster`, async (t) => {
    if (!existsSync(fakeFile(label))) return t.skip(`no ${fakeFile(label)} (LAPSIM_SLOW=1 LAPSIM_WRITE_FAKES=1 writes it)`);
    const f = json(fakeFile(label)), ctx = await reviewer(f.track), body = { ms: f.ms, splits: f.splits, trace: f.trace };
    const under = review(ctx, body);
    assert.ok(under.pass && !under.flags.includes('fast_entry'), `the stored fake passes unflagged: ${JSON.stringify(under.fails)}`);
    const pct = ((f.source - f.ms) / f.source) * 100, [lu] = LIMITS[label];
    assert.ok(pct < lu, `it sits under the limit (${pct.toFixed(2)}% against ${lu}%)`);
    const check = await workerCheck();
    if (check?.knows(f.track)) assert.ok(check(f.track, body), 'the worker accepts it');
    const over = repath(body, (q) => 1.003 * Math.hypot(body.trace[q + 1][1] - body.trace[q][1], body.trace[q + 1][2] - body.trace[q][2]) / ((body.trace[q + 1][0] - body.trace[q][0]) / 1000));
    assert.ok(over.ms < body.ms, 'the over copy is faster');
    const res = review(ctx, over);
    assert.ok(!res.pass, `0.3% faster (${over.ms}) must fail`);
    assert.ok(res.fails.some((x) => ['speed', 'accel', 'turning', 'heading', 'brake'].includes(x.check)), `on the car's physics: ${JSON.stringify(res.fails)}`);
  });
}


// Every bound pinned from both sides, in the default run. For each check, on the six real laps and the honest laps driven on
// the real car that reach the bounds the real laps don't (hard stops on tarmac and dirt, a reverse, a wall scrape): the number
// of windows, the sum of their bounds, the sum of their values and the worst excess, against the recorded values to a part in
// a million. The review is deterministic, so loosening or tightening any bound, by any amount, moves a number pinned here;
// a deliberate change re-records them with LAPSIM_WRITE_PINS=1, and its effect on the stated figures is checked with LAPSIM_SLOW=1.
const PIN_FILE = 'qa/fixtures/comp/review-pins.json';
const PINNED = [
  ['realfi floor', () => floorBody('realfi')], ['lagoon floor', () => floorBody('lagoon')], ['enzo floor', () => floorBody('enzo')],
  ['ninja1 23.034', async () => humans['ninja1 23.034 (Raceway)']()], ['Raceway top 23.022', async () => humans['board top 23.022 (Raceway)']()],
  ['stop on tarmac (Lagoon s 40)', async () => (await drive('lagoon', brakeStop(40))).body],
  ['stop on dirt (Lagoon s 355)', async () => (await drive('lagoon', brakeStop(355))).body],
  ['stop and reverse (Raceway s 40)', async () => (await drive('realfi', brakeStop(40, 0.5))).body],
  ['stop on Enzo\'s start straight', async () => (await drive('enzo', brakeStop(10))).body],
  ['scrape (Lagoon Corkscrew)', async () => (await drive('lagoon', () => null, { latShift: SCRAPE })).body],
  // two run-ups from off the track either side of fast_entry's proof (Circuito Enzo): just under it (proven 0.07% under the
  // approach: capped, it fails speed) and just over it (0.18% over: flagged, it passes); a 1% shift of the proof flips one
  ['run-up just under the proof (Enzo, 15 m at 32.40)', async () => (await drive('enzo', () => null, { startBack: 15, startSpeed: 32.4 })).body],
  ['run-up just over the proof (Enzo, 10 m at 32.30)', async () => (await drive('enzo', () => null, { startBack: 10, startSpeed: 32.3 })).body],
];
test('every check\'s bounds, the envelope and the entry, pinned from both sides on the real and the honest driven laps', async () => {
  const got = {};
  for (const [label, get] of PINNED) {
    const body = await get(), id = body.track; // every body here carries its track id
    const res = review(await reviewer(id), { ms: body.ms, splits: body.splits, trace: body.trace }, { measure: true });
    got[label] = Object.fromEntries(Object.entries(res.worst).map(([c, w]) => [c, { n: w.n, sumBound: w.sumBound, sumValue: w.sumValue, excess: w.excess }]));
    // the verdict and the flags too: n 1 for a pass, sumBound a code of the flags raised
    got[label].verdict = { n: res.pass ? 1 : 0, sumBound: res.flags.reduce((a, f) => a + ({ under_floor: 1, no_splits: 2, wide_line: 4, fast_entry: 8 }[f] ?? 16), 0), sumValue: res.fails.length, excess: 0 };
  }
  if (WRITE_PINS) writeFileSync(PIN_FILE, JSON.stringify(got, null, 1) + '\n');
  const want = json(PIN_FILE), off = [];
  const near = (a, b) => Math.abs(a - b) <= 1e-9 + 1e-6 * Math.max(Math.abs(a), Math.abs(b));
  for (const [label, checks] of Object.entries(want)) for (const [c, w] of Object.entries(checks)) for (const k of ['n', 'sumBound', 'sumValue', 'excess']) {
    const g = got[label]?.[c]?.[k];
    if (g === undefined || !near(g, w[k])) off.push(`${label} ${c}.${k}: ${g} against ${w[k]}`);
  }
  for (const label of Object.keys(got)) for (const c of Object.keys(got[label])) if (!want[label]?.[c]) off.push(`${label} ${c}: not pinned`);
  assert.deepEqual(off, [], 'a bound moved (re-record with LAPSIM_WRITE_PINS=1 only for a deliberate change)');
  // the checks every bound lives in are all pinned somewhere
  for (const c of ['speed', 'accel', 'brake', 'turning', 'heading', 'solids', 'gates', 'splits', 'sampling', 'corridor', 'envelope', 'entry', 'verdict']) assert.ok(Object.values(want).some((l) => l[c]), `${c} is pinned`);
  for (const [label, l] of Object.entries(want)) if (!label.startsWith('run-up just under')) assert.equal(l.verdict.n, 1, `${label} passes`); // every honest lap but the capped run-up
});

// A run-up from off the track entering just over what a flying lap carries (Circuito Enzo, 10 m back at 31.8 m/s): the entry
// is capped, the lap fails speed in its first second, and the CLI line says why
test('the CLI explains a speed fail at the start: the entry was capped at the flying-lap speed, a run-up can cause it', async () => {
  const r = await drive('enzo', () => null, { startBack: 10, startSpeed: 31.8 }), res = review(await reviewer('enzo-v1'), r.body);
  const sp = res.fails.find((f) => f.check === 'speed');
  assert.ok(sp && sp.at.from < 1000, `fails speed from the first second: ${JSON.stringify(res.fails)}`);
  const dir = mkdtempSync(join(tmpdir(), 'review-lap-'));
  try {
    writeFileSync(join(dir, 'runup.json'), JSON.stringify({ track: 'enzo-v1', rows: [{ rank: 1, name: 'runup', ms: r.body.ms, splits: r.body.splits, trace: r.body.trace }] }));
    const out = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', join(dir, 'runup.json')], { encoding: 'utf8' });
    assert.match(out, /^#1 runup [\d.]+ FAIL first: speed .*; the entry was capped at 31\.\d m\/s, the most a flying lap round this track carries over the line, and a run-up from off the track can cause this; needs a look$/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- copies (final review C1): the closest other lap in the file, and near_copy past a looser threshold than the worker's ----
test('a copy wobbled 0.5 m passes the worker\'s copy check and the review flags it near_copy, naming the earlier lap', async () => {
  const { isCopy, NEAR_D } = await import('../tools/lapsim/path-match.mjs');
  const orig = await floorBody('enzo');
  const r1 = (v) => Math.round(v * 10) / 10;
  let s = 0;
  const wob = orig.trace.map((p, i, G) => { const q = G[Math.min(G.length - 1, i + 1)], o = G[Math.max(0, i - 1)], dx = q[1] - o[1], dz = q[2] - o[2], L = Math.hypot(dx, dz) || 1; if (i) s += Math.hypot(p[1] - G[i - 1][1], p[2] - G[i - 1][2]); const w = 0.5 * Math.sin((2 * Math.PI * s) / 50); return [p[0], r1(p[1] + (w * dz) / L), r1(p[2] - (w * dx) / L), p[3]]; });
  assert.equal(isCopy(wob, orig.trace), false, 'the worker lets it onto the board');
  const file = { comp: 'enzo-2026', track: 'enzo-v1', rows: [{ rank: 1, name: 'Copier', ms: orig.ms, postedAt: 2000, splits: orig.splits, trace: wob }], others: [{ name: 'Leader', ms: orig.ms, postedAt: 1000, splits: orig.splits, trace: orig.trace }] };
  const dir = mkdtempSync(join(tmpdir(), 'near-')), f = join(dir, 's.json');
  try {
    writeFileSync(f, JSON.stringify(file));
    const out = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', f], { encoding: 'utf8' });
    assert.match(out, /^#1 Copier [\d.]+ (PASS|FAIL)[^\n]*\[[^\]]*near_copy of Leader \(share: 100% within 0\.75 m both ways[^)]*\), the earlier lap is Leader's[^\]]*\]/m, out);
    assert.match(out, new RegExp(`^  closest: Leader [\\d.]+, 100% within ${NEAR_D} m, mean 0\\.3\\d m$`, 'm'), out);
    // an honest pair (the Raceway's two human laps) is shown as closest but not flagged
    const h1 = ghost('qa/fixtures/lapsim/ghost-ninja1-23034.json'), h2 = ghost('qa/fixtures/comp/ghost-realfi-23022.json');
    writeFileSync(f, JSON.stringify({ track: 'realfi-v1', rows: [{ rank: 1, name: 'A', ms: h2.ms, splits: null, trace: h2.trace }, { rank: 2, name: 'B', ms: h1.ms, splits: null, trace: h1.trace }], others: [] }));
    const o2 = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', f], { encoding: 'utf8' });
    assert.doesNotMatch(o2, /near_copy/); assert.match(o2, /^  closest: B 23\.034, \d+% within/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the lap review's path comparison is the worker's src/path-match.js byte for byte (skipped when the worker checkout is absent)", (t) => {
  const here = new URL('..', import.meta.url).pathname, file = resolve(here, process.env.WATCH_DIR || '../copilot-watch', 'src/path-match.js');
  if (!existsSync(file)) return t.skip('no worker checkout beside this one');
  assert.equal(readFileSync(resolve(here, 'tools/lapsim/path-match.mjs'), 'utf8'), readFileSync(file, 'utf8'));
});

// ---- round 2 (N1, N2): the tight signals, and the whole board through --board ----
test('the review flags a lap that copies 92% of another exactly, says which signal fired and where, and reads the whole board with --board', async () => {
  const orig = await floorBody('enzo'), r1 = (v) => Math.round(v * 10) / 10, n = orig.trace.length;
  let s = 0;
  const part = orig.trace.map((p, i, G) => { const q = G[Math.min(n - 1, i + 1)], o = G[Math.max(0, i - 1)], dx = q[1] - o[1], dz = q[2] - o[2], L = Math.hypot(dx, dz) || 1; const u = i / (n - 1), w = u > 0.4 && u < 0.48 ? 1.5 * Math.sin((Math.PI * (u - 0.4)) / 0.08) : 0; return [p[0], r1(p[1] + (w * dz) / L), r1(p[2] - (w * dx) / L), p[3]]; });
  const dir = mkdtempSync(join(tmpdir(), 'board-')), f = join(dir, 's.json'), b = join(dir, 'b.json');
  try {
    // the original is only on the board file, not in the standings
    writeFileSync(f, JSON.stringify({ comp: 'enzo-2026', track: 'enzo-v1', rows: [{ rank: 1, name: 'Copier', ms: orig.ms, postedAt: 2000, splits: orig.splits, trace: part }], others: [] }));
    writeFileSync(b, JSON.stringify({ comp: 'enzo-2026', track: 'enzo-v1', rows: [{ name: 'Copier', ms: orig.ms, postedAt: 2000, splits: orig.splits, trace: part }, { name: 'Leader', ms: orig.ms + 300, postedAt: 1000, splits: orig.splits, trace: orig.trace }] }));
    const alone = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', f], { encoding: 'utf8' });
    assert.doesNotMatch(alone, /near_copy/, 'nothing to compare with in the standings alone');
    const out = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', f, '--board', b], { encoding: 'utf8' });
    assert.match(out, /^#1 Copier [\d.]+ (PASS|FAIL)[^\n]*near_copy of Leader \(tight: 9\d% of its samples within 0\.05 m; the copied stretch runs from \d+ to \d+ m round the lap\), the earlier lap is Leader's/m, out);
    assert.match(out, /^  closest: Leader /m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
