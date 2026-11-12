// qa/review-lap-unit.mjs: the lap review (tools/lapsim/review-lap.mjs, competition Task 8). Every real lap we hold passes it:
// the three floor laps as the page would post them and the human laps on the boards (the Raceway's two, the Lagoon's one).
// Each tampered copy fails on the check named for it, and a lap under the floor is flagged.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeSim, trackForCli } from '../tools/lapsim/sim.mjs';
import { postedLap } from '../tools/lapsim/post-body.mjs';
import { worldToTrace } from '../ecosystem/js/track-math.js';
import { reviewLap, reviewer, floorMsOf } from '../tools/lapsim/review-lap.mjs';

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

test('a lap with no splits is reviewed without the split check, and says so', async () => {
  const { track, ms, trace } = humans['board top 23.022 (Raceway)']();
  const res = await reviewLap(track, { ms, trace });
  assert.equal(res.pass, true);
  assert.ok(res.flags.includes('splits_unchecked'));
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
});
