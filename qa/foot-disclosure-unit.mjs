// The footer's "not affiliated" line by where the car is (Ben, 12 Nov 2026): on Circuito Enzo's raceway it names Lorenzo as well as
// Strike, because the gantry and board wear Lorenzo's wordmark and nobody sponsors the track. node --test qa/foot-disclosure-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { footDisclosure } from '../ecosystem/js/sponsor-math.js';
import { ENZO, LAGOON } from '../ecosystem/js/content.js';
import { WORLD_FOOT } from '../tools/lib/site-common.mjs';

test('off any track, and on a track with no Lorenzo mark, the line is the page\'s own', () => {
  const plain = { long: 'Independent, not affiliated with Strike', short: 'Not affiliated with Strike' };
  assert.deepEqual(footDisclosure(null), plain);
  assert.deepEqual(footDisclosure(LAGOON), plain);
  assert.deepEqual(footDisclosure({ id: 'realfi-v1', sponsor: { name: 'RealFi', logo: 'realfi' } }), plain);
  assert.ok(WORLD_FOOT.includes(`<span class="foot-long">${plain.long}</span><span class="foot-short">${plain.short}</span>`), 'and it is what the page ships with');
});

test('on Circuito Enzo it names Lorenzo too, in both lengths, with no claim of sponsorship', () => {
  const d = footDisclosure(ENZO);
  assert.equal(d.long, 'Independent, not affiliated with Strike or Lorenzo');
  assert.equal(d.short, 'Not affiliated with Strike or Lorenzo');
  for (const s of [d.long, d.short]) assert.doesNotMatch(s, /sponsor|partner|official|[:;–—]/i);
});

test('the runner sets it from the raceway the car is on, only where that track is shown to this visitor (wiring)', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  const fn = /function updateWhere\(\) \{[\s\S]*?\n  \}\n/.exec(src)[0];
  assert.match(fn, /footDisclosure\(/);
  assert.match(fn, /shownTrackName\(here, tracks\(\), flags\) === null \? null/, 'a hidden track changes nothing for a plain visitor');
  assert.match(fn, /\.foot-long/); assert.match(fn, /\.foot-short/);
});
