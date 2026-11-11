import test from 'node:test'; import assert from 'node:assert/strict';
import { seeded } from '../tools/lapsim/opt.mjs';

// The optimiser's moves come from seeded(rng): each seed must give its own stream, and a long one. The generator before
// 12 Nov 2026 multiplied past 2^53 in a double, so every seed fell into one cycle of 10,466 draws within a few thousand
// draws (the final review's probe): two climbs with different seeds replayed the same moves.
const stream = (seed, n) => { const r = seeded(seed), out = new Float64Array(n); for (let i = 0; i < n; i++) out[i] = r(); return out; };

test('seeded: draws lie in [0, 1) and a seed replays its own stream', () => {
  const a = stream(7, 1000), b = stream(7, 1000);
  assert.deepEqual(a, b);
  assert.ok(a.every((v) => v >= 0 && v < 1));
});

test('seeded: distinct seeds never join one stream (no shared tail after 20,000 draws)', () => {
  const N = 50_000, seeds = [1, 2, 3, 5, 7, 11, 13, 17, 21, 42, 99, 1234];
  const tails = seeds.map((s) => stream(s, N).slice(20_000, 20_064).join(','));
  assert.equal(new Set(tails).size, seeds.length, 'every seed has its own stream past 20,000 draws');
  // and no seed's later draws turn up in another's: the 64 draws at 40,000 of seed 7 appear nowhere in seed 21's first 50,000
  const a = stream(7, N), b = stream(21, N), probe = a.slice(40_000, 40_004);
  for (let i = 0; i + 4 <= N; i++) assert.ok(!(b[i] === probe[0] && b[i + 1] === probe[1] && b[i + 2] === probe[2] && b[i + 3] === probe[3]), `seed 21 meets seed 7's stream at draw ${i}`);
});

test('seeded: no cycle shorter than 1,000,000 draws (a 30,000-iteration climb takes a few hundred thousand)', () => {
  // the reference window is taken after 20,000 draws, past any run-in before a stream settles into its cycle
  const r = seeded(7);
  for (let i = 0; i < 20_000; i++) r();
  const first = [r(), r(), r(), r()];
  for (let i = 4; i < 1_000_000; i++) {
    const v = r();
    if (v === first[0]) { const s = [v, r(), r(), r()]; i += 3; assert.ok(!(s[1] === first[1] && s[2] === first[2] && s[3] === first[3]), `the stream repeats after ${i - 3} draws`); }
  }
});
