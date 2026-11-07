// qa/track-switch-unit.mjs: which track is raced follows the car (track-switch-math.js activeFor)
import test from 'node:test'; import assert from 'node:assert/strict';
import { activeFor } from '../ecosystem/js/track-switch-math.js';

test('activeFor: entering another track\'s raceway with no lap running makes it the active track', () => {
  assert.equal(activeFor({ here: 'lagoon-v2', current: 'realfi-v1', lapRunning: false }), 'lagoon-v2');
  assert.equal(activeFor({ here: 'realfi-v1', current: 'lagoon-v2', lapRunning: false }), 'realfi-v1');
});

test('activeFor: never switches while a lap runs (the lap goes on, or is cancelled, on its own track)', () => {
  assert.equal(activeFor({ here: 'lagoon-v2', current: 'realfi-v1', lapRunning: true }), 'realfi-v1');
  assert.equal(activeFor({ here: 'realfi-v1', current: 'lagoon-v2', lapRunning: true }), 'lagoon-v2');
});

test('activeFor: leaving every raceway (here null) keeps the current track; staying on it keeps it', () => {
  assert.equal(activeFor({ here: null, current: 'lagoon-v2', lapRunning: false }), 'lagoon-v2');
  assert.equal(activeFor({ here: null, current: 'realfi-v1', lapRunning: true }), 'realfi-v1');
  assert.equal(activeFor({ here: 'realfi-v1', current: 'realfi-v1', lapRunning: false }), 'realfi-v1');
});

// runner.js and race-live.js need a browser; their order of calls is read from the source
import { readFileSync } from 'node:fs';
test('runner.js switches the active track before the race tick; race-live.js puts the Raceway first before placing a grid', () => {
  const runner = readFileSync('ecosystem/js/runner.js', 'utf8');
  const sw = runner.indexOf('activeFor({ here: racewayOf(car.s.x, car.s.z), current: cur, lapRunning: lapRunning() || raceOnGrid() })');
  assert.ok(sw > 0, 'activeFor fed by racewayOf, never during a lap or on a live grid');
  assert.match(runner, /if \(id !== cur && setActiveTrack\(id\)\) onTrackChange\(id\);/);
  assert.ok(sw < runner.indexOf('raceTick(px, pz, car.s.x, car.s.z, car.s.heading, dt);'), 'before the gates are crossed');
  const live = readFileSync('ecosystem/js/race-live.js', 'utf8');
  const set = live.indexOf('if (trackDef()?.id !== LIVE_TRACK && setActiveTrack(LIVE_TRACK)) onTrackChange(LIVE_TRACK);');
  assert.ok(set > 0 && set < live.indexOf('trackAt(trackLen - g.back)'));
  assert.match(live, /const LIVE_TRACK = "realfi-v1";/);
});
