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
    assert.ok(Math.abs(q.hx - w.hx) < 1e-9, `box ${i} length`); assert.equal(q.hz, w.hz); // to 1e-9, not toFixed(9): a length can sit on its rounding edge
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

test('the hub configures its tracks, RealFi first and active, and its pieces are the single-track build\'s', async () => {
  const { propSpots } = await import('../ecosystem/js/raceway-math.js');
  const ids = T.tracks().map((t) => t.id);
  assert.deepEqual(ids, ['realfi-v1', 'lagoon-v3', 'enzo-v1']);
  assert.equal(T.trackDef().id, 'realfi-v1');
  const realfi = T.tracks()[0];
  assert.deepEqual(T.gatesOf('realfi-v1'), [...T.raceGates], 'gatesOf gives the gates raceway.js was built from');
  assert.deepEqual(wallBoxes(wallSpots(realfi), realfi.place?.turn), wallBoxes(wallSpots(TRACK)));
  assert.deepEqual(propSpots(realfi), propSpots(TRACK));
  assert.ok(propSpots(realfi).length > 20, 'RealFi\'s crates, cones and bales');
  assert.deepEqual(propSpots(T.tracks()[1]), [], 'no sponsor, no props on the Lagoon (R4)');
  assert.deepEqual(propSpots(T.tracks()[2]), [], 'no sponsor yet, no props on Circuito Enzo');
});

test('the Lagoon\'s gates, board and stands in the hub are its venue page\'s moved and turned by its place', async () => {
  const { boardSpot } = await import('../ecosystem/js/raceway-math.js');
  const { standBoxes } = await import('../ecosystem/js/stands.js');
  const { venueEntry } = await import('../ecosystem/js/entries.js');
  const entry = venueEntry(lagoonMod, { slug: 'lagoon' }), v = entry.track, hub = T.terrainConfig();
  const placed = T.tracks().find((t) => t.id === 'lagoon-v3');
  assert.deepEqual(placed.place, PLACE);
  const hubGates = T.gatesOf('lagoon-v3');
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
  assert.match(run, /const d = districts\(\)\[key\], id = g\.userData\.track;/); assert.match(run, /trackDistance\(camera\.position\.x, camera\.position\.z, id\)/);
  assert.doesNotMatch(run, /buildArchTrees/);
});

// Task 12a (Ben, 7 Nov 2026): "Where the RealFi one was positioned is fine. It's just the lagoons board was placed behind
// where you line up for a race so you couldn't see it." RealFi's board stands where it did on main before Task 4b, on 5 m
// legs; the Lagoon's (same board, same legs) is seen from its grid's chase camera (race.js toStart, camera-math.js
// chaseFrame, runner.js placeCamera: 6.5 m up, fov 55 in landscape) whole at 1024, 1280, 1440 and 1920, never behind the
// gantry's beam, and the race card and the buttons cover no more of it than of RealFi's (px²). Ben, 7 Nov: "move the lagoon
// board a bit closer": its rows at 1440 are over 11 px (they were 8.4). On a phone it may be cropped (Ben).
const VIEWS = [[1024, 768], [1280, 800], [1440, 900], [1920, 1080]];
const CARD = [16, 16, 309, 107]; // the race card on the grid in landscape (16 px in, 293 by 91), measured in the browser
async function boardView(t, at, w, h) {
  const THREE = await import('../ecosystem/vendor/three.module.min.js');
  const { BOARD_LIFT, GANTRY_TOP } = await import('../ecosystem/js/raceway-math.js');
  const { chaseFrame } = await import('../ecosystem/js/camera-math.js');
  const y0 = T.terrainHeight(at.x, at.z), c = Math.cos(at.yaw), sn = Math.sin(at.yaw);
  const corner = (lx, ly) => [at.x + lx * c + 0.3 * sn, y0 + BOARD_LIFT + ly, at.z - lx * sn + 0.3 * c]; // raceway.js buildBoard: 14 by 10 m
  const g = t.at(t.len - 14), y = T.groundHeight(g.x, g.z), { back, ahead, lift } = chaseFrame({ aspect: w / h, speed: 0, grid: true });
  const cam = new THREE.PerspectiveCamera(w < h ? 68 : 55, w / h, 0.1, 320), px = g.x - g.fx * back, pz = g.z - g.fz * back;
  cam.position.set(px, Math.max(y + 6.5, T.groundHeight(px, pz) + 2), pz);
  cam.lookAt(g.x + g.fx * ahead, y + lift, g.z + g.fz * ahead); cam.updateMatrixWorld();
  const proj = (p) => { const v = new THREE.Vector3(...p).project(cam); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, v.z]; };
  const box = (pts) => { const q = pts.map(proj); return { x0: Math.min(...q.map((p) => p[0])), x1: Math.max(...q.map((p) => p[0])), y0: Math.min(...q.map((p) => p[1])), y1: Math.max(...q.map((p) => p[1])), front: q.every((p) => p[2] < 1) }; };
  const gate = t.at(0), gy = T.terrainHeight(gate.x, gate.z), gw = t.half + 2.8; // the gantry's posts and beam (raceway.js buildGantry)
  const gantry = box([-gw, gw].flatMap((l) => [0, GANTRY_TOP].map((yy) => [gate.x + gate.rx * l, gy + yy, gate.z + gate.rz * l])));
  const b = box([corner(-7, 0), corner(7, 0), corner(-7, 10), corner(7, 10)]);
  const over = (r) => Math.max(0, Math.min(b.x1, r[2]) - Math.max(b.x0, r[0])) * Math.max(0, Math.min(b.y1, r[3]) - Math.max(b.y0, r[1]));
  return {
    b, card: over(CARD), buttons: over([w - 282, 16, w - 16, 60]), // the buttons, measured: 266 by 44, 16 px from the top right
    whole: b.front && b.x0 >= 0 && b.x1 <= w && b.y0 >= 0 && b.y1 <= h,
    behindBeam: b.x1 > gantry.x0 && b.x0 < gantry.x1 && b.y1 > gantry.y0, // in the gantry's columns and reaching below its top
  };
}
test('RealFi\'s board stands where it did on main; the Lagoon\'s is whole in view from its grid, never behind the gantry', async () => {
  const { boardSpot, BOARD_LIFT } = await import('../ecosystem/js/raceway-math.js');
  const [realfi, lagoon] = T.tracks();
  // main's raceway.js buildBoard: at toWorld(-36, -15) facing toWorld(-78, -40), on 5 m legs, 1400 by 1000 canvas px at 100 a metre
  const r = boardSpot(realfi);
  assert.ok(Math.abs(r.x - 267.41531628991834) < 1e-9 && Math.abs(r.z - 112.82308546376015) < 1e-9, `RealFi's board at ${r.x}, ${r.z}`);
  assert.ok(Math.abs(angle(r.yaw - -3.1282806864480457)) < 1e-9, `RealFi's board turned ${r.yaw}`);
  assert.equal(BOARD_LIFT, 5);
  const src = readFileSync('ecosystem/js/raceway.js', 'utf8');
  assert.match(src, /const W = 1400, H = 1000;/); assert.match(src, /cyl\(0\.35, BOARD_LIFT, M\.trim, -pw \/ 2 \+ 1\.5/);
  for (const [w, h] of VIEWS) {
    const ref = await boardView(realfi, r, w, h), v = await boardView(lagoon, boardSpot(lagoon), w, h), at = JSON.stringify(v.b);
    assert.ok(v.whole, `the Lagoon at ${w}: the whole board in view ${at}`);
    assert.ok(!v.behindBeam, `the Lagoon at ${w}: behind the gantry's beam ${at}`);
    assert.ok(v.card <= ref.card, `the Lagoon at ${w}: ${v.card.toFixed(0)} px² over the race card, RealFi's ${ref.card.toFixed(0)}`);
    assert.ok(v.buttons <= ref.buttons, `the Lagoon at ${w}: ${v.buttons.toFixed(0)} px² over the buttons, RealFi's ${ref.buttons.toFixed(0)}`);
    // lagoon-v3 (17 Dec 2026): 10.5, not v2's 11. From its grid the board must sit 25 to 28° off the camera's line (the gantry
    // hides the middle, the screen's edge the outside) and the S-bends fill that band on the infield side: by the lake, 10.6 px
    if (w === 1440) assert.ok((v.b.y1 - v.b.y0) * 0.076 > 10.5, `the Lagoon's rows at 1440: ${((v.b.y1 - v.b.y0) * 0.076).toFixed(1)} px`);
  }
});
test('each track\'s board stands off the track, out of the water, clear of walls, stands, stops and trees', async () => {
  const { boardSpot } = await import('../ecosystem/js/raceway-math.js');
  const { MARKER, markerPos } = await import('../ecosystem/js/focus-math.js');
  const { worldClear } = await import('../ecosystem/js/trees.js');
  const { standBoxes } = await import('../ecosystem/js/stands.js');
  const { STOPS } = await import('../ecosystem/js/content.js');
  for (const t of T.tracks()) {
    const at = boardSpot(t), c = Math.cos(at.yaw), sn = Math.sin(at.yaw), id = t.id;
    // Its foot and both legs (1.5 m in from the panel's ends) at least 5 m off the track's edge, so no car leaving the grid
    // or running wide meets them, and its marker ring (focus-math.js) clear of the track; nothing of it in the water
    const legs = [-5.5, 5.5].map((l) => [at.x + l * c, at.z - l * sn]), feet = [[at.x, at.z], ...legs];
    const off = (x, z) => Math.min(...t.pts.map(([u, v]) => Math.hypot(x - u, z - v))) - t.half;
    for (const [x, z] of feet) { assert.ok(off(x, z) >= 5, `${id}: a leg ${off(x, z).toFixed(1)} m off the track`); assert.equal(T.onWater(x, z), false); }
    const m = markerPos({ x: at.x, z: at.z, fx: sn, fz: c });
    assert.ok(off(m.x, m.z) >= MARKER.r + 2, `${id}: the marker ${off(m.x, m.z).toFixed(1)} m off the track`); assert.equal(T.onWater(m.x, m.z), false);
    // No tree may stand where the board does (the raceway rule clears it; the board's legs are colliders the trees keep 5 m from)
    for (const [x, z] of feet) assert.equal(worldClear(x, z), false, `${id}: a tree could stand at a leg`);
    const walls = wallBoxes(wallSpots(t), t.place?.turn);
    for (const [x, z] of feet) assert.ok(walls.every((b) => Math.hypot(x - b.cx, z - b.cz) > b.hx + 3), `${id}: a wall by a leg`);
    // At least 25 m from every stand's footprint (stands.js standBoxes: local x along the track, three's rotation.y), marker too
    for (const s of standBoxes(t)) for (const [x, z] of [...feet, [m.x, m.z]]) {
      const dx = x - s.cx, dz = z - s.cz, u = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw), v = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
      const d = Math.hypot(Math.max(0, Math.abs(u) - s.hx), Math.max(0, Math.abs(v) - s.hz));
      assert.ok(d >= 25, `${id}: ${d.toFixed(1)} m from a stand`);
    }
    for (const s of STOPS) if (s.pos) assert.ok(Math.hypot(at.x - s.pos[0], at.z - s.pos[1]) >= 15, `${id}: by ${s.key}`);
  }
});

// A piece of four tyres never takes tyres from two runs (another side, or a listed wall that starts where the last one ended):
// on the Lagoon v3 the right-hand wall's end at s 103-104 and the next left-hand wall's start at s 100-101 made one 15 m box
// straight across the road at s 100 (Lagoon v3 Task 5, 18 Dec 2026). On every hub track no box reaches onto the road.
test('no wall box on any hub track reaches onto the road', async () => {
  const { tracks, terrainConfig, configureTerrain } = await import('../ecosystem/js/terrain.js');
  const { trackBoxes } = await import('../ecosystem/js/walls-math.js');
  configureTerrain(terrainConfig());
  for (const t of tracks()) {
    const tab = []; for (let s = 0; s < t.len; s += 0.5) tab.push(t.at(s));
    const clear = (x, z) => Math.sqrt(Math.min(...tab.map((p) => (p.x - x) ** 2 + (p.z - z) ** 2)));
    for (const b of trackBoxes(t)) {
      if (b.level !== undefined) continue; // a box under a deck blocks the lower level only
      const ux = Math.cos(b.yaw), uz = -Math.sin(b.yaw);
      for (let k = -1; k <= 1; k += 0.125) {
        const d = clear(b.cx + ux * b.hx * k, b.cz + uz * b.hx * k);
        assert.ok(d > t.half + 0.2, `${t.id}: a wall box at ${b.cx.toFixed(1)}, ${b.cz.toFixed(1)} (${(2 * b.hx).toFixed(1)} m) is ${d.toFixed(1)} m from the centreline`);
      }
    }
  }
});
