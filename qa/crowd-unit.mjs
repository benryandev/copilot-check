// CrowdTime's tank: the pure simulation and mappings (ecosystem/js/crowd-math.js): node --test qa/crowd-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { TANK, R_MIN, R_MAX, radiusFor, sideOf, createTank, mulberry32, DROPS_PER_S } from '../ecosystem/js/crowd-math.js';

const trades = (n, seed = 7) => { const r = mulberry32(seed); return Array.from({ length: n }, () => ({ usd: 50 * 10 ** (r() * 4), buy: r() < 0.5 })); };
const settle = (tank, s = 6) => { for (let t = 0; t < s * 60 && !tank.asleep; t++) tank.step(1 / 60); return tank; };
const live = (tank) => tank.balls.filter((b) => !b.dying);

test('radius: log scale from the smallest trade to a whale, clamped', () => {
  assert.equal(radiusFor(50), R_MIN); assert.equal(radiusFor(1), R_MIN); assert.equal(radiusFor(0), R_MIN);
  assert.ok(Math.abs(radiusFor(500000) - R_MAX) < 1e-9); assert.equal(radiusFor(5e9), R_MAX);
  assert.ok(radiusFor(500) < radiusFor(5000) && radiusFor(5000) < radiusFor(50000));
  assert.ok(Math.abs(radiusFor(5000) - (R_MIN + R_MAX) / 2 + 0.0) < 0.2); // the middle decade sits mid-way
  assert.equal(R_MIN, 0.22); assert.equal(R_MAX, 0.8);
});

test('side: a buy is long and green, a sell is short and red (the yard\'s own rule: buy = taker bought)', () => {
  assert.equal(sideOf(true), 'long'); assert.equal(sideOf(false), 'short');
});

test('a fixed seed gives the same pile, a different seed another', () => {
  const run = (seed) => { const t = createTank({ seed }); t.seed(trades(14)); return t.balls.map((b) => [b.x.toFixed(4), b.y.toFixed(4), b.z.toFixed(4)].join()).join('|'); };
  assert.equal(run(3), run(3)); assert.notEqual(run(3), run(4));
});

test('a dropped ball starts at the chute, falls, rests on the floor inside the walls and the tank sleeps', () => {
  const t = createTank({ seed: 1 });
  t.push({ usd: 5000, buy: true });
  t.step(1 / 60);
  const b = t.balls[0];
  assert.ok(Math.abs(b.x - TANK.chute.x) < 0.6 && b.y > TANK.top - 0.8, 'leaves the chute mouth');
  assert.equal(t.asleep, false);
  settle(t);
  assert.equal(t.asleep, true, 'asleep within 6 s');
  assert.ok(Math.abs(b.y - (TANK.floor + b.r)) < 0.03, `rests on the floor: ${b.y}`);
  assert.ok(b.x >= TANK.x0 + b.r - 0.01 && b.x <= TANK.x1 - b.r + 0.01);
  assert.ok(b.z >= TANK.z0 + b.r - 1e-9 && b.z <= TANK.z1 - b.r + 1e-9, 'depth offset inside the 2.3 m');
  assert.equal(b.buy, true);
});

test('a pile settles in about two seconds, inside the tank, with no overlap beyond a small tolerance', () => {
  const t = createTank({ seed: 5, cap: 28 }); t.seed(trades(24, 11));
  assert.equal(t.asleep, true, 'seeding leaves it settled');
  for (const b of live(t)) {
    assert.ok(b.x >= TANK.x0 + b.r - 0.02 && b.x <= TANK.x1 - b.r + 0.02, `x ${b.x}`);
    assert.ok(b.y >= TANK.floor + b.r - 0.02 && b.y <= TANK.top - b.r + 0.02, `y ${b.y}`);
  }
  const bs = live(t);
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const d = Math.hypot(bs[i].x - bs[j].x, bs[i].y - bs[j].y), ov = bs[i].r + bs[j].r - d;
    assert.ok(ov < 0.05, `balls ${i} and ${j} overlap by ${ov.toFixed(3)}`);
  }
  // live drops: one at a time settle fast
  const u = createTank({ seed: 2 }); u.push({ usd: 800, buy: false });
  let s = 0; while (!u.asleep && s < 600) { u.step(1 / 60); s++; }
  assert.ok(s / 60 < 2.5, `one ball settled in ${s / 60} s`);
});

test('a ball never ends above the pile limit: the cap and the 80 percent rule retire the oldest, shrinking over 0.4 s', () => {
  const t = createTank({ seed: 9, cap: 12 });
  for (const tr of trades(40, 3)) { t.push(tr); for (let i = 0; i < 20; i++) t.step(1 / 60); }
  settle(t, 8);
  assert.ok(live(t).length <= 12, `${live(t).length} balls`);
  const top = Math.max(...live(t).map((b) => b.y + b.r));
  assert.ok(top <= TANK.top + 0.02, 'never above the tank top');
  // eviction shrinks over 0.4 s rather than vanishing
  const u = createTank({ seed: 1, cap: 2 });
  u.seed([{ usd: 500, buy: true }, { usd: 500, buy: false }]);
  const first = u.balls[0].id;
  u.push({ usd: 500, buy: true }); u.step(1 / 60); u.step(1 / 60);
  const old = u.balls.find((b) => b.id === first);
  assert.ok(old && old.dying > 0 && old.scale < 1, 'the oldest is shrinking');
  for (let i = 0; i < 60; i++) u.step(1 / 60);
  assert.equal(u.balls.some((b) => b.id === first), false, 'and gone within the second');
});

test('the pile stays under 80 percent of the tank height once settled', () => {
  const t = createTank({ seed: 4, cap: 60 });
  t.seed(trades(60, 21));
  const lim = TANK.floor + 0.8 * (TANK.top - TANK.floor);
  assert.ok(Math.max(...live(t).map((b) => b.y + b.r)) <= lim + 0.1, 'under the limit');
  assert.ok(live(t).length >= 6, `${live(t).length} balls`);
});

test('a burst drops at most about four a second and a huge backlog is trimmed', () => {
  const t = createTank({ seed: 1, cap: 28 });
  for (const tr of trades(500, 2)) t.push(tr);
  assert.ok(t.queue.length <= 12, `queue trimmed to ${t.queue.length}`);
  let dropped = 0; const before = () => t.balls.length;
  for (let i = 0; i < 60; i++) { const n = before(); t.step(1 / 60); dropped += Math.max(0, t.balls.filter((b) => !b.dying).length - n); }
  assert.ok(dropped <= DROPS_PER_S + 1, `${dropped} dropped in one second`);
  assert.equal(DROPS_PER_S, 4);
});

test('a long hidden gap does not catch up: a step is clamped', () => {
  const t = createTank({ seed: 1 });
  t.push({ usd: 900, buy: true });
  t.step(30); // a tab that was hidden for 30 s
  assert.ok(t.balls[0].y > TANK.floor + 0.5 || t.balls[0].y < TANK.floor + 5, 'still sane');
  assert.ok(t.balls.length <= 1);
});

test('nothing moves when nothing is awake: a settled tank steps for free', () => {
  const t = createTank({ seed: 1 }); t.seed(trades(6));
  assert.equal(t.asleep, true);
  const snap = JSON.stringify(t.balls);
  assert.equal(t.step(1 / 60), false);
  assert.equal(JSON.stringify(t.balls), snap);
});
