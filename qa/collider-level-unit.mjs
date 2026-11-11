// qa/collider-level-unit.mjs: colliders know their level (Circuito Enzo Task 4). A collider may carry level 0 or 1 and then
// blocks only cars on that level; one without a level blocks both. deckBoxes (overpass-math.js) gives a deck's parapets
// (level 1) and piers (level 0); trackBoxes (walls-math.js) is every box a track brings, the walls near a deck levelled. The
// stepCar runs drive the real car (tools/lapsim/car-node.mjs, over the real collider grid) on the figure 8 fixture.
import test from 'node:test'; import assert from 'node:assert/strict';
import { resolveTrack } from '../ecosystem/js/track-math.js';
import { deckOf, deckBoxes, deckLocal } from '../ecosystem/js/overpass-math.js';
import { wallSpots, wallBoxes, trackBoxes } from '../ecosystem/js/walls-math.js';
import { createColliderGrid } from '../ecosystem/js/collider-grid.js';
import * as T from '../ecosystem/js/terrain.js';
import { loadStepCar } from '../tools/lapsim/car-node.mjs';
import { figure8World, restoreHub } from './fixtures/figure8-world.mjs';
import fig8 from './fixtures/figure8.js';

test.afterEach(restoreHub);

const orientedBox = (b) => {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  const ex = Math.abs(b.hx * c) + Math.abs(b.hz * s), ez = Math.abs(b.hx * s) + Math.abs(b.hz * c);
  const o = { cx: b.cx, cz: b.cz, hx: b.hx, hz: b.hz, c, s, minX: b.cx - ex, maxX: b.cx + ex, minZ: b.cz - ez, maxZ: b.cz + ez };
  if (b.level !== undefined) o.level = b.level;
  return o;
};
// A box's centre in the deck's frame, and the box's local x direction there (cos yaw, −sin yaw)
const boxLocal = (deck, b) => deckLocal(deck, b.cx, b.cz);
// Distance from the under arm's centreline (through the deck's centre) to the nearest point of a square pier
function underClearance(deck, b) {
  const r = deck.yawUnder - deck.yaw, du = Math.cos(r), dv = -Math.sin(r), { u, v } = boxLocal(deck, b);
  return Math.abs(u * dv - v * du) - b.hx * (Math.abs(du) + Math.abs(dv));
}

const FIG = resolveTrack(fig8);

test('deckBoxes: two parapets on level 1 and four piers on level 0', () => {
  const d = deckOf(FIG), boxes = deckBoxes(d);
  assert.equal(boxes.length, 6);
  assert.deepEqual(boxes.map((b) => b.level), [1, 1, 0, 0, 0, 0]);
  for (const b of boxes.slice(0, 2)) {
    const { u, v } = boxLocal(d, b);
    assert.ok(Math.abs(u) < 1e-9, `parapet centred along the deck (u ${u})`);
    assert.ok(Math.abs(b.hz * 2 - 0.35) < 1e-12, 'parapet 0.35 m thick');
    assert.ok(Math.abs(b.hx - (d.halfLen + 6)) < 1e-12, 'parapet runs the span and 6 m onto each embankment');
    assert.ok(Math.abs(Math.abs(v) + b.hz - d.halfW) < 1e-9, `outer face on the deck's edge (v ${v})`);
    assert.ok(Math.abs(Math.cos(b.yaw) - Math.sin(d.yaw)) < 1e-12 && Math.abs(-Math.sin(b.yaw) - Math.cos(d.yaw)) < 1e-12, 'along the over arm');
  }
  assert.ok(boxLocal(d, boxes[0]).v * boxLocal(d, boxes[1]).v < 0, 'one each side');
  for (const b of boxes.slice(2)) {
    const { u, v } = boxLocal(d, b);
    assert.equal(b.hx, 0.45); assert.equal(b.hz, 0.45);
    assert.ok(Math.abs(u) + b.hx <= d.halfLen - 0.6 + 1e-9 && Math.abs(v) + b.hz <= d.halfW - 0.6 + 1e-9, `pier under the deck (u ${u}, v ${v})`);
  }
  const quads = new Set(boxes.slice(2).map((b) => { const { u, v } = boxLocal(d, b); return `${Math.sign(u)}${Math.sign(v)}`; }));
  assert.equal(quads.size, 4, 'one pier per corner');
});

test('the piers stand clear of the under arm (its half width plus 1 m) on the fixture and at a 60 to 80 degree crossing', () => {
  const mid = resolveTrack({ ...fig8, points: fig8.points.map(([x, z]) => [x, z * 0.75]) });
  for (const t of [FIG, mid]) {
    const d = deckOf(t);
    for (const b of deckBoxes(d).slice(2)) {
      assert.ok(underClearance(d, b) >= t.half + 1 - 1e-9, `${underClearance(d, b)}`);
      const { u, v } = boxLocal(d, b);
      assert.ok(Math.abs(u) + b.hx <= d.halfLen && Math.abs(v) + b.hz <= d.halfW, 'still under the deck');
    }
  }
  // On the fixture the corners' 0.6 m inset already clears the corridor: the piers sit at the corners
  for (const b of deckBoxes(deckOf(FIG)).slice(2)) {
    const d = deckOf(FIG), { u, v } = boxLocal(d, b);
    assert.ok(Math.abs(Math.abs(u) - (d.halfLen - 1.05)) < 1e-9 && Math.abs(Math.abs(v) - (d.halfW - 1.05)) < 1e-9, `corner pier at ${u}, ${v}`);
  }
});

test('the grid with a level: a parapet blocks level 1 only, a pier level 0 only, an unlevelled box both', () => {
  const d = deckOf(FIG), list = deckBoxes(d).map(orientedBox);
  list.push(orientedBox({ cx: d.x + 40, cz: d.z, hx: 1, hz: 1, yaw: 0 })); // no level
  const g = createColliderGrid(list), [parapet, , pier] = list, plain = list.at(-1);
  const at = (b, level) => g.near(b.cx, b.cz, 3, level);
  assert.ok(!at(parapet, 0).includes(parapet)); assert.ok(at(parapet, 1).includes(parapet));
  assert.ok(at(pier, 0).includes(pier)); assert.ok(!at(pier, 1).includes(pier));
  assert.ok(at(plain, 0).includes(plain) && at(plain, 1).includes(plain) && at(plain).includes(plain));
  assert.ok(at(parapet).includes(parapet) && at(pier).includes(pier), 'no level asked: every box, as before');
});

test('trackBoxes: a track with no bridge gets its walls exactly as wallBoxes gives them, with no level', () => {
  const t = resolveTrack({ ...fig8, bridge: undefined, walls: 'auto' });
  assert.deepEqual(trackBoxes(t), wallBoxes(wallSpots(t), t.place?.turn));
  assert.ok(trackBoxes(t).length > 0 && trackBoxes(t).every((b) => !('level' in b)));
});

// The figure 8 with walls along both arms through the crossing (each from 40 m before it to 40 m past)
async function walledWorld() {
  const { deck } = await figure8World();
  const span = (s) => ({ from: s - 40, to: s + 40 });
  return figure8World({ walls: [span(deck.sUnder), span(deck.sOver)] });
}

test('trackBoxes on a bridged track: the deck boxes, over-arm walls beside the deck on level 1, under-arm walls beneath it on level 0', async () => {
  const { track, deck } = await walledWorld();
  const boxes = trackBoxes(track), walls = boxes.slice(0, -6);
  assert.deepEqual(boxes.slice(-6), deckBoxes(deck));
  assert.ok(walls.some((b) => b.level === 1) && walls.some((b) => b.level === 0) && walls.some((b) => b.level === undefined));
  for (const b of walls) {
    const { u, v } = deckLocal(deck, b.cx, b.cz);
    if (b.level === 1) assert.ok(Math.abs(u) <= deck.halfLen, `a level 1 wall at u ${u}`);
    if (b.level === 0) assert.ok(Math.abs(u) <= deck.halfLen + 1 && Math.abs(v) <= deck.halfW + 2 + b.hx, `a level 0 wall at ${u}, ${v}`);
    // Nothing unlevelled where a car on the other level could meet it: over the under arm's ground beside the deck, or under the deck
    if (b.level === undefined) assert.ok(Math.abs(u) > deck.halfLen - b.hx || Math.abs(v) > deck.halfW + 2, `an unlevelled wall at ${u}, ${v}`);
  }
});

// ── stepCar on the fixture with every box the track brings ─────────────────
const { stepCar, colliders, CAR_R } = await loadStepCar({ grid: true });
const DT = 1 / 60;
const fakeCar = (s) => ({ s, group: { position: { set() {} }, rotation: {} }, tilt: { rotation: {}, scale: { set() {} } }, wheels: [] });
const carAt = (x, z, yaw, speed, level = 0) => fakeCar({ x, y: T.groundHeight(x, z, level), z, heading: Math.atan2(-Math.sin(yaw), -Math.cos(yaw)), speed, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false, level });
const local = (deck, car) => deckLocal(deck, car.s.x, car.s.z);
const solid = (track) => { colliders.length = 0; colliders.push(...trackBoxes(track).map(orientedBox)); };
// A point (u, v) of the deck's frame in the world
const world = (deck, u, v) => { const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw); return [deck.x + fx * u - fz * v, deck.z + fz * u + fx * v]; };

test('200 frames at 24 m/s along the under arm\'s centreline pass under the deck without a hit', async () => {
  const { track, deck } = await walledWorld(); solid(track);
  const p = track.at(deck.sUnder - 40), car = carAt(p.x, p.z, Math.atan2(p.fx, p.fz), 24);
  let under = false;
  for (let i = 0; i < 200; i++) {
    stepCar(car, { up: true }, DT);
    assert.equal(car.s.wall, false, `frame ${i}: a hit at u ${local(deck, car).u}, v ${local(deck, car).v}`);
    assert.ok(car.s.y < 0.5, `frame ${i}: y ${car.s.y}`);
    if (T.deckAt(car.s.x, car.s.z) === deck) { under = true; assert.equal(car.s.level, 0); }
  }
  assert.ok(under, 'the run went under the deck');
});

test('the over arm 4 m off its centreline at 24 m/s, over the under arm\'s walls, past the piers and along the parapet, crosses without a hit', async () => {
  const { track, deck } = await walledWorld(); solid(track);
  for (const side of [-1, 1]) {
    const v = side * (deck.halfW - 0.35 - CAR_R - 0.05), foot = deck.halfLen + 12; // on the embankment's top (further out the road curves away from the deck's line, into its walls)
    const [x, z] = world(deck, -foot, v), car = carAt(x, z, deck.yaw, 24);
    let on = false;
    for (let i = 0; i < 300 && local(deck, car).u < deck.halfLen + 12; i++) {
      stepCar(car, { up: true }, DT);
      assert.equal(car.s.wall, false, `side ${side} frame ${i}: a hit at u ${local(deck, car).u}, v ${local(deck, car).v}`);
      if (T.deckAt(car.s.x, car.s.z) === deck) { on = true; assert.equal(car.s.level, 1); }
    }
    assert.ok(on && local(deck, car).u >= deck.halfLen + 12, `side ${side} crossed (u ${local(deck, car).u})`);
  }
});

test('steered hard into a parapet at 24 m/s, a car on the deck stays on it, inside its half width, on level 1', async () => {
  const { track, deck } = await walledWorld(); solid(track);
  for (const key of ['left', 'right']) {
    const [x, z] = world(deck, -deck.halfLen - 5, 0), car = carAt(x, z, deck.yaw, 24); // on the embankment's top, 5 m short
    let frames = 0, hits = 0;
    for (let i = 0; i < 240 && local(deck, car).u <= deck.halfLen; i++) {
      stepCar(car, { up: true, [key]: true }, DT);
      const { u, v } = local(deck, car);
      if (car.s.wall) hits++;
      if (Math.abs(u) <= deck.halfLen) {
        frames++;
        assert.ok(Math.abs(v) <= deck.halfW - 0.35 - CAR_R + 1e-6, `${key} frame ${i}: v ${v}`);
        assert.equal(car.s.level, 1, `${key} frame ${i}`);
        assert.ok(Math.abs(car.s.y - deck.deckY) < 0.05, `${key} frame ${i}: y ${car.s.y}`);
      }
    }
    assert.ok(frames > 10, `${key}: ${frames} frames on the deck`);
    assert.ok(hits > 0, `${key}: the car met the parapet`);
  }
});

test('a 30 m/s graze at 10 degrees into either parapet does not pass it, at 60 and at 30 frames a second', async () => {
  const { track, deck } = await walledWorld(); solid(track);
  const inner = deck.halfW - 0.35 - CAR_R;
  for (const dt of [1 / 60, 1 / 30]) for (const side of [-1, 1]) {
    const [x, z] = world(deck, -deck.halfLen + 0.5, side * (inner - 0.3));
    const yaw = deck.yaw - side * (10 * Math.PI) / 180; // toward the parapet on that side (+v is right of travel)
    const car = carAt(x, z, yaw, 30, 1);
    let hits = 0;
    for (let i = 0; i < 120 && Math.abs(local(deck, car).u) <= deck.halfLen; i++) {
      car.s.speed = Math.max(car.s.speed, 30); // held at 30 m/s: the test is the step, not the surface's top speed
      stepCar(car, {}, dt);
      if (car.s.wall) hits++;
      const { u, v } = local(deck, car);
      if (Math.abs(u) <= deck.halfLen) {
        assert.ok(side * v <= inner + 1e-6, `dt ${dt} side ${side} frame ${i}: v ${v}`);
        assert.equal(car.s.level, 1);
      }
    }
    assert.ok(hits > 0, `dt ${dt} side ${side}: met the parapet`);
  }
});

test('a car launched up under the deck from level 0 stays on level 0 and lands on the ground', async () => {
  const { track, deck } = await walledWorld(); solid(track);
  const p = track.at(deck.sUnder - 8), car = carAt(p.x, p.z, Math.atan2(p.fx, p.fz), 20);
  car.s.air = true; car.s.vy = 14; car.s.y += 0.5; // launched hard upward 8 m short of the crossing: into the footprint in the air, rising
  let entered = false, landed = false;
  for (let i = 0; i < 120; i++) {
    const r = stepCar(car, { up: true }, DT);
    assert.equal(car.s.wall, false, `frame ${i}: a hit at ${local(deck, car).u}, ${local(deck, car).v}`);
    if (T.deckAt(car.s.x, car.s.z) === deck) {
      assert.equal(car.s.level, 0, `frame ${i}`);
      assert.ok(car.s.y + 1.4 <= deck.deckY, `frame ${i}: roof at ${car.s.y + 1.4} under a deck at ${deck.deckY}`);
      if (car.s.air) entered = true;
    }
    if (r.event?.landed !== undefined) { landed = true; break; }
  }
  assert.ok(entered, 'entered the footprint in the air');
  assert.ok(landed && !car.s.air && car.s.y < 0.5, `landed on the ground at y ${car.s.y}`);
  assert.equal(car.s.level, 0);
});

test('the lap simulator builds its colliders from trackBoxes: the deck boxes with their levels, as the world does', async () => {
  const { makeSim } = await import('../tools/lapsim/sim.mjs');
  const { track } = await walledWorld();
  assert.ok(T.setActiveTrack(track.id));
  const sim = await makeSim({ track: T.trackDef() }), want = trackBoxes(track);
  assert.deepEqual(sim.colliders.slice(0, want.length).map((k) => [k.cx, k.cz, k.hx, k.hz, k.level]), want.map((b) => [b.cx, b.cz, b.hx, b.hz, b.level]));
  assert.equal(sim.colliders.length, want.length + 2, 'and the two gantry posts, on no level');
  assert.ok(sim.colliders.slice(-2).every((k) => !('level' in k)));
});
