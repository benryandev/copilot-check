// A lap's trace closes on the line without repeating a time (lap review, 12 Nov 2026): node --test qa/trace-close-unit.mjs
// The finish frame can land on a 10 Hz sample's millisecond; appending it then gave two samples with one time, and the worker
// refused the honest lap as bad_trace (its parseTrace wants strictly increasing times). race-post.js closeTrace replaces the last
// sample with the finish frame when the finish is within a millisecond of it, and appends it otherwise, as before.
import test from 'node:test'; import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { closeTrace } from '../ecosystem/js/race-post.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// WATCH_DIR (the worker checkout) wins; otherwise the canonical sibling, as qa/tracks-json-unit.mjs finds it
function findWorker() {
  const c = [];
  if (process.env.WATCH_DIR) c.push(resolve(process.env.WATCH_DIR, 'src/race.js'));
  c.push(resolve(root, '../copilot-watch/src/race.js'));
  return c.find((p) => existsSync(p)) ?? null;
}

// A lap round a circle the Raceway's length at 20 m/s, sampled every 100 ms from 0, as race.js samples it; `ms` the lap time
const LEN = 642, V = 20, R = LEN / (2 * Math.PI);
const at = (t) => { const a = (V * t) / 1000 / R; return [Math.round(t), R * Math.cos(a), R * Math.sin(a), a]; };
function lap(ms) {
  const trace = [];
  for (let t = 0; t < ms; t += 100) trace.push(at(t)); // the samples taken while the lap ran (the last one at or before the finish)
  return { trace, finish: at(ms) };
}

test('a finish on the last sample\'s millisecond replaces that sample; one a millisecond later is appended', () => {
  const eq = lap(32100); // the loop stops before the finish: add the sample a frame took on the finish millisecond
  eq.trace.push(at(32100));
  const a = closeTrace(eq.trace, eq.finish);
  assert.equal(a.length, eq.trace.length, 'replaced, not appended');
  assert.deepEqual(a.at(-1), eq.finish, 'the last sample is the finish frame, at exactly the lap time');
  assert.deepEqual(a.slice(0, -1), eq.trace.slice(0, -1), 'every other sample unchanged');
  const one = lap(32101); // its last sample is at 32100, a millisecond before the finish
  assert.equal(one.trace.at(-1)[0], 32100);
  const b = closeTrace(one.trace, one.finish);
  assert.equal(b.length, one.trace.length + 1, 'a millisecond apart: appended');
  assert.deepEqual(b.at(-1), one.finish);
  assert.deepEqual(b.slice(0, -1), one.trace);
  for (const t of [a, b]) for (let i = 1; i < t.length; i++) assert.ok(t[i][0] > t[i - 1][0], `strictly increasing at ${i}`);
});

test('a normal lap closes exactly as before: the finish appended, byte for byte', () => {
  const { trace, finish } = lap(32156);
  const before = JSON.stringify([...trace, finish]);
  assert.equal(JSON.stringify(closeTrace(trace, finish)), before);
  assert.equal(trace.length, Math.ceil(32156 / 100), 'the caller\'s trace untouched');
});

test('the worker accepts both closing cases and the normal one (skipped without the worker checkout)', async (t) => {
  const file = findWorker();
  if (!file) return t.skip('no worker checkout beside this one');
  const W = await import(pathToFileURL(file).href);
  const R2 = await import(pathToFileURL(resolve(dirname(file), 'race-tracks.js')).href);
  const track = R2.raceTrack('realfi-v1');
  const eq = lap(32100); eq.trace.push(at(32100));
  const dup = [...eq.trace, eq.finish];
  assert.equal(W.parseTrace(dup, 32100, track).ok, false, 'the old way: a repeated time is refused');
  for (const [ms, base] of [[32100, eq.trace], [32101, lap(32101).trace], [32156, lap(32156).trace]]) {
    const r = W.parseTrace(closeTrace(base, at(ms)), ms, track);
    assert.ok(r.ok, `${ms}: ${r.why}`);
  }
});

test('race.js closes the lap\'s trace with closeTrace', () => {
  const src = readFileSync(resolve(root, 'ecosystem/js/race.js'), 'utf8');
  assert.match(src, /trace = closeTrace\(trace, traceSample\(trackDef\(\), ms, here\.x, here\.z, here\.h\)\);/);
  assert.doesNotMatch(src, /trace\.push\(traceSample\(trackDef\(\), ms,/);
});
