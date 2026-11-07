// Pure parts of the multiplayer client (no three.js, no DOM): node --test qa/peers-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { nextSendDelay, interp, pickDrawn, backoff, poseAt, sprayDue, safeDevice, hiMessage, SEND_MS, IDLE_MS, DELAY_MS } from '../ecosystem/js/peers-math.js';

test('nextSendDelay: 100 ms moving, 1000 ms still', () => {
  assert.equal(SEND_MS, 100); assert.equal(IDLE_MS, 1000); assert.equal(DELAY_MS, 150);
  assert.equal(nextSendDelay(0.3), 100); assert.equal(nextSendDelay(-2), 100); assert.equal(nextSendDelay(0), 1000); assert.equal(nextSendDelay(0.04), 1000);
});

test('interp: positions blend linearly and heading takes the short way round', () => {
  const m = interp({ x: 0, z: 0, h: 3.1 }, { x: 10, z: -4, h: -3.1 }, 0.5);
  assert.equal(m.x, 5); assert.equal(m.z, -2);
  assert.ok(Math.abs(m.h) > 3.1, `heading went the long way: ${m.h}`);
  assert.equal(interp({ x: 0, z: 0, h: 0 }, { x: 1, z: 1, h: 1 }, 0).h, 0);
  assert.equal(interp({ x: 0, z: 0, h: 0 }, { x: 1, z: 1, h: 1 }, 1).x, 1);
});

test('pickDrawn: the nearest `cap` to the camera, in a stable order', () => {
  const peers = [{ id: 'far', x: 300, z: 0 }, { id: 'near', x: 1, z: 1 }, { id: 'mid', x: 40, z: 0 }, { id: 'mid2', x: 0, z: 41 }];
  assert.deepEqual(pickDrawn(peers, { x: 0, z: 0 }, 2).map(p => p.id), ['near', 'mid']);
  assert.deepEqual(pickDrawn(peers, { x: 0, z: 0 }, 10).map(p => p.id), ['near', 'mid', 'mid2', 'far']);
  assert.deepEqual(pickDrawn([], { x: 0, z: 0 }, 3), []);
});

test('backoff: 1, 2, 4, …, capped at 30 s', () => {
  assert.deepEqual([0, 1, 2, 5, 9].map(backoff), [1000, 2000, 4000, 30000, 30000]);
});

test('poseAt: holds before the first sample, blends between two, carries on briefly after the last', () => {
  const s = [{ at: 1000, x: 0, z: 0, h: 0 }, { at: 1100, x: 10, z: 0, h: 1 }, { at: 1200, x: 10, z: 10, h: 1 }];
  assert.deepEqual(poseAt(s, 900), { x: 0, z: 0, h: 0 });
  assert.deepEqual(poseAt(s, 1050), { x: 5, z: 0, h: 0.5 });
  assert.deepEqual(poseAt(s, 1150), { x: 10, z: 5, h: 1 });
  assert.deepEqual(poseAt(s, 1500), { x: 10, z: 35, h: 1 }, '300 ms past the last sample: 250 ms of the last velocity (100 m/s along z), then held');
  assert.equal(poseAt([], 0), null);
});

test('flyY: a car whose ground drops away at a ramp end flies on under gravity and lands', async () => {
  const { flyY, FLY_G } = await import('../ecosystem/js/peers-math.js');
  const st = { y: 0, vy: 0, air: false }, dt = 1 / 60;
  // Up a ramp: ground rises 2 m over 8 m at 20 m/s (0.4 s)
  let g = 0;
  for (let t = 0; t < 0.4; t += dt) { g = 2 * (t / 0.4); flyY(st, g, dt); }
  assert.ok(!st.air && st.vy > 4, `on the ramp: vy ${st.vy.toFixed(2)} air ${st.air}`);
  // Off the end: the ground is suddenly 2 m below. The car must not snap down.
  const y1 = flyY(st, 0, dt);
  assert.ok(st.air, 'should be airborne');
  assert.ok(y1 > 1.9, `snapped down to ${y1.toFixed(2)}`);
  // It rises first, then comes down and lands on the ground, staying there
  let peak = y1, landed = -1;
  for (let i = 0; i < 200; i++) { const y = flyY(st, 0, dt); peak = Math.max(peak, y); if (!st.air && landed < 0) landed = i; }
  assert.ok(peak > 2.2, `peak ${peak.toFixed(2)}`);
  assert.ok(landed > 10 && landed < 120, `landed at step ${landed}`);
  assert.equal(st.y, 0); assert.equal(st.air, false);
  assert.equal(FLY_G, 30);
});

test('flyY: driving down a slope or standing still keeps the car on the ground', async () => {
  const { flyY } = await import('../ecosystem/js/peers-math.js');
  const st = { y: 3, vy: 0, air: false }, dt = 1 / 60;
  for (let i = 0; i < 60; i++) { const g = 3 - i * 0.02; assert.equal(flyY(st, g, dt), g); assert.equal(st.air, false); }
  // A ground step down with no upward speed (a kerb): straight onto it
  assert.equal(flyY(st, 0, dt), 0);
  // dt 0 (a paused frame) just holds the ground
  assert.equal(flyY(st, 1, 0), 1);
});

test('opacityFor: quiet cars 0.4, racers on track 0.7, everyone else 1', async () => {
  const { opacityFor } = await import('../ecosystem/js/peers-math.js');
  assert.equal(opacityFor(false, false), 1); assert.equal(opacityFor(false, true), 0.7);
  assert.equal(opacityFor(true, false), 0.4); assert.equal(opacityFor(true, true), 0.4, 'quiet wins');
});

test('pingSample: keeps the last five samples, newest last', async () => {
  const { pingSample } = await import('../ecosystem/js/peers-math.js');
  let s = [];
  for (let i = 0; i < 7; i++) s = pingSample(s, { sentAt: i, receivedAt: i + 1, serverNow: 1000 + i });
  assert.equal(s.length, 5); assert.equal(s[0].sentAt, 2); assert.equal(s[4].sentAt, 6);
  assert.deepEqual(pingSample([], { sentAt: 1, receivedAt: 2, serverNow: 3 }), [{ sentAt: 1, receivedAt: 2, serverNow: 3 }]);
});

test('poseAt: past the last sample the car carries on along its last velocity for a short while, then holds', async () => {
  const { poseAt, EXTRAP_MS } = await import('../ecosystem/js/peers-math.js');
  assert.equal(EXTRAP_MS, 250);
  const samples = [{ at: 0, x: 0, z: 0, h: 0 }, { at: 100, x: 2, z: 0, h: 0 }]; // 20 m/s along x
  assert.deepEqual(poseAt(samples, 50), { x: 1, z: 0, h: 0 });
  assert.deepEqual(poseAt(samples, 200), { x: 4, z: 0, h: 0 }, '100 ms past the last sample: 2 m further');
  assert.deepEqual(poseAt(samples, 350), { x: 7, z: 0, h: 0 }, 'at the extrapolation limit');
  assert.deepEqual(poseAt(samples, 900), { x: 7, z: 0, h: 0 }, 'beyond it: held where the extrapolation stopped');
  // A single sample, or two far apart in time (a heartbeat after a stop), never extrapolate
  assert.deepEqual(poseAt([{ at: 0, x: 5, z: 5, h: 1 }], 300), { x: 5, z: 5, h: 1 });
  assert.deepEqual(poseAt([{ at: 0, x: 0, z: 0, h: 0 }, { at: 1000, x: 2, z: 0, h: 0 }], 1100), { x: 2, z: 0, h: 0 });
});

test('renderDelay: 150 ms for a 10 Hz sender, stretched for a sparse one, capped', async () => {
  const { renderDelay } = await import('../ecosystem/js/peers-math.js');
  const every = (gap, n = 6) => Array.from({ length: n }, (_, i) => ({ at: i * gap, x: 0, z: 0, h: 0 }));
  assert.equal(renderDelay(every(100)), 150);
  assert.equal(renderDelay(every(300)), 390, '1.3 × the median gap');
  assert.equal(renderDelay(every(900)), 600, 'capped');
  assert.equal(renderDelay([]), 150); assert.equal(renderDelay(every(100, 1)), 150);
  // One late sample among regular ones does not move the median
  assert.equal(renderDelay([{ at: 0 }, { at: 100 }, { at: 200 }, { at: 700 }, { at: 800 }, { at: 900 }]), 150);
});

test('sprayDue: a remote car in the water sprays at most every 60 ms and only while it moves', () => {
  const p = {};
  assert.equal(sprayDue(p, 1000, 0.3), true, 'first time, moving');
  assert.equal(sprayDue(p, 1030, 0.3), false, 'too soon');
  assert.equal(sprayDue(p, 1070, 0.3), true, '70 ms later');
  assert.equal(sprayDue(p, 1200, 0.02), false, 'barely moved: standing in the water does not spray');
});

test('flyY: the ground jumping up under a parked or rolling car (a new ridge series) does not launch it', async () => {
  const { flyY } = await import('../ecosystem/js/peers-math.js');
  const st = { y: 0, vy: 0, air: false }, dt = 1 / 60;
  for (let i = 0; i < 30; i++) flyY(st, 0, dt);
  flyY(st, 4, dt); // the ground rose 4 m in one frame
  assert.ok(Math.abs(st.y - 4) < 1e-9 && !st.air, 'rides the new ground');
  // Then a gentle downhill at 20 m/s on a 10% slope: the car must stay on the ground, not fly off with 240 m/s of vy
  let g = 4, peak = -Infinity;
  for (let i = 0; i < 120; i++) { g -= 20 * dt * 0.1; const y = flyY(st, g, dt); peak = Math.max(peak, y - g); }
  assert.ok(peak < 0.3, `rose ${peak.toFixed(2)} m above the ground`);
});

test('hi without storage: a throwing storage getter gives no device field, and the hi is still built', () => {
  const blocked = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
  assert.equal(safeDevice(() => 'x'.repeat(32), blocked), null, 'the global itself throws');
  assert.equal(safeDevice(() => { throw new Error('quota'); }, () => ({})), null, 'the token read throws');
  assert.equal(safeDevice(() => 'a'.repeat(32), () => ({})), 'a'.repeat(32));
  const hi = hiMessage({ name: 'Nova', zone: 'hub', owner: null, device: safeDevice(() => 'x', blocked) });
  assert.deepEqual(hi, { t: 'hi', v: 1, name: 'Nova', zone: 'hub', raceTracks: true });
  assert.ok(!('device' in hi) && !('owner' in hi));
  assert.deepEqual(hiMessage({ name: '', zone: 'realfi-v1', owner: 'o', device: 'd' }), { t: 'hi', v: 1, name: undefined, zone: 'realfi-v1', device: 'd', owner: 'o', raceTracks: true });
});

test('hi says this page knows about race tracks (raceTracks: true), so the room sends it races on every track', () => {
  const hi = hiMessage({ name: 'Nova', zone: 'hub' });
  assert.equal(hi.raceTracks, true);
  const big = hiMessage({ name: 'x'.repeat(20), zone: 'lagoon-v2', owner: 'o'.repeat(48), device: 'd'.repeat(32), car: 3 });
  assert.ok(JSON.stringify(big).length < 256, `a full hi fits the room's 256-byte frame (${JSON.stringify(big).length})`);
});
