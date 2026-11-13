// The page's drawing after the real recording (13 Nov 2026, "On the real recording"): node --test qa/smooth-real-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { RoomClock, RenderClock, takeSnapshot, peerRenderTime, SLEW_UP_MS_PER_S, EASE_MS } from '../ecosystem/js/peers-math.js';

test('a sample is stamped at its arrival less its age, whatever the room\'s own clock says (it ran 600 ms behind under load)', () => {
  const peers = new Map([['a', { id: 'a', zone: 'hub', samples: [], lastSeen: 0 }]]);
  const clock = new RenderClock(), room = new RoomClock();
  // the room's clock reads 120 ms ahead of arrival, then (under load) 480 ms behind it: stamps stay arrival - age
  for (const [arr, roomNow, age] of [[1000, 1120, 30], [1100, 1220, 60], [1200, 720, 40], [1300, 820, 90]]) {
    room.observe(roomNow, arr);
    takeSnapshot(peers, { t: 's', now: roomNow, p: [['a', arr / 100, 0, 0, 30, 0, 0, age]] }, 'hub', arr, room.offset(), clock);
  }
  assert.deepEqual(peers.get('a').samples.map((s) => s.at), [970, 1040, 1160, 1210]);
});

test('each car is drawn at least its own old rule behind (1.3 × its median gap, at least 150 ms), and otherwise at the shared delay', () => {
  const clock = new RenderClock();
  const steady = { samples: [0, 100, 200, 300].map((at) => ({ at, x: 0, z: 0, h: 0 })) };
  const sparse = { samples: [0, 300, 600, 900].map((at) => ({ at, x: 0, z: 0, h: 0 })) };
  assert.equal(peerRenderTime(steady, 10_000, clock), 10_000 - clock.delay(10_000));
  assert.equal(peerRenderTime(sparse, 10_000, clock), 10_000 - 390, 'its own 1.3 × 300 ms is more than the shared 250');
});

test('the shared delay rises at up to 40 ms a second and falls at 5; a correction eases over 300 ms', () => {
  assert.equal(SLEW_UP_MS_PER_S, 40); assert.equal(EASE_MS, 300);
  const c = new RenderClock();
  for (let t = 0; t <= 1000; t += 100) { c.lateness(560, t); c.gap(100); }
  const d0 = c.delay(1000), d1 = c.delay(2000);
  assert.ok(Math.abs(d1 - d0 - 40) < 1e-6, `rose ${d1 - d0} ms in a second`);
});
