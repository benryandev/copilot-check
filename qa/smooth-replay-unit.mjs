// The replay of a recording through the three page versions (qa/smooth-replay.mjs): node --test qa/smooth-replay-unit.mjs
// on the small synthetic recording in qa/fixtures/replay (make-mini.mjs writes it: four cars at 30 m/s, a room flushing every
// 100 ms, a jittery downlink with a few late spikes, pongs once a second, and the truth of every pose sent).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayAll, parseRecording, parseTruth, formatTable } from './smooth-replay.mjs';

const rec = readFileSync(new URL('./fixtures/replay/mini.ndjson', import.meta.url), 'utf8');
const truth = readFileSync(new URL('./fixtures/replay/mini-truth.ndjson', import.meta.url), 'utf8');

test('the recording and the truth parse, and join on the room\'s ids', () => {
  const r = parseRecording(rec), t = parseTruth(truth);
  assert.equal(r.head.timeOrigin, 1763000000000); assert.deepEqual(r.head.pose, { x: 0, z: 0, h: 0 });
  assert.ok(r.frames.length > 100 && r.frames.every((f, i) => i === 0 || f.pn >= r.frames[i - 1].pn));
  const ids = new Set(r.frames.flatMap((f) => (f.m.t === 's' ? f.m.p.map((row) => row[0]) : [])));
  assert.deepEqual([...ids].sort(), [...t.keys()].sort());
});

test('deterministic: the same files give the same table, every version at 60 and 120 fps', () => {
  const a = replayAll(rec, truth), b = replayAll(rec, truth);
  assert.equal(formatTable(a), formatTable(b));
  assert.deepEqual(a.rows.map((r) => `${r.fps} ${r.version}`), ['60 morning', '60 live', '60 fix', '120 morning', '120 live', '120 fix']);
  assert.equal(a.cars, 4);
  assert.ok(a.rows.every((r) => r.frames > 1000));
});

test('with the truth, the drawn lag is measured; without, it is not', () => {
  assert.ok(replayAll(rec, truth).rows.every((r) => Number.isFinite(r.lag50) && r.lag50 > 100 && r.lag50 < 600));
  assert.ok(replayAll(rec).rows.every((r) => r.lag50 === null));
});

test('the versions order as the simulation says: the fix extrapolates least and moves most evenly; the live page extrapolates most', () => {
  for (const fps of [60, 120]) {
    const { rows } = replayAll(rec, truth), at = (v) => rows.find((r) => r.fps === fps && r.version === v);
    const m = at('morning'), l = at('live'), f = at('fix');
    assert.ok(l.extrap > m.extrap && f.extrap < m.extrap, `${fps}: ${m.extrap} ${l.extrap} ${f.extrap}`);
    assert.ok(f.dv95 < m.dv95 && f.dv95 < l.dv95 && f.dvMax < m.dvMax && f.dvMax < l.dvMax, `${fps}: dv`);
    assert.ok(f.over + f.under <= Math.min(m.over + m.under, l.over + l.under), `${fps}: uneven steps`);
  }
});

test('the maximum of a long recording\'s values does not overflow the stack (Math.max(...xs) did at the production capture)', async () => {
  const { maxOf } = await import('./smooth-replay.mjs');
  const xs = new Array(2_000_000).fill(1); xs[1_234_567] = 7;
  assert.equal(maxOf(xs), 7); assert.ok(Number.isNaN(maxOf([])));
});
