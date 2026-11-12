// The HUD "where" line, the own "Driving now" row and the flags that decide who sees Circuito Enzo (Task 14 fix round 1, review I1):
// node --test qa/enzo-where-unit.mjs. While the track is hidden, a visitor it is hidden from reads "On the road" on the road to it and
// on its raceway, never its name. Localhost and ?enzo=1 still read the names. Once it opens, everyone does.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { roadEndName, shownTrackName, visitorFlags } from '../ecosystem/js/track-math.js';
import * as T from '../ecosystem/js/terrain.js';
import { ENZO, LAGOON } from '../ecosystem/js/content.js';

const world = () => ({ districts: T.districts(), roads: T.roads, tracks: T.tracks() });
// Each test holds in both states of the track's flag (final review I5): opening it is removing `hidden: true` from enzo.js and
// nothing else here. While it is hidden a plain visitor reads nothing; once it opens, everyone reads its name.
const HIDDEN = ENZO.hidden === true, SHOWN_NAME = HIDDEN ? null : 'Circuito Enzo';
const PLAIN = { local: false, search: '' }, FLAG = { local: false, search: '?enzo=1' }, LOCAL = { local: true, search: '' };
const roadTo = (to) => T.roads.find((r) => r.kind === 'track-road' && r.to === to);

test('the road to the hidden track names nothing to a plain visitor, and names it where it is shown (to everyone once open)', () => {
  const r = roadTo('enzo');
  assert.equal(roadEndName(r.to, r.track, world(), PLAIN), SHOWN_NAME);
  assert.equal(roadEndName(r.to, r.track, world(), { local: false, search: '?track=enzo' }), SHOWN_NAME, 'the deep link alone does not while hidden');
  assert.equal(roadEndName(r.to, r.track, world(), FLAG), 'Circuito Enzo');
  assert.equal(roadEndName(r.to, r.track, world(), LOCAL), 'Circuito Enzo');
});

test('the other ends are named as ever, in every flag state', () => {
  const l = roadTo('lagoon');
  for (const f of [PLAIN, FLAG, LOCAL]) {
    assert.equal(roadEndName(l.to, l.track, world(), f), T.districts().lagoon.name);
    assert.equal(roadEndName('token', undefined, world(), f), T.districts().token.name);
    assert.equal(roadEndName('hub', undefined, world(), f), T.districts().hub.name);
  }
  assert.equal(roadEndName(null, LAGOON.id, world(), PLAIN), LAGOON.name, 'a road with a track and no district');
  assert.equal(roadEndName(null, ENZO.id, world(), PLAIN), SHOWN_NAME);
  assert.equal(roadEndName(null, null, world(), PLAIN), null);
});

test('the raceway\'s name follows the same rule (shownTrackName, shownRacewayName)', () => {
  const [x, z] = ENZO.toWorld(62, 200);
  assert.equal(T.shownRacewayName(x, z, PLAIN), SHOWN_NAME);
  assert.equal(T.shownRacewayName(x, z, FLAG), 'Circuito Enzo');
  assert.equal(T.shownRacewayName(...LAGOON.toWorld(0, 0), PLAIN) ?? 'x', T.racewayName(...LAGOON.toWorld(0, 0)) ?? 'x');
  assert.equal(shownTrackName(ENZO.id, T.tracks(), PLAIN), SHOWN_NAME);
  assert.equal(shownTrackName(ENZO.id, T.tracks(), FLAG), 'Circuito Enzo');
  assert.equal(shownTrackName(LAGOON.id, T.tracks(), PLAIN), LAGOON.name);
});

test('visitorFlags: localhost is local, 127.0.0.1 is not, the search comes through, no location is a plain visitor', () => {
  assert.deepEqual(visitorFlags({ hostname: 'localhost', search: '?a=1' }), { local: true, search: '?a=1' });
  assert.deepEqual(visitorFlags({ hostname: '127.0.0.1', search: '?enzo=1' }), { local: false, search: '?enzo=1' });
  assert.deepEqual(visitorFlags({ hostname: 'strikedrive.xyz', search: '' }), PLAIN);
  assert.deepEqual(visitorFlags(undefined), PLAIN);
});

test('terrain builds the hub\'s stops with the browser flags: run in a fresh process under three locations', () => {
  const run = (loc) => execFileSync(process.execPath, ['--input-type=module', '-e',
    `globalThis.location = ${JSON.stringify(loc)}; const T = await import('./ecosystem/js/terrain.js'); console.log(T.stops().some((s) => s.key === 'circuito-enzo'));`], { encoding: 'utf8' }).trim();
  assert.equal(run({ hostname: 'strikedrive.xyz', search: '' }), String(!HIDDEN));
  assert.equal(run({ hostname: '127.0.0.1', search: '' }), String(!HIDDEN));
  assert.equal(run({ hostname: 'strikedrive.xyz', search: '?enzo=1' }), 'true');
  assert.equal(run({ hostname: 'localhost', search: '' }), 'true');
});

test('the runner\'s where line and the peers sheet go through the rule (wiring)', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  const fn = /function updateWhere\(\) \{[\s\S]*?\n  \}\n/.exec(src)[0];
  assert.match(fn, /shownRacewayName\(s\.x, s\.z, flags\)/, 'the raceway by shownRacewayName');
  assert.match(fn, /roadEndName\(/, 'the road\'s end by roadEndName');
  assert.doesNotMatch(fn, /racewayName\(|[^e]trackName\(|ds\[[^\]]*\]\?\.name/, 'no direct name read');
  assert.match(fn, /On the road/);
  assert.match(src, /const ownDistrict = \(me\) => \(me\.name === "You" \? whereText/, 'the own row is the where line');
  assert.match(src, /const zoneName = [^\n]*shownTrackName/, 'a peer\'s zone is named only if shown');
});

// Found on production after the hidden redeploy (12 Nov 2026): the race HUD's label, the lap sheet's and the board prompt's eyebrow
// ([data-track-name]) named the hidden track to a plain visitor standing on its grid.
import { trackLabel } from '../ecosystem/js/track-math.js';
test('the race HUD, lap sheet and board prompt label a hidden track "Racetrack" to a plain visitor, by name where it is shown', () => {
  assert.equal(trackLabel(ENZO.id, T.tracks(), PLAIN), HIDDEN ? 'Racetrack' : 'Circuito Enzo');
  assert.equal(trackLabel(ENZO.id, T.tracks(), FLAG), 'Circuito Enzo');
  assert.equal(trackLabel(ENZO.id, T.tracks(), LOCAL), 'Circuito Enzo');
  for (const f of [PLAIN, FLAG, LOCAL]) assert.equal(trackLabel(LAGOON.id, T.tracks(), f), LAGOON.name);
  for (const file of ['ecosystem/js/runner.js', 'ecosystem/js/race.js']) {
    const src = readFileSync(file, 'utf8');
    const lines = src.split('\n').filter((l) => l.includes('[data-track-name]'));
    assert.ok(lines.length > 0, file);
    for (const l of lines) { assert.match(l, /trackLabel\(/, `${file} goes through the rule`); assert.doesNotMatch(l, /textContent = (t|trackDef\(\))\.name/, `${file} writes no bare name`); }
  }
});
