// qa/terrain-tracks-unit.mjs: the terrain holds a list of tracks with one active for racing (tracks-in-world Task 3), and the
// hub holds the Lagoon in its ground (Task 4). The hub fingerprint (qa/fixtures/hub-heights.json) was written from the
// one-track terrain before Task 3: away from the new ground (the Lagoon, its road and the edge) every value comes back.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../ecosystem/js/terrain.js';
import { resolveTrack } from '../ecosystem/js/track-math.js';
import { ROADS, JUMPS, WATERS, TRACK, TRACKS, DISTRICTS, STOPS, LAGOON_JOIN } from '../ecosystem/js/content.js';
import { venueEntry } from '../ecosystem/js/entries.js';
import lagoonDef from '../ecosystem/tracks/lagoon.js';
import { profileAt } from '../ecosystem/js/hill-math.js';

const hub = T.terrainConfig();
const FP = JSON.parse(readFileSync('qa/fixtures/hub-heights.json', 'utf8'));
const r4 = (v) => Math.round(v * 1e4) / 1e4, r6 = (v) => Math.round(v * 1e6) / 1e6 + 0; // + 0: JSON has no -0
const round = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && (v === null || typeof v !== 'object')).map(([k, v]) => [k, typeof v === 'number' ? r6(v) : v]));

// The hub's ground that Task 4 changes on purpose: within 60 m of the new road or of the Lagoon's zone (its centre's
// hill frame, extent + 50 m, and its water), past 360 m from HQ (the edge rise moved out with the world), and within 30 m
// of the arch road off Partners the hub no longer builds (ruling, Task 4: removing it is part of the task, so its verge
// is changed ground too).
const LAGOON = TRACKS.find((t) => t.key === 'lagoon')?.track;
const ENZO = TRACKS.find((t) => t.key === 'enzo')?.track;
// The arch road's centreline as content.js venueRoads built it for the Lagoon (the list and the function went with the venue
// page, tracks-in-world Task 8), frozen here so the fingerprint's exclusion stays where the old road was
const ARCH = { points: [[172.53264289172213, 49.698843361438385], [181.59572076208863, 45.47266074403139], [190.65879863245513, 41.24647812662439], [199.72187650282163, 37.02029550921739], [208.78495437318813, 32.7941128918104]] };
const segDist = (pts, x, z) => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(x - ax - vx * u, z - az - vz * u));
  }
  return best;
};
// Builders' Row: each listing flattens a plot beside the Developers road (terrain.js, 16 m), and a new shop (CrowdTime, 14 Nov 2026)
// moves the open plots that follow it down the road, so the ground round the row is not the 7 Nov fingerprint's
const rowRoad = ROADS.find((r) => r.kind === 'spoke' && r.to === 'developers').points;
const rowGround = (x, z) => T.builderSlots.some((b) => Math.hypot(x - b.x, z - b.z) < 29) || (segDist(rowRoad, x, z) < 34 && z < 90 && z > 30);
// Circuito Enzo (Task 8) changes the ground the same way west of the river: its zone and its road from Token & Governance
function changedGround() {
  const zone = (t) => { const [ax, az] = t.place.at; return { ax, az, extent: Math.max(...t.pts.map(([x, z]) => Math.hypot(x - ax, z - az))) }; };
  const zones = [zone(LAGOON)]; // Circuito Enzo keeps the hub's hills (no hill frame: ENZO_PLACE.hills false), so only its road and deck change ground
  const roads = ['lagoon', 'enzo'].map((k) => ROADS.find((r) => r.kind === 'track-road' && r.to === k).points);
  const lagoonWater = T.waters.filter((w, i) => i > 0 && w.kind !== 'lake'); // the hub's river is waters[0]; the Lagoon's lake sits inside its zone
  return (x, z) => Math.hypot(x, z) > 360 || rowGround(x, z) || segDist(ENZO.pts, x, z) < 60 || zones.some((q) => Math.hypot(x - q.ax, z - q.az) < q.extent + 50 + 60) || roads.some((r) => segDist(r, x, z) < 60) ||
    lagoonWater.some((w) => segDist(w.pts, x, z) < w.half + 60) || segDist(ARCH.points, x, z) < 30;
}
/** Every fingerprint value against the configured world: the first mismatch of each kind, or none. `skip(x, z)` leaves out
 * points of changed ground; the jumps are compared for the first FP.jumps.length (the hub's own, before any track's ramps). */
function fingerprintDiffs(skip = () => false) {
  const bad = [];
  let checked = 0;
  for (let i = 0; i < FP.count; i++) {
    const x = FP.x[i], z = FP.z[i];
    if (skip(x, z)) continue;
    checked++;
    if (r4(T.groundHeight(x, z)) !== FP.height[i]) { bad.push(`height at (${x}, ${z}) ${T.groundHeight(x, z)} vs ${FP.height[i]}`); break; }
  }
  for (let i = 0; i < FP.count; i++) {
    const x = FP.x[i], z = FP.z[i];
    if (skip(x, z)) continue;
    if ((T.onTarmac(x, z) ? 1 : 0) !== FP.onTarmac[i]) { bad.push(`onTarmac at (${x}, ${z})`); break; }
  }
  for (let i = 0; i < FP.count; i++) {
    const x = FP.x[i], z = FP.z[i];
    if (skip(x, z)) continue;
    if (r4(T.racewayWeight(x, z)) !== FP.racewayWeight[i]) { bad.push(`racewayWeight at (${x}, ${z}) ${T.racewayWeight(x, z)} vs ${FP.racewayWeight[i]}`); break; }
  }
  try { assert.deepEqual(T.raceGates.map(round), FP.raceGates); } catch { bad.push('raceGates'); }
  try { assert.deepEqual(T.jumps.slice(0, FP.jumps.length).map(round), FP.jumps); } catch { bad.push('jumps'); }
  bad.checked = checked;
  return bad;
}
// The hub as it was configured before the Lagoon: radius 395, RealFi alone, the Lagoon's two roads left out
const realfiOnly = (tracks) => ({ world: { cx: 0, cz: 0, radius: 395 }, roads: ROADS.filter((r) => r.to !== 'lagoon' && r.to !== 'enzo'), jumps: JUMPS, waters: WATERS, districts: DISTRICTS, stops: STOPS, ...tracks });
const nearArch = (x, z) => segDist(ARCH.points, x, z) < 30 || rowGround(x, z);

test('the hub as loaded matches the fingerprint everywhere but the new ground', () => {
  assert.equal(FP.count, FP.x.length); assert.ok(FP.count > 9000, `${FP.count} points`);
  const bad = fingerprintDiffs(changedGround());
  assert.deepEqual([...bad], []);
  assert.ok(bad.checked > 5500, `${bad.checked} points still checked`); // 5,673: Circuito Enzo's band (Task 8) leaves out 810 more
});
test('without the Lagoon (RealFi alone, radius 395) the hub matches the fingerprint exactly but beside the arch road it lost', () => {
  try {
    T.configureTerrain(realfiOnly({ tracks: [TRACK] }));
    assert.equal(T.trackDef(), TRACK); assert.deepEqual(T.tracks(), [TRACK]);
    assert.deepEqual([...fingerprintDiffs(nearArch)], []);
    T.configureTerrain(realfiOnly({ track: TRACK }));
    assert.deepEqual(T.tracks(), [TRACK]);
    assert.deepEqual([...fingerprintDiffs(nearArch)], []);
  } finally { T.configureTerrain(hub); }
});

// ── The Lagoon in the hub's ground (Task 4) ────────────────────────────
// Every 2 m of the Lagoon and 15 m either side, the hub's ground is the venue page's: the same height within 1 cm, the same
// tarmac and water, the same jump. Both worlds are configured in turn; the venue's points are moved by the placement.
const rot = (t, [x, z]) => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)];
const moved = ([x, z]) => { const [a, b] = rot(LAGOON.place.turn, [x, z]); return [LAGOON.place.at[0] + a, LAGOON.place.at[1] + b]; };
const venue = venueEntry(lagoonDef, { slug: 'lagoon' });
function band(t) {
  const out = [];
  for (let s = 0; s < t.len; s += 2) { const p = t.at(s); for (let v = -15; v <= 15; v++) out.push({ s, v, p: [p.x + p.rx * v, p.z + p.rz * v] }); }
  return out;
}
test('the hub\'s ground on and beside the Lagoon is the venue page\'s: heights within 1 cm (on the hill 3 cm on the track, 35 cm beside it), tarmac and water the same', () => {
  const pts = band(venue.track);
  let want;
  try {
    T.configureTerrain(venue.terrain);
    want = pts.map(({ p }) => [T.groundHeight(...p), T.onTarmac(...p), T.onWater(...p)]);
  } finally { T.configureTerrain(hub); }
  // Ruling (Task 4b): beside the two road mouths the ground off the track is not the venue's, and is not meant to be. The
  // venue's road home left the straight's outside at s 65 and the hub has no road there; the hub's road from Collateral joins
  // the straight's outside at LAGOON_JOIN, where the venue has none. A road flattens the ground to half + 16 m from its
  // centreline (terrain.js flatMask), so off the track (|offset| > half) heights within 20 m of either road's first 40 m are
  // not compared (12 m of the mouth left s 794 offset 15 out by 0.21 m: 8 m beside the hub's road). On the track every
  // height is compared, mouths included, and tarmac and water everywhere in the band.
  const venueRoad = venue.terrain.roads.find((r) => r.kind === 'venue').points;
  const g = venue.track.at(LAGOON_JOIN), n = [g.rx, g.rz], j0 = [g.x + n[0] * venue.track.half, g.z + n[1] * venue.track.half];
  const hubRoad = [j0, [j0[0] + n[0] * 40, j0[1] + n[1] * 40]]; // in the venue frame: the road runs square off the straight
  const nearMouth = ([x, z]) => segDist(venueRoad.slice(0, 3), x, z) < 20 || segDist(hubRoad, x, z) < 20;
  let worst = 0, at = null, worstOn = 0, atOn = null, skipped = 0;
  pts.forEach(({ s, v, p }, i) => {
    const q = moved(p);
    assert.equal(T.onTarmac(...q), want[i][1], `onTarmac at s ${s} offset ${v}`);
    assert.equal(T.onWater(...q), want[i][2], `onWater at s ${s} offset ${v}`);
    // On the hill (lagoon-v3's profile above 5 cm, or its hillside's lift above 1 mm) the hillside's 1 m grid runs along the world's axes, so the venue and the
    // hub, turned by its place, solve it on different cells: on the track 3 cm, not 1 (2.4 at worst), and beside it, where the
    // slope falls away from the shoulder by up to a third, 25 cm (16 at worst, 17 Dec 2026); 35 cm since a shoulder near
    // another piece of road is left free (hill-math.js APART: 32 at worst, inside T8, 18 Dec). The venue page is retired; the
    // hub's ground is the one driven and measured (tools/lapsim trackForCli).
    const hill = profileAt(lagoonDef.profile ?? [], s, venue.track.len) > 0.05 || (T.hillOf(LAGOON.id)?.lift(...q) ?? 0) > 0.001, onRoad = Math.abs(v) <= venue.track.half;
    const e = Math.abs(T.groundHeight(...q) - want[i][0]) - (hill ? (onRoad ? 0.02 : 0.34) : 0);
    if (Math.abs(v) <= venue.track.half) { if (e > worstOn) { worstOn = e; atOn = `s ${s} offset ${v}`; } return; }
    if (nearMouth(p)) { skipped++; return; }
    if (T.onFlat(...q, 8)) return; // lagoon-v3: the hub levels pads (content.js FLATS) for its board and Pier stand; the venue has none
    if (e > worst) { worst = e; at = `s ${s} offset ${v}`; }
  });
  assert.ok(worstOn < 0.01, `on the track, mouths included: worst height difference ${worstOn.toFixed(4)} m at ${atOn}`);
  assert.ok(worst < 0.01, `beside the track: worst height difference ${worst.toFixed(4)} m at ${at}`);
  assert.ok(want.some((w) => w[1]) && want.some((w) => w[2]), 'the band crosses tarmac and water');
  assert.ok(skipped > 0 && skipped < 1000, `${skipped} of ${pts.length} points beside the track left out by the mouths`);
});
test('the track\'s surface at the road\'s join is the venue\'s: tarmac on a 0.25 m grid across the straight there', () => {
  const t = venue.track, pts = [];
  for (let s = LAGOON_JOIN - 10; s <= LAGOON_JOIN + 10; s += 0.25) { const p = t.at(s); for (let v = -t.half - 0.25; v <= t.half + 0.25; v += 0.25) pts.push({ s, v, p: [p.x + p.rx * v, p.z + p.rz * v] }); }
  let want;
  try { T.configureTerrain(venue.terrain); want = pts.map(({ p }) => [T.onTarmac(...p), T.besideTarmac(...p), T.onDirt(...p)]); } finally { T.configureTerrain(hub); }
  const bad = pts.filter(({ p }, i) => { const q = moved(p); return T.onTarmac(...q) !== want[i][0] || T.besideTarmac(...q) !== want[i][1]; });
  assert.deepEqual(bad.map(({ s, v }) => `s ${s.toFixed(2)} offset ${v}`).slice(0, 5), [], `${bad.length} of ${pts.length} points change surface`);
  assert.ok(want.every((w) => w[0]), 'the straight is tarmac there on the venue');
});
test('the Lagoon\'s jump in the hub is the venue\'s, moved: lip, landing and stunt', () => {
  let vj;
  try { T.configureTerrain(venue.terrain); vj = T.jumps.map((j) => ({ ...j })); } finally { T.configureTerrain(hub); }
  assert.equal(vj.length, 1);
  const road = T.roads.findIndex((r) => r.kind === 'track' && r.track === 'lagoon-v3');
  const hj = T.jumps.filter((j) => j.road === road);
  assert.equal(hj.length, 1);
  const [a, b] = [vj[0], hj[0]];
  const lip = (j) => [j.ox + j.fx * j.length, j.oz + j.fz * j.length], land = (j) => [j.ox + j.fx * (j.length + j.bank), j.oz + j.fz * (j.length + j.bank)];
  for (const [what, f] of [['lip', lip], ['landing', land]]) {
    const w = moved(f(a)), g = f(b);
    assert.ok(Math.hypot(w[0] - g[0], w[1] - g[1]) < 1e-6, `${what}: ${g} vs ${w}`);
  }
  const fw = rot(LAGOON.place.turn, [a.fx, a.fz]);
  assert.ok(Math.hypot(fw[0] - b.fx, fw[1] - b.fz) < 1e-9, 'the same way up the ramp');
  assert.equal(b.stunt, true); assert.equal(a.stunt, true);
  for (const k of ['bank', 'standSide', 'length', 'height', 'width']) assert.equal(b[k], a[k], k);
});
test('the hub holds its three tracks, RealFi active; its radius is the farthest placed track point plus 45 m, rounded up to 5 m, and never under 575 m', () => {
  assert.deepEqual(T.tracks().map((t) => t.id), ['realfi-v1', 'lagoon-v3', 'enzo-v1']);
  assert.equal(T.trackDef(), TRACK);
  assert.equal(T.racewayOf(...LAGOON.place.at), 'lagoon-v3', 'the infield');
  assert.equal(T.racewayOf(ENZO.at(0).x, ENZO.at(0).z), 'enzo-v1', 'on its start line');
  const far = Math.max(...[LAGOON, ENZO].flatMap((t) => t.pts.map(([x, z]) => Math.hypot(x, z))));
  assert.equal(T.WORLD.radius, Math.max(T.HUB_MIN_RADIUS, Math.ceil((far + 45) / 5) * 5));
  assert.equal(T.HUB_MIN_RADIUS, 575); assert.ok(T.WORLD.radius >= 575);
  assert.deepEqual([T.WORLD.cx, T.WORLD.cz], [0, 0], 'still a circle on HQ');
});
for (const [to, from] of [['lagoon', 'collateral'], ['enzo', 'token']]) test(`the road to ${to} stays clear of water and of the other plazas`, () => {
  const road = T.roads.find((r) => r.kind === 'track-road' && r.to === to);
  for (const [x, z] of road.pts) {
    const w = T.waterInfo(x, z, 60);
    assert.ok(w.d - w.half > 10, `water ${(w.d - w.half).toFixed(1)} m from the road at (${x.toFixed(0)}, ${z.toFixed(0)})`);
    for (const d of Object.values(DISTRICTS)) if (d.plaza !== false && d.key !== from) assert.ok(Math.hypot(x - d.centre[0], z - d.centre[1]) > d.radius + 10, `${d.key} plaza`);
  }
  assert.equal(T.crossings.filter((c) => T.roads[c.road] === road).length, 0, 'no bridge or ford on it');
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
  assert.deepEqual(hubRoads.filter((r) => r.kind === 'track').map((r) => r.track), [TRACK.id, 'lagoon-v3', 'enzo-v1']);
  const { venueEntry } = await import('../ecosystem/js/entries.js');
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default, e = venueEntry(lagoon, { slug: 'lagoon' });
  assert.deepEqual(e.terrain.roads.filter((r) => r.kind === 'track').map((r) => r.track), [e.track.id]);
});
