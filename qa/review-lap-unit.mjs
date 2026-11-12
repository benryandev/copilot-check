// qa/review-lap-unit.mjs: the lap review (tools/lapsim/review-lap.mjs, competition Task 8). Every real lap we hold passes it:
// the three floor laps as the page would post them and the human laps on the boards (the Raceway's two, the Lagoon's one).
// Each tampered copy fails on the check named for it, and a lap under the floor is flagged.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeSim, trackForCli } from '../tools/lapsim/sim.mjs';
import { postedLap } from '../tools/lapsim/post-body.mjs';
import { worldToTrace, traceToWorld, traceSample } from '../ecosystem/js/track-math.js';
import { loadStepCar } from '../tools/lapsim/car-node.mjs';
import { placeLevel, groundHeight } from '../ecosystem/js/terrain.js';
import { reviewLap, reviewer, floorMsOf, review, WIDE_LINE } from '../tools/lapsim/review-lap.mjs';

const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const floorLine = { realfi: 'line-realfi-22914.json', lagoon: 'line-lagoon-29694.json', enzo: `line-enzo-${json('tools/lapsim/results/enzo.json').floorMs}.json` };
const ids = { realfi: 'realfi-v1', lagoon: 'lagoon-v2', enzo: 'enzo-v1' };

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
  'board top 30.091 (Lagoon)': () => ghost('qa/fixtures/comp/ghost-lagoon-30091.json'),
};
const copy = (b) => JSON.parse(JSON.stringify(b));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// An honest lap with inputs the simulator's runLap has no channel for (the brake, reverse): the real car step (a fresh copy
// of car.js, given the simulator's own colliders) following the floor line by runLap's pursuit, timed through the gates as
// race.js raceTick times them, and the trace taken and closed as race.js takes and closes it. keysAt(state) returns the keys,
// or null for the line's own throttle; latShift(s) moves the line sideways. Returns the posted body, the lap's wall contacts
// and its lowest speed (negative: it reversed).
async function drive(name, keysAt, { latShift = () => 0, dt = 1 / 60 } = {}) {
  const track = await trackForCli(name), sim = await makeSim({ track }), line = json(`qa/fixtures/lapsim/${floorLine[name]}`);
  const { stepCar, colliders } = await loadStepCar(); colliders.push(...sim.colliders);
  const lat0 = sim.pathFrom(line.ctrl, line.DS), latFn = (s) => lat0(s) + latShift(s), thr = line.thr ? sim.throttleFrom(line.thr, line.DS) : () => 1;
  const LEN = sim.LEN, N = sim.N, s0 = LEN - 40, p0 = track.at(s0), l = latFn(s0), x0 = p0.x + p0.rx * l, z0 = p0.z + p0.rz * l, level = placeLevel(x0, z0, s0);
  const car = { s: { x: x0, y: level ? groundHeight(x0, z0, level) : 0, z: z0, heading: Math.atan2(-p0.fx, -p0.fz), speed: 24, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false, level },
    group: { position: { set() {} }, rotation: {} }, tilt: { rotation: {}, scale: { set() {} } }, wheels: [] };
  const S = car.s;
  let clock = 0, hint = -1, sCar = s0, lap = { running: false, start: 0, next: 1 }, trace = [], splits = [], ms = null, wallHits = 0, minV = Infinity;
  while (clock < 120 && ms === null) {
    const pr = sim.project(S.x, S.z, hint); hint = pr.i;
    let ds = pr.s - (sCar % LEN); if (ds < -LEN / 2) ds += LEN; if (ds > LEN / 2) ds -= LEN; sCar += ds;
    const tgt = sCar + Math.max(5, 9 * Math.max(0.6, Math.abs(S.speed) / 24)), tp = track.at(tgt), tl = latFn(((tgt % LEN) + LEN) % LEN);
    const dx = tp.x + tp.rx * tl - S.x, dz = tp.z + tp.rz * tl - S.z, L = Math.hypot(dx, dz), err = wrap(Math.atan2(-dx, -dz) - S.heading);
    const steer = Math.max(-1, Math.min(1, (2 * Math.max(Math.abs(S.speed), 1) * Math.sin(err)) / Math.max(L, 1) / 2.2)) * (S.speed < 0 ? -1 : 1);
    const sLap = ((sCar % LEN) + LEN) % LEN, keys = keysAt({ sLap, speed: S.speed, running: lap.running, clock }) ?? { up: thr(sLap) >= 0.5 };
    const px = S.x, pz = S.z, t0 = clock, was = !!S.wall;
    stepCar(car, { ...keys, steer }, dt, sim.physics); clock += dt;
    if (S.wall && !was && lap.running) wallHits++;
    if (lap.running) minV = Math.min(minV, S.speed);
    let started = false;
    for (const g of sim.gates) {
      const a = (px - g.x) * g.fx + (pz - g.z) * g.fz, b = (S.x - g.x) * g.fx + (S.z - g.z) * g.fz;
      if (a < 0 === b < 0) continue;
      const u = a / (a - b), mx = px + (S.x - px) * u, mz = pz + (S.z - pz) * u;
      if (Math.abs((mx - g.x) * g.rx + (mz - g.z) * g.rz) > g.w) continue;
      const fwd = b > a, t = t0 + dt * u;
      if (g.i === 0) {
        if (fwd && lap.running && lap.next > N) ms = Math.round((t - lap.start) * 1000);
        else if (fwd) { lap = { running: true, start: t, next: 1 }; splits = []; started = true; wallHits = 0; minV = Infinity; }
      } else if (lap.running && fwd && g.i === lap.next) { splits.push(Math.round((t - lap.start) * 1000)); lap.next++; }
      else if (lap.running && !fwd && g.i === lap.next - 1) { splits.pop(); lap.next--; }
    }
    if (ms !== null) trace.push(traceSample(track, ms, S.x, S.z, S.heading));
    else if (started) trace = [traceSample(track, 0, S.x, S.z, S.heading)];
    else if (lap.running) { const e = (clock - lap.start) * 1000; if (e - trace.at(-1)[0] >= 100) trace.push(traceSample(track, Math.round(e), S.x, S.z, S.heading)); }
  }
  assert.ok(ms !== null, `${name}: the driven lap finishes`);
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
  assert.deepEqual(review(ctx, body, { measure: true }).rampsUsed.map((u) => u.s), [r.s], 'the real lap goes over the ramp');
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
  assert.ok(f.at.s > lip && f.at.s < lip + 150, `past the ramp (${JSON.stringify(f.at)})`);
});

// The cases no real lap shows (Task 8 fix round): hard braking, a reverse and a wall scrape, driven on the real physics.
// A spin cannot be made: car.js has no slip (the car always moves along its heading), so there is none to test.
for (const [label, name, at, rev] of [
  ['a stop from flat out on tarmac (the Lagoon\'s start straight)', 'lagoon', 60, 0],
  ['a stop from flat out on dirt (the Lagoon\'s back half)', 'lagoon', 650, 0],
  ['a stop on the Raceway\'s dirt and half a second of reverse', 'realfi', 40, 0.5],
  ['a stop from flat out on Circuito Enzo\'s start straight', 'enzo', 10, 0],
]) {
  test(`an honest lap with ${label} passes`, async () => {
    const r = await drive(name, brakeStop(at, rev)), ctx = await reviewer(r.body.track), res = review(ctx, r.body, { measure: true });
    assert.ok(res.samples.some((q, i, a) => i && Math.hypot(q.x - a[i - 1].x, q.z - a[i - 1].z) < 0.05), 'the car stood still');
    if (rev) assert.ok(r.minV < -3, `it reversed (${r.minV})`);
    assert.ok(res.worst.brake.value > 30, `the brake was tried hard (${JSON.stringify(res.worst.brake)})`);
    assert.deepEqual(res.fails, [], JSON.stringify(res.fails));
  });
}
test('an honest lap that scrapes the Lagoon\'s esses walls passes (the car ends frames inside a wall\'s radius)', async () => {
  const r = await drive('lagoon', () => null, { latShift: (s) => (s > 410 && s < 520 ? 5 * Math.sin((Math.PI * (s - 410)) / 110) : 0) });
  assert.ok(r.wallHits >= 1, `it touched (${r.wallHits})`);
  const res = review(await reviewer(r.body.track), r.body, { measure: true });
  assert.ok(res.worst.solids.value > 0.1, `the trace comes inside a wall's radius (${JSON.stringify(res.worst.solids)})`);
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
  writeFileSync(join(dir, 'standings.json'), JSON.stringify({ comp: 'test', track: 'realfi-v1', rows }));
  const out = execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', join(dir, 'standings.json')], { encoding: 'utf8' });
  const lines = out.trim().split('\n').filter((l) => /^\s*#?\d+\s/.test(l));
  assert.equal(lines.length, 3, out);
  assert.match(lines[0], /driver1.*23\.022.*PASS/);
  assert.match(lines[1], /driver2.*23\.034.*PASS/);
  assert.match(lines[2], /notrace.*FAIL.*trace/);
  assert.match(out, /splits/i);
  assert.match(lines[2], /needs a look$/);
  assert.match(out, /A FAIL is evidence for the organiser to inspect, not a verdict\. A PASS means the car could have driven it/);
});

test('the CLI on the worker\'s standings answer (track and splits on each row): the file\'s track wins, splits are checked', () => {
  // qa/fixtures/comp/standings-realfi.json: comp enzo-2026 (whose track is enzo-v1) but track realfi-v1, as copilot-watch
  // fb9ff86 answers; four rows: two real laps with their splits, one with splits null, one with its third split 400 ms early
  const run = (...args) => execFileSync(process.execPath, ['tools/lapsim/review-lap.mjs', 'qa/fixtures/comp/standings-realfi.json', ...args], { encoding: 'utf8' });
  const out = run(), lines = out.split('\n').filter((l) => /^#\d+ /.test(l));
  assert.match(out, /^realfi-v1: floor 22\.914/m);
  assert.equal(lines.length, 4, out);
  assert.match(lines[0], /^#1 fixture1 23\.022 PASS$/);
  assert.match(lines[1], /^#2 fixture2 23\.034 PASS$/);
  assert.match(lines[2], /^#3 fixture3 23\.022 PASS \[no_splits\]$/);
  assert.match(lines[3], /^#4 fixture4 23\.034 FAIL first: splits at .*gate 3.*needs a look$/);
  assert.match(run('--track', 'lagoon-v2'), /--track lagoon-v2 ignored: the file says realfi-v1\nrealfi-v1: floor/);
});
