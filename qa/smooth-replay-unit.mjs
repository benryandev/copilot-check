// The replay of a recording through the three page versions (qa/smooth-replay.mjs): node --test qa/smooth-replay-unit.mjs
// on the small synthetic recording in qa/fixtures/replay (make-mini.mjs writes it: four cars at 30 m/s, a room flushing every
// 100 ms, a jittery downlink with a few late spikes, pongs once a second, and the truth of every pose sent).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayAll, parseRecording, parseTruth, formatTable, replay } from './smooth-replay.mjs';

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

// On this synthetic recording the room's clock is perfect, which flatters pose-time stamping (the live page); the real capture
// showed it is not. What is pinned: the fix beats this morning's page, and the live page extrapolates most
test('the versions order sensibly: the fix extrapolates least and moves more evenly than this morning\'s page; the live page extrapolates most', () => {
  for (const fps of [60, 120]) {
    const { rows } = replayAll(rec, truth), at = (v) => rows.find((r) => r.fps === fps && r.version === v);
    const m = at('morning'), l = at('live'), f = at('fix');
    assert.ok(l.extrap > m.extrap && f.extrap < m.extrap, `${fps}: ${m.extrap} ${l.extrap} ${f.extrap}`);
    assert.ok(f.dv95 < m.dv95 && f.dvMax < m.dvMax, `${fps}: dv`);
    assert.ok(f.over <= m.over && f.under <= m.under, `${fps}: uneven steps`);
  }
});

test('the maximum of a long recording\'s values does not overflow the stack (Math.max(...xs) did at the production capture)', async () => {
  const { maxOf } = await import('./smooth-replay.mjs');
  const xs = new Array(2_000_000).fill(1); xs[1_234_567] = 7;
  assert.equal(maxOf(xs), 7); assert.ok(Number.isNaN(maxOf([])));
});

// ── On the real recording (13 Nov 2026): a 10 s slice of the Cloudflare capture's 250-driver step (qa/fixtures/replay/slice-prod.mjs
// cut it from prod-rec.ndjson and prod-truth.ndjson). The page at 0cda7a6 dead-reckoned on 27 % of frames here against the
// morning page's 6 %: the room's clock ran up to 600 ms behind real time under load, and the page's map of it could not follow. ──
test('on the production slice the page is at or below this morning\'s on every smoothness measure, at 60 and 120 fps', () => {
  const rec = parseRecording(readFileSync(new URL('./fixtures/replay/prod-slice.ndjson', import.meta.url), 'utf8'));
  const truth = parseTruth(readFileSync(new URL('./fixtures/replay/prod-slice-truth.ndjson', import.meta.url), 'utf8'));
  for (const fps of [60, 120]) {
    const m = replay(rec, { version: 'morning', fps, truth }), f = replay(rec, { version: 'fix', fps, truth });
    const at = `${fps} fps`;
    assert.ok(f.extrap <= m.extrap, `${at}: extrapolating ${(f.extrap * 100).toFixed(1)} % against ${(m.extrap * 100).toFixed(1)} %`);
    assert.ok(f.dv95 <= m.dv95 && f.dvMax <= m.dvMax, `${at}: velocity change ${f.dv95.toFixed(2)}/${f.dvMax.toFixed(0)} against ${m.dv95.toFixed(2)}/${m.dvMax.toFixed(0)}`);
    assert.ok(f.over <= m.over && f.under <= m.under, `${at}: steps ${f.over}/${f.under} against ${m.over}/${m.under}`);
    assert.ok(f.lag50 - m.lag50 < 40, `${at}: drawn lag ${f.lag50.toFixed(0)} against ${m.lag50.toFixed(0)} ms`);
  }
});

test('a recording from a room that gathers joins and leaves (roster frames) replays the same as one with single frames', () => {
  const single = parseRecording(rec);
  const gathered = { head: single.head, frames: single.frames.map((f) => (f.m.t === 'join' ? { ...f, m: { t: 'roster', join: [f.m] } } : f.m.t === 'leave' ? { ...f, m: { t: 'roster', leave: [f.m.id] } } : f)) };
  for (const v of ['morning', 'fix']) assert.deepEqual(replay(gathered, { version: v, fps: 60 }), replay(single, { version: v, fps: 60 }));
});
