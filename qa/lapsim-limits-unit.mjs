// qa/lapsim-limits-unit.mjs: the trace speed limit a floor sets (final review C1, 12 Nov 2026). maxSpeed was the floor lap's
// average × 1.08; Circuito Enzo's ramp boost carries onto tarmac and holds the car near 36 m/s for about 4 s, so the worker
// refused its own floor lap for speed. The rule now also covers the floor lap's fastest second as the worker measures it
// (post-body.mjs peakWindow) plus 0.5 m/s. Applied to the Raceway's and the Lagoon's floor laps it gives the values they were
// recorded with, so neither registry entry moves. The worker runs each floor lap through its own check (copilot-watch
// test/floor-laps.test.js).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { peakWindow, maxSpeedFor, postedLap, MAX_SPEED_MARGIN } from '../tools/lapsim/post-body.mjs';
import { makeSim, trackForCli } from '../tools/lapsim/sim.mjs';
import * as T from '../ecosystem/js/terrain.js';


test('peakWindow: distance over time across about a second, as the worker windows it', () => {
  const steady = Array.from({ length: 31 }, (_, i) => [i * 100, i * 3, 0, 0]); // 30 m/s for 3 s
  assert.ok(Math.abs(peakWindow(steady).speed - 30) < 1e-9);
  // a second at 36 inside it: 0.8 s is the shortest window the worker reads, so the peak is at least 36 × 0.8 + 30 × 0.2 over 1 s
  const burst = []; let x = 0;
  for (let i = 0; i <= 40; i++) { burst.push([i * 100, x, 0, 0]); x += i >= 15 && i < 25 ? 3.6 : 3; }
  const p = peakWindow(burst);
  assert.ok(p.speed >= 35.99 && p.speed <= 36.01, `${p.speed}`); assert.ok(p.at >= 2300 && p.at <= 2500, `${p.at}`);
  assert.equal(peakWindow([[0, 0, 0, 0], [500, 10, 0, 0]]).speed, 0, 'no window of 0.8 s or more');
});

test('maxSpeedFor: the average × 1.08, or the fastest second + 0.5 when that is higher, to 0.1', () => {
  assert.equal(MAX_SPEED_MARGIN, 0.5);
  assert.equal(maxSpeedFor(28.55, 30.07), 30.8); // lagoon-v2's floor lap: the average binds
  assert.equal(maxSpeedFor(30, 35.88), 36.4); // a ramp's boost on tarmac: the peak binds
});

// Each floor line as recorded, re-driven, posted as the page posts it, and the rule applied to it
const floors = { realfi: { file: 'line-realfi-22914.json', results: 'realfi' }, lagoon: { file: `line-lagoon-${JSON.parse(readFileSync('tools/lapsim/results/lagoon.json', 'utf8')).floorMs}.json`, results: 'lagoon' } };
const enzoRes = JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8'));
floors.enzo = { file: `line-enzo-${enzoRes.floorMs}.json`, results: 'enzo' };
for (const [id, f] of Object.entries(floors)) {
  test(`the rule on ${id}'s floor lap gives the maxSpeed its results file records`, async () => {
    const hub = T.terrainConfig();
    try {
      const track = await trackForCli(id), sim = await makeSim({ track }), line = JSON.parse(readFileSync(`qa/fixtures/lapsim/${f.file}`, 'utf8'));
      const r = sim.runLap(sim.pathFrom(line.ctrl, line.DS), { look: line.look, thrFn: line.thr ? sim.throttleFrom(line.thr, line.DS) : undefined, log: true });
      assert.ok(r.valid, r.reason);
      const res = JSON.parse(readFileSync(`tools/lapsim/results/${f.results}.json`, 'utf8'));
      const body = postedLap(sim, r), peak = peakWindow(body.trace).speed, avg = sim.LEN / (r.ms / 1000);
      assert.equal(maxSpeedFor(avg, peak), res.limits.maxSpeed, `${id}: avg ${avg.toFixed(2)}, peak ${peak.toFixed(2)}`);
      if (res.splits) assert.deepEqual([...body.splits, body.ms], res.splits, `${id}: the posted splits are the recorded ones`);
    } finally { T.configureTerrain(hub); }
  });
}

test('the Raceway and the Lagoon keep their registry entries (the limits the worker enforces today)', () => {
  const reg = JSON.parse(readFileSync('ecosystem/tracks/tracks.json', 'utf8'));
  assert.equal(JSON.stringify(reg['realfi-v1']), JSON.stringify({ name: 'RealFi Raceway', checkpoints: [211, 300, 420, 500, 550], length: 642, minMs: 22138, maxSpeed: 29, segMaxSpeed: 36, note: 'pinned to the worker constants of 1 Nov 2026 until the optimiser-derived limits are adopted' }));
  // lagoon-v2 retired 17 Dec 2026; lagoon-v3 opens on the floor the lap optimiser set (Lagoon v3 Task 5, 18 Dec 2026)
  assert.equal(reg['lagoon-v2'], undefined);
  assert.equal(JSON.stringify(reg['lagoon-v3']), '{"name":"The Lagoon","checkpoints":[82,140,176,252,310,374,434,484,570,608],"length":654,"minMs":21046,"maxSpeed":35.8,"segMaxSpeed":41.2}');
});
