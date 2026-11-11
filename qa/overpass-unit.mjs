import test from 'node:test'; import assert from 'node:assert/strict';
import { resolveTrack } from '../ecosystem/js/track-math.js';
import fig8 from './fixtures/figure8.js';
import lagoon from '../ecosystem/tracks/lagoon.js';
import { findCrossing, deckOf, onFootprint, embankment, embankmentShare, armLevel } from '../ecosystem/js/overpass-math.js';
const T = resolveTrack(fig8);
test('a figure 8 has one crossing, near the origin, close to square', () => {
  const c = findCrossing(T);
  assert.ok(Math.hypot(c.x, c.z) < 3); assert.ok(c.angle > 70);
  assert.ok(Math.abs(c.sOver - c.sUnder) > T.len * 0.25);
});
test('a track that never crosses itself has no deck', () => { assert.equal(deckOf(resolveTrack(lagoon)), null); });
test('the deck spans the under arm and carries the data', () => {
  const d = deckOf(T);
  assert.equal(d.deckY, 4.6); assert.equal(d.run, 46); assert.equal(d.halfLen, (T.half + 3.5) / Math.sin((findCrossing(T).angle * Math.PI) / 180)); assert.ok(d.halfLen >= T.half + 3.5 && d.halfLen < T.half + 3.6); assert.equal(d.halfW, T.half);
  assert.ok(onFootprint(d, d.x, d.z)); assert.ok(!onFootprint(d, d.x + Math.sin(d.yaw) * (d.halfLen + 1), d.z + Math.cos(d.yaw) * (d.halfLen + 1)));
});
test('the embankment is full height at the abutment, zero under the deck and zero past the run', () => {
  const d = deckOf(T), at = (k) => embankment(d, d.x + Math.sin(d.yaw) * k, d.z + Math.cos(d.yaw) * k);
  assert.equal(at(0), 0); assert.ok(Math.abs(at(d.halfLen + 0.01) - 4.6) < 0.05); assert.equal(at(d.halfLen + d.run + 1), 0);
  assert.ok(at(d.halfLen + d.run / 2) > 1.5 && at(d.halfLen + d.run / 2) < 3.1);
});
test('lap distance says which level an arm is on', () => {
  const d = deckOf(T);
  assert.equal(armLevel(d, d.sOver, T.len), 1); assert.equal(armLevel(d, d.sUnder, T.len), 0);
  assert.equal(armLevel(d, d.sOver + d.halfLen + d.run + 5, T.len), 0);
});
test('over "first" and "second" pick opposite passes; the over yaw is that arm\'s direction', () => {
  const a = findCrossing(T), b = findCrossing(resolveTrack({ ...fig8, bridge: { ...fig8.bridge, over: 'first' } }));
  assert.ok(a.sOver > a.sUnder); assert.ok(b.sOver < b.sUnder);
  assert.ok(Math.abs(a.sOver - b.sUnder) < 1e-6);
  const p = T.at(a.sOver); assert.ok(Math.abs(Math.sin(a.yawOver) - p.fx) < 0.1 && Math.abs(Math.cos(a.yawOver) - p.fz) < 0.1);
});
test('a track crossing itself twice throws', () => {
  const star = [0, 2, 4, 1, 3].map((k) => [100 * Math.sin(k * 2 * Math.PI / 5), 100 * Math.cos(k * 2 * Math.PI / 5)]); // a pentagram: five crossings
  const twice = { ...fig8, points: star, start: star[0] };
  assert.throws(() => findCrossing(resolveTrack(twice)), /may cross itself once/);
});
test('a bridge.over other than first or second throws, naming the value', () => {
  assert.throws(() => findCrossing(resolveTrack({ ...fig8, bridge: { ...fig8.bridge, over: 'third' } })), /"third"/);
});
test('beside the deck, where the under arm runs, there is no embankment; past the abutment the side slope runs 5 m', () => {
  const d = deckOf(T), fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  const at = (u, v) => embankment(d, d.x + fx * u + fz * v, d.z + fz * u - fx * v);
  for (const u of [0, 3, d.halfLen - 0.01]) for (const v of [d.halfW + 0.5, d.halfW + 2, d.halfW + 8]) { assert.equal(at(u, v), 0); assert.equal(at(-u, -v), 0); }
  assert.ok(Math.abs(at(d.halfLen + 0.01, d.halfW + 2.5) - 2.3) < 0.05); assert.equal(at(d.halfLen + 0.01, d.halfW + 5), 0);
});
test('the span covers the under road at any angle, and arms crossing under 60 degrees throw', () => {
  const flat = { ...fig8, points: fig8.points.map(([x, z]) => [x, z * 0.35]) }, c = findCrossing(resolveTrack(flat)); // a flattened 8: shallow crossing
  assert.ok(c.angle < 60, `${c.angle}`);
  assert.throws(() => deckOf(resolveTrack(flat)), /the arms must cross at 60° or more/);
  const mid = { ...fig8, points: fig8.points.map(([x, z]) => [x, z * 0.75]) }, m = resolveTrack(mid), cm = findCrossing(m), d = deckOf(m);
  assert.ok(cm.angle >= 60 && cm.angle < 80, `${cm.angle}`);
  assert.ok(Math.abs(d.halfLen - (m.half + 3.5) / Math.sin((cm.angle * Math.PI) / 180)) < 1e-12);
});
test('the embankment is its share of the deck height: deckY times embankmentShare, a 0 to 1 factor', () => {
  const d = deckOf(T), fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  for (const [u, v] of [[0, 0], [d.halfLen + 0.01, 0], [d.halfLen + 20, 3], [d.halfLen + 5, d.halfW + 2], [-d.halfLen - 30, -1]]) {
    const x = d.x + fx * u + fz * v, z = d.z + fz * u - fx * v, k = embankmentShare(d, x, z);
    assert.ok(k >= 0 && k <= 1); assert.equal(embankment(d, x, z), d.deckY * k);
  }
});
