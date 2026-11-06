// qa/terrain-tracks-unit.mjs: the terrain holds a list of tracks with one active for racing (tracks-in-world Task 3).
// The hub fingerprint (qa/fixtures/hub-heights.json) was written from the one-track terrain before the change: the hub
// configured with `tracks: [TRACK]` must give every value back exactly.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../ecosystem/js/terrain.js';
import { resolveTrack } from '../ecosystem/js/track-math.js';
import { ROADS, JUMPS, WATERS, TRACK, DISTRICTS, STOPS } from '../ecosystem/js/content.js';

const hub = T.terrainConfig();
const FP = JSON.parse(readFileSync('qa/fixtures/hub-heights.json', 'utf8'));
const r4 = (v) => Math.round(v * 1e4) / 1e4, r6 = (v) => Math.round(v * 1e6) / 1e6 + 0; // + 0: JSON has no -0
const round = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && (v === null || typeof v !== 'object')).map(([k, v]) => [k, typeof v === 'number' ? r6(v) : v]));

/** Every fingerprint value against the configured world: the first mismatch of each kind, or none. */
function fingerprintDiffs() {
  const bad = [];
  for (let i = 0; i < FP.count; i++) {
    const x = FP.x[i], z = FP.z[i];
    if (r4(T.groundHeight(x, z)) !== FP.height[i]) { bad.push(`height at (${x}, ${z}) ${T.groundHeight(x, z)} vs ${FP.height[i]}`); break; }
  }
  for (let i = 0; i < FP.count; i++) {
    const x = FP.x[i], z = FP.z[i];
    if ((T.onTarmac(x, z) ? 1 : 0) !== FP.onTarmac[i]) { bad.push(`onTarmac at (${x}, ${z})`); break; }
  }
  for (let i = 0; i < FP.count; i++) {
    const x = FP.x[i], z = FP.z[i];
    if (r4(T.racewayWeight(x, z)) !== FP.racewayWeight[i]) { bad.push(`racewayWeight at (${x}, ${z}) ${T.racewayWeight(x, z)} vs ${FP.racewayWeight[i]}`); break; }
  }
  try { assert.deepEqual(T.raceGates.map(round), FP.raceGates); } catch { bad.push('raceGates'); }
  try { assert.deepEqual(T.jumps.map(round), FP.jumps); } catch { bad.push('jumps'); }
  return bad;
}
const hubWith = (tracks) => ({ world: { cx: 0, cz: 0, radius: 395 }, roads: ROADS, jumps: JUMPS, waters: WATERS, districts: DISTRICTS, stops: STOPS, ...tracks });

test('the hub as loaded matches the fingerprint taken before multi-track terrain', () => {
  assert.equal(FP.count, FP.x.length); assert.ok(FP.count > 9000, `${FP.count} points`);
  assert.deepEqual(fingerprintDiffs(), []);
});
test('the hub with tracks: [TRACK] matches the fingerprint exactly, and so does the older track: TRACK', () => {
  try {
    T.configureTerrain(hubWith({ tracks: [TRACK] }));
    assert.equal(T.trackDef(), TRACK); assert.deepEqual(T.tracks(), [TRACK]);
    assert.deepEqual(fingerprintDiffs(), []);
    T.configureTerrain(hubWith({ track: TRACK }));
    assert.deepEqual(T.tracks(), [TRACK]);
    assert.deepEqual(fingerprintDiffs(), []);
  } finally { T.configureTerrain(hub); }
});

// ── Two small tracks in one world ──────────────────────────────────────
// entries-unit's tiny rectangle (80 by 40), once near the origin and once 350 m away and turned. B has a crest, a tarmac
// stretch and a ramp, so the per-track lift, surface and jumps are each exercised; A has none of them.
const tinyDef = (id, frame, extra = {}) => ({
  id, name: id, sponsor: null, half: 6, frame,
  points: [[60, 30], [140, 30], [140, 70], [60, 70]], start: [100, 30],
  gates: [{ s: 40 }, { s: 120 }], ramps: [], walls: [], lifts: [], water: [], surface: [], stands: [], ...extra,
});
const A = resolveTrack(tinyDef('tiny-a', { origin: [-100, -50], angle: 0 }));
const B = resolveTrack(tinyDef('tiny-b', { origin: [200, 250], angle: 0.6 }, {
  gates: [{ s: 60 }], lifts: [{ from: 120, to: 200, height: 2 }], surface: [{ from: 10, to: 70, kind: 'tarmac' }],
  ramps: [{ s: 150, side: 1, length: 8, height: 1.5, width: 3 }],
}));
const road = (t) => ({ kind: 'track', track: t.id, from: t.id, to: t.id, closed: true, half: t.half, points: t.worldPoints });
const world = (list) => ({ world: { cx: 0, cz: 0, radius: 700 }, roads: list.map(road), jumps: [], waters: [], districts: {}, stops: [], tracks: list });
const centre = (t) => [t.pts.reduce((a, p) => a + p[0], 0) / t.pts.length, t.pts.reduce((a, p) => a + p[1], 0) / t.pts.length];
/** Points on a 3 m grid over a track's bounding box and 40 m round it. */
function around(t) {
  const xs = t.pts.map((p) => p[0]), zs = t.pts.map((p) => p[1]), out = [];
  for (let x = Math.min(...xs) - 40; x <= Math.max(...xs) + 40; x += 3) for (let z = Math.min(...zs) - 40; z <= Math.max(...zs) + 40; z += 3) out.push([x, z]);
  return out;
}
const sample = (pts) => pts.map(([x, z]) => [T.groundHeight(x, z), T.onTarmac(x, z), T.besideTarmac(x, z), T.racewayWeight(x, z), T.inRaceway(x, z)]);
const gateShape = (t) => t.gates.map((g) => { const s = Math.round(g.s); return { i: g.i, s, ...t.at(s), w: g.w }; });

test('heights, tarmac and raceway near each of two tracks match that track alone', () => {
  const nearA = around(A), nearB = around(B);
  try {
    T.configureTerrain(world([A])); const aloneA = sample(nearA);
    T.configureTerrain(world([B])); const aloneB = sample(nearB); const rampB = T.jumps.map((j) => [j.ox, j.oz, j.fx, j.fz]);
    T.configureTerrain(world([A, B]));
    assert.deepEqual(sample(nearA), aloneA, 'near A');
    assert.deepEqual(sample(nearB), aloneB, 'near B');
    assert.ok(aloneB.some((p) => p[1]) && aloneB.some((p) => p[0] > 1.5), 'B has tarmac and a crest to compare');
    assert.deepEqual(T.jumps.map((j) => [j.ox, j.oz, j.fx, j.fz]), rampB, "B's ramp, placed on B's road");
    assert.equal(T.jumps[0].road, 1);
    assert.equal(T.surfaceStretches(B.id).length, 1); assert.deepEqual(T.surfaceStretches(A.id), []);
  } finally { T.configureTerrain(hub); }
});

test('tracks(), setActiveTrack, gatesOf, racewayOf and trackDistance on two tracks', () => {
  const gatesRef = T.raceGates;
  try {
    T.configureTerrain(world([A, B]));
    assert.deepEqual(T.tracks().map((t) => t.id), ['tiny-a', 'tiny-b']);
    // The first track is active after configuration
    assert.equal(T.trackDef(), A); assert.equal(T.trackLen, A.len); assert.equal(T.trackPts, A.pts); assert.equal(T.trackCum, A.cum);
    assert.equal(T.TRACK_HALF, 6); assert.equal(T.GATE_HALF, 7.5);
    assert.deepEqual(T.raceGates, gateShape(A)); assert.deepEqual(T.gatesOf('tiny-a'), gateShape(A)); assert.deepEqual(T.gatesOf('tiny-b'), gateShape(B));
    assert.equal(T.gatesOf('nope'), null);

    const [ax, az] = centre(A), [bx, bz] = centre(B), onB = B.at(100);
    assert.equal(T.racewayOf(ax, az), 'tiny-a', "A's infield");
    assert.equal(T.racewayOf(bx, bz), 'tiny-b', "B's infield");
    assert.equal(T.racewayOf(onB.x + onB.rx * 20, onB.z + onB.rz * 20), 'tiny-b', 'beside B, within 30 m of its road');
    assert.equal(T.racewayOf(0, -400), null); assert.equal(T.inRaceway(0, -400), false);
    assert.equal(T.inRaceway(ax, az), true); assert.equal(T.inRaceway(bx, bz), true, 'inRaceway is any track');

    const dA = T.trackDistance(bx, bz, 'tiny-a'), dB = T.trackDistance(bx, bz, 'tiny-b');
    assert.ok(dB < 40 && dA > 250, `to A ${dA}, to B ${dB}`);
    assert.equal(T.trackDistance(bx, bz), dA, 'the active track by default');
    assert.equal(T.trackDistance(bx, bz, 'nope'), Infinity);

    assert.equal(T.setActiveTrack('tiny-b'), true);
    assert.equal(T.raceGates, gatesRef, 'raceGates keeps its identity');
    assert.equal(T.trackDef(), B); assert.equal(T.trackLen, B.len); assert.equal(T.trackPts, B.pts); assert.equal(T.trackCum, B.cum);
    assert.deepEqual(T.raceGates, gateShape(B)); assert.equal(T.raceGates.length, 2);
    assert.equal(T.trackDistance(bx, bz), dB);
    const at = T.trackAt(30), want = B.at(30); assert.equal(at.x, want.x); assert.equal(at.z, want.z);
    // Geometry never follows the active track: both crests and raceways stay where they are
    assert.equal(T.racewayOf(ax, az), 'tiny-a');

    // An unknown id changes nothing
    const before = JSON.stringify(T.raceGates);
    assert.equal(T.setActiveTrack('nope'), false);
    assert.equal(T.trackDef(), B); assert.equal(T.trackLen, B.len); assert.equal(JSON.stringify(T.raceGates), before);
    assert.equal(T.setActiveTrack('tiny-a'), true); assert.equal(T.trackDef(), A); assert.deepEqual(T.raceGates, gateShape(A));

    // Reconfiguring makes the first track active again
    T.setActiveTrack('tiny-b'); T.configureTerrain(world([A, B])); assert.equal(T.trackDef(), A);
  } finally { T.configureTerrain(hub); }
  assert.equal(T.raceGates, gatesRef); assert.equal(T.trackDef(), TRACK);
});

test('a world with no track: nothing is a raceway and setActiveTrack refuses', () => {
  try {
    T.configureTerrain({ ...world([]), roads: [{ kind: 'spoke', from: 'a', to: 'b', points: [[0, 0], [100, 0]] }] });
    assert.deepEqual(T.tracks(), []); assert.equal(T.trackDef(), null); assert.equal(T.raceGates.length, 0);
    assert.equal(T.racewayOf(0, 0), null); assert.equal(T.inRaceway(0, 0), false); assert.equal(T.racewayWeight(0, 0), 0);
    assert.equal(T.trackDistance(0, 0), Infinity); assert.equal(T.setActiveTrack('tiny-a'), false);
  } finally { T.configureTerrain(hub); }
});

test('each track binds to the road that names it, whatever the order; a missing or doubled road throws', () => {
  const nearA = around(A), nearB = around(B);
  try {
    T.configureTerrain(world([A])); const aloneA = sample(nearA);
    T.configureTerrain(world([B])); const aloneB = sample(nearB);
    T.configureTerrain({ ...world([A, B]), roads: [road(B), road(A)] }); // roads listed the other way round
    assert.deepEqual(sample(nearA), aloneA, 'near A');
    assert.deepEqual(sample(nearB), aloneB, 'near B');
    assert.equal(T.jumps[0].road, 0, "B's ramp on B's road, the first listed");
    assert.throws(() => T.configureTerrain({ ...world([A, B]), roads: [road(A)] }), /tiny-b has no road/);
    assert.throws(() => T.configureTerrain({ ...world([A]), roads: [road(A), road(A)] }), /two roads/);
    assert.throws(() => T.configureTerrain({ ...world([A]), roads: [road(A), road(B)] }), /no track tiny-b/);
  } finally { T.configureTerrain(hub); }
});
test('the hub and the venue entry name their track roads', async () => {
  const { ROADS: hubRoads } = await import('../ecosystem/js/content.js');
  assert.deepEqual(hubRoads.filter((r) => r.kind === 'track').map((r) => r.track), [TRACK.id]);
  const { venueEntry } = await import('../ecosystem/js/entries.js');
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default, e = venueEntry(lagoon, { slug: 'lagoon' });
  assert.deepEqual(e.terrain.roads.filter((r) => r.kind === 'track').map((r) => r.track), [e.track.id]);
});
