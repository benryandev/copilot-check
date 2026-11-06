// qa/content-unit.mjs: the hub's roads. ROADS is the 22 roads it had before venues existed, then the Lagoon (tracks-in-world
// Task 4): its track road and the road to it from Collateral & Stablecoins. The arch road off Partners is gone from the hub;
// VENUES and venueRoads stay until the venue pages go (ruling R1, Task 8), and an empty venue list still adds nothing.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ROADS, VENUES, DISTRICTS, TRACK, TRACKS, venuesPreview, venueRoads, homeMouth } from '../ecosystem/js/content.js';
import { venueEntry } from '../ecosystem/js/entries.js';
import lagoonDef from '../ecosystem/tracks/lagoon.js';

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const LAGOON = { key: 'lagoon', name: 'The Lagoon', track: 'lagoon-v2', url: '/ecosystem/tracks/lagoon/', off: 'partners', colour: 0x2fa7c9 };

const PRE_VENUE = '122fc1ed0ff683d6'; // the 22 roads before venues existed (c0d26d9)
// The track road has named its track (`track: id`, tracks-in-world Task 3) since; the hash is of the roads without that key
const unnamed = (list) => list.map((r) => { if (r.kind !== 'track') return r; const { track, ...q } = r; return q; });
const placed = TRACKS.find((t) => t.key === 'lagoon')?.track;
const rot = (t, [x, z]) => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)];
const toWorld = (p) => { const [x, z] = rot(placed.place.turn, p); return [placed.place.at[0] + x, placed.place.at[1] + z]; };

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

test('the road to the Lagoon leaves a Collateral ring exit and meets the track where the venue page\'s road home left it', () => {
  const road = ROADS.find((r) => r.kind === 'track-road' && r.to === 'lagoon');
  const exit = DISTRICTS.collateral.exits.find((e) => e.at[0] === road.points[0][0] && e.at[1] === road.points[0][1]);
  assert.ok(exit, 'the first point is one of Collateral\'s ring exits');
  const m = homeMouth(placed), end = road.points.at(-1);
  assert.ok(Math.hypot(end[0] - m.x, end[1] - m.z) < 1, `ends at track.home's point (${end} vs ${m.x}, ${m.z})`);
  // the venue page's road home started at the same point of the track, in its own frame
  const home = venueEntry(lagoonDef, { slug: 'lagoon' }).terrain.roads.find((r) => r.kind === 'venue').points[0];
  const hw = toWorld(home);
  assert.ok(Math.hypot(hw[0] - m.x, hw[1] - m.z) < 1e-6, 'homeMouth is the venue road home\'s first point, moved');
  // its last 40 m run straight out along the home's side, as the venue road did
  for (const p of road.points.slice(-5)) {
    const along = (p[0] - m.x) * m.nx + (p[1] - m.z) * m.nz, across = -(p[0] - m.x) * m.nz + (p[1] - m.z) * m.nx;
    assert.ok(along >= -1e-9 && along <= 40 + 1e-9 && Math.abs(across) < 1e-9, `on the home's line (${along}, ${across})`);
  }
});

test('the Lagoon\'s start straight faces the ring, and the track clears Earn, Collateral and RealFi', () => {
  const m = homeMouth(placed), l = Math.hypot(m.x, m.z), cos = (-m.x * m.nx - m.z * m.nz) / l;
  assert.ok(cos > Math.cos((30 * Math.PI) / 180), `the home's side points within 30 degrees of HQ (${(Math.acos(cos) * 180 / Math.PI).toFixed(1)})`);
  // and straight back along its road to where the road leaves Collateral's exit (its second point): one straight, no bend
  const road = ROADS.find((r) => r.kind === 'track-road' && r.to === 'lagoon'), [bx, bz] = road.points[1], bl = Math.hypot(bx - m.x, bz - m.z);
  const off = Math.asin(Math.abs((m.nx * (bz - m.z) - m.nz * (bx - m.x)) / bl)) * 180 / Math.PI;
  assert.ok(off < 1, `the road runs straight from Collateral to the home (${off.toFixed(2)} degrees off its line)`);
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
