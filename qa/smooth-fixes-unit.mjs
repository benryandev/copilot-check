// Smoothness review fixes (13 Nov 2026, "Smoothness review"): node --test qa/smooth-fixes-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { RenderClock, RoomClock, takeSnapshot, poseAt, drawPose, LATE_CAP, RESUME_MS, resumed } from '../ecosystem/js/peers-math.js';

test('C-1: ten minutes hidden in a crowd (240,000 lateness rows, no frame) stay bounded, and the next delay() is quick', () => {
  const c = new RenderClock();
  for (let i = 0; i < 240_000; i++) c.lateness(80, i * 2.5);
  assert.ok(c.lateCount() <= LATE_CAP, `${c.lateCount()} kept`);
  const t0 = performance.now(); c.delay(600_000); const ms = performance.now() - t0;
  assert.ok(ms < 20, `delay() took ${ms.toFixed(1)} ms`);
});

test('C-1: eight hours hidden in a quiet room (864,000 rows) stay bounded and cheap', () => {
  const c = new RenderClock();
  const t0 = performance.now();
  for (let i = 0; i < 864_000; i++) { c.lateness(60, i * 33.3); if (i % 3 === 0) c.gap(100); }
  const write = performance.now() - t0;
  assert.ok(c.lateCount() <= LATE_CAP);
  const t1 = performance.now(); c.delay(864_000 * 33.3); assert.ok(performance.now() - t1 < 20);
  assert.ok(write < 2000, `writing took ${write.toFixed(0)} ms`);
});

test('C-1: after a gap in frames (a hidden tab, a sleep) the clocks are not trusted: resumed() says so after RESUME_MS, and reset() clears what was measured without jumping the delay', () => {
  assert.equal(RESUME_MS, 2000);
  assert.equal(resumed(1000, 2999), false); assert.equal(resumed(1000, 3001), true); assert.equal(resumed(null, 5), false);
  const c = new RenderClock();
  for (let t = 0; t < 60_000; t += 100) { c.lateness(300, t); c.gap(100); c.delay(t); }
  const before = c.delay(60_000);
  c.reset(10_000_000);
  assert.equal(c.lateCount(), 0);
  assert.equal(c.delay(10_000_000), before, 'the render clock does not jump on return');
  assert.ok(Math.abs(c.delay(10_001_000) - before) <= 5, 'and settles again from fresh data at the slew rate');
});

test('I-1: parked cars (1 Hz heartbeats at rest) do not set the gap; only moving samples do', () => {
  const clock = new RenderClock();
  const peers = new Map();
  for (let i = 0; i < 30; i++) peers.set('p' + i, { id: 'p' + i, zone: 'hub', samples: [], lastSeen: 0 });
  peers.set('m', { id: 'm', zone: 'hub', samples: [], lastSeen: 0 });
  for (let t = 0; t <= 20_000; t += 100) {
    const rows = [['m', t * 0.03, 0, 0, 30, 0, 0, 0]];
    if (t % 1000 === 0) for (let i = 0; i < 30; i++) rows.push(['p' + i, i, 5, 0, 0, 0, 0, 0]);
    takeSnapshot(peers, { t: 's', now: 5000 + t, p: rows }, 'hub', t + 30, 5000, clock);
    clock.delay(t + 30);
  }
  const d = clock.delay(20_050);
  assert.ok(d < 260, `the delay stays near a moving car's need: ${d.toFixed(0)} ms`);
});

test('M-3: dead reckoning turns at no more than 4 rad/s, whatever two close samples say', () => {
  const s = [{ at: 0, x: 0, z: 0, h: 0, s: 10 }, { at: 20, x: 0, z: -0.2, h: 3, s: 10 }]; // 3 rad in 20 ms: 150 rad/s
  const p = poseAt(s, 270);
  assert.ok(Math.abs(p.h - 3) <= 4 * 0.25 + 1e-9, `heading carried ${(p.h - 3).toFixed(2)} rad in 250 ms`);
});

// ── The wider simulation the review asked for (qa/smooth-sim.mjs): several cars sharing the clocks, parked cars, prod2.log's 250
// step (room-wide busy spells), lateness on the way down, a quiet room, 30 fps ──
import { simulate } from './smooth-sim.mjs';
const SEEDS = [1, 2, 3, 4, 5];
const mean = (o) => { const runs = SEEDS.map((seed) => simulate({ seed, ...o })); const av = (k) => runs.reduce((a, r) => a + r[k], 0) / runs.length; return { extrap: av('extrap'), dv95: av('dv95'), dr95: av('dr95'), corr95: av('corr95'), lag50: av('lag50') }; };
const WIDE = [
  ['prod2.log 250 step, corner, 60 fps', { path: 'corner', load: '250b', fps: 60 }],
  ['prod2.log 250 step, corner, 30 fps', { path: 'corner', load: '250b', fps: 30 }],
  ['lateness on the way down, corner, 60 fps', { path: 'corner', load: 'down', fps: 60 }],
  ['lateness on the way down, hairpin, 120 fps', { path: 'hairpin', load: 'down', fps: 120 }],
  ['5 more movers sharing the clocks, 50 drivers', { path: 'corner', load: 50, fps: 60, movers: 5 }],
  ['5 more movers sharing the clocks, 250 drivers, 30 fps', { path: 'corner', load: 250, fps: 30, movers: 5 }],
  ['30 parked cars beside it', { path: 'corner', load: 50, fps: 60, parked: 30 }],
  ['a quiet room: 2 others and 1 parked', { path: 'corner', load: 50, fps: 60, others: 2, parked: 1 }],
  ['a quiet room: 3 others, hairpin, 30 fps', { path: 'hairpin', load: 50, fps: 30, others: 3 }],
];
test('wider simulation: the fix beats this morning\'s page on every smoothness measure in every scenario', () => {
  for (const [name, o] of WIDE) {
    const m = mean({ version: 'morning', ...o }), f = mean({ version: 'fix', ...o });
    for (const k of ['extrap', 'dv95', 'dr95', 'corr95']) assert.ok(f[k] < m[k] || (f[k] === 0 && m[k] === 0), `${name}: ${k} ${f[k]} against ${m[k]}`);
  }
});
test('I-1: with 30 parked cars about, the moving car is drawn within 30 ms of where it is drawn alone', () => {
  const alone = mean({ version: 'fix', path: 'corner', load: 50, fps: 60 }), crowd = mean({ version: 'fix', path: 'corner', load: 50, fps: 60, parked: 30 });
  assert.ok(Math.abs(crowd.lag50 - alone.lag50) < 30, `${crowd.lag50.toFixed(0)} against ${alone.lag50.toFixed(0)} ms`);
});

test('the curve between samples follows the positions: a car sliding sideways, or one whose sent heading and speed are rounded, is drawn on its line (M-4, the wiggle)', () => {
  // sliding along +x while its heading points along -z
  const slide = [0, 1, 2, 3].map((k) => ({ at: k * 100, x: k * 2, z: 0, h: 0, s: 20 }));
  for (let t = 100; t < 200; t += 10) assert.ok(Math.abs(poseAt(slide, t).z) < 1e-9, `slide bulges at ${t}: z ${poseAt(slide, t).z}`);
  // straight along -z at 30 m/s, heading rounded 0.01 off and speed rounded 0.1 off
  const run = [0, 1, 2, 3].map((k) => ({ at: k * 100, x: 0, z: -3 * k, h: 0.01, s: 30.1 }));
  for (let t = 100; t < 200; t += 10) assert.ok(Math.abs(poseAt(run, t).x) < 1e-9 && Math.abs(poseAt(run, t).z + 0.03 * t) < 1e-9, `wiggle at ${t}`);
});
