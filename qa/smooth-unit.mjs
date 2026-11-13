// Smooth drawing of other cars (13 Nov 2026, second attempt): node --test qa/smooth-unit.mjs
// qa/smooth-sim.mjs compares the page as it was this morning (arrival stamping), the page live after pose-time stamping, and the
// fix, per drawn frame. These pin what it found, and the parts of the fix on their own.
import test from 'node:test'; import assert from 'node:assert/strict';
import { simulate, table } from './smooth-sim.mjs';
import { RenderClock, RoomClock, poseAt, drawPose, takeSnapshot, DELAY_START_MS, SLEW_MS_PER_S } from '../ecosystem/js/peers-math.js';

test('the simulated network matches the Cloudflare runs (prod2.log at 50 drivers, prod.log at 250)', () => {
  const at = (load) => simulate({ version: 'morning', path: 'corner', load, seed: 1 });
  const a = at(50), b = at(250);
  assert.ok(Math.abs(a.relay50 - 88) < 20 && Math.abs(a.relay95 - 153) < 20, `50: relay ${a.relay50}/${a.relay95}`); // the room's flush wait runs a little long in the model
  assert.ok(Math.abs(a.rtt50 - 49) < 6 && Math.abs(a.rtt95 - 56) < 10, `50: rtt ${a.rtt50}/${a.rtt95}`);
  assert.ok(Math.abs(b.relay50 - 129) < 15 && Math.abs(b.relay95 - 209) < 30, `250: relay ${b.relay50}/${b.relay95}`);
  assert.ok(Math.abs(b.rtt50 - 67) < 10 && Math.abs(b.rtt95 - 140) < 25, `250: rtt ${b.rtt50}/${b.rtt95}`);
});

const rows = table();
const cell = (version, path, load, fps) => rows.find((r) => r.version === version && r.path === path && r.load === load && r.fps === fps);

test('the diagnosis: pose-time stamping with the 150 ms rule draws past the newest sample several times as often as this morning', () => {
  for (const load of [50, 250]) {
    const m = cell('morning', 'corner', load, 60), l = cell('live', 'corner', load, 60);
    assert.ok(l.extrap > 3 * m.extrap, `${load}: ${(l.extrap * 100).toFixed(1)} % against ${(m.extrap * 100).toFixed(1)} %`);
    assert.ok(l.dr95 > m.dr95, 'and the heading rate jumps more');
  }
});

test('the fix beats this morning\'s page on every smoothness measure, on every path, at 50 and 250 drivers, at 60 and 120 fps', () => {
  for (const r of rows.filter((x) => x.version === 'fix')) {
    const m = cell('morning', r.path, r.load, r.fps), where = `${r.path} ${r.load} ${r.fps} fps`;
    assert.ok(r.extrap < m.extrap, `${where}: extrapolating ${r.extrap} against ${m.extrap}`);
    assert.ok(r.dv95 < m.dv95, `${where}: velocity change ${r.dv95.toFixed(2)} against ${m.dv95.toFixed(2)}`);
    assert.ok(r.dr95 < m.dr95 || (r.dr95 === 0 && m.dr95 === 0), `${where}: heading-rate change ${r.dr95.toFixed(4)} against ${m.dr95.toFixed(4)}`);
    assert.ok(r.corr95 < m.corr95, `${where}: correction ${r.corr95.toFixed(2)} against ${m.corr95.toFixed(2)}`);
  }
});

// The cost grew from about 22 to 27 ms at 250 when the model stopped letting one socket's frames overtake each other (review,
// 13 Nov 2026): a late frame now holds up the ones behind it, as on a real socket, and the delay covers it
test('what it costs: the car is drawn at most 35 ms further behind real time than this morning (p50)', () => {
  for (const r of rows.filter((x) => x.version === 'fix')) {
    const m = cell('morning', r.path, r.load, r.fps);
    assert.ok(r.lag50 - m.lag50 < 35, `${r.path} ${r.load} ${r.fps}: ${r.lag50.toFixed(0)} against ${m.lag50.toFixed(0)} ms`);
  }
});

test('a constant error in the room clock cancels: stamps and lateness move together', () => {
  const base = simulate({ version: 'fix', path: 'corner', load: 250, seed: 2 }), off = simulate({ version: 'fix', path: 'corner', load: 250, seed: 2, roomBias: 40 });
  assert.ok(Math.abs(off.dv95 - base.dv95) < 0.5 && Math.abs(off.extrap - base.extrap) < 0.01, `${base.dv95} / ${off.dv95}`);
});

test('RenderClock: starts at 250 ms, follows lateness plus the gap, never moves more than 5 ms a second, the old rule as a floor, 600 ms at most', () => {
  assert.equal(DELAY_START_MS, 250); assert.equal(SLEW_MS_PER_S, 5);
  const c = new RenderClock();
  assert.equal(c.delay(0), 250);
  for (let t = 0; t < 4000; t += 100) { c.lateness(300, t); c.gap(100); }
  let last = c.delay(4000);
  for (let t = 4100; t <= 30_000; t += 100) { c.lateness(300, t); c.gap(100); const d = c.delay(t); assert.ok(Math.abs(d - last) <= 0.5 + 1e-9, `${d} after ${last}`); last = d; }
  assert.ok(Math.abs(last - 400) < 1, `settles at lateness + gap: ${last}`);
  const lo = new RenderClock(); for (let t = 0; t < 60_000; t += 100) { lo.lateness(5, t); lo.gap(100); lo.delay(t); }
  assert.equal(Math.round(lo.delay(60_000)), 150, 'the old rule as a floor (1.3 × 100, at least 150)');
  const hi = new RenderClock(); for (let t = 0; t < 120_000; t += 100) { hi.lateness(2000, t); hi.gap(100); hi.delay(t); }
  assert.equal(Math.round(hi.delay(120_000)), 600);
  const old = new RenderClock(); for (let t = 0; t < 60_000; t += 100) { old.gap(100); old.delay(t); }
  assert.equal(Math.round(old.delay(60_000)), 150, 'an older room (no ages): the old rule');
});

test('RoomClock: the most a snapshot leads its arrival over 10 s; after its first 2 s it never steps', () => {
  const r = new RoomClock();
  r.observe(5000 + 100, 100); assert.equal(r.offset(), 5000);
  r.observe(5000 + 200 - 30, 200); assert.equal(r.offset(), 5000, 'a slower one does not lower it');
  r.observe(5000 + 300 + 20, 300); assert.equal(r.offset(), 5020, 'a quicker one in the first 2 s: taken at once');
  let last = r.offset();
  let lastT = 300;
  for (let t = 2500; t < 30_000; t += 100) { r.observe(5000 + t + 80, t); const o = r.offset(); assert.ok(Math.abs(o - last) <= SLEW_MS_PER_S * (t - lastT) / 1000 + 1e-9, `${o} after ${last}`); last = o; lastT = t; }
  assert.ok(Math.abs(last - 5080) < 1, `slewed up to 5080: ${last}`);
});

test('poseAt: past the newest sample a car carries on turning at its heading rate, along an arc', () => {
  const s = [{ at: 0, x: 0, z: 0, h: 0, s: 10 }, { at: 100, x: 0, z: -1, h: 0.1, s: 10 }];
  const p = poseAt(s, 200);
  assert.ok(Math.abs(p.h - 0.2) < 1e-9, `heading ${p.h}`);
  assert.ok(Math.abs(Math.hypot(p.x, p.z + 1) - 1) < 0.01, '1 m on at 10 m/s');
  assert.ok(p.x < -0.04, `turned: x ${p.x}`);
});

test('drawPose: a late sample changes neither the drawn position nor the drawn velocity at once', () => {
  const p = { id: 'c', zone: 'hub', samples: [], lastSeen: 0 };
  const peers = new Map([['c', p]]);
  const clock = new RenderClock();
  for (let k = 0; k < 4; k++) takeSnapshot(peers, { t: 's', now: 5000 + k * 100, p: [['c', 0, -3 * k, 0, 30, 0, 0, 0]] }, 'hub', k * 100, 5000, clock);
  let prev = drawPose(p, 330, 16), prevV = null;
  for (let rt = 346; rt < 420; rt += 16) { const q = drawPose(p, rt, 16); prevV = (prev.z - q.z) / 16; prev = q; } // past the newest: dead reckoning at 30 m/s
  // the next sample lands, 1 m short of where it was carried to
  takeSnapshot(peers, { t: 's', now: 5400, p: [['c', 0, -11, 0, 30, 0, 0, 0]] }, 'hub', 430, 5000, clock);
  const q = drawPose(p, 426, 16);
  assert.ok(Math.abs(q.z - (prev.z - prevV * 16)) < 0.05, `no snap: ${q.z} against ${prev.z - prevV * 16}`);
});
