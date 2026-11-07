// qa/content-unit.mjs: the hub's roads. ROADS is the 22 roads it had before venues existed, then the Lagoon (tracks-in-world
// Task 4): its track road and the road to it from Collateral & Stablecoins. The arch road off Partners is gone from the hub;
// VENUES and venueRoads stay until the venue pages go (ruling R1, Task 8), and an empty venue list still adds nothing.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ROADS, VENUES, DISTRICTS, TRACK, TRACKS, venuesPreview, venueRoads, trackJoin, LAGOON_JOIN } from '../ecosystem/js/content.js';
import { standBoxes } from '../ecosystem/js/stands.js';

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const LAGOON = { key: 'lagoon', name: 'The Lagoon', track: 'lagoon-v2', url: '/ecosystem/tracks/lagoon/', off: 'partners', colour: 0x2fa7c9 };

const PRE_VENUE = '122fc1ed0ff683d6'; // the 22 roads before venues existed (c0d26d9)
// The track road has named its track (`track: id`, tracks-in-world Task 3) since; the hash is of the roads without that key
const unnamed = (list) => list.map((r) => { if (r.kind !== 'track') return r; const { track, ...q } = r; return q; });
const placed = TRACKS.find((t) => t.key === 'lagoon')?.track;

test('VENUES holds the Lagoon by default, with a listing line of its own', () => {
  assert.deepEqual(VENUES.map((v) => v.key), ['lagoon']);
  const { line, ...rest } = VENUES[0];
  assert.deepEqual(rest, LAGOON);
  assert.ok(typeof line === 'string' && line.length > 40 && line.endsWith('.'), line);
  assert.deepEqual(venuesPreview(), VENUES, 'node has no location: the default list');
});

test('ROADS is the pre-venue list, then the Lagoon\'s track road and its road from Collateral; no arch road', () => {
  assert.equal(ROADS.length, 24);
  assert.equal(hash(unnamed(ROADS.slice(0, 22))), PRE_VENUE, 'the first 22 are byte for byte the roads before venues');
  assert.deepEqual(ROADS.filter((r) => r.kind === 'venue'), [], 'the hub builds no arch road');
  const [loop, road] = ROADS.slice(22);
  assert.deepEqual({ kind: loop.kind, track: loop.track, closed: loop.closed, half: loop.half }, { kind: 'track', track: 'lagoon-v2', closed: true, half: 6 });
  assert.equal(loop.points, placed.worldPoints);
  assert.deepEqual({ kind: road.kind, from: road.from, to: road.to }, { kind: 'track-road', from: 'collateral', to: 'lagoon' });
});

test('TRACKS is RealFi then the placed Lagoon, each with a district (no plaza) naming it', () => {
  assert.deepEqual(TRACKS.map((t) => [t.key, t.track.id]), [['raceway', 'realfi-v1'], ['lagoon', 'lagoon-v2']]);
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
  // behind the start line: past the last corner's exit ([-120, -60] in the track's frame) and short of the grid (len - 14)
  // by the road's half width and a margin; the start-line stand runs along that side, so its start is the real limit
  const cornerExit = t.sOf(t.toWorld(-120, -60)), stand = t.stands.find((q) => q.s === 0);
  assert.ok(LAGOON_JOIN > cornerExit + 10 && LAGOON_JOIN < t.len - 14 - 20, `s ${LAGOON_JOIN.toFixed(1)} (corner exit ${cornerExit.toFixed(1)}, grid ${(t.len - 14).toFixed(1)})`);
  assert.ok(LAGOON_JOIN + 3.6 + 5 < t.len + stand.s - stand.len / 2, 'the road comes in short of the start-line stand');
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

test('an empty venue list adds no road, so the pre-venue list is what the hub had with none', () => {
  const link = ROADS.find((r) => r.kind === 'link' && r.from === 'partners').points[0];
  assert.deepEqual(venueRoads([], DISTRICTS, link), []);
  assert.equal(hash(unnamed([...ROADS.slice(0, 22), ...venueRoads([], DISTRICTS, link)])), PRE_VENUE);
});

test('a venue road joins the ring at its district\'s exit and ends 40 m from where it starts', () => {
  const link = ROADS.find((r) => r.kind === 'link' && r.from === 'partners').points[0];
  const [r] = venueRoads([LAGOON], DISTRICTS, link);
  assert.equal(r.kind, 'venue'); assert.equal(r.from, 'partners'); assert.equal(r.to, 'lagoon'); assert.equal(r.venue, LAGOON);
  const exits = DISTRICTS.partners.exits;
  const exit = exits.find((e) => e.to === r.exit);
  assert.deepEqual(r.points[0], exit.at, 'the first point is the exit point of a ring road');
  const ring = ROADS.find((x) => x.kind === 'ring' && ((x.from === 'partners' && x.to === exit.to) || (x.to === 'partners' && x.from === exit.to)));
  assert.ok(ring.points.some((p) => p[0] === exit.at[0] && p[1] === exit.at[1]), 'that exit point is on the ring road');
  const other = exits.find((e) => e !== exit);
  const d = (p) => Math.hypot(p[0] - link[0], p[1] - link[1]);
  assert.ok(d(exit.at) > d(other.at), 'it leaves from the exit away from the Raceway link road');
  const [a, b] = [r.points[0], r.points.at(-1)];
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 40) < 1e-9);
});

test('the ?venues=1 preview (kept for QA) gives the same list and the same roads', async () => {
  globalThis.location = { search: '?venues=1' };
  try {
    const m = await import('../ecosystem/js/content.js?preview=1');
    assert.deepEqual(m.venuesPreview(), m.VENUES);
    assert.equal(JSON.stringify(m.ROADS), JSON.stringify(ROADS));
  } finally { delete globalThis.location; }
});
