// qa/track-math-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { resolveTrack, frameToWorld, inStretch, surfaceAt } from '../ecosystem/js/track-math.js';
const square = { id: 't', half: 6, points: [[0, 0], [100, 0], [100, 60], [0, 60]], gates: [{ at: [100, 30] }, { at: [50, 60] }, { at: [0, 30] }] };

test('a closed track is sampled about 2 m apart, with s = 0 at points[0] and the lap closed', () => {
  const t = resolveTrack(square);
  assert.ok(t.len > 280 && t.len < 360, `lap ${t.len}`); // a rounded 100 × 60 loop
  assert.ok(Math.hypot(t.at(0).x - 0, t.at(0).z - 0) < 0.6);
  assert.ok(Math.hypot(t.at(t.len).x - t.at(0).x, t.at(t.len).z - t.at(0).z) < 0.01);
});
test('gates by point resolve to arc lengths in lap order, width half + 1.5', () => {
  const t = resolveTrack(square);
  assert.deepEqual(t.gates.map((g) => g.i), [0, 1, 2, 3]);
  assert.ok(t.gates[1].s < t.gates[2].s && t.gates[2].s < t.gates[3].s);
  assert.equal(t.gates[1].w, 7.5);
  assert.deepEqual(t.checkpoints, t.gates.slice(1).map((g) => Math.round(g.s)));
});
test('gates by s and a gate half override are kept as given', () => {
  const t = resolveTrack({ ...square, gates: [{ s: 120, half: 6.5 }, { s: 200 }] });
  assert.equal(t.gates[1].s, 120); assert.equal(t.gates[1].w, 6.5); assert.equal(t.gates[2].s, 200);
});
test('start re-roots s, and a gate just behind the start wraps to the end of the lap', () => {
  const t = resolveTrack({ ...square, start: [50, 0], gates: [{ at: [45, 0] }, { at: [100, 30] }] });
  assert.ok(t.sOf([50, 0]) < 1.2 || t.sOf([50, 0]) > t.len - 1.2, 'the sample nearest the start is s = 0');
  const behind = t.gates.find((g) => Math.abs(g.x - 45) < 2);
  assert.ok(behind.s > t.len - 8 && behind.s < t.len, `gate behind the line at s ${behind.s}`);
  assert.equal(behind.i, 2, 'it is the last gate in lap order');
});
test('shift moves a gate along the lap and wraps past the end', () => {
  const base = resolveTrack({ ...square, gates: [{ at: [0, 30] }] }).gates[1].s; // on the last leg, near the end of the lap
  const t = resolveTrack({ ...square, gates: [{ at: [0, 30], shift: 80 }] });
  const g = t.gates[1], wrapped = (((g.s - base - 80) % t.len) + t.len) % t.len;
  assert.ok(wrapped < 1e-6 || t.len - wrapped < 1e-6, `s ${g.s} is base ${base} + 80 modulo the lap`);
  assert.ok(g.s < base, 'it wrapped past the start');
});
test('frameToWorld matches the raceway frame', () => {
  const a = 1.1, to = frameToWorld({ origin: [Math.sin(a) * 303, -Math.cos(a) * 303], angle: a });
  const rOut = [Math.sin(a), -Math.cos(a)], rAlong = [Math.cos(a), Math.sin(a)];
  const expect = (x, y) => [rOut[0] * (303 + y) + rAlong[0] * x, rOut[1] * (303 + y) + rAlong[1] * x];
  for (const [x, y] of [[0, 0], [-62, -36], [141, -12]]) { const p = to(x, y), q = expect(x, y); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9); }
});

test('inStretch: a plain range, and a range that wraps the lap', () => {
  assert.equal(inStretch(50, 0, 100, 300), true);
  assert.equal(inStretch(100, 0, 100, 300), true, 'inclusive at both ends');
  assert.equal(inStretch(150, 0, 100, 300), false);
  assert.equal(inStretch(290, 280, 20, 300), true, 'wrapped: before the line');
  assert.equal(inStretch(10, 280, 20, 300), true, 'wrapped: after the line');
  assert.equal(inStretch(100, 280, 20, 300), false);
});
test('surfaceAt: tarmac inside a stretch, dirt everywhere else and on a track with no surface list', () => {
  const t = resolveTrack({ id: 't', half: 6, points: [[-100, -30], [100, -30], [100, 30], [-100, 30]], surface: [{ from: 0, to: 100, kind: 'tarmac' }] });
  assert.equal(surfaceAt(t, 50), 'tarmac'); assert.equal(surfaceAt(t, 150), 'dirt');
  assert.equal(surfaceAt(resolveTrack({ id: 'u', half: 6, points: [[-100, -30], [100, -30], [100, 30], [-100, 30]] }), 50), 'dirt');
});

// A track still flagged hidden is closed on the leaderboard worker: the site makes no race request for it (race.js), whoever is looking.
import { boardOpen, BOARD_CLOSED_NOTE } from '../ecosystem/js/track-math.js';
import { trackMapGroup } from '../ecosystem/js/map-math.js';
test('boardOpen: a track with hidden: true has no board, one without the flag does, whoever may see it', () => {
  assert.equal(boardOpen({ id: 'e', hidden: true }), false);
  assert.equal(boardOpen({ id: 'l' }), true);
  assert.equal(boardOpen({ id: 'l', hidden: false }), true);
  assert.equal(boardOpen(null), true, 'a track this world does not hold keeps the old behaviour');
});
test('the closed board has one plain line, and the Map card shows it with no post offer', () => {
  assert.equal(BOARD_CLOSED_NOTE, 'This board opens with the track');
  const g = trackMapGroup({ name: 'x', board: { status: 'closed', top: [] }, best: { ms: 5, splits: [1] }, fmt: String });
  assert.equal(g.note, BOARD_CLOSED_NOTE);
  assert.equal(g.offline, false);
  assert.equal(g.offer, null);
  assert.ok(trackMapGroup({ name: 'x', board: { status: 'ok', top: [] }, best: { ms: 5, splits: [1] }, fmt: String }).offer, 'an open board still offers');
});

// ── The Driving now list never names a track the Map hides ──
import { shownTrackName } from '../ecosystem/js/track-math.js';
test('shownTrackName: a hidden track has no name for a visitor it is hidden from', () => {
  const tracks = [{ id: 'lagoon-v2', name: 'The Lagoon' }, { id: 'enzo-v1', name: 'Circuito Enzo', hidden: true }];
  assert.equal(shownTrackName('lagoon-v2', tracks, { local: false, search: '' }), 'The Lagoon');
  assert.equal(shownTrackName('enzo-v1', tracks, { local: false, search: '' }), null);
  assert.equal(shownTrackName('enzo-v1', tracks, { local: false, search: '?track=enzo' }), null);
  assert.equal(shownTrackName('enzo-v1', tracks, { local: false, search: '?enzo=1' }), 'Circuito Enzo');
  assert.equal(shownTrackName('enzo-v1', tracks, { local: true, search: '' }), 'Circuito Enzo');
  assert.equal(shownTrackName(null, tracks, { local: false, search: '' }), null); // not on any raceway
  assert.equal(shownTrackName('gone-v9', tracks, { local: false, search: '' }), null);
});
