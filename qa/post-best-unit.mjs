// Post my best from the Map's Lap record row (6 Nov 2026: CryptoNinja's refused 30.372 could only be posted from a
// finish card, so a lap had to be driven first): node --test qa/post-best-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unpostedBest } from '../ecosystem/js/map-math.js';

const fmt = (ms) => `0:${(ms / 1000).toFixed(3)}`;

test('the Map offers the device best only when it has never made the board and can be posted', () => {
  const best = { ms: 30372, splits: [1, 2, 3], trace: [], posted: false };
  assert.deepEqual(unpostedBest(best, fmt), { best, text: 'Not on the board yet.' });
  assert.equal(unpostedBest({ ...best, posted: true }, fmt), null);
  assert.equal(unpostedBest({ ms: 30372, posted: false }, fmt), null, 'an old record saved without splits cannot be posted');
  assert.equal(unpostedBest(null, fmt), null);
});

test('each track\'s Map group: a Post my best button that closes the Map and opens that track\'s saved lap', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(src, /trackMapGroup\(\{ name: t\.name, board: raceBoard\(t\.id\), best: deviceBest\(t\.id\)/);
  assert.match(src, /textContent: "Post my best"/);
  assert.match(src, /\$\("map"\)\.close\(\); openBest\(t\.id\);/);
});

test('race.js opens the saved best in the finish sheet with its own title, and a real finish puts the title back', () => {
  const src = readFileSync('ecosystem/js/race.js', 'utf8');
  assert.match(src, /export function openBest\(id = trackId\(\)\)/);
  assert.match(src, /\$\("race-title"\)\.textContent = "Your best lap";/);
  assert.match(src, /\$\("race-title"\)\.textContent = "Lap complete";/);
});
