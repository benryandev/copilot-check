// qa/car-level-unit.mjs: the car latches its level across a bridge deck (Circuito Enzo Task 3). nextLevel (car-math.js) is the
// latch rule; the stepCar runs drive the real car (tools/lapsim/car-node.mjs) on the hub plus the figure 8 fixture
// (qa/fixtures/figure8-world.mjs): under the deck on level 0, over it on level 1, and back down off the end by reversing.
import test from 'node:test'; import assert from 'node:assert/strict';
import { nextLevel } from '../ecosystem/js/car-math.js';
import * as T from '../ecosystem/js/terrain.js';
import { loadStepCar } from '../tools/lapsim/car-node.mjs';
import { figure8World, restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

test('driving up the embankment enters the deck on level 1', () => assert.equal(nextLevel({ level: 0, wasOn: false, on: true, y: 4.55, deckY: 4.6, air: false }), 1));
test('driving along the ground enters on level 0', () => assert.equal(nextLevel({ level: 0, wasOn: false, on: true, y: 0.02, deckY: 4.6, air: false }), 0));
test('a car in the air under the deck stays below, however high it flies', () => {
  assert.equal(nextLevel({ level: 0, wasOn: false, on: true, y: 4.5, deckY: 4.6, air: true }), 0);
  assert.equal(nextLevel({ level: 0, wasOn: true, on: true, y: 4.59, deckY: 4.6, air: true }), 0);
});
test('off the top of the embankment the car enters on level 1, in the air or not, at any height', () => {
  assert.equal(nextLevel({ level: 0, wasOn: false, on: true, y: 6.5, deckY: 4.6, air: true, fromBank: true }), 1);
  assert.equal(nextLevel({ level: 0, wasOn: false, on: true, y: 4.2, deckY: 4.6, air: false, fromBank: true }), 1);
  assert.equal(nextLevel({ level: 0, wasOn: false, on: true, y: 4.5, deckY: 4.6, air: true, fromBank: false }), 0, 'through the side in the air: below');
  assert.equal(nextLevel({ level: 0, wasOn: true, on: true, y: 4.5, deckY: 4.6, air: true, fromBank: true }), 0, 'already under it: the latch holds');
  assert.equal(nextLevel({ level: 1, wasOn: true, on: false, y: 4.6, deckY: 4.6, air: false, fromBank: true }), 0, 'off the footprint: 0');
});
test('leaving the footprint clears the latch', () => assert.equal(nextLevel({ level: 1, wasOn: true, on: false, y: 4.6, deckY: 4.6, air: false }), 0));
test('while on the footprint the latched level holds', () => {
  assert.equal(nextLevel({ level: 1, wasOn: true, on: true, y: 0, deckY: 4.6, air: false }), 1);
  assert.equal(nextLevel({ level: 0, wasOn: true, on: true, y: 4.6, deckY: 4.6, air: false }), 0);
});

const { stepCar, colliders } = await loadStepCar();
const DT = 1 / 60;
const fakeCar = (s) => ({ s, group: { position: { set() {} }, rotation: {} }, tilt: { rotation: {}, scale: { set() {} } }, wheels: [] });
// A lapsim-style state with no level field: a missing level is level 0
const carAt = (x, z, yaw, speed) => fakeCar({ x, y: T.groundHeight(x, z, 0), z, heading: Math.atan2(-Math.sin(yaw), -Math.cos(yaw)), speed, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false });
const local = (deck, car) => { const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), dx = car.s.x - deck.x, dz = car.s.z - deck.z; return { u: dx * fx + dz * fz, v: -dx * fz + dz * fx }; };

test('200 frames at 24 m/s along the under arm stay on the ground and end past the deck', async () => {
  const { track, deck } = await figure8World(); colliders.length = 0;
  const yaw = Math.atan2(track.at(deck.sUnder).fx, track.at(deck.sUnder).fz), fx = Math.sin(yaw), fz = Math.cos(yaw);
  const car = carAt(deck.x - fx * 40, deck.z - fz * 40, yaw, 24);
  let passed = false;
  for (let i = 0; i < 200; i++) {
    stepCar(car, { up: true }, DT);
    assert.ok(car.s.y < 0.5, `frame ${i}: y ${car.s.y}`);
    if (T.deckAt(car.s.x, car.s.z) === deck) { passed = true; assert.equal(car.s.level, 0, `frame ${i}`); }
  }
  assert.ok(passed, 'the run went under the deck');
  assert.ok((car.s.x - deck.x) * fx + (car.s.z - deck.z) * fz > 20, 'ends past the deck');
});

test('300 frames along the over arm from the foot of the run cross the deck on level 1 and come down the far side', async () => {
  const { deck } = await figure8World(); colliders.length = 0;
  const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), foot = deck.halfLen + deck.run;
  const car = carAt(deck.x - fx * foot, deck.z - fz * foot, deck.yaw, 24);
  let best = Infinity, yAtCentre = null;
  for (let i = 0; i < 300; i++) {
    stepCar(car, { up: true }, DT);
    const { u } = local(deck, car);
    if (Math.abs(u) <= deck.halfLen) assert.equal(car.s.level, 1, `frame ${i} on the deck at u ${u}: level ${car.s.level}, y ${car.s.y}`);
    if (Math.abs(u) < best) { best = Math.abs(u); yAtCentre = car.s.y; }
  }
  assert.ok(best < 0.5, `closest to the centre ${best}`);
  assert.ok(Math.abs(yAtCentre - deck.deckY) < 0.1 && Math.abs(deck.deckY - 4.6) < 0.1, `y at the centre ${yAtCentre}, deck ${deck.deckY}`);
  assert.ok(local(deck, car).u > deck.halfLen + deck.run * 0.8, `ends at u ${local(deck, car).u}`);
  assert.ok(car.s.y < 0.5, `ends at y ${car.s.y}`);
  assert.equal(car.s.level, 0);
});

test('a car that stops on the deck and reverses back down the embankment ends on the ground on level 0', async () => {
  const { deck } = await figure8World(); colliders.length = 0;
  const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), foot = deck.halfLen + deck.run;
  const car = carAt(deck.x - fx * foot, deck.z - fz * foot, deck.yaw, 18);
  for (let i = 0; i < 600 && local(deck, car).u < -deck.halfLen / 2; i++) stepCar(car, { up: true }, DT); // up the run onto the deck
  for (let i = 0; i < 600 && car.s.speed > 0; i++) stepCar(car, { down: true }, DT); // brake to a stop
  assert.ok(T.deckAt(car.s.x, car.s.z) === deck, `stopped on the deck at u ${local(deck, car).u}`);
  assert.equal(car.s.level, 1);
  assert.ok(Math.abs(car.s.y - deck.deckY) < 0.05, `on the deck at y ${car.s.y}`);
  for (let i = 0; i < 60 * 15 && local(deck, car).u > -foot - 3; i++) stepCar(car, { down: true }, DT); // reverse down the run
  assert.ok(local(deck, car).u <= -foot - 3, `reversed to u ${local(deck, car).u}`);
  assert.equal(car.s.level, 0);
  assert.ok(car.s.y < 0.5, `ends at y ${car.s.y}`);
});

test('a car flying up under the deck has its rise stopped at the deck', async () => {
  const { track, deck } = await figure8World(); colliders.length = 0;
  const p = track.at(deck.sUnder), yaw = Math.atan2(p.fx, p.fz);
  const car = carAt(deck.x, deck.z, yaw, 0);
  car.s.air = true; car.s.vy = 20; car.s.y = deck.deckY - 1.5; // at the deck's centre, its roof 0.1 m into the 0.6 m margin, rising fast
  stepCar(car, {}, DT);
  assert.equal(car.s.level, 0);
  assert.ok(car.s.vy <= 0, `vy ${car.s.vy}`);
});

test('placeLevel: 0 off any footprint; on one the arm level at the lap distance given, 0 with none', async () => {
  const { track, deck } = await figure8World();
  const off = track.at(deck.sUnder + 30); assert.equal(T.placeLevel(off.x, off.z, deck.sUnder + 30), 0);
  assert.equal(T.placeLevel(deck.x, deck.z, deck.sOver), 1);
  assert.equal(T.placeLevel(deck.x, deck.z, deck.sUnder), 0);
  assert.equal(T.placeLevel(deck.x, deck.z), 0);
  restoreHub();
  assert.equal(T.placeLevel(0, 0, 10), 0);
});
