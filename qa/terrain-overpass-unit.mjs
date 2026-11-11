// qa/terrain-overpass-unit.mjs: the ground has two levels under a bridge deck (Circuito Enzo Task 2). The hub plus the figure 8
// fixture placed on empty ground (qa/fixtures/figure8-world.mjs): level 1 is the deck, level 0 the under arm's ground, no level
// the top surface; off every footprint the three are today's groundHeight. The hub itself has no deck.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../ecosystem/js/terrain.js';
import { figure8World, restoreHub, FIGURE8_AT } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

const levels = (x, z) => [T.groundHeight(x, z, 0), T.groundHeight(x, z, 1), T.groundHeight(x, z)];

test('the fixture world has one deck, in world coordinates over the placed track', async () => {
  const { track, deck } = await figure8World();
  assert.equal(T.decks.length, 1); assert.equal(T.decks[0], deck); assert.equal(deck.track, track.id);
  assert.ok(Math.hypot(deck.x - FIGURE8_AT[0], deck.z - FIGURE8_AT[1]) < 3, `${deck.x}, ${deck.z}`);
  const p = track.at(deck.sOver); // the deck's yaw is the over arm's world direction
  assert.ok(Math.abs(Math.sin(deck.yaw) - p.fx) < 0.1 && Math.abs(Math.cos(deck.yaw) - p.fz) < 0.1);
  assert.equal(T.deckAt(deck.x, deck.z), deck);
  const q = track.at(deck.sUnder + 30); assert.equal(T.deckAt(q.x, q.z), null);
});

test('at the deck centre level 1 is 4.6 m above level 0, and no level is the deck', async () => {
  const { deck } = await figure8World();
  const [g0, g1, top] = levels(deck.x, deck.z);
  assert.ok(Math.abs(g1 - g0 - 4.6) < 0.05, `${g1} - ${g0}`);
  assert.equal(top, g1);
});

test('30 m along the under arm, and beside the deck where the under arm runs, the three levels agree on the ground', async () => {
  const { track, deck } = await figure8World();
  const p = track.at(deck.sUnder + 30), [a, b, c] = levels(p.x, p.z);
  assert.equal(a, b); assert.equal(b, c);
  for (const k of [-12, -9, -7, -6.5, 6.5, 7, 9, 12]) { // just past the footprint's side, on the under road
    const q = track.at(deck.sUnder + k), [g0, g1, top] = levels(q.x, q.z);
    assert.equal(T.deckAt(q.x, q.z), null, `${k}`);
    assert.equal(g0, g1); assert.equal(g1, top);
    assert.ok(g0 < 0.5, `${k} m along the under arm the ground is ${g0}`);
  }
});

test('the over arm climbs the embankment smoothly on both approaches and meets the deck level', async () => {
  const { track, deck } = await figure8World();
  for (const dir of [-1, 1]) {
    let prev = null;
    for (let k = deck.halfLen + deck.run; k >= deck.halfLen + 0.5; k -= 1) { // foot of the run to the abutment, 1 m apart
      const p = track.at(deck.sOver + dir * k), h = T.groundHeight(p.x, p.z);
      if (prev !== null) {
        assert.ok(h >= prev - 1e-9, `${dir > 0 ? 'after' : 'before'} the deck at ${k} m: ${h} < ${prev}`);
        assert.ok(h - prev <= 0.25, `step ${h - prev} at ${k} m`);
      }
      prev = h;
    }
    const on = track.at(deck.sOver + dir * (deck.halfLen - 0.5));
    assert.ok(Math.abs(T.groundHeight(on.x, on.z, 1) - prev) <= 0.25, `abutment ${prev} to deck ${T.groundHeight(on.x, on.z, 1)}`);
  }
});

test('off every footprint the three levels are one number', async () => {
  const { deck } = await figure8World();
  let n = 0;
  for (let x = deck.x - 140; x <= deck.x + 140; x += 3.7) for (let z = deck.z - 80; z <= deck.z + 80; z += 3.7) {
    if (T.deckAt(x, z)) continue;
    const [a, b, c] = levels(x, z);
    assert.ok(a === b && b === c, `(${x}, ${z}): ${a} ${b} ${c}`); n++;
  }
  assert.ok(n > 3000, `${n} points`);
});

test('a lift on the over arm never raises the ground under the deck', async () => {
  const plain = await figure8World(), sOver = plain.deck.sOver;
  const under = [];
  const { deck } = plain, fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw);
  for (let u = -9; u <= 9; u += 1.5) for (let v = -5.5; v <= 5.5; v += 1.1) under.push([deck.x + fx * u + fz * v, deck.z + fz * u - fx * v]);
  assert.ok(under.every(([x, z]) => T.deckAt(x, z) === deck));
  const before = under.map(([x, z]) => T.groundHeight(x, z, 0));
  const ramp = await figure8World({ lifts: [{ from: sOver - 30, to: sOver + 30, height: 2 }] });
  assert.ok(ramp.deck.sOver === sOver);
  const p = ramp.track.at(sOver + 8), q = ramp.track.at(sOver - 8); // on the over arm just inside the footprint: the lift's ground
  assert.ok(T.deckAt(p.x, p.z) && T.deckAt(q.x, q.z));
  under.forEach(([x, z], i) => assert.equal(T.groundHeight(x, z, 0), before[i], `(${x}, ${z})`));
  const off = ramp.track.at(sOver + 25); // the lift is there off the footprint, so the test can see it
  assert.ok(T.groundHeight(off.x, off.z) > 0.2);
});

test('the hub\'s one deck is Circuito Enzo\'s, and away from it every level is its groundHeight', () => {
  restoreHub();
  assert.deepEqual(T.decks.map((d) => d.track), ['enzo-v1']); // Task 8; nothing below is within 150 m of it
  for (const [x, z] of [[0, 0], [120, -40], [-200, 150], [300, 10]]) { const [a, b, c] = levels(x, z); assert.ok(a === b && b === c); }
});

test('on raised ground the deck is one datum: 4.6 m over the ground at its centre, met by both embankments, clear everywhere under it', async () => {
  const plain = await figure8World(), sUnder = plain.deck.sUnder;
  const { track, deck } = await figure8World({ lifts: [{ from: sUnder - 40, to: sUnder + 40, height: 1.5 }] }); // under arm 1.5 m up at the crossing
  const [g0, g1] = levels(deck.x, deck.z);
  assert.ok(g0 > 1.4, `the under arm's ground at the centre is ${g0}`);
  assert.ok(Math.abs(g1 - g0 - 4.6) < 0.05, `${g1} - ${g0}`);
  assert.equal(deck.deckY, g1); // a world deck's deckY is its absolute top
  for (const dir of [-1, 1]) {
    const p = track.at(deck.sOver + dir * (deck.halfLen + 0.5));
    assert.equal(T.deckAt(p.x, p.z), null);
    assert.ok(Math.abs(T.groundHeight(p.x, p.z) - deck.deckY) <= 0.25, `${dir}: abutment ${T.groundHeight(p.x, p.z)} vs deck ${deck.deckY}`);
  }
  const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw);
  for (let u = -deck.halfLen + 0.05; u <= deck.halfLen - 0.05; u += 0.9) for (let v = -deck.halfW + 0.05; v <= deck.halfW - 0.05; v += 0.9) {
    const x = deck.x + fx * u + fz * v, z = deck.z + fz * u - fx * v;
    assert.ok(T.groundHeight(x, z, 1) - T.groundHeight(x, z, 0) >= 3.5, `clear height at (${u}, ${v})`);
  }
});

test('a world deck carries a bounding reach that holds its footprint, run and side slope', async () => {
  const { deck } = await figure8World();
  assert.ok(Math.abs(deck.reach - Math.hypot(deck.halfLen + deck.run, deck.halfW + 5)) < 1e-9);
  const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), far = deck.reach + 1;
  for (const a of [0, 1, 2, 3, 4, 5]) { // just past the reach the three levels are the plain ground
    const x = deck.x + Math.cos(a) * far, z = deck.z + Math.sin(a) * far, [g0, g1, top] = levels(x, z);
    assert.ok(g0 === g1 && g1 === top);
  }
  assert.ok(T.groundHeight(deck.x + fx * (deck.halfLen + 1), deck.z + fz * (deck.halfLen + 1)) > 4);
});
