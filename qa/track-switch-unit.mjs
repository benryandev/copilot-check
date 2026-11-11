// qa/track-switch-unit.mjs: which track is raced follows the car (track-switch-math.js activeFor)
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
  // the race's own track (7 Nov 2026), through gridPlacement (race-live-math.js, unit-tested on the real terrain), and the same
  // onTrackChange the runner's switch and goToTrackStart use; a lap under way is cancelled first
  const grid = live.slice(live.indexOf('function toGrid() {'), live.indexOf('function offGrid() {'));
  assert.ok(grid.indexOf('hooks.cancelLap?.()') > 0 && grid.indexOf('hooks.cancelLap?.()') < grid.indexOf('gridPlacement(race.track, k, TERRAIN)'));
  assert.match(grid, /if \(at\.switched\) onTrackChange\(race\.track\);/);
  assert.ok(grid.indexOf('onTrackChange(race.track)') < grid.indexOf('hooks.place?.(at.x, at.z, at.heading, at.s)'));
  assert.doesNotMatch(live, /LIVE_TRACK = "realfi-v1"/, 'no track is assumed any more');
});

test('race-live.js: race.open names the track, a race keeps its track, the button follows raceTrackHere', () => {
  execFileSync(process.execPath, ['--check', 'ecosystem/js/race-live.js']);
  const live = readFileSync('ecosystem/js/race-live.js', 'utf8'), runner = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(live, /sendRace\(\{ t: "race\.open", track \}\)/, 'race.open names the track');
  assert.equal((live.match(/track: liveTrackOf\(m\)/g) || []).length, 2, 'race.open and race.sync keep the race\'s track');
  assert.match(live, /const where = trackName\(liveTrackOf\(m\)\);\n\s*\$\("race-invite-track"\)\.textContent = where \?\? "Live race";\n\s*\$\("race-invite-text"\)\.textContent = inviteText\(m\.name, where\);/, 'the invite and its eyebrow name the race\'s track');
  const draw = live.slice(live.indexOf('function draw() {'), live.indexOf('export const redrawRaceButtons'));
  assert.match(draw, /hooks\.raceTrack\?\.\(\) != null/, 'the floating Race button needs a race track under the car');
  assert.match(draw, /startHint\(trackName\(hintTrack\(race, open\)\)\)/, 'review I1: the sheet\'s hint names an open or running race\'s track');
  const tick = live.slice(live.indexOf('export function raceLiveTick() {'), live.indexOf('/** race.js tells us about the lap'));
  assert.match(tick, /hooks\.note\?\.\(gridNote\(mySlot\(\), goIn, trackName\(race\.track\)\), 1800\)/, 'review M6: the 15, 10 and 5 s notes name the track too');
  assert.doesNotMatch(live, /`On the grid, slot/, 'no grid note without the track');
  assert.match(runner, /raceTrack: \(\) => raceHere \}\);/, 'the hook reads the block\'s answer: still one racewayOf');
  const block = runner.slice(runner.indexOf('if ((frameNo++ & 15) === 0) {'));
  assert.match(block.slice(0, 1400), /raceHere = raceTrackHere\(\{ here: at, active: trackDef\(\)\?\.id \?\? null \}\);[^\n]*\n\s*redrawRaceButtons\(\);/);
  const html = readFileSync('ecosystem/index.html', 'utf8');
  assert.match(html, /id="race-invite-track"/, 'the invite\'s eyebrow is the race\'s track, not the active one');
});

// Final review I2: the Map's Race control card, a guide's "Drive there" for the Raceway, ?start=1, the intro's Race and
// teleportDistrict("raceway") went to the ACTIVE track's grid (race.js toStart), which can be the Lagoon's. Each now goes
// through goToTrackStart, the path the Map group's Go to start uses, so a lap in progress is cancelled the same way
test('every way to the Raceway\'s start lands on RealFi\'s grid whatever track is active, through goToTrackStart', () => {
  execFileSync(process.execPath, ['--check', 'ecosystem/js/runner.js']); // it still parses (the regexes below cannot tell)
  const runner = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(runner, /const raceStart = \(\) => goToTrackStart\(\(trackAtDistrict\("raceway"\) \?\? tracks\(\)\[0\]\)\.id\);/);
  assert.match(runner, /go\.addEventListener\("click", \(\) => \(s\.key === "raceway" \? raceStart\(\) : teleport\(s\)\)\);/, 'the Map\'s Race control card');
  assert.match(runner, /if \(link\.kind === "start"\) \{ raceStart\(\); paused = false; \}/, 'a guide\'s Drive there');
  assert.match(runner, /else if \(deepLink\.kind === "start"\) \{ raceStart\(\); paused = false; \}/, '?start=1 and ?stop=raceway');
  assert.match(runner, /\$\("intro-race"\)\.addEventListener\("click", \(\) => \{ \$\("intro"\)\.close\(\); raceStart\(\); \}\);/, 'the intro\'s Race');
  assert.match(runner, /function teleportDistrict\(key\) \{\n\s*if \(raceOnGrid\(\)\) return onGridNote\(\);\n\s*const tr = trackAtDistrict\(key\);\n\s*if \(tr\) return goToTrackStart\(tr\.id\);/, 'a track\'s district goes to that track\'s start');
  // toStart() (the active track, deliberately) is left only in goToTrackStart itself and the ?track= landing, which has just
  // made its track active; race.js's Race again keeps it too
  const bare = [...runner.matchAll(/\btoStart\(\)/g)].map((m) => runner.slice(runner.lastIndexOf('\n', m.index) + 1, runner.indexOf('\n', m.index)).trim());
  assert.equal(bare.length, 2, `bare toStart() calls: ${bare.join(' | ')}`);
  const go = runner.slice(runner.indexOf('function goToTrackStart(id) {'), runner.indexOf('const trackAtDistrict'));
  assert.match(go, /if \(trackDef\(\)\?\.id !== id && setActiveTrack\(id\)\) onTrackChange\(id\);\n\s*toStart\(\);/);
});
