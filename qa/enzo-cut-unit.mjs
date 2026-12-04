// Circuito Enzo's stretch limit (segMaxSpeed) against the south west corner's grass cut (4 Dec 2026). The worker times each
// stretch along the centreline (copilot-watch src/race.js: every segment at least its length / segMaxSpeed). From CP8 to CP9
// the centreline runs 105 m round the corner, but the gate lines are 56.3 m apart straight across the inside grass, a legal
// cut: at the trace's speed ceiling (maxSpeed) that straight run is 67.7 m/s along the centreline. The 43.9 limit (the
// optimiser's fastest sector × 1.15) refused a real 38.815 lap that cut the corner deeply (2.369 s for the stretch,
// 44.3 m/s). CP5 to CP6 measures more on paper, but its straight line runs through the hairpin's walls (enzo.js walls[0]).
import test from 'node:test'; import assert from 'node:assert/strict';
import { makeSim, trackForCli } from '../tools/lapsim/sim.mjs';
import { generate } from '../tools/tracks-json.mjs';

/** The shortest straight line between two gates' lines (each 7.5 m either side of the centreline, as the sim's gates). */
function gateGap(A, B) {
  const ends = (q) => [[q.x - q.rx * 7.5, q.z - q.rz * 7.5], [q.x + q.rx * 7.5, q.z + q.rz * 7.5]];
  const [a0, a1] = ends(A), [b0, b1] = ends(B);
  let d = Infinity;
  for (let i = 0; i <= 100; i++) for (let j = 0; j <= 100; j++) {
    const p = [a0[0] + ((a1[0] - a0[0]) * i) / 100, a0[1] + ((a1[1] - a0[1]) * i) / 100], q = [b0[0] + ((b1[0] - b0[0]) * j) / 100, b0[1] + ((b1[1] - b0[1]) * j) / 100];
    d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  return d;
}

test('Circuito Enzo: the stretch limit lets the straight cut from CP8 to CP9 through at the trace\'s speed ceiling', async () => {
  const T = await import('../ecosystem/js/terrain.js');
  const hub = T.terrainConfig();
  try {
    const sim = await makeSim({ track: await trackForCli('enzo'), props: 'cleared' });
    const g = Object.fromEntries(sim.gates.map((q) => [q.i, q]));
    const e = (await generate())['enzo-v1'], len = g[9].s - g[8].s, gap = gateGap(g[8], g[9]);
    const needed = len / (gap / e.maxSpeed);
    assert.ok(Math.abs(gap - 56.3) < 0.5, `CP8 to CP9 straight ${gap.toFixed(1)} m`);
    assert.ok(e.segMaxSpeed >= needed, `segMaxSpeed ${e.segMaxSpeed} against the cut's ${needed.toFixed(1)} m/s`);
    // the refused lap's stretch, 2,369 ms, now passes the worker's rule
    assert.ok(2369 >= (len * 1000) / e.segMaxSpeed, `2369 ms against the floor ${((len * 1000) / e.segMaxSpeed).toFixed(0)} ms`);
    // the other limits stay as they were: the minimum lap and the trace's speed ceiling
    assert.equal(e.minMs, 37794); assert.equal(e.maxSpeed, 36.3);
  } finally { T.configureTerrain(hub); }
});
