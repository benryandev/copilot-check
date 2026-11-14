// CrowdTime's tank: the pure simulation and mappings (ecosystem/js/crowd-math.js): node --test qa/crowd-unit.mjs
// A real three-dimensional pile: spheres collide in x, y and z with each other and the six bounds (14 Nov 2026: from the
// side, balls simulated as circles in the front plane floated in mid-air).
import test from 'node:test'; import assert from 'node:assert/strict';
import { TANK, R_MIN, R_MAX, radiusFor, sideOf, createTank, mulberry32, DROPS_PER_S, RIM, topUp } from '../ecosystem/js/crowd-math.js';

const trades = (n, seed = 7, span = 3.4) => { const r = mulberry32(seed); return Array.from({ length: n }, () => ({ usd: Math.min(5e5, 50 * Math.exp(r() * span)), buy: r() < 0.5 })); };
const bigTrades = (n, seed = 7) => { const r = mulberry32(seed); return Array.from({ length: n }, () => ({ usd: 1e5 + r() * 4e5, buy: r() < 0.5 })); };
const live = (t) => t.balls.filter((b) => !b.dying);
const run = (t, s = 12) => { for (let i = 0; i < s * 60 && !(t.asleep && !t.queue.length); i++) t.step(1 / 60); return t; };
const TOL = 0.03;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function checkPile(t, label) {
  const bs = live(t);
  for (const b of bs) {
    assert.ok(b.x >= TANK.x0 + b.r - TOL && b.x <= TANK.x1 - b.r + TOL, `${label}: x ${b.x}`);
    assert.ok(b.z >= TANK.z0 + b.r - TOL && b.z <= TANK.z1 - b.r + TOL, `${label}: z ${b.z}`);
    assert.ok(b.y >= TANK.floor + b.r - TOL, `${label}: below the floor`);
    assert.ok(b.y + b.r <= TANK.top + TOL, `${label}: above the top (${(b.y + b.r).toFixed(2)})`);
    const onFloor = b.y - b.r <= TANK.floor + TOL;
    const onBall = bs.some((o) => o !== b && o.y < b.y - 0.005 && dist(b, o) <= b.r + o.r + TOL);
    assert.ok(onFloor || onBall, `${label}: a ball hangs unsupported at ${b.x.toFixed(2)}, ${b.y.toFixed(2)}, ${b.z.toFixed(2)}`);
  }
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const ov = bs[i].r + bs[j].r - dist(bs[i], bs[j]);
    assert.ok(ov < TOL, `${label}: balls ${i} and ${j} overlap by ${ov.toFixed(3)}`);
  }
}

test('radius: log scale from the smallest trade to a whale, clamped', () => {
  assert.equal(radiusFor(50), R_MIN); assert.equal(radiusFor(1), R_MIN); assert.equal(radiusFor(0), R_MIN);
  assert.ok(Math.abs(radiusFor(500000) - R_MAX) < 1e-9); assert.equal(radiusFor(5e9), R_MAX);
  assert.ok(radiusFor(500) < radiusFor(5000) && radiusFor(5000) < radiusFor(50000));
  assert.equal(R_MIN, 0.22); assert.equal(R_MAX, 0.55);
});
test('side: a buy is long and green, a sell is short and red (the yard\'s own rule: buy = taker bought)', () => {
  assert.equal(sideOf(true), 'long'); assert.equal(sideOf(false), 'short');
});
test('a fixed seed gives the same pile, a different seed another', () => {
  const go = (seed) => { const t = createTank({ seed }); t.seed(trades(30)); return t.balls.map((b) => [b.x, b.y, b.z].map((v) => v.toFixed(5)).join()).join('|'); };
  assert.equal(go(3), go(3)); assert.notEqual(go(3), go(4));
});

test('a ball leaves the chute mouth, falls and rests on the floor inside all six bounds; the tank sleeps', () => {
  const t = createTank({ seed: 1 });
  t.push({ usd: 5000, buy: true }); t.step(1 / 60);
  const b = t.balls[0];
  assert.ok(Math.abs(b.x - TANK.chute.x) < 0.5 && Math.abs(b.z - TANK.chute.z) < 0.5 && b.y > TANK.top - 0.9, 'leaves the chute mouth');
  assert.equal(t.asleep, false);
  run(t, 6);
  assert.equal(t.asleep, true);
  assert.ok(Math.abs(b.y - (TANK.floor + b.r)) < 0.02, `rests on the floor: ${b.y}`);
  checkPile(t, 'one ball');
  assert.equal(b.buy, true);
});

test('settled piles are supported in every view: on the floor or on a lower ball, inside the bounds, no overlap (ordinary and large runs, several seeds)', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const t = createTank({ seed }); t.seed(trades(90, seed * 11));
    assert.equal(t.asleep, true); checkPile(t, `ordinary ${seed}`);
    const u = createTank({ seed }); u.seed(bigTrades(20, seed));
    assert.equal(u.asleep, true); checkPile(u, `large ${seed}`);
  }
});

test('live drops one at a time end supported too, and each settles quickly', () => {
  const t = createTank({ seed: 8 });
  for (const tr of trades(40, 5)) { t.push(tr); let s = 0; while (!(t.asleep && !t.queue.length) && s < 600) { t.step(1 / 60); s++; } assert.ok(s / 60 < 4, `settled in ${s / 60} s`); }
  checkPile(t, 'after 40 live drops');
});

const frac = (t) => (Math.max(...live(t).map((b) => b.y + b.r)) - TANK.floor) / (TANK.top - TANK.floor);
test('a fuller tank: an ordinary run settles around 70 to 85 percent of the height, a large run still fills it, nothing above the rim', () => {
  let sum = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const t = createTank({ seed }); t.seed(trades(300, seed * 9));
    const f = frac(t); sum += f;
    assert.ok(f >= 0.62 && f <= 0.9, `ordinary ${seed}: ${(f * 100).toFixed(0)} percent`);
    assert.ok(live(t).length >= 110, `ordinary ${seed}: ${live(t).length} balls`);
    assert.ok(Math.max(...live(t).map((b) => b.y + b.r)) <= RIM + TOL, 'under the rim');
    const w = createTank({ seed }); w.seed(trades(300, seed * 9, 5));
    assert.ok(frac(w) >= 0.62 && frac(w) <= 0.9, `wide sizes ${seed}: ${(frac(w) * 100).toFixed(0)} percent`);
  }
  assert.ok(sum / 5 >= 0.68 && sum / 5 <= 0.85, `mean ${(sum / 5 * 100).toFixed(0)} percent`);
  let balls = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const u = createTank({ seed }); u.seed(bigTrades(40, seed));
    assert.ok(live(u).length >= 18, `${live(u).length} large balls`); assert.ok(frac(u) >= 0.6 && frac(u) <= 0.9, `large ${seed}: ${(frac(u) * 100).toFixed(0)} percent`);
    assert.ok(Math.max(...live(u).map((b) => b.y + b.r)) <= RIM + TOL); balls += live(u).length;
  }
  assert.ok(balls / 5 >= 20, `a large run keeps ${(balls / 5).toFixed(1)} balls on average`);
});
test('live: a run of ordinary trades fills the tank and keeps it full; a run of large trades after it does not empty it', () => {
  const t = createTank({ seed: 3 }), r = mulberry32(4);
  for (let i = 0; i < 330; i++) { t.push({ usd: Math.min(5e5, 50 * Math.exp(r() * 3.4)), buy: r() < 0.5 }); for (let f = 0; f < 15; f++) t.step(1 / 60); }
  run(t, 20); assert.ok(frac(t) >= 0.62 && frac(t) <= 0.92, `${(frac(t) * 100).toFixed(0)} percent`); checkPile(t, 'filled live');
  for (let i = 0; i < 25; i++) { t.push({ usd: 1e5 + r() * 4e5, buy: true }); for (let f = 0; f < 15; f++) t.step(1 / 60); }
  run(t, 20); assert.ok(frac(t) >= 0.6, `after the large run: ${(frac(t) * 100).toFixed(0)} percent`); assert.ok(live(t).length >= 20, `${live(t).length} balls`);
  assert.ok(Math.max(...live(t).map((b) => b.y + b.r)) <= TANK.top);
  checkPile(t, 'after a large run');
});
test('topUp: repeats sizes from the trades the page has, deterministically, keeping the real ones last', () => {
  const have = trades(12, 3), a = topUp(have, 100, 5), b = topUp(have, 100, 5), c = topUp(have, 100, 6);
  assert.equal(a.length, 100); assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  assert.deepEqual(a.slice(-12), have); assert.ok(a.slice(0, 88).every((x) => have.some((h) => h.usd === x.usd)));
  assert.deepEqual(topUp([], 10), []); assert.equal(topUp(trades(200), 50).length, 50);
});

test('it truly sleeps: a settled pile is bit-identical across further steps and the tick does no work', () => {
  const t = createTank({ seed: 4 }); t.seed(trades(60, 3));
  assert.equal(t.asleep, true);
  const snap = JSON.stringify(t.balls);
  for (let i = 0; i < 600; i++) assert.equal(t.step(1 / 60), false);
  assert.equal(JSON.stringify(t.balls), snap, 'positions unchanged to the last bit');
  const t0 = process.hrtime.bigint(); for (let i = 0; i < 10000; i++) t.step(1 / 60); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 20, `10,000 asleep ticks took ${ms.toFixed(1)} ms`);
  // and a live pile reaches sleep by itself after the last drop
  const u = createTank({ seed: 5 }); for (const tr of trades(12, 2)) u.push(tr);
  run(u, 15); assert.equal(u.asleep, true); const s2 = JSON.stringify(u.balls); u.step(1 / 60); assert.equal(JSON.stringify(u.balls), s2);
});

test('taking the oldest ball away wakes the pile: what rested on it falls and settles, nothing hangs; evicted balls shrink over 0.4 s', () => {
  const t = createTank({ seed: 6, cap: 40 }); t.seed(trades(40, 12));
  checkPile(t, 'before');
  const first = t.balls[0].id;
  t.push({ usd: 300, buy: true }); t.step(1 / 60); t.step(1 / 60);
  const old = t.balls.find((b) => b.id === first);
  assert.ok(old && old.dying > 0 && old.scale < 1, 'the oldest is shrinking');
  assert.equal(t.asleep, false, 'and the pile is awake');
  for (let i = 0; i < 45; i++) t.step(1 / 60);
  assert.equal(t.balls.some((b) => b.id === first), false, 'gone within the second');
  run(t, 15); assert.equal(t.asleep, true);
  checkPile(t, 'after the eviction');
  // the ball removed from underneath: every ball that rested on it has moved or is still supported
});

test('a burst drops at most four a second and a huge backlog is trimmed', () => {
  const t = createTank({ seed: 1 });
  for (const tr of trades(500, 2)) t.push(tr);
  assert.ok(t.queue.length <= 12, `queue trimmed to ${t.queue.length}`);
  let dropped = 0;
  for (let i = 0; i < 60; i++) { const n = t.balls.length; t.step(1 / 60); dropped += Math.max(0, t.balls.length - n); }
  assert.ok(dropped <= DROPS_PER_S + 1, `${dropped} dropped in one second`); assert.equal(DROPS_PER_S, 4);
});

test('a long hidden gap does not catch up: a step is clamped to 50 ms', () => {
  const t = createTank({ seed: 1 }); t.push({ usd: 900, buy: true }); t.step(0.016);
  const y0 = t.balls[0].y; t.step(30);
  assert.ok(y0 - t.balls[0].y < 1, 'one clamped step, not thirty seconds of falling');
});

test('reduced motion: addSettled leaves the ball resting at once, never in mid-air', () => {
  const t = createTank({ seed: 3 });
  for (const tr of trades(30, 4)) { t.addSettled(tr); assert.equal(t.asleep, true); }
  checkPile(t, 'settled one by one');
});

test('step cost: a step with the pile awake', () => {
  const t = createTank({ seed: 9 }); t.seed(trades(120, 6));
  t.push({ usd: 800, buy: true }); t.step(0.016);
  const t0 = process.hrtime.bigint(); let n = 0; while (!t.asleep && n < 300) { t.step(1 / 60); n++; }
  const per = Number(process.hrtime.bigint() - t0) / 1e6 / Math.max(1, n);
  console.log(`# ${live(t).length} balls: ${per.toFixed(3)} ms a frame while awake (${n} frames)`);
  assert.ok(per < 3, `${per} ms`);
});

test('the seed in slices is the seed at once: bit-identical piles however the work is cut, and every slice stays inside its budget', () => {
  const list = trades(170, 21), whole = createTank({ seed: 6 }); whole.seed(list);
  const ref = JSON.stringify(whole.balls);
  for (const cuts of [[1], [7], [37, 5, 101], [1000]]) {
    const t = createTank({ seed: 6 }), job = t.seedJob(list); let i = 0, units = 0;
    for (;;) { const n = cuts[i++ % cuts.length]; let done = false; for (let k = 0; k < n && !done; k++) { done = job.next().done; units++; } if (done) break; }
    assert.equal(JSON.stringify(t.balls), ref, `cut every ${cuts}`); assert.equal(t.asleep, true);
  }
  // seedWork: a time budget, slices of whatever fits. The clock is the test's own (one unit of work costs 1 ms on it), so the budget
  // rule is checked exactly: a wall-clock bound failed under a loaded suite (95th percentile 7.38 ms against 7, 14 Nov 2026)
  let clock = 0; const now = () => clock++;
  const t = createTank({ seed: 6 }), job = t.seedJob(list), sizes = [];
  for (;;) { const c0 = clock; const done = t.seedWork(job, 3, now); sizes.push(clock - c0 - 1); if (done) break; }
  assert.equal(JSON.stringify(t.balls), ref, 'timed slices give the same pile');
  assert.ok(sizes.length > 100, `${sizes.length} slices`);
  for (const n of sizes.slice(0, -1)) assert.equal(n, 3, 'a slice stops at the first unit that reaches its 3 ms budget');
  assert.ok(sizes.at(-1) >= 0 && sizes.at(-1) <= 3, 'the last slice ends with the job, inside the budget');
  // and on the real clock it still finishes with the same pile (timings printed, not asserted)
  const r = createTank({ seed: 6 }), rj = r.seedJob(list), times = [];
  for (;;) { const t0 = performance.now(); const done = r.seedWork(rj, 3); times.push(performance.now() - t0); if (done) break; }
  assert.equal(JSON.stringify(r.balls), ref, 'real-clock slices give the same pile');
  console.log(`# seed in ${times.length} slices, worst ${Math.max(...times).toFixed(2)} ms, total ${times.reduce((a, b) => a + b).toFixed(0)} ms`);
});
