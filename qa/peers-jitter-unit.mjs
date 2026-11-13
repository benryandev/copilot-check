// The drawn smoothness of another visitor's car (13 Nov 2026): node --test qa/peers-jitter-unit.mjs
// The simulation (qa/jitter-sim.mjs) runs the page's own takeSnapshot, poseAt and renderDelay over a sender, the room's batching
// and a network calibrated to the Cloudflare run. These pin what it found: timing each pose by the room's clock (the row's age)
// cuts the drawn error by more than half. Superseded as the measure of what the eye sees by qa/smooth-unit.mjs (13 Nov 2026,
// second attempt): position error on a straight line hid the jitter, and the render delay now follows measured lateness.
import test from 'node:test'; import assert from 'node:assert/strict';
import { simulate, table } from './jitter-sim.mjs';

test('the simulated network matches the Cloudflare run: relay p50 90 to 130 ms, p95 150 to 210 ms', () => {
  for (const others of [3, 60]) {
    const r = simulate({ stamping: 'arrival', delay: 'rule', others, seed: 1 });
    assert.ok(r.relayP50 >= 90 && r.relayP50 <= 130, `p50 ${r.relayP50}`);
    assert.ok(r.relayP95 >= 150 && r.relayP95 <= 210, `p95 ${r.relayP95}`);
  }
});

test('stamping at the pose\'s time cuts the drawn error at 30 m/s by more than half, and the lag by about the relay', () => {
  const rows = table({ seeds: [1, 2, 3], delays: ['rule'] });
  for (const others of [3, 60]) {
    const old = rows.find((r) => r.others === others && r.stamping === 'arrival');
    const now = rows.find((r) => r.others === others && r.stamping === 'pose');
    assert.ok(old.errP95 > 1.5, `arrival p95 ${old.errP95.toFixed(2)} m`);
    assert.ok(now.errP95 < 1.0, `pose p95 ${now.errP95.toFixed(2)} m`);
    assert.ok(now.errP95 < old.errP95 / 2 && now.errP50 < old.errP50 / 2);
    assert.ok(now.errMax < old.errMax, 'the worst hitch is smaller too');
    assert.ok(old.lagP50 - now.lagP50 > 60, `drawn ${Math.round(old.lagP50 - now.lagP50)} ms closer to real time`);
  }
});

test('renderDelay\'s rule stays: a longer delay buys little smoothness for the lag it adds', () => {
  const rows = table({ seeds: [1, 2, 3], delays: ['rule', 200], crowds: [3] }).filter((r) => r.stamping === 'pose');
  const rule = rows.find((r) => r.delay === 'rule'), d200 = rows.find((r) => r.delay === 200);
  assert.ok(rule.errP95 - d200.errP95 < 0.25, `200 ms gains ${(rule.errP95 - d200.errP95).toFixed(2)} m at p95`);
  assert.ok(d200.lagP50 - rule.lagP50 > 40, 'for about 50 ms more lag');
});

// ── After-run review (13 Nov 2026) ──
const worst = (o) => Math.max(...[1, 2, 3, 4, 5].map((seed) => simulate({ delay: 'rule', others: 3, seed, ...o }).errMax));
const mean95 = (o) => [1, 2, 3].reduce((a, seed) => a + simulate({ delay: 'rule', others: 3, seed, ...o }).errP95, 0) / 3;

test('a page stalled 800 ms whose queued snapshots land in the same millisecond draws no worse than arrival stamping did (I-B)', () => {
  const stall = { stallMs: 800, dispatchGap: 0 };
  const old = worst({ stamping: 'arrival', ...stall }), now = worst({ stamping: 'pose', ...stall });
  assert.ok(now <= old, `worst ${now.toFixed(1)} m against ${old.toFixed(1)} m`);
  assert.ok(mean95({ stamping: 'pose', ...stall }) < mean95({ stamping: 'arrival', ...stall }), 'and p95 is better');
});

test('the gain holds on a corner, a hairpin and a ping offset 50 ms out (N-1)', () => {
  for (const o of [{ path: 'circle', radius: 40, speed: 25 }, { path: 'circle', radius: 15, speed: 15 }, { offsetErr: 50 }]) {
    const old = mean95({ stamping: 'arrival', ...o }), now = mean95({ stamping: 'pose', ...o });
    assert.ok(now < old * 0.7, `${JSON.stringify(o)}: p95 ${now.toFixed(2)} against ${old.toFixed(2)} m`);
  }
});
