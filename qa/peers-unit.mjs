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
  assert.deepEqual([1, 2, 5, 9].map((n) => backoff(n)), [2000, 4000, 30000, 30000]);
  // the first reconnect is spread over 0.5 to 3 s, so a room restart does not bring everyone back in the same second (review M9)
  assert.equal(backoff(0, () => 0), 500); assert.equal(backoff(0, () => 0.999999), 2999); assert.equal(backoff(0, () => 0.5), 1750);
  for (let i = 0; i < 200; i++) { const d = backoff(0); assert.ok(d >= 500 && d < 3000, String(d)); }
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
  assert.deepEqual(hi, { t: 'hi', v: 1, name: 'Nova', zone: 'hub', raceTracks: true, near: true, batch: true });
  assert.ok(!('device' in hi) && !('owner' in hi));
  assert.deepEqual(hiMessage({ name: '', zone: 'realfi-v1', owner: 'o', device: 'd' }), { t: 'hi', v: 1, name: undefined, zone: 'realfi-v1', device: 'd', owner: 'o', raceTracks: true, near: true, batch: true });
});

test('hi says this page knows about race tracks (raceTracks: true), so the room sends it races on every track', () => {
  const hi = hiMessage({ name: 'Nova', zone: 'hub' });
  assert.equal(hi.raceTracks, true);
  const big = hiMessage({ name: 'x'.repeat(20), zone: 'lagoon-v2', owner: 'o'.repeat(48), device: 'd'.repeat(32), car: 3 });
  assert.ok(JSON.stringify(big).length < 256, `a full hi fits the room's 256-byte frame (${JSON.stringify(big).length})`);
});

// ── Other visitors at a bridge deck (Circuito Enzo Task 7) ──────────────────────────────────────────────────────────────
// A visitor's car is drawn as peers.js peersTick draws it: the samples it has heard so far (the last 12, stamped on arrival),
// the pose renderDelay behind now, its level (peerLevel, from the `l` its poses carry, else by continuity), its ground and
// flyY, at 60 Hz. The stream runs along one arm of the figure 8 fixture through the crossing.
const PEER_SPEED = 24;
async function peerRun({ arm, from = -70, to = 70, gap = null, jitter = null, sendL = false, start = null }) {
  const T = await import('../ecosystem/js/terrain.js');
  const { figure8World } = await import('./fixtures/figure8-world.mjs');
  const { onFootprint } = await import('../ecosystem/js/overpass-math.js');
  const { peerLevel, sentLevel, poseAt, renderDelay, flyY } = await import('../ecosystem/js/peers-math.js');
  const { track, deck } = await figure8World();
  const s0 = arm === 'over' ? deck.sOver : deck.sUnder;
  // What the room sends: a pose every 100 ms from `from` to `to` m about the crossing, none inside `gap` [a, b] (m), the pair
  // of samples at `jitter` m knocked 0.8 m either side of the line and arriving 10 ms apart
  const sent = [];
  for (let t = 0, d = start ?? from; d <= to; t += 100, d += PEER_SPEED * 0.1) {
    if (gap && d > gap[0] && d < gap[1]) continue;
    const p = track.at(s0 + d), h = Math.atan2(-p.fx, -p.fz);
    let x = p.x, z = p.z, at = t;
    const k = jitter === null ? -1 : Math.round((d - jitter) / (PEER_SPEED * 0.1));
    if (k === 0 || k === 1) { const side = k ? -0.8 : 0.8; x += p.rx * side; z += p.rz * side; at = k ? t - 90 : t; }
    const sample = { at, x, z, h };
    if (sendL && onFootprint(deck, x, z) && arm === 'over') sample.l = 1; // a new page sends l only when it is 1, on the deck
    sent.push(sample);
  }
  const lookups = { deckAt: T.deckAt, bankLevel: T.bankLevel };
  const peer = { samples: [], fly: null, lv: null }, frames = [];
  let next = 0;
  const end = sent.at(-1).at + 600;
  for (let now = 0; now <= end; now += 1000 / 60) {
    while (next < sent.length && sent[next].at <= now) { peer.samples.push(sent[next++]); if (peer.samples.length > 12) peer.samples.shift(); }
    const t = now - renderDelay(peer.samples), pose = poseAt(peer.samples, t);
    if (!pose) continue;
    peer.lv ||= { level: 0, on: false, x: 0, z: 0, seen: false };
    const level = peerLevel(peer.lv, pose.x, pose.z, sentLevel(peer.samples, t), peer.fly, lookups);
    const g = T.groundHeight(pose.x, pose.z, level);
    peer.fly ||= { y: g, vy: 0, air: false };
    frames.push({ now, x: pose.x, z: pose.z, level, on: onFootprint(deck, pose.x, pose.z), y: flyY(peer.fly, g, 1 / 60) });
  }
  const { restoreHub } = await import('./fixtures/figure8-world.mjs');
  restoreHub();
  return { frames, deck };
}
const levelsOnDeck = (frames) => frames.filter((f) => f.on).map((f) => f.level);

test('a visitor with no l who climbed the embankment stays on level 1 for every frame over the deck, through a quiet gap and a jittery pair', async () => {
  const { frames, deck } = await peerRun({ arm: 'over', gap: [-20, 5], jitter: 7 });
  const on = levelsOnDeck(frames);
  assert.ok(on.length >= 8, `${on.length} frames on the footprint`);
  assert.deepEqual([...new Set(on)], [1], 'level 1 on every frame on the footprint');
  for (const f of frames.filter((f) => f.on)) assert.ok(Math.abs(f.y - deck.deckY) < 0.15, `drawn on the deck: y ${f.y.toFixed(2)}`);
});

test('a visitor with no l crossing under the deck stays on level 0 for every frame, through a quiet gap and a jittery pair', async () => {
  const { frames, deck } = await peerRun({ arm: 'under', gap: [-12, 2], jitter: 3 });
  const on = levelsOnDeck(frames);
  assert.ok(on.length >= 8, `${on.length} frames on the footprint`);
  assert.deepEqual([...new Set(on)], [0], 'level 0 on every frame on the footprint');
  for (const f of frames.filter((f) => f.on)) assert.ok(f.y < deck.deckY - 3, `drawn under the deck: y ${f.y.toFixed(2)}`);
});

test('a visitor with no l first seen on the footprint is on level 0; one whose poses carry l: 1 is on the deck from its first frame', async () => {
  const quiet = await peerRun({ arm: 'over', start: 0 });
  assert.equal(quiet.frames[0].on, true, 'first drawn on the footprint');
  assert.deepEqual([...new Set(levelsOnDeck(quiet.frames))], [0]);
  const told = await peerRun({ arm: 'over', start: 0, sendL: true });
  assert.deepEqual([...new Set(levelsOnDeck(told.frames))], [1]);
  const climbed = await peerRun({ arm: 'over', sendL: true, gap: [-20, 5], jitter: 7 });
  assert.deepEqual([...new Set(levelsOnDeck(climbed.frames))], [1]);
});

test('sentLevel: 1 when either sample about the drawn moment carries l: 1, else 0', async () => {
  const { sentLevel } = await import('../ecosystem/js/peers-math.js');
  const s = [{ at: 0, x: 0, z: 0, h: 0 }, { at: 100, x: 1, z: 0, h: 0, l: 1 }, { at: 200, x: 2, z: 0, h: 0, l: 1 }, { at: 300, x: 3, z: 0, h: 0 }];
  assert.deepEqual([-10, 50, 150, 250, 400].map((t) => sentLevel(s, t)), [0, 1, 1, 1, 1]);
  assert.equal(sentLevel(s.slice(3), 400), 0); assert.equal(sentLevel([], 0), 0);
});

// ── A crowded room (13 Nov 2026): the room sends each visitor its nearest movers and names the ones it stops sending in `o` ──
test('takeSnapshot: rows add samples as before; a car named in o is put away, and its next row starts it afresh', async () => {
  const { takeSnapshot } = await import('../ecosystem/js/peers-math.js');
  const mk = (id, zone = 'hub') => ({ id, zone, samples: [{ at: 0, x: 0, z: 0, h: 0 }], lastSeen: 0, fly: { y: 1 }, lv: { level: 0 } });
  const peers = new Map([['a', mk('a')], ['b', mk('b')], ['v', mk('v', 'lagoon-v2')]]);
  takeSnapshot(peers, { t: 's', now: 1, p: [['a', 5, 6, 0.5, 3, 0], ['b', 1, 1, 0, 3, 1, 1], ['v', 9, 9, 0, 3, 0], ['me', 0, 0, 0, 0, 0]] }, 'hub', 100);
  assert.deepEqual(peers.get('a').samples.at(-1), { at: 100, x: 5, z: 6, h: 0.5 }); assert.equal(peers.get('a').samples.length, 2); assert.equal(peers.get('a').lastSeen, 100);
  assert.deepEqual(peers.get('b').samples, [{ at: 100, x: 1, z: 1, h: 0, l: 1 }], 'a teleport snaps');
  assert.equal(peers.get('v').samples.length, 1, 'another zone: ignored');
  // the room stops sending b: it is put away at once, not left frozen where it was last heard
  takeSnapshot(peers, { t: 's', now: 2, p: [['a', 6, 6, 0.5, 3, 0]], o: ['b', 'nobody'] }, 'hub', 200);
  assert.equal(peers.get('b').away, true); assert.equal(peers.get('a').away, undefined);
  assert.equal(peers.has('nobody'), false);
  // b comes back into range: one fresh sample, no slide from where it was last seen
  takeSnapshot(peers, { t: 's', now: 3, p: [['b', 80, 80, 1, 3, 0]] }, 'hub', 300);
  const b = peers.get('b');
  assert.equal(b.away, false); assert.deepEqual(b.samples, [{ at: 300, x: 80, z: 80, h: 1 }]); assert.equal(b.fly, null); assert.equal(b.lv, null); assert.equal(b.lastSeen, 300);
  // a snapshot with no o (every room before this one) changes nothing about away
  takeSnapshot(peers, { t: 's', now: 4 }, 'hub', 400);
  assert.equal(peers.get('a').samples.length, 3);
});

// ── The load-test room (13 Nov 2026): ?room=load in the address and #lk=<16 hex> in the fragment, kept for the tab ──
test('loadKey: the room only with ?room=load and a 16 hex key from the fragment or the tab; roomUrl adds them to the socket address', async () => {
  const { loadKey, roomUrl, LOAD_KEY_STORE } = await import('../ecosystem/js/peers-math.js');
  const K = '0123456789abcdef';
  assert.equal(LOAD_KEY_STORE, 'eco-load-key');
  assert.deepEqual(loadKey('?room=load', '#lk=' + K, null), { key: K, hash: '' });
  assert.deepEqual(loadKey('?track=enzo&enzo=1&room=load', `#key=fedcba9876543210&lk=${K}`, null), { key: K, hash: '#key=fedcba9876543210' }, 'beside the preview key');
  assert.deepEqual(loadKey('?room=load', '', K), { key: K, hash: null }, 'from the tab, nothing to take from the address');
  for (const [search, hash, stored] of [['', '#lk=' + K, null], ['?room=main', '#lk=' + K, K], ['?room=load', '#lk=XYZ', null], ['?room=load', '#lk=' + K.slice(1), 'nope'], ['?room=load', '#key=' + K, null], ['?room=loads', '#lk=' + K, null]])
    assert.equal(loadKey(search, hash, stored), null, `${search} ${hash} ${stored}`);
  // with the Enzo preview link: ?track=enzo&enzo=1&room=load#key=<preview>&lk=<load>, the preview key taken first (runner.js),
  // then the load key (peers.js initPeers), in either order in the fragment
  const { takeKey } = await import('../ecosystem/js/race-post.js');
  const P = 'fedcba9876543210';
  for (const h of [`#key=${P}&lk=${K}`, `#lk=${K}&key=${P}`]) {
    const t = takeKey(h);
    assert.equal(t.key, P);
    assert.deepEqual(loadKey('?track=enzo&enzo=1&room=load', t.hash, null), { key: K, hash: '' }, h);
  }
  const WS = 'wss://copilot-world.benryan.workers.dev/ws';
  assert.equal(roomUrl(WS, null), WS, 'no key: exactly the address the page builds today');
  assert.equal(roomUrl(WS, K), `${WS}?room=load&key=${K}`);
  assert.equal(roomUrl('ws://127.0.0.1:8787/ws?x=1', K), `ws://127.0.0.1:8787/ws?x=1&room=load&key=${K}`);
});

// ── Review fixes (13 Nov 2026) ──
test('hiMessage says near: this page puts away the cars a crowded room names in o, so the room may send it the cut (M1)', async () => {
  const { hiMessage } = await import('../ecosystem/js/peers-math.js');
  assert.equal(hiMessage({ name: 'Nova', zone: 'hub' }).near, true);
});

test('peerGone: a car named in o fades for 300 ms, then is put away; a quiet one only after GONE_MS; a pinned stand-in never (M5)', async () => {
  const { peerGone, peerQuiet, AWAY_MS, GONE_MS, QUIET_MS, takeSnapshot } = await import('../ecosystem/js/peers-math.js');
  assert.equal(AWAY_MS, 300);
  const peers = new Map([['b', { id: 'b', zone: 'hub', samples: [{ at: 0, x: 0, z: 0, h: 0 }], lastSeen: 1000 }]]);
  takeSnapshot(peers, { t: 's', now: 1, p: [], o: ['b'] }, 'hub', 1000);
  const b = peers.get('b');
  assert.equal(b.awayAt, 1000);
  assert.equal(peerGone(b, 1000), false, 'still drawn'); assert.equal(peerQuiet(b, 1000), true, 'and faded at once');
  assert.equal(peerGone(b, 1299), false); assert.equal(peerGone(b, 1301), true, 'then put away');
  takeSnapshot(peers, { t: 's', now: 2, p: [['b', 1, 1, 0, 3, 0]] }, 'hub', 2000);
  assert.equal(peerGone(b, 2000), false); assert.equal(peerQuiet(b, 2000), false, 'back: solid again');
  assert.equal(peerQuiet(b, 2000 + QUIET_MS + 1), true); assert.equal(peerGone(b, 2000 + GONE_MS + 1), true);
  assert.equal(peerGone({ ...b, pinned: true }, 2000 + GONE_MS + 1), false);
});

test('socketPlan: a plain address builds exactly WS_DEFAULT and asks for no load room; ?ws= only on a local host (M6)', async () => {
  const { socketPlan, WS_DEFAULT } = await import('../ecosystem/js/peers-math.js');
  const K = '0123456789abcdef';
  const loc = (href) => { const u = new URL(href); return { hostname: u.hostname, search: u.search, hash: u.hash }; };
  assert.equal(WS_DEFAULT, 'wss://copilot-world.benryan.workers.dev/ws');
  assert.deepEqual(socketPlan(loc('https://strikedrive.xyz/'), null), { url: WS_DEFAULT, load: null });
  assert.deepEqual(socketPlan(loc('https://strikedrive.xyz/?track=enzo&enzo=1#key=fedcba9876543210'), K), { url: WS_DEFAULT, load: null }, 'a held load key without room=load is ignored');
  assert.deepEqual(socketPlan(loc('https://strikedrive.xyz/?ws=ws://evil/ws'), null), { url: WS_DEFAULT, load: null });
  assert.deepEqual(socketPlan(loc('http://localhost:8766/?ws=ws://localhost:8787/ws'), null), { url: 'ws://localhost:8787/ws', load: null });
  assert.deepEqual(socketPlan(loc(`https://strikedrive.xyz/?room=load#lk=${K}`), null), { url: `${WS_DEFAULT}?room=load&key=${K}`, load: { key: K, hash: '' } });
  assert.equal(socketPlan(loc('https://strikedrive.xyz/'), null, 'wss://given/ws').url, 'wss://given/ws');
});

test('loadRoomClose: in the load room, two closes with no ok in between and the key is refused: stop, never the main room (M2)', async () => {
  const { loadRoomClose } = await import('../ecosystem/js/peers-math.js');
  assert.deepEqual(loadRoomClose({ load: false, gotOk: false, fails: 0 }), { fails: 0, refused: false }, 'not the load room: nothing changes');
  assert.deepEqual(loadRoomClose({ load: true, gotOk: false, fails: 0 }), { fails: 1, refused: false });
  assert.deepEqual(loadRoomClose({ load: true, gotOk: false, fails: 1 }), { fails: 2, refused: true });
  assert.deepEqual(loadRoomClose({ load: true, gotOk: true, fails: 1 }), { fails: 0, refused: false }, 'it was in: a later drop is a reconnect');
});

// ── After the Cloudflare run (13 Nov 2026): a sample is timed when its pose was made, not when its snapshot arrived ──
test('takeSnapshot: with a clock offset, a row with an age is stamped at the room time minus its age, in the page clock; clamped to arrival and arrival minus 500 ms; kept in order', async () => {
  const { takeSnapshot } = await import('../ecosystem/js/peers-math.js');
  const mk = () => new Map([['a', { id: 'a', zone: 'hub', samples: [], lastSeen: 0 }]]);
  // offset: server = page + 5000. The snapshot left the room at server 15_100; the pose waited 60 ms there
  let peers = mk();
  takeSnapshot(peers, { t: 's', now: 15_100, p: [['a', 1, 2, 0, 30, 0, 0, 60]] }, 'hub', 10_200, 5000);
  assert.equal(peers.get('a').samples[0].at, 10_040, 'server 15_040 is page 10_040');
  // no offset yet: arrival time, as before
  peers = mk();
  takeSnapshot(peers, { t: 's', now: 15_100, p: [['a', 1, 2, 0, 30, 0, 0, 60]] }, 'hub', 10_200, null);
  assert.equal(peers.get('a').samples[0].at, 10_200);
  // a row from an old room (six or seven fields): arrival time
  peers = mk();
  takeSnapshot(peers, { t: 's', now: 15_100, p: [['a', 1, 2, 0, 30, 0, 1]] }, 'hub', 10_200, 5000);
  assert.deepEqual(peers.get('a').samples[0], { at: 10_200, x: 1, z: 2, h: 0, l: 1 });
  // a bad offset: never later than arrival, never earlier than arrival minus 500 ms
  peers = mk();
  takeSnapshot(peers, { t: 's', now: 15_100, p: [['a', 1, 2, 0, 30, 0, 0, 0]] }, 'hub', 10_200, -9000);
  assert.equal(peers.get('a').samples[0].at, 10_200);
  takeSnapshot(peers, { t: 's', now: 15_200, p: [['a', 2, 2, 0, 30, 0, 0, 0]] }, 'hub', 10_300, 99_000);
  assert.deepEqual(peers.get('a').samples.map((x) => [x.at, x.x]), [[10_200, 2]], 'clamped to 9_800, before the sample before it: it replaces that one');
  // in order: a sample is never stamped before the one before it
  peers = mk();
  takeSnapshot(peers, { t: 's', now: 15_100, p: [['a', 1, 2, 0, 30, 0, 0, 0]] }, 'hub', 10_200, 5000);
  takeSnapshot(peers, { t: 's', now: 15_150, p: [['a', 2, 2, 0, 30, 0, 0, 99]] }, 'hub', 10_220, 5000);
  const s = peers.get('a').samples;
  assert.deepEqual(s.map((x) => [x.at, x.x]), [[10_100, 2]], 'out of order: the newer position replaces the last, never a millisecond after it');
  assert.equal(peers.get('a').lastSeen, 10_220, 'lastSeen stays the arrival time');
});

test('takeSnapshot: a sample that cannot land after the last one replaces it, never 1 ms after it (after-run review I-B)', async () => {
  const { takeSnapshot } = await import('../ecosystem/js/peers-math.js');
  const peers = new Map([['a', { id: 'a', zone: 'hub', samples: [], lastSeen: 0 }]]);
  // two snapshots handled in the same millisecond after a stall; the second pose's stamp clamps to arrival, which is the last's
  takeSnapshot(peers, { t: 's', now: 15_100, p: [['a', 1, 0, 0, 30, 0, 0, 0]] }, 'hub', 10_000, 5000);
  takeSnapshot(peers, { t: 's', now: 15_200, p: [['a', 4, 0, 0, 30, 0, 0, 0]] }, 'hub', 10_000, 5000);
  const s = peers.get('a').samples;
  assert.equal(s.length, 1, 'replaced'); assert.deepEqual(s[0], { at: 10_000, x: 4, z: 0, h: 0 });
  // a teleport still snaps
  takeSnapshot(peers, { t: 's', now: 15_300, p: [['a', 90, 0, 0, 30, 1, 0, 0]] }, 'hub', 10_000, 5000);
  assert.deepEqual(peers.get('a').samples.map((x) => x.x), [90]);
});

test('poseAt: never carries on from two samples less than 20 ms apart (holds the last)', async () => {
  const { poseAt } = await import('../ecosystem/js/peers-math.js');
  const s = [{ at: 1000, x: 0, z: 0, h: 0 }, { at: 1001, x: 3, z: 0, h: 0 }];
  assert.deepEqual(poseAt(s, 1200), { x: 3, z: 0, h: 0 }, '1 ms apart: no 3 km/s dead reckoning');
  assert.deepEqual(poseAt([{ at: 1000, x: 0, z: 0, h: 0 }, { at: 1019, x: 0.6, z: 0, h: 0 }], 1100), { x: 0.6, z: 0, h: 0 });
  assert.deepEqual(poseAt([{ at: 1000, x: 0, z: 0, h: 0 }, { at: 1020, x: 0.6, z: 0, h: 0 }], 1040), { x: 1.2, z: 0, h: 0 }, '20 ms: carries on as before');
});

// ── Joins and leaves gathered (13 Nov 2026, room R-I2): the room sends a page that says batch one roster frame per flush ──
test('hiMessage says batch; rosterLists reads a roster frame, ignoring anything malformed', async () => {
  const { hiMessage, rosterLists } = await import('../ecosystem/js/peers-math.js');
  assert.equal(hiMessage({ name: 'Nova', zone: 'hub' }).batch, true);
  assert.deepEqual(rosterLists({ t: 'roster', join: [{ id: 'a', name: 'A', colour: '#fff', zone: 'hub' }, { name: 'no id' }, null], leave: ['b', 7, 'c'] }),
    { join: [{ id: 'a', name: 'A', colour: '#fff', zone: 'hub' }], leave: ['b', 'c'] });
  assert.deepEqual(rosterLists({ t: 'roster' }), { join: [], leave: [] });
  assert.deepEqual(rosterLists({ t: 'roster', join: 'x', leave: {} }), { join: [], leave: [] });
});

test('review RF-I2: rosterLists leaves out this page\'s own id, so it is never told that it just arrived', async () => {
  const { rosterLists } = await import('../ecosystem/js/peers-math.js');
  const m = { t: 'roster', join: [{ id: 'me', name: 'Me' }, { id: 'a', name: 'A' }] };
  assert.deepEqual(rosterLists(m, 'me').join.map((p) => p.id), ['a']);
  assert.deepEqual(rosterLists({ t: 'roster', join: [{ id: 'me', name: 'Me' }] }, 'me').join, []);
});

// ── Other drivers: Show or Hide (13 Nov 2026) ──
test('othersPref reads the stored choice (Show by default, Hide only when saved), and othersShown shows them in a live race', async () => {
  const { othersPref, othersShown, OTHERS_KEY } = await import('../ecosystem/js/peers-math.js');
  assert.equal(OTHERS_KEY, 'eco-others');
  assert.equal(othersPref(() => ({ getItem: () => null })), 'show');
  assert.equal(othersPref(() => ({ getItem: () => 'hide' })), 'hide');
  assert.equal(othersPref(() => ({ getItem: () => 'junk' })), 'show');
  assert.equal(othersPref(() => { throw new Error('blocked'); }), 'show', 'blocked storage: show');
  assert.equal(othersShown('show', false), true); assert.equal(othersShown('hide', false), false); assert.equal(othersShown('hide', true), true, 'a live race shows them');
});

test('hiMessage says others: false only when the other drivers are hidden', async () => {
  const { hiMessage } = await import('../ecosystem/js/peers-math.js');
  assert.equal('others' in hiMessage({ name: 'N', zone: 'hub' }), false);
  assert.equal('others' in hiMessage({ name: 'N', zone: 'hub', others: true }), false);
  assert.equal(hiMessage({ name: 'N', zone: 'hub', others: false }).others, false);
});

test('round two: the hide toggle sends at most one state per 500 ms and always the last one, so page and room agree', async () => {
  const { latestSender } = await import('../ecosystem/js/peers-math.js');
  let t = 0; const sent = [], timers = [];
  const s = latestSender((v) => sent.push(v), { gapMs: 500, now: () => t, later: (f, ms) => timers.push({ f, at: t + ms }) });
  s.reset(true); // the hi said shown
  t = 0; s.set(false); t = 100; s.set(true); t = 200; s.set(false); t = 300; s.set(true);
  assert.deepEqual(sent, [false], 'the first goes at once; the rest wait');
  for (const x of timers.splice(0)) { t = x.at; x.f(); }
  assert.deepEqual(sent, [false, true], 'the last one goes when the gap allows');
  t = 2000; s.set(false); t = 2100; s.set(true);
  for (const x of timers.splice(0)) { t = x.at; x.f(); }
  assert.deepEqual(sent, [false, true, false, true], 'the last click wins');
  t = 4000; s.set(false); t = 4100; s.set(true); t = 4200; s.set(false);
  for (const x of timers.splice(0)) { t = x.at; x.f(); }
  assert.deepEqual(sent, [false, true, false, true, false], 'back where the room was by the time the gap ends: nothing more to send');
});

test('round two: a ping carries the last pong\'s room time and how long the page held it, so the room can time the loop', async () => {
  const { pingMessage } = await import('../ecosystem/js/peers-math.js');
  assert.deepEqual(pingMessage(5000, null, 5000), { t: 'ping', echo: 5000 });
  assert.deepEqual(pingMessage(15_000, { now: 1_234_567, at: 5120.4 }, 15_000), { t: 'ping', echo: 15_000, back: 1_234_567, held: 9880 });
});
