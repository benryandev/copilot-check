// Pure parts of live racing (no three.js, no DOM): node --test qa/race-live-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { gridSlot, positionLine, countdownText, clockOffset, raceErrNote, celebrationNote } from '../ecosystem/js/race-live-math.js';

test('gridSlot: two staggered columns 3 m apart from 14 m behind the line, host on the left', () => {
  assert.deepEqual(gridSlot(1), { back: 14, v: -1.6 });
  assert.deepEqual(gridSlot(2), { back: 14, v: 1.6 });
  assert.deepEqual(gridSlot(3), { back: 17, v: -1.6 });
  assert.deepEqual(gridSlot(4), { back: 17, v: 1.6 });
  assert.deepEqual(gridSlot(8), { back: 23, v: 1.6 });
});

test('positionLine: position of n, the gap to the car ahead when both are at the same mark, dead heats, nothing for a spectator', () => {
  const order = [
    { id: 'a', cp: 5, at: 24000, fin: true, pos: 1 },
    { id: 'b', cp: 5, at: 24080, fin: true, pos: 1 },
    { id: 'c', cp: 3, at: 15000, fin: false, pos: 3 },
    { id: 'd', cp: 3, at: 15400, fin: false, pos: 4 },
    { id: 'e', cp: 2, at: 14000, fin: false, pos: 5 },
  ];
  assert.equal(positionLine(order, 'a'), 'Dead heat · P1 of 5');
  assert.equal(positionLine(order, 'b'), 'Dead heat · P1 of 5');
  assert.equal(positionLine(order, 'c'), 'P3 of 5', 'the car ahead has finished: no comparable mark');
  assert.equal(positionLine(order, 'd'), 'P4 of 5 · +0.4 s', 'same checkpoint as the car ahead: the gap there');
  assert.equal(positionLine(order, 'e'), 'P5 of 5', 'a checkpoint behind: no gap');
  assert.equal(positionLine(order, 'zz'), null);
  assert.equal(positionLine([], 'a'), null);
  assert.equal(positionLine([{ id: 'a', cp: 0, at: null, fin: false, pos: 1 }, { id: 'b', cp: 0, at: null, fin: false, pos: 2 }], 'b'), 'P2 of 2');
  assert.equal(positionLine([{ id: 'a', cp: 5, at: 24000, fin: true, pos: 1 }, { id: 'b', cp: 5, at: 24350, fin: true, pos: 2 }], 'b'), 'P2 of 2 · +0.4 s');
});

test('countdownText: 3, 2, 1 in the three seconds before, Go for a second after, nothing otherwise', () => {
  const s = 100_000;
  assert.equal(countdownText(s, s - 3500), null);
  assert.equal(countdownText(s, s - 2500), '3');
  assert.equal(countdownText(s, s - 1500), '2');
  assert.equal(countdownText(s, s - 200), '1');
  assert.equal(countdownText(s, s + 200), 'Go');
  assert.equal(countdownText(s, s + 1500), null);
});

test('clockOffset: the median of server-minus-local estimates, half the round trip allowed for; 0 with none', () => {
  assert.equal(clockOffset([]), 0);
  // local clock reads 1000 when sent, 1100 when the pong arrives; the server said 51050 → offset ≈ 50000
  assert.equal(clockOffset([{ sentAt: 1000, receivedAt: 1100, serverNow: 51050 }]), 50000);
  const samples = [
    { sentAt: 0, receivedAt: 100, serverNow: 50050 },
    { sentAt: 1000, receivedAt: 1400, serverNow: 51800 }, // a slow one: 51800 - 1200 = 50600
    { sentAt: 2000, receivedAt: 2100, serverNow: 52040 },
  ];
  assert.equal(clockOffset(samples), 50000, 'the median ignores the slow one'); // estimates 50000, 50600, 49990 → median 50000
});

test('raceErrNote: a race asked for away from the Raceway shows the room\'s why for 4 s; other errors are not its business', () => {
  assert.deepEqual(raceErrNote({ t: 'err', error: 'race_zone', why: 'Live races run at the Raceway for now' }), { text: 'Live races run at the Raceway for now', ms: 4000 });
  assert.deepEqual(raceErrNote({ t: 'err', error: 'race_zone' }), { text: 'Live races run at the Raceway for now', ms: 4000 }, 'an old room without why: the same words');
  assert.equal(raceErrNote({ t: 'err', error: 'race_zone', why: 'x'.repeat(200) }).text.length, 120, 'the room\'s text is capped');
  assert.equal(raceErrNote({ t: 'err', error: 'race_full' }), null);
  assert.equal(raceErrNote({ t: 'err', error: 'dup', why: 'This device is driving in another tab' }), null);
  assert.equal(raceErrNote(null), null);
});

test('the record note names the venue, and the hub keeps "the Raceway"', () => {
  const rec = { name: 'Ana', ms: 30120 }, t = '0:30.120';
  assert.equal(celebrationNote(rec, true, t), "You're #1 on the Raceway with 0:30.120");
  assert.equal(celebrationNote(rec, false, t), 'Ana just took #1 on the Raceway with 0:30.120');
  assert.equal(celebrationNote(rec, true, t, 'The Lagoon'), "You're #1 on The Lagoon with 0:30.120");
  assert.equal(celebrationNote(rec, false, t, 'The Lagoon'), 'Ana just took #1 on The Lagoon with 0:30.120');
  assert.equal(celebrationNote({ ...rec, trackName: 'Elsewhere' }, false, t, 'The Lagoon'), 'Ana set a new record on Elsewhere with 0:30.120');
  for (const n of [celebrationNote(rec, true, t, 'The Lagoon'), celebrationNote(rec, false, t)]) assert.ok(!/[:;\u2013\u2014-]/.test(n.replace(/\d:\d\d\.\d{3}/, '')), 'no colon, semicolon or dash in the sentence');
});

// ── Live races on any track (7 Nov 2026): a race carries its track and everyone goes to it ──
import { LIVE_TRACKS, liveTrackOf, raceTrackHere, placeName, inviteText, gridNote, gridPlacement } from '../ecosystem/js/race-live-math.js';
import * as T from '../ecosystem/js/terrain.js';

test('the live race tracks are RealFi, the Lagoon and Circuito Enzo, as the room has them; a race with no track is RealFi (an older room)', () => {
  assert.deepEqual([...LIVE_TRACKS], ['realfi-v1', 'lagoon-v3', 'enzo-v1']); assert.ok(Object.isFrozen(LIVE_TRACKS));
  assert.equal(liveTrackOf({ track: 'lagoon-v3' }), 'lagoon-v3');
  assert.equal(liveTrackOf({ track: 'realfi-v1' }), 'realfi-v1');
  for (const m of [{}, { track: '' }, { track: 7 }, { track: null }, null]) assert.equal(liveTrackOf(m), 'realfi-v1', JSON.stringify(m));
  assert.equal(liveTrackOf({ track: 'future-v1' }), 'future-v1', 'a track this page may not have is kept: toGrid refuses it');
});

test('the Race button shows only on a race track that is the active one; between tracks it hides', () => {
  assert.equal(raceTrackHere({ here: 'realfi-v1', active: 'realfi-v1' }), 'realfi-v1');
  assert.equal(raceTrackHere({ here: 'lagoon-v3', active: 'lagoon-v3' }), 'lagoon-v3');
  assert.equal(raceTrackHere({ here: null, active: 'realfi-v1' }), null, 'the road or a district');
  assert.equal(raceTrackHere({ here: null, active: 'lagoon-v3' }), null);
  assert.equal(raceTrackHere({ here: 'lagoon-v3', active: 'realfi-v1' }), null, 'onto another track with a lap running: hidden until it switches');
  assert.equal(raceTrackHere({ here: 'future-v1', active: 'future-v1' }), null, 'a track the room does not race');
});

test('the invite and the grid note name the track by its display name', () => {
  assert.equal(placeName('The Lagoon'), 'The Lagoon'); assert.equal(placeName('RealFi Raceway'), 'the RealFi Raceway'); assert.equal(placeName(null), 'the Raceway');
  assert.equal(inviteText('Ben', 'The Lagoon'), 'Ben started a race on The Lagoon. 20\u00a0s to the grid.');
  assert.equal(inviteText('Juno', 'RealFi Raceway'), 'Juno started a race on the RealFi Raceway. 20\u00a0s to the grid.');
  assert.equal(gridNote(2, 18, 'The Lagoon'), 'On the grid at The Lagoon, slot 2. Go in 18 s');
  assert.equal(gridNote(1, 20, 'RealFi Raceway'), 'On the grid at the RealFi Raceway, slot 1. Go in 20 s');
  for (const n of [inviteText('Ben', 'The Lagoon'), gridNote(2, 18, 'The Lagoon')]) assert.ok(!/[:;–—-]/.test(n), 'no colon, semicolon or dash in the sentence');
});

test('raceErrNote: a race asked for on a track the room does not race shows the room\'s why', () => {
  assert.deepEqual(raceErrNote({ t: 'err', error: 'race_track', why: 'Live races run on the RealFi Raceway and The Lagoon' }), { text: 'Live races run on the RealFi Raceway and The Lagoon', ms: 4000 });
  assert.deepEqual(raceErrNote({ t: 'err', error: 'race_track' }), { text: 'Drive onto a race track to start a race', ms: 4000 });
});

test('gridPlacement: a Lagoon race makes the Lagoon the active track and puts the car on its grid slot; RealFi likewise', () => {
  const terrain = { activeId: () => T.trackDef()?.id ?? null, setActive: T.setActiveTrack, at: T.trackAt, len: () => T.trackLen };
  try {
    T.setActiveTrack('realfi-v1');
    for (const [track, k] of [['lagoon-v3', 2], ['realfi-v1', 1], ['realfi-v1', 3]]) {
      const before = T.trackDef().id;
      const at = gridPlacement(track, k, terrain);
      assert.equal(T.trackDef().id, track, `${track}: the active track`);
      assert.equal(at.switched, before !== track, `${track}: switched only when it was not already active`);
      const g = gridSlot(k), p = T.trackAt(T.trackLen - g.back);
      assert.ok(Math.hypot(at.x - (p.x + p.rx * g.v), at.z - (p.z + p.rz * g.v)) < 1e-9, `${track}: on slot ${k}`);
      assert.equal(at.heading, Math.atan2(-p.fx, -p.fz));
      assert.equal(at.s, T.trackLen - g.back, `${track}: the slot's lap distance, for its level at a bridge deck (terrain.js placeLevel)`);
      const line = T.gatesOf(track)[0];
      assert.ok(Math.hypot(at.x - line.x, at.z - line.z) < 30, `${track}: behind its own start line`);
      assert.equal(T.racewayOf(at.x, at.z), track, `${track}: inside its own raceway`);
    }
    assert.equal(gridPlacement('future-v1', 1, terrain), null, 'a track this world does not have: nowhere, nothing moved');
    assert.equal(T.trackDef().id, 'realfi-v1');
  } finally { T.setActiveTrack('realfi-v1'); }
});

test('the Who\'s here sheet names the track a race would start on beside its button (the label stays short for 360)', async () => {
  const { startHint } = await import('../ecosystem/js/race-live-math.js');
  assert.equal(startHint('The Lagoon'), 'On The Lagoon. 20\u00a0s to the grid, up to 8\u00a0cars, lap times still count for the leaderboard.');
  assert.equal(startHint('RealFi Raceway'), 'On the RealFi Raceway. 20\u00a0s to the grid, up to 8\u00a0cars, lap times still count for the leaderboard.');
  assert.equal(startHint(null), '20\u00a0s to the grid, up to 8\u00a0cars, lap times still count for the leaderboard.', 'as before');
});

test('review I1: while a race is open or running the sheet names the race\'s track, not the one a new race would start on', async () => {
  const { hintTrack } = await import('../ecosystem/js/race-live-math.js');
  assert.equal(hintTrack({ track: 'realfi-v1', state: 'open' }, 'lagoon-v3'), 'realfi-v1', 'Juno on the Lagoon, Ben\'s race on RealFi');
  for (const state of ['countdown', 'running']) assert.equal(hintTrack({ track: 'lagoon-v3', state }, 'realfi-v1'), 'lagoon-v3', state);
  assert.equal(hintTrack({ track: 'realfi-v1', state: 'done' }, 'lagoon-v3'), 'lagoon-v3', 'a finished race: the next one\'s track');
  assert.equal(hintTrack(null, 'lagoon-v3'), 'lagoon-v3');
  assert.equal(hintTrack(null, null), null);
});

// ── Race times from the page (13 Nov 2026, the owner's ruling "D") ──
test('raceLapMessage: a checkpoint or the finish carries el, ms on this page\'s clock since its own release at Go', async () => {
  const { raceLapMessage } = await import('../ecosystem/js/race-live-math.js');
  assert.deepEqual(raceLapMessage('cp', 3, 1000, 13_456.7), { t: 'race.cp', i: 3, el: 12_457 });
  assert.deepEqual(raceLapMessage('fin', 28_900, 1000, 31_000.2), { t: 'race.fin', ms: 28_900, el: 30_000 });
  assert.deepEqual(raceLapMessage('cp', 1, null, 5000), { t: 'race.cp', i: 1 }, 'not released (a page joined mid-race): no el, the room times it');
  assert.equal(raceLapMessage('x', 1, 0, 1), null);
});
