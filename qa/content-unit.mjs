// qa/content-unit.mjs: the hub's roads. ROADS is the 22 roads it had before venues existed, then the Lagoon (tracks-in-world
// Task 4): its track road and the road to it from Collateral & Stablecoins. The arch road off Partners is gone from the hub,
// and VENUES and venueRoads went with the venue page (ruling R1, Task 8).
import test from 'node:test'; import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as content from '../ecosystem/js/content.js';
const { ROADS, DISTRICTS, TRACK, TRACKS, trackJoin, LAGOON_JOIN, ENZO, ENZO_JOIN } = content;
import { standBoxes } from '../ecosystem/js/stands.js';

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

const PRE_VENUE = '122fc1ed0ff683d6'; // the 22 roads before venues existed (c0d26d9)
// The track road has named its track (`track: id`, tracks-in-world Task 3) since; the hash is of the roads without that key
const unnamed = (list) => list.map((r) => { if (r.kind !== 'track') return r; const { track, ...q } = r; return q; });
const placed = TRACKS.find((t) => t.key === 'lagoon')?.track;

test('VENUES is gone with the venue page (ruling R1, Task 8), and so are its preview and its arch roads', () => {
  for (const k of ['VENUES', 'venuesPreview', 'venueRoads', 'VENUE_ROAD']) assert.equal(k in content, false, k);
});

test('a track other than the Raceway has a listing line of its own (the site pages list it by its ?track= link)', () => {
  assert.equal(TRACKS[0].line, undefined, 'RealFi is listed as the Raceway district\'s stop');
  for (const t of TRACKS.slice(1)) assert.ok(typeof t.line === 'string' && t.line.length > 40 && t.line.endsWith('.'), t.line);
});

test('ROADS is the pre-venue list, then the Lagoon\'s track road and its road from Collateral, then Circuito Enzo\'s and its road from Token; no arch road', () => {
  assert.equal(ROADS.length, 26);
  assert.equal(hash(unnamed(ROADS.slice(0, 22))), PRE_VENUE, 'the first 22 are byte for byte the roads before venues');
  assert.deepEqual(ROADS.filter((r) => r.kind === 'venue'), [], 'the hub builds no arch road');
  const [loop, road] = ROADS.slice(22, 24);
  assert.deepEqual({ kind: loop.kind, track: loop.track, closed: loop.closed, half: loop.half }, { kind: 'track', track: 'lagoon-v3', closed: true, half: 6 });
  assert.equal(loop.points, placed.worldPoints);
  assert.deepEqual({ kind: road.kind, from: road.from, to: road.to }, { kind: 'track-road', from: 'collateral', to: 'lagoon' });
  const [loop8, road8] = ROADS.slice(24);
  assert.deepEqual({ kind: loop8.kind, track: loop8.track, from: loop8.from, closed: loop8.closed, half: loop8.half }, { kind: 'track', track: 'enzo-v1', from: 'enzo', closed: true, half: 6 });
  assert.equal(loop8.points, ENZO.worldPoints);
  assert.deepEqual({ kind: road8.kind, from: road8.from, to: road8.to }, { kind: 'track-road', from: 'token', to: 'enzo' });
});

test('TRACKS is RealFi, the placed Lagoon and the placed Circuito Enzo, each with a district (no plaza) naming it', () => {
  assert.deepEqual(TRACKS.map((t) => [t.key, t.track.id]), [['raceway', 'realfi-v1'], ['lagoon', 'lagoon-v3'], ['enzo', 'enzo-v1']]);
  const e = DISTRICTS.enzo;
  assert.equal(e.name, 'Circuito Enzo'); assert.equal(e.plaza, false); assert.deepEqual(e.centre, ENZO.place.at);
  assert.ok(ENZO.pts.every(([x, z]) => Math.hypot(x - e.centre[0], z - e.centre[1]) <= e.radius), 'its radius holds the track');
  assert.equal(TRACKS[0].track, TRACK);
  assert.ok(placed.place && Array.isArray(placed.place.at) && Number.isFinite(placed.place.turn));
  const d = DISTRICTS.lagoon;
  assert.equal(d.name, 'The Lagoon'); assert.equal(d.plaza, false); assert.deepEqual(d.centre, placed.place.at);
  assert.ok(placed.pts.every(([x, z]) => Math.hypot(x - d.centre[0], z - d.centre[1]) <= d.radius), 'its radius holds the track');
});

// Ben (7 Nov 2026): the road from Collateral meets the track behind the start line, so a driver arriving turns onto the
// straight and finds the grid ahead
test('the road to the Lagoon leaves a Collateral ring exit and joins the start straight\'s outside behind the start line', () => {
  const road = ROADS.find((r) => r.kind === 'track-road' && r.to === 'lagoon');
  const exit = DISTRICTS.collateral.exits.find((e) => e.at[0] === road.points[0][0] && e.at[1] === road.points[0][1]);
  assert.ok(exit, 'the first point is one of Collateral\'s ring exits');
  const t = placed, end = road.points.at(-1), j = trackJoin(t, LAGOON_JOIN);
  assert.ok(Math.hypot(end[0] - j.x, end[1] - j.z) < 1e-9, 'it ends at the join');
  // the join is on the outside edge (the home side, +1: the start-line stand's side)
  const s = t.sOf(end), p = t.at(s), lat = (end[0] - p.x) * p.rx + (end[1] - p.z) * p.rz;
  assert.ok(Math.abs(lat - t.half) < 0.3, `on the outside edge (${lat.toFixed(2)} m from the centreline)`);
  // behind the start line: past the last corner's exit (T10's, [-86, -70] in the track's frame, lagoon-v3) and short of the
  // grid (len - 14) by the road's half width and a margin; the start-line stand runs along that side from the line on
  const cornerExit = t.sOf(t.toWorld(-86, -70));
  assert.ok(LAGOON_JOIN > cornerExit + 10 && LAGOON_JOIN < t.len - 14 - 20, `s ${LAGOON_JOIN.toFixed(1)} (corner exit ${cornerExit.toFixed(1)}, grid ${(t.len - 14).toFixed(1)})`);
  // lagoon-v3 has no stand along its main straight (its stands are at the Pier hairpin and the summit): the footprint check
  // below keeps the road clear of both
  // it never crosses the stand's footprint (standBoxes: centre, yaw, half sizes), nor the jump stand's
  const pts = []; for (let i = 0; i < road.points.length - 1; i++) for (let k = 0; k <= 20; k++) { const [ax, az] = road.points[i], [bx, bz] = road.points[i + 1]; pts.push([ax + (bx - ax) * k / 20, az + (bz - az) * k / 20]); }
  for (const b of standBoxes(t)) {
    const c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
    for (const [x, z] of pts) {
      const dx = x - b.cx, dz = z - b.cz, lx = dx * c - dz * sn, lz = dx * sn + dz * c; // into the stand's own frame
      const ex = Math.max(0, Math.abs(lx) - b.hx), ez = Math.max(0, Math.abs(lz) - b.hz);
      assert.ok(Math.hypot(ex, ez) > 3.6 + 2, `the road ${Math.hypot(ex, ez).toFixed(1)} m from the stand at s ${b.s}`);
    }
  }
  // its last 40 m run square off the straight, out along the join's side
  for (const q of road.points.slice(-5)) {
    const along = (q[0] - j.x) * j.nx + (q[1] - j.z) * j.nz, across = -(q[0] - j.x) * j.nz + (q[1] - j.z) * j.nx;
    assert.ok(along >= -1e-9 && along <= 40 + 1e-9 && Math.abs(across) < 1e-9, `square off the straight (${along}, ${across})`);
  }
});

test('the join faces the ring, and the track clears Earn, Collateral and RealFi', () => {
  const m = trackJoin(placed, LAGOON_JOIN), l = Math.hypot(m.x, m.z), cos = (-m.x * m.nx - m.z * m.nz) / l;
  assert.ok(cos > Math.cos((30 * Math.PI) / 180), `the join's side points within 30 degrees of HQ (${(Math.acos(cos) * 180 / Math.PI).toFixed(1)})`);
  // and straight back along its road to where the road leaves Collateral's exit (its second point): one straight, no bend
  const road = ROADS.find((r) => r.kind === 'track-road' && r.to === 'lagoon'), [bx, bz] = road.points[1], bl = Math.hypot(bx - m.x, bz - m.z);
  const off = Math.asin(Math.abs((m.nx * (bz - m.z) - m.nz * (bx - m.x)) / bl)) * 180 / Math.PI;
  assert.ok(off < 1, `the road runs straight from Collateral to the join (${off.toFixed(2)} degrees off its line)`);
  for (const k of ['earn', 'collateral']) {
    const d = DISTRICTS[k], gap = Math.min(...placed.pts.map(([x, z]) => Math.hypot(x - d.centre[0], z - d.centre[1]))) - d.radius;
    assert.ok(gap >= 25, `${k}: ${gap.toFixed(1)} m from its plaza's edge`);
  }
  let rf = Infinity; for (const [x, z] of placed.pts) for (const [a, b] of TRACK.pts) rf = Math.min(rf, Math.hypot(x - a, z - b));
  assert.ok(rf >= 150, `RealFi ${rf.toFixed(1)} m`);
  // It sits behind Earn: clear of the ring roads either side of Earn's plaza too
  const segDist = (pts, x, z) => { let b = Infinity; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)); b = Math.min(b, Math.hypot(x - ax - vx * u, z - az - vz * u)); } return b; };
  for (const [a, b] of [['earn', 'collateral'], ['perps', 'earn']]) {
    const ring = ROADS.find((r) => r.kind === 'ring' && ((r.from === a && r.to === b) || (r.from === b && r.to === a)));
    const gap = Math.min(...placed.pts.map(([x, z]) => segDist(ring.points, x, z)));
    assert.ok(gap >= 25, `the ${a}–${b} ring road: ${gap.toFixed(1)} m`);
  }
  // About 300 m from HQ at its closest (Ben, 7 Nov 2026)
  const near = Math.min(...placed.pts.map(([x, z]) => Math.hypot(x, z)));
  assert.ok(near > 280 && near < 320, `closest point ${near.toFixed(0)} m from HQ`);
});




// Circuito Enzo (Task 8): a third exit on Token & Governance's rim, facing west (straight out from HQ, through the gap the
// layout leaves behind the monument), and a road from it that joins the start straight's outside behind the start line
test('Token & Governance has a third ring exit facing west, and the stops there keep their places', () => {
  const d = DISTRICTS.token, ex = d.exits.find((e) => e.to === 'enzo');
  assert.ok(ex, 'an exit to enzo'); assert.equal(d.exits.length, 3);
  assert.ok(Math.abs(Math.hypot(ex.at[0] - d.centre[0], ex.at[1] - d.centre[1]) - (d.radius - 2)) < 1e-9, 'on the rim as the ring exits are');
  assert.ok(ex.dir[0] < -0.9, `facing west (${ex.dir})`);
  const lay = content.layoutStops(), deg = 180 / Math.PI, base = Math.atan2(d.hubDir[1], d.hubDir[0]);
  const angles = content.STOPS.filter((s) => s.district === 'token' && !s.pos).map((s) => { const p = lay.get(s.key); return Math.round(((Math.atan2(p[1] - d.centre[1], p[0] - d.centre[0]) - base) * deg + 720) % 360 * 10) / 10; });
  assert.deepEqual(angles, [100, 153.3, 206.7, 260], 'the four pads where they were');
});

test('the road to Circuito Enzo leaves Token\'s west exit and joins the start straight\'s outside behind the start line, square', () => {
  const road = ROADS.find((r) => r.kind === 'track-road' && r.to === 'enzo'), t = ENZO;
  const ex = DISTRICTS.token.exits.find((e) => e.to === 'enzo');
  assert.deepEqual(road.points[0], ex.at);
  const end = road.points.at(-1), j = trackJoin(t, ENZO_JOIN);
  assert.ok(Math.hypot(end[0] - j.x, end[1] - j.z) < 1e-9, 'it ends at the join');
  const s = t.sOf(end), p = t.at(s), lat = (end[0] - p.x) * p.rx + (end[1] - p.z) * p.rz;
  assert.ok(Math.abs(lat - t.half) < 0.3, `on the outside edge (${lat.toFixed(2)} m from the centreline)`);
  assert.ok(ENZO_JOIN < t.len - 14 - 20, `behind the grid (s ${ENZO_JOIN.toFixed(1)}, grid ${(t.len - 14).toFixed(1)})`);
  for (const st of t.stands) assert.ok(ENZO_JOIN + 3.6 + 5 < t.len + st.s - st.len / 2 || ENZO_JOIN - 3.6 - 5 > st.s + st.len / 2, `clear of the stand at s ${st.s}`);
  for (const q of road.points.slice(-5)) {
    const along = (q[0] - j.x) * j.nx + (q[1] - j.z) * j.nz, across = -(q[0] - j.x) * j.nz + (q[1] - j.z) * j.nx;
    assert.ok(along >= -1e-9 && along <= 40 + 1e-9 && Math.abs(across) < 1e-9, `square off the straight (${along}, ${across})`);
  }
  const len = road.points.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - road.points[i][0], q[1] - road.points[i][1]), 0);
  assert.ok(len > 50 && len < 120, `a short road (${len.toFixed(0)} m)`);
});
