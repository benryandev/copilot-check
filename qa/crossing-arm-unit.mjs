// qa/crossing-arm-unit.mjs: the right arm at a crossing (Circuito Enzo Task 5). Where a track crosses itself, the nearest piece
// of track (terrain.js roadInfo) can be either arm; trackInfo picks the one the car is on: on a deck's footprint by its level
// (1 the over arm, else the under arm), on an embankment the over arm, beside the deck the under arm. The surface (onTarmac,
// onDirt, besideTarmac), the grass and the lap distance (lapDistance) read it. Run on the hub plus the figure 8 fixture
// (qa/fixtures/figure8-world.mjs); with the hub alone (no decks) trackInfo is roadInfo.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../ecosystem/js/terrain.js';
import { makeSim } from '../tools/lapsim/sim.mjs';
import { loadStepCar } from '../tools/lapsim/car-node.mjs';
import { figure8World, restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

const lapGap = (a, b, len) => Math.abs((((a - b) % len) + len * 1.5) % len - len / 2); // wrapped lap distance between two s
// A point `u` m along the over arm and `v` m across it, in the deck's frame
const at = (deck, u, v) => { const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw); return [deck.x + fx * u - fz * v, deck.z + fz * u + fx * v]; };

test('at the deck centre the lap distance is the over pass on level 1 and the under pass on level 0', async () => {
  const { track, deck } = await figure8World();
  assert.ok(lapGap(T.lapDistance(deck.x, deck.z, 1), deck.sOver, track.len) < 1, `level 1: ${T.lapDistance(deck.x, deck.z, 1)} vs sOver ${deck.sOver}`);
  assert.ok(lapGap(T.lapDistance(deck.x, deck.z, 0), deck.sUnder, track.len) < 1, `level 0: ${T.lapDistance(deck.x, deck.z, 0)} vs sUnder ${deck.sUnder}`);
  assert.ok(lapGap(T.lapDistance(deck.x, deck.z), deck.sUnder, track.len) < 1, 'no level: the under arm');
});

test('off the footprint: an embankment is the over arm and beside the deck the under arm, whatever the level', async () => {
  const { track, deck } = await figure8World();
  // On the over arm's embankment just past the abutment, a little off the centreline (the car's level is 0 off a footprint)
  for (const [u, v] of [[deck.halfLen + 1, 5], [-deck.halfLen - 2, -6], [deck.halfLen + 0.5, 8]]) {
    const [x, z] = at(deck, u, v);
    for (const level of [0, 1]) assert.ok(lapGap(T.lapDistance(x, z, level), deck.sOver + u, track.len) < 2, `embankment u ${u} v ${v} level ${level}: ${T.lapDistance(x, z, level)}`);
  }
  // Beside the deck, on level 0 ground near the over arm's centreline line. Such a point is some 9 m along the under arm from
  // the crossing (the arms cross at about 90 degrees), so the lap distance expected is sUnder plus that run along the under arm
  const pu = track.at(deck.sUnder);
  for (const [u, v] of [[deck.halfLen - 1, deck.halfW + 2], [-deck.halfLen + 1, -deck.halfW - 3]]) {
    const [x, z] = at(deck, u, v);
    const want = deck.sUnder + (x - pu.x) * pu.fx + (z - pu.z) * pu.fz;
    assert.ok(lapGap(T.lapDistance(x, z, 0), want, track.len) < 2, `beside u ${u} v ${v}: ${T.lapDistance(x, z, 0)} vs ${want}`);
  }
});

test('lap distance never jumps across the crossing on either arm', async () => {
  const { track, deck } = await figure8World();
  for (const [sArm, name] of [[deck.sOver, 'over'], [deck.sUnder, 'under']]) {
    for (const lat of [-4, 0, 4]) {
      let prev = null;
      for (let k = -70; k <= 70; k++) {
        const p = track.at((((sArm + k) % track.len) + track.len) % track.len), x = p.x + p.rx * lat, z = p.z + p.rz * lat;
        const level = T.placeLevel(x, z, sArm + k); // the level a car driving this arm holds there
        const s = T.lapDistance(x, z, level);
        if (prev !== null) assert.ok(lapGap(s, prev, track.len) < 2.5, `${name} arm, lat ${lat}, k ${k}: ${prev} then ${s}`);
        prev = s;
      }
    }
  }
});

test('tarmac on the over arm only: the deck is tarmac on level 1 and dirt beneath it on level 0', async () => {
  const base = await figure8World();
  const s0 = base.deck.sOver, len = base.track.len, w = (s) => ((s % len) + len) % len;
  const { deck } = await figure8World({ surface: [{ from: w(s0 - 25), to: w(s0 + 25), kind: 'tarmac' }] }); // a variant: the shared fixture keeps its surfaces
  assert.equal(T.onTarmac(deck.x, deck.z, 1), true, 'on the deck');
  assert.equal(T.onTarmac(deck.x, deck.z, 0), false, 'beneath it');
  assert.equal(T.onDirt(deck.x, deck.z, 0), true, 'the under arm is road');
  const [bx, bz] = at(deck, 0, deck.halfW + 0.5); // just past the deck's side, on the ground: grass beside the under arm's dirt
  assert.equal(T.besideTarmac(bx, bz, 0), false);
  const [ex, ez] = at(deck, deck.halfLen + 2, 0); // the embankment's road: tarmac whatever the car's level
  assert.equal(T.onTarmac(ex, ez, 0), true);
});

test('the real car reads the surface of its own arm: tarmac across the deck, dirt under it', async () => {
  const { stepCar, colliders } = await loadStepCar();
  const base = await figure8World();
  const s0 = base.deck.sOver, len = base.track.len, w = (s) => ((s % len) + len) % len;
  const { track, deck } = await figure8World({ surface: [{ from: w(s0 - 25), to: w(s0 + 25), kind: 'tarmac' }] });
  colliders.length = 0;
  const drive = (s, frames) => {
    const p = track.at(w(s));
    const car = { s: { x: p.x, y: T.groundHeight(p.x, p.z, 0), z: p.z, heading: Math.atan2(-p.fx, -p.fz), speed: 20, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false, level: 0 }, group: { position: { set() {} }, rotation: {} }, tilt: { rotation: {}, scale: { set() {} } }, wheels: [] };
    const seen = [];
    for (let i = 0; i < frames; i++) { const r = stepCar(car, { up: true }, 1 / 60); if (T.deckAt(car.s.x, car.s.z) === deck) seen.push([car.s.level, r.surface]); }
    return seen;
  };
  const over = drive(s0 - 20, 120), under = drive(deck.sUnder - 40, 200);
  assert.ok(over.length > 3 && over.every(([l, f]) => l === 1 && f === 'tarmac'), `over: ${JSON.stringify(over)}`);
  assert.ok(under.length > 3 && under.every(([l, f]) => l === 0 && f === 'dirt'), `under: ${JSON.stringify(under)}`);
});

test('grass: none on the deck, beneath it the ground beside the under arm can grow some', async () => {
  const { deck } = await figure8World();
  const [x, z] = at(deck, deck.halfLen - 0.5, 0); // under the deck's end, on the over arm's centreline, 9 m off the under arm's
  assert.equal(T.grassWeight(x, z, 1), 0, 'the deck is road');
  assert.ok(T.grassWeight(x, z, 0) > T.grassWeight(x, z, 1), `beneath: ${T.grassWeight(x, z, 0)}`);
});

test('a centreline lap of the fixture is valid with every gate crossed forward in order', async () => {
  const { track } = await figure8World();
  T.setActiveTrack(track.id);
  const sim = await makeSim({ track });
  const r = sim.runLap(() => 0, { maxT: 60, log: true });
  assert.ok(r.valid, `lap: ${r.reason}`);
  const order = r.crossings.filter((c) => c.fwd).map((c) => c.i);
  assert.deepEqual(order, [0, ...Array.from({ length: sim.N }, (_, i) => i + 1), 0]);
  assert.ok(r.crossings.every((c) => c.fwd), 'no gate crossed backwards');
  for (let i = 1; i < r.path.length; i++) assert.ok(lapGap(r.path[i][1], r.path[i - 1][1], track.len) < 3, `progress jumps at ${i}: ${r.path[i - 1][1]} to ${r.path[i][1]}`);
});

// The hub's one deck is Circuito Enzo's (Task 8), 600 m and more from the Raceway: on the Raceway the level changes nothing
test('away from a deck (the hub\'s Raceway) trackInfo is roadInfo and the level changes nothing', () => {
  assert.deepEqual(T.decks.map((d) => d.track), ['enzo-v1']);
  assert.ok(Math.hypot(T.trackAt(0).x - T.decks[0].x, T.trackAt(0).z - T.decks[0].z) > 500);
  for (const s of [0, 120, 333, 600]) {
    const p = T.trackAt(s);
    for (const [x, z] of [[p.x, p.z], [p.x + p.rx * 7, p.z + p.rz * 7]]) {
      assert.deepEqual(T.trackInfo(x, z, 1), T.roadInfo(x, z));
      assert.equal(T.onDirt(x, z, 1), T.onDirt(x, z));
      assert.equal(T.onTarmac(x, z, 1), T.onTarmac(x, z));
      assert.equal(T.grassWeight(x, z, 1), T.grassWeight(x, z));
    }
  }
});
