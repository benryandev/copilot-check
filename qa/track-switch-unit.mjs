// qa/track-switch-unit.mjs: which track is raced follows the car (track-switch-math.js activeFor)
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeFor } from '../ecosystem/js/track-switch-math.js';

test('activeFor: entering another track\'s raceway with no lap running makes it the active track', () => {
  assert.deepEqual(activeFor({ here: 'lagoon-v2', current: 'realfi-v1', lapRunning: false }), { id: 'lagoon-v2', cancel: false });
  assert.deepEqual(activeFor({ here: 'realfi-v1', current: 'lagoon-v2', lapRunning: false }), { id: 'realfi-v1', cancel: false });
});

test('activeFor: a lap running when the car reaches another track is cancelled, and the switch waits for the next check', () => {
  const first = activeFor({ here: 'realfi-v1', current: 'lagoon-v2', lapRunning: true });
  assert.deepEqual(first, { id: 'lagoon-v2', cancel: true }, 'never switches mid-lap: the lap ends first');
  assert.deepEqual(activeFor({ here: 'realfi-v1', current: 'lagoon-v2', lapRunning: false }), { id: 'realfi-v1', cancel: false }, 'the next check switches');
  assert.deepEqual(activeFor({ here: 'lagoon-v2', current: 'realfi-v1', lapRunning: true }), { id: 'realfi-v1', cancel: true });
});

test('activeFor: a lap on its own track, or off every raceway, goes on; a live grid holds everything', () => {
  assert.deepEqual(activeFor({ here: 'lagoon-v2', current: 'lagoon-v2', lapRunning: true }), { id: 'lagoon-v2', cancel: false });
  assert.deepEqual(activeFor({ here: null, current: 'lagoon-v2', lapRunning: true }), { id: 'lagoon-v2', cancel: false }, 'open country between tracks: today\'s rules');
  assert.deepEqual(activeFor({ here: null, current: 'realfi-v1', lapRunning: false }), { id: 'realfi-v1', cancel: false });
  assert.deepEqual(activeFor({ here: 'lagoon-v2', current: 'realfi-v1', lapRunning: true, held: true }), { id: 'realfi-v1', cancel: false }, 'a live race is never cancelled or moved');
  assert.deepEqual(activeFor({ here: 'lagoon-v2', current: 'realfi-v1', lapRunning: false, held: true }), { id: 'realfi-v1', cancel: false });
});

// runner.js and race-live.js need a browser; their order of calls is read from the source
test('runner.js checks the track in its 16-frame block with one racewayOf; race-live.js puts the Raceway first before placing a grid', () => {
  const runner = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.equal((runner.match(/racewayOf\(/g) || []).length, 1, 'one racewayOf call');
  const block = runner.slice(runner.indexOf('if ((frameNo++ & 15) === 0) {'));
  assert.match(block.slice(0, 1200), /const at = racewayOf\(car\.s\.x, car\.s\.z\), here = at !== null,/);
  assert.match(block.slice(0, 1200), /activeFor\(\{ here: at, current: cur, lapRunning: lapRunning\(\), held: raceOnGrid\(\) \}\)/);
  assert.match(block.slice(0, 1200), /if \(sw\.cancel\) raceCancel\("Lap cancelled: another track"\);\s*else if \(sw\.id !== cur && setActiveTrack\(sw\.id\)\) onTrackChange\(sw\.id\);/);
  assert.ok(block.indexOf('onTrackChange(sw.id)') < block.indexOf('raceRefresh('), 'the new track is refreshed in the same block');
  const live = readFileSync('ecosystem/js/race-live.js', 'utf8');
  const set = live.indexOf('if (trackDef()?.id !== LIVE_TRACK && setActiveTrack(LIVE_TRACK)) onTrackChange(LIVE_TRACK);');
  assert.ok(set > 0 && set < live.indexOf('trackAt(trackLen - g.back)'));
  assert.match(live, /const LIVE_TRACK = "realfi-v1";/);
});
