// qa/raceway-walls-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wallSpots, wallBoxes } from '../ecosystem/js/walls-math.js';
import { resolveTrack } from '../ecosystem/js/track-math.js';
import { TRACK } from '../ecosystem/js/content.js';
test('auto walls on the Raceway are where they were (143 spots, the first run at s 184-194 on the outside)', () => {
  const spots = wallSpots(TRACK);
  assert.equal(spots.length, 143);
  assert.equal(spots[0].s, 184); assert.equal(spots[10].s, 194); assert.equal(spots[11].s, 205);
});
test('listed walls run both sides between from and to at half + 1.2', () => {
  const t = resolveTrack({ id: 'l', half: 6, points: [[0, 0], [100, 0], [100, 60], [0, 60]], gates: [{ s: 50 }], walls: [{ from: 20, to: 40 }] });
  const spots = wallSpots(t);
  assert.equal(spots.length, 42);
  const p = t.at(30), left = spots.find((w) => w.s === 30 && w.side === -1);
  assert.ok(Math.abs(Math.hypot(left.x - p.x, left.z - p.z) - 7.2) < 0.01);
});
test('wallBoxes groups four tyres per piece and falls back to one box per tyre', () => {
  const boxes = wallBoxes(wallSpots(TRACK));
  assert.ok(boxes.length > 0 && boxes.length < 143);
  for (const b of boxes) for (const k of ['cx', 'cz', 'hx', 'hz', 'yaw']) assert.ok(Number.isFinite(b[k]));
  const far = wallBoxes([{ s: 0, x: 0, z: 0 }, { s: 20, x: 20, z: 0 }]);
  assert.equal(far.length, 2); assert.equal(far[0].hx, 0.5);
});
// tracks-in-world Task 4: a placed track's walls are the venue's moved as a whole, the lone tyres too (they are square to
// the track's own frame, so a turned track turns them), or the hub's Lagoon meets a tyre the venue page never had
test('a placed track\'s wall boxes are its venue boxes moved and turned', async () => {
  const { placeTrack } = await import('../ecosystem/js/track-math.js');
  const { venueEntry } = await import('../ecosystem/js/entries.js');
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default, place = { at: [249, -275], turn: 0.52 };
  const v = venueEntry(lagoon, { slug: 'lagoon' }).track, p = placeTrack(lagoon, place);
  const a = wallBoxes(wallSpots(v)), b = wallBoxes(wallSpots(p), place.turn);
  assert.equal(a.length, b.length); assert.ok(a.some((w) => w.hx === 0.5), 'some lone tyres to check');
  const c = Math.cos(place.turn), s = Math.sin(place.turn);
  a.forEach((w, i) => {
    const q = b[i], x = place.at[0] + w.cx * c - w.cz * s, z = place.at[1] + w.cx * s + w.cz * c;
    assert.ok(Math.hypot(q.cx - x, q.cz - z) < 1e-6, `box ${i} centre`);
    assert.equal(q.hx.toFixed(9), w.hx.toFixed(9)); assert.equal(q.hz, w.hz);
    const d = Math.atan2(Math.sin(q.yaw - (w.yaw - place.turn)), Math.cos(q.yaw - (w.yaw - place.turn)));
    assert.ok(Math.abs(d) < 1e-6 || Math.abs(Math.abs(d) - Math.PI) < 1e-6, `box ${i} yaw ${q.yaw} vs ${w.yaw - place.turn}`);
  });
  assert.deepEqual(wallBoxes(wallSpots(v)), wallBoxes(wallSpots(v), 0), 'no turn: the boxes as before');
});

// tracks-in-world Task 6: the hub builds every track's raceway (raceway.js buildRaceway(parent, track, gates)), each in its own
// group culled by its own distance. Each track's pieces come out as its single-track build gave them: RealFi's as the hub's
// before, the Lagoon's as its venue page's moved and turned by its place.
const T = await import('../ecosystem/js/terrain.js');
const lagoonMod = (await import('../ecosystem/tracks/lagoon.js')).default;
const PLACE = { at: [249, -275], turn: 0.52 };
const moved = ([x, z]) => { const c = Math.cos(PLACE.turn), s = Math.sin(PLACE.turn); return [PLACE.at[0] + x * c - z * s, PLACE.at[1] + x * s + z * c]; };
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a, b, m) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6, `${m}: [${a}] vs [${b}]`);

test('the hub configures both tracks, RealFi first and active, and its pieces are the single-track build\'s', async () => {
  const { propSpots } = await import('../ecosystem/js/raceway-math.js');
  const ids = T.tracks().map((t) => t.id);
  assert.deepEqual(ids, ['realfi-v1', 'lagoon-v2']);
  assert.equal(T.trackDef().id, 'realfi-v1');
  const realfi = T.tracks()[0];
  assert.deepEqual(T.gatesOf('realfi-v1'), [...T.raceGates], 'gatesOf gives the gates raceway.js was built from');
  assert.deepEqual(wallBoxes(wallSpots(realfi), realfi.place?.turn), wallBoxes(wallSpots(TRACK)));
  assert.deepEqual(propSpots(realfi), propSpots(TRACK));
  assert.ok(propSpots(realfi).length > 20, 'RealFi\'s crates, cones and bales');
  assert.deepEqual(propSpots(T.tracks()[1]), [], 'no sponsor, no props on the Lagoon (R4)');
});

test('the Lagoon\'s gates, board and stands in the hub are its venue page\'s moved and turned by its place', async () => {
  const { boardSpot } = await import('../ecosystem/js/raceway-math.js');
  const { standBoxes } = await import('../ecosystem/js/stands.js');
  const { venueEntry } = await import('../ecosystem/js/entries.js');
  const entry = venueEntry(lagoonMod, { slug: 'lagoon' }), v = entry.track, hub = T.terrainConfig();
  const placed = T.tracks().find((t) => t.id === 'lagoon-v2');
  assert.deepEqual(placed.place, PLACE);
  const hubGates = T.gatesOf('lagoon-v2');
  T.configureTerrain(entry.terrain);
  let venueGates;
  try { venueGates = T.gatesOf(v.id); } finally { T.configureTerrain(hub); }
  assert.equal(hubGates.length, venueGates.length);
  venueGates.forEach((g, i) => {
    const h = hubGates[i];
    assert.equal(h.i, g.i); assert.equal(h.s, g.s); assert.equal(h.w, g.w);
    near([h.x, h.z], moved([g.x, g.z]), `gate ${g.i}`);
    assert.ok(Math.abs(angle(Math.atan2(h.fx, h.fz) - (Math.atan2(g.fx, g.fz) - PLACE.turn))) < 1e-6, `gate ${g.i} faces the turned way`);
  });
  const bv = boardSpot(v), bp = boardSpot(placed);
  near([bp.x, bp.z], moved([bv.x, bv.z]), 'the board');
  assert.ok(Math.abs(angle(bp.yaw - (bv.yaw - PLACE.turn))) < 1e-6, 'the board faces the turned way');
  const sv = standBoxes(v), sp = standBoxes(placed);
  assert.equal(sp.length, 2);
  sv.forEach((b, i) => {
    near([sp[i].cx, sp[i].cz], moved([b.cx, b.cz]), `stand ${i}`);
    assert.equal(sp[i].hx, b.hx); assert.equal(sp[i].hz, b.hz);
    assert.ok(Math.abs(angle(sp[i].yaw - (b.yaw - PLACE.turn))) < 1e-6, `stand ${i} yaw`);
  });
});

test('raceway.js builds from the track it is given; the runner builds one raceway per track, each group culled by its own distance', () => {
  const src = readFileSync('ecosystem/js/raceway.js', 'utf8');
  assert.match(src, /export function buildRaceway\(parent, track, gates\)/);
  assert.match(src, /propSpots\(L\.track\)/); assert.match(src, /boardSpot\(L\.track\)/); assert.match(src, /wallSpots\(L\.track\)/);
  const rest = src.replace(/^const activeId = \(\) => trackDef\(\)\?\.id \?\? null;\n/m, ''); // only the board accessors' default reads it
  assert.notEqual(rest, src);
  assert.doesNotMatch(rest, /trackDef\(\)|raceGates|trackAt\(|TRACK_HALF|GATE_HALF/, 'nothing in the build reads the active track');
  const run = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(run, /tracks\(\)\.map\(/);
  assert.match(run, /buildRaceway\(g, t, gatesOf\(t\.id\)\)/);
  assert.match(run, /buildStands\(g, t, pal\(\), \{ reduceMotion \}\)/);
  assert.match(run, /trackDistance\(camera\.position\.x, camera\.position\.z, g\.userData\.track\)/);
  assert.doesNotMatch(run, /buildArchTrees/);
});
