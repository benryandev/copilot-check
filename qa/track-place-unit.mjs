// qa/track-place-unit.mjs: placeTrack moves a venue track into the main world; traceToWorld/worldToTrace convert lap traces
import test from 'node:test'; import assert from 'node:assert/strict';
import { placeTrack, traceToWorld, worldToTrace, resolveTrack } from '../ecosystem/js/track-math.js';
import { venueEntry } from '../ecosystem/js/entries.js';
import lagoon from '../ecosystem/tracks/lagoon.js';
import realfi from '../ecosystem/tracks/realfi.js';

const PLACES = [{ at: [355, -288], turn: -0.68 }, { at: [-120, 410], turn: 2.3 }, { at: [0, 0], turn: 0 }];
const rot = (t, [x, z]) => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)];
const move = (P, p) => { const r = rot(P.turn, p); return [P.at[0] + r[0], P.at[1] + r[1]]; };
const venue = venueEntry(lagoon, { slug: 'lagoon' }).track;

for (const P of PLACES) {
  test(`placeTrack(lagoon, ${JSON.stringify(P)}) is a rigid move of the venue frame`, () => {
    const t = placeTrack(lagoon, P);
    assert.deepEqual(t.place, P);
    assert.equal(t.pts.length, venue.pts.length);
    for (let i = 0; i < venue.pts.length; i++) {
      const w = move(P, venue.pts[i]);
      assert.ok(Math.hypot(t.pts[i][0] - w[0], t.pts[i][1] - w[1]) < 1e-3, `pts[${i}]`);
    }
    venue.worldPoints.forEach((p, i) => { const w = move(P, p); assert.ok(Math.hypot(t.worldPoints[i][0] - w[0], t.worldPoints[i][1] - w[1]) < 1e-3, `worldPoints[${i}]`); });
    assert.ok(Math.abs(t.len - venue.len) < 1e-3);
    assert.equal(t.gates.length, venue.gates.length);
    t.gates.forEach((g, i) => assert.ok(Math.abs(g.s - venue.gates[i].s) < 1e-3, `gate ${i} s`));
    assert.deepEqual(t.checkpoints, venue.checkpoints);
    // toWorld maps the track's own (x along, y out) the same way as the venue's, then the move
    for (const [x, y] of [[0, 0], [-40, -60], [30, 17]]) {
      const w = move(P, venue.toWorld(x, y)), g = t.toWorld(x, y);
      assert.ok(Math.hypot(g[0] - w[0], g[1] - w[1]) < 1e-3);
    }
  });

  test(`trace frames round-trip and heading follows the move at ${JSON.stringify(P)}`, () => {
    const t = placeTrack(lagoon, P);
    for (const p of [[1200, 12.5, -33, 0.4], [0, -80, 140, -2.9], [99999, 0, 0, 3.1]]) {
      const w = traceToWorld(t, p), b = worldToTrace(t, w);
      assert.equal(w[0], p[0]); assert.equal(b[0], p[0]);
      const e = move(P, [p[1], p[2]]);
      assert.ok(Math.hypot(w[1] - e[0], w[2] - e[1]) < 1e-3);
      assert.ok(Math.abs(w[3] - (p[3] - P.turn)) < 1e-9);
      assert.ok(Math.hypot(b[1] - p[1], b[2] - p[2]) < 1e-3);
      assert.ok(Math.abs(b[3] - p[3]) < 1e-6);
    }
  });

  test(`a car facing the venue grid's forward faces the placed grid's forward at ${JSON.stringify(P)}`, () => {
    const t = placeTrack(lagoon, P);
    const g = venue.at(venue.len - 14), gp = t.at(t.len - 14);
    const h = Math.atan2(-g.fx, -g.fz);
    const [, x, z, hw] = traceToWorld(t, [0, g.x, g.z, h]);
    assert.ok(Math.hypot(x - gp.x, z - gp.z) < 1e-2);
    const f = [-Math.sin(hw), -Math.cos(hw)];
    assert.ok(Math.hypot(f[0] - gp.fx, f[1] - gp.fz) < 1e-4);
  });
}

test('RealFi has no placement: both trace functions return the input unchanged', () => {
  const t = resolveTrack(realfi({ origin: [100, -50], angle: 0.3 }));
  const p = [500, 1.5, -2.5, 0.7];
  assert.deepEqual(traceToWorld(t, p), p);
  assert.deepEqual(worldToTrace(t, p), p);
  assert.equal(t.place, undefined);
});

test('placeTrack works on a function-form track (RealFi takes a frame)', () => {
  const P = PLACES[0];
  const ref = venueEntry(realfi, { slug: 'realfi' }).track, t = placeTrack(realfi, P);
  assert.ok(Math.abs(t.len - ref.len) < 1e-3);
  ref.pts.forEach((p, i) => { const w = move(P, p); assert.ok(Math.hypot(t.pts[i][0] - w[0], t.pts[i][1] - w[1]) < 1e-3); });
});
