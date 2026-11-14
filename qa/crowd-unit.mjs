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
  assert.ok(Math.abs(b.x - TANK.chute.x) <= 1.1 && Math.abs(b.z - TANK.chute.z) <= 0.9 && b.y > TANK.top - 0.9, 'leaves the chute mouth (jittered across its width and depth)');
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
    assert.ok(live(u).length >= 15, `${live(u).length} large balls`); assert.ok(frac(u) >= 0.6 && frac(u) <= 0.9, `large ${seed}: ${(frac(u) * 100).toFixed(0)} percent`);
    assert.ok(Math.max(...live(u).map((b) => b.y + b.r)) <= RIM + TOL); balls += live(u).length;
  }
  assert.ok(balls / 5 >= 18, `a large run keeps ${(balls / 5).toFixed(1)} balls on average`);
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

test('taking a ball away wakes the pile: the oldest ball with nothing on it shrinks over 0.4 s, a column is not pulled out from under the rest', () => {
  const t = createTank({ seed: 6, cap: 40 }); t.seed(trades(40, 12));
  checkPile(t, 'before');
  const ids = t.balls.map((b) => b.id);
  t.push({ usd: 300, buy: true }); t.step(1 / 60); t.step(1 / 60);
  const going = t.balls.filter((b) => b.dying);
  assert.equal(going.length, 1, 'one ball is shrinking');
  assert.ok(going[0].scale < 1 && going[0].dying > 0);
  // it is the oldest of those with no ball resting on it
  const carries = (b) => t.balls.some((o) => o !== b && o.y > b.y + 0.01 && Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z) <= o.r + b.r + 0.04);
  const free = t.balls.filter((b) => !carries(b) && b.id <= Math.max(...ids));
  assert.equal(going[0].id, Math.min(...free.map((b) => b.id)), 'the oldest free ball');
  assert.equal(t.asleep, false, 'and the pile is awake');
  for (let i = 0; i < 45; i++) t.step(1 / 60);
  assert.equal(t.balls.some((b) => b.id === going[0].id), false, 'gone within the second');
  run(t, 15); assert.equal(t.asleep, true);
  checkPile(t, 'after the eviction');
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

// ── No perching (14 Nov 2026: the live tank stood balls in a column under the chute) ──
const wallsTouched = (b) => (b.x - b.r <= TANK.x0 + 0.03) + (b.x + b.r >= TANK.x1 - 0.03) + (b.z - b.r <= TANK.z0 + 0.03) + (b.z + b.r >= TANK.z1 - 0.03);
function perches(t) {
  const bs = live(t), out = [];
  for (const b of bs) {
    if (b.y - b.r <= TANK.floor + 0.03) continue;
    const near = bs.filter((o) => o !== b && dist(b, o) <= b.r + o.r + 0.04), lower = near.filter((o) => o.y < b.y - 0.01);
    // a seat: on the floor, or two balls beneath, or held at three points (balls and walls) at once; a single ball under it with
    // fewer than three contacts is a perch
    if (lower.length <= 1 && near.length + wallsTouched(b) < 3) out.push(`${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)} on ${lower.length}`);
  }
  return out;
}
// the pile's highest point against its median top surface, on a 0.3 m grid of columns that hold a ball
function spire(t) {
  const cell = 0.3, top = new Map();
  for (const b of live(t)) {
    const i0 = Math.floor((b.x - b.r - TANK.x0) / cell), i1 = Math.floor((b.x + b.r - TANK.x0) / cell), k0 = Math.floor((b.z - b.r - TANK.z0) / cell), k1 = Math.floor((b.z + b.r - TANK.z0) / cell);
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) { const dx = TANK.x0 + (i + 0.5) * cell - b.x, dz = TANK.z0 + (k + 0.5) * cell - b.z, d2 = dx * dx + dz * dz; if (d2 < b.r * b.r) { const h = b.y + Math.sqrt(b.r * b.r - d2); top.set(`${i},${k}`, Math.max(top.get(`${i},${k}`) ?? 0, h)); } }
  }
  const hs = [...top.values()].sort((a, b) => a - b), median = hs[Math.floor(hs.length / 2)];
  return { max: hs[hs.length - 1], median, rise: hs[hs.length - 1] - median };
}
function dropsOntoFull(seed, n = 40, mk = trades) {
  const t = createTank({ seed }); t.seed(trades(220, seed * 5));
  const frames = [], r = mulberry32(seed + 100);
  for (let i = 0; i < n; i++) {
    t.push(mk === trades ? { usd: Math.min(5e5, 50 * Math.exp(r() * 3.4)), buy: r() < 0.5 } : { usd: 1e5 + r() * 4e5, buy: true });
    let f = 0; while (!(t.asleep && !t.queue.length) && f < 900) { t.step(1 / 60); f++; } frames.push(f);
  }
  return { t, frames };
}
test('no ball rests perched on another: after seeds, large runs and 40 drops onto a full tank, none stands on a single ball with fewer than three contacts', () => {
  for (const seed of [1, 2, 3, 4]) {
    const a = createTank({ seed }); a.seed(trades(300, seed * 7)); assert.deepEqual(perches(a), [], `ordinary seed ${seed}`);
    const b = createTank({ seed }); b.seed(bigTrades(40, seed)); assert.deepEqual(perches(b), [], `large seed ${seed}`);
    const { t } = dropsOntoFull(seed); assert.deepEqual(perches(t), [], `40 drops onto a full tank, seed ${seed}`);
    const L = dropsOntoFull(seed, 25, bigTrades); assert.deepEqual(perches(L.t), [], `25 large drops, seed ${seed}`);
  }
});
test('no spire: the pile\'s highest point stays within 1.2 m of its median top, under the rim, everything supported, after 40 drops', () => {
  for (const seed of [1, 2, 3, 4]) {
    const { t } = dropsOntoFull(seed), s = spire(t);
    assert.ok(s.rise <= 1.2, `seed ${seed}: the highest point is ${s.rise.toFixed(2)} m above the median top`);
    assert.ok(s.max <= RIM + TOL, `seed ${seed}: top ${s.max.toFixed(2)} over the rim`);
    checkPile(t, `after 40 drops, seed ${seed}`);
    const e = createTank({ seed }); e.seed(trades(300, seed * 7)); assert.ok(spire(e).rise <= 1.2, `a seeded pile, seed ${seed}: ${spire(e).rise.toFixed(2)} m`);
  }
});
test('a drop onto a full tank settles in under 2.5 s, and sleep is still bit-identical afterwards', () => {
  for (const seed of [1, 2, 3]) {
    const { t, frames } = dropsOntoFull(seed), worst = Math.max(...frames) / 60, sorted = [...frames].sort((a, b) => a - b), p90 = sorted[Math.floor(sorted.length * 0.9)] / 60;
    console.log(`# seed ${seed}: settle after a drop, worst ${worst.toFixed(2)} s, 90th percentile ${p90.toFixed(2)} s`);
    assert.ok(p90 < 2.5 && worst < 3.5, `worst ${worst.toFixed(2)} s, 90th percentile ${p90.toFixed(2)} s`);
    const snap = JSON.stringify(t.balls); for (let i = 0; i < 300; i++) t.step(1 / 60); assert.equal(JSON.stringify(t.balls), snap);
  }
});
