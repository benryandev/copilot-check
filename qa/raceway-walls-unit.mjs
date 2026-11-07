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
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default, place = { at: [249, -275], turn: 0.52 }; // any turned placement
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
const { LAGOON_PLACE: PLACE } = await import('../ecosystem/js/content.js'); // the hub's placement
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
  assert.match(src, /propSpots\(L\.track\)/); assert.match(src, /boardSpot\(L\.track, terrainHeight\)/); assert.match(src, /wallSpots\(L\.track\)/);
  const rest = src.replace(/^const activeId = \(\) => trackDef\(\)\?\.id \?\? null;\n/m, ''); // only the board accessors' default reads it
  assert.notEqual(rest, src);
  assert.doesNotMatch(rest, /trackDef\(\)|raceGates|trackAt\(|TRACK_HALF|GATE_HALF/, 'nothing in the build reads the active track');
  const run = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(run, /tracks\(\)\.map\(/);
  assert.match(run, /buildRaceway\(g, t, gatesOf\(t\.id\)\)/);
  assert.match(run, /buildStands\(g, t, pal\(\), \{ reduceMotion \}\)/);
  assert.match(run, /const d = districts\(\)\[key\], id = g\.userData\.track;/); assert.match(run, /trackDistance\(camera\.position\.x, camera\.position\.z, id\)/);
  assert.doesNotMatch(run, /buildArchTrees/);
});

// Task 4b (Ben, 7 Nov 2026): "from the start line, you should be able to clearly see the leaderboard". From the chase camera
// on each grid (race.js toStart, camera-math.js chaseFrame, runner.js placeCamera: 6.5 m up, fov 55 landscape and 68 portrait)
// the board's panel is wholly in view at 1440 by 900, clear of the HUD's corner card, and above the start gantry, so neither
// hides the other; at 375 by 812 it shows above the gantry, cropped at most at its edge. It stands off the track ahead.
test('each track\'s board is in full view from its grid at 1440 by 900, above the gantry, off the track; on a phone it shows', async () => {
  const THREE = await import('../ecosystem/vendor/three.module.min.js');
  const { boardSpot, BOARD, GANTRY_TOP } = await import('../ecosystem/js/raceway-math.js');
  const { chaseFrame } = await import('../ecosystem/js/camera-math.js');
  const { MARKER, markerPos } = await import('../ecosystem/js/focus-math.js');
  const { worldClear } = await import('../ecosystem/js/trees.js');
  for (const t of T.tracks()) {
    const at = boardSpot(t, T.terrainHeight), y0 = T.terrainHeight(at.x, at.z), c = Math.cos(at.yaw), sn = Math.sin(at.yaw);
    const corner = (lx, ly) => [at.x + lx * c + 0.3 * sn, y0 + at.lift + ly, at.z - lx * sn + 0.3 * c]; // raceway.js buildBoard: 14 by 10 m
    const panel = [corner(-7, 0), corner(7, 0), corner(-7, 10), corner(7, 10)];
    const view = (w, h) => {
      const g = t.at(t.len - 14), y = T.groundHeight(g.x, g.z), { back, ahead, lift } = chaseFrame({ aspect: w / h, speed: 0, grid: true });
      const cam = new THREE.PerspectiveCamera(w < h ? 68 : 55, w / h, 0.1, 320), px = g.x - g.fx * back, pz = g.z - g.fz * back;
      cam.position.set(px, Math.max(y + 6.5, T.groundHeight(px, pz) + 2), pz);
      cam.lookAt(g.x + g.fx * ahead, y + lift, g.z + g.fz * ahead); cam.updateMatrixWorld();
      const proj = (p) => { const v = new THREE.Vector3(...p).project(cam); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, v.z]; };
      const box = (pts) => { const q = pts.map(proj); return { x0: Math.min(...q.map((p) => p[0])), x1: Math.max(...q.map((p) => p[0])), y0: Math.min(...q.map((p) => p[1])), y1: Math.max(...q.map((p) => p[1])), front: q.every((p) => p[2] < 1) }; };
      const gate = t.at(0), gy = T.terrainHeight(gate.x, gate.z), gw = t.half + 2.8; // the gantry's posts and beam (raceway.js buildGantry)
      const gantry = box([-gw, gw].flatMap((l) => [0, GANTRY_TOP].map((yy) => [gate.x + gate.rx * l, gy + yy, gate.z + gate.rz * l])));
      return { b: box(panel), gantry, centre: proj([at.x, y0 + at.lift + 5, at.z]) };
    };
    const L = view(1440, 900), P = view(375, 812), id = t.id;
    // 1440 by 900: the centre inside the horizontal field of view, the whole panel in view, off the corner card (16..308 by
    // 16..106) and the buttons (from x 1158, to y 60), and wholly above the gantry: its rows are all seen
    assert.ok(L.b.front && L.centre[0] > 0 && L.centre[0] < 1440, `${id}: the board's centre in view (x ${L.centre[0].toFixed(0)})`);
    assert.ok(L.b.x0 >= 0 && L.b.x1 <= 1440 && L.b.y0 >= 0 && L.b.y1 <= 900, `${id}: the whole board in view ${JSON.stringify(L.b)}`);
    assert.ok(!(L.b.x0 < 308 && L.b.y0 < 106) && !(L.b.x1 > 1158 && L.b.y0 < 60), `${id}: clear of the HUD`);
    assert.ok(L.b.y1 < L.gantry.y0, `${id}: above the gantry (board to y ${L.b.y1.toFixed(0)}, gantry from ${L.gantry.y0.toFixed(0)})`);
    assert.ok(L.b.y1 - L.b.y0 > 120, `${id}: ${(L.b.y1 - L.b.y0).toFixed(0)} px tall`);
    // 375 by 812: above the gantry and at least most of it on screen
    const shown = (Math.min(P.b.x1, 375) - Math.max(P.b.x0, 0)) / (P.b.x1 - P.b.x0);
    assert.ok(P.b.front && shown > 0.8 && P.b.y0 > 0 && P.b.y1 < P.gantry.y0, `${id}: on a phone ${JSON.stringify(P.b)} (${(shown * 100).toFixed(0)}% across)`);
    // Off the track ahead: its foot and both legs (1.5 m in from the panel's ends) at least 5 m off the track's edge, and its
    // marker ring (focus-math.js) clear of the track too; nothing of it in the water
    const legs = [-5.5, 5.5].map((l) => [at.x + l * c, at.z - l * sn]), feet = [[at.x, at.z], ...legs];
    const off = (x, z) => Math.min(...t.pts.map(([u, v]) => Math.hypot(x - u, z - v))) - t.half;
    for (const [x, z] of feet) { assert.ok(off(x, z) >= 5, `${id}: a leg ${off(x, z).toFixed(1)} m off the track`); assert.equal(T.onWater(x, z), false); }
    const m = markerPos({ x: at.x, z: at.z, fx: sn, fz: c });
    assert.ok(off(m.x, m.z) >= MARKER.r + 2, `${id}: the marker ${off(m.x, m.z).toFixed(1)} m off the track`);
    assert.ok(at.lift >= BOARD.minLift);
    // No tree may stand where the board does (the raceway rule clears it; the board's legs are colliders the trees keep 5 m from)
    for (const [x, z] of feet) assert.equal(worldClear(x, z), false, `${id}: a tree could stand at a leg`);
    // no wall or stand there either
    const walls = wallBoxes(wallSpots(t), t.place?.turn);
    for (const [x, z] of feet) assert.ok(walls.every((b) => Math.hypot(x - b.cx, z - b.cz) > b.hx + 3), `${id}: a wall by a leg`);
  }
});
