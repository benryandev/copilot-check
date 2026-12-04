// The lap review and the ground's own launches (5 Dec 2026). car.js takes a car off any crest whose ground falls away faster
// than it can fall, holds its speed in the air and pays a landing boost on dirt after BOOST_MIN_AIR, ramp or not. Circuito
// Enzo's deep cut from CP8 to CP9 crosses a mound about 1 m high at about 29 m/s: the review granted flight and boost only past
// a ramp's lip, so it failed real laps there for speed held across the grass (two of them here, names replaced: a 38.815 of
// the organiser's and Ninja2's 38.394, 4 and 5 Dec). Each launch is now found from the ground under the path and the lap's
// own speed, and gets a ramp's window; a lap faster than that window allows still fails.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewer, review } from '../tools/lapsim/review-lap.mjs';

const lap = (f) => JSON.parse(readFileSync(`qa/fixtures/comp/${f}`, 'utf8'));
const LAPS = ['enzo-mound-38815.json', 'enzo-mound-38394.json'];

test('the deep cut\'s mound launches the car: the review finds a launch there on both real laps', async () => {
  const ctx = await reviewer('enzo-v1');
  for (const f of LAPS) {
    const res = review(ctx, lap(f), { measure: true });
    const terrain = res.rampsUsed.filter((u) => u.terrain);
    assert.ok(terrain.some((u) => u.s >= 845 && u.s <= 915), `${f}: a terrain launch on the cut (${JSON.stringify(res.rampsUsed)})`);
    assert.ok(res.rampsUsed.some((u) => !u.terrain && Math.abs(u.s - 925.5) < 1), `${f}: the ramp is still the ramp`);
  }
});

test('real laps over the mound pass the speed check', async () => {
  const ctx = await reviewer('enzo-v1');
  for (const f of LAPS) {
    const res = review(ctx, lap(f), { measure: true });
    assert.ok(res.worst.speed.excess <= 0, `${f}: speed ${res.worst.speed.value} against ${res.worst.speed.bound}`);
    assert.ok(!res.fails.some((x) => x.check === 'speed'), `${f}: ${JSON.stringify(res.fails.map((x) => x.check))}`);
  }
});

test('a lap run 4% faster from CP8 to past the ramp still fails, the launch allowance is not a blank cheque', async () => {
  const ctx = await reviewer('enzo-v1');
  for (const f of LAPS) {
    const b = lap(f), from = b.splits[7], to = b.splits[8] + 600, k = 0.96;
    const cut = (t) => (t <= from ? t : t <= to ? from + (t - from) * k : t - (to - from) * (1 - k));
    const fake = { ...b, ms: Math.round(cut(b.ms)), splits: b.splits.map((t) => Math.round(cut(t))), trace: b.trace.map(([t, x, z, h]) => [Math.round(cut(t)), x, z, h]) };
    const res = review(ctx, fake);
    assert.ok(res.fails.some((x) => x.check === 'speed'), `${f} 4% faster over the mound: ${JSON.stringify(res.fails.map((x) => x.check))}`);
  }
});
