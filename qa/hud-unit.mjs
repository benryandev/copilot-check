// The HUD's footer state (no three.js): node --test qa/hud-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { FOOT, footStep } from '../ecosystem/js/hud-math.js';
const run = (st, speed, secs, dt = 1 / 60) => { for (let t = 0; t < secs; t += dt) st = footStep(st, speed, dt); return st; };

test('footStep hides after a quarter second of driving and shows after a second and a half still', () => {
  assert.deepEqual(FOOT, { hideSpeed: 2, hideAfter: 0.25, showSpeed: 0.5, showAfter: 1.5 });
  let st = { driving: false, t: 0 };
  st = run(st, 6, 0.2); assert.equal(st.driving, false, 'not yet');
  st = run(st, 6, 0.1); assert.equal(st.driving, true, 'driving');
  st = run(st, 0, 1.4); assert.equal(st.driving, true, 'still waiting');
  st = run(st, 0, 0.2); assert.equal(st.driving, false, 'back');
});
test('footStep ignores a short burst', () => { let st = run({ driving: false, t: 0 }, 6, 0.15); st = run(st, 0, 0.5); assert.equal(st.driving, false); assert.equal(st.t, 0); });
test('a slow roll keeps the footer and reverse counts as driving', () => {
  assert.equal(run({ driving: false, t: 0 }, 1.5, 3).driving, false, 'under hideSpeed');
  assert.equal(run({ driving: false, t: 0 }, -6, 0.3).driving, true, 'reversing');
  assert.equal(run({ driving: true, t: 0 }, 1, 3).driving, true, 'a slow roll is not still');
});

// The Map sheet: one group per track, top 3 each (tracks-in-world Task 9)
import { trackMapGroup } from '../ecosystem/js/map-math.js';
import { readFileSync } from 'node:fs';
const fmt = (ms) => { const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000; return `${m}:${s.toFixed(3).padStart(6, '0')}`; }; // raceway.js formatTime
const ten = Array.from({ length: 10 }, (_, i) => ({ name: `P${i + 1}`, ms: 29000 + i * 100 }));
test('a track\'s Map group: a board of 10 gives the top 3 in order', () => {
  const g = trackMapGroup({ name: 'The Lagoon', board: { status: 'ok', top: ten }, best: null, fmt });
  assert.equal(g.title, 'The Lagoon');
  assert.deepEqual(g.rows, [{ name: 'P1', time: '0:29.000' }, { name: 'P2', time: '0:29.100' }, { name: 'P3', time: '0:29.200' }]);
  assert.equal(g.offline, false); assert.equal(g.offer, null); assert.equal(g.note, null);
});
test('a track\'s Map group: an empty board invites, an offline board says so, a loading one waits', () => {
  assert.match(trackMapGroup({ name: 'x', board: { status: 'ok', top: [] }, best: null, fmt }).note, /Set the first/);
  const off = trackMapGroup({ name: 'x', board: { status: 'offline', top: [] }, best: null, fmt });
  assert.equal(off.offline, true); assert.deepEqual(off.rows, []); assert.match(off.note, /offline/);
  assert.match(trackMapGroup({ name: 'x', board: { status: 'loading', top: [] }, best: null, fmt }).note, /Loading/);
  assert.deepEqual(trackMapGroup({ name: 'x', board: undefined, best: null, fmt }).rows, []);
});
test('a track\'s Map group: a device best that never made the board is offered, else nothing', () => {
  const best = { ms: 30372, splits: [1, 2, 3], posted: false };
  assert.deepEqual(trackMapGroup({ name: 'x', board: { status: 'ok', top: ten }, best, fmt }).offer, { text: 'Not on the board yet.' });
  assert.equal(trackMapGroup({ name: 'x', board: { status: 'ok', top: ten }, best: { ...best, posted: true }, fmt }).offer, null);
});
test('the runner: every track gets a group with Go to start on its own grid, Post my best for its own id; the lazy fetch retries a failure', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(src, /for \(const t of tracks\(\)\) if \(Date\.now\(\) - raceBoard\(t\.id\)\.at > 60_000\) fetchTop\(t\.id\)/);
  assert.match(src, /function goToTrackStart\(id\) \{[^]*raceCancel\([^]*setActiveTrack\(id\)\) onTrackChange\(id\);\s*toStart\(\);/);
  assert.match(src, /\$\("map"\)\.close\(\); openBest\(t\.id\);/);
  assert.doesNotMatch(src, /venueMapRows|map-race-top|map-venue-record|boardAsked|topList/);
  assert.match(src, /b\.status !== "ok" && Date\.now\(\) - b\.at > 60_000\) fetchTop\(id\)/, 'a failed first fetch is asked again');
});
