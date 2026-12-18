// The venue world's road home (entries.js venueArchRoad), which shapes the venue frame's ground the hub's Lagoon is compared
// with. The portal, its arch, its records and its landing went with the venue page (tracks-in-world Task 8).
// node --test qa/venue-road-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { venueEntry, venueArchRoad } from '../ecosystem/js/entries.js';

const minGap = (pts, track) => Math.min(...pts.map(([x, z]) => Math.min(...track.pts.map(([tx, tz]) => Math.hypot(x - tx, z - tz)))));

test('venueArchRoad: 40 m straight off the grid, every point clear of the track by its half width plus 4 m (the Lagoon and RealFi)', async () => {
  for (const slug of ['lagoon', 'realfi']) {
    const mod = (await import(`../ecosystem/tracks/${slug}.js`)).default;
    const e = venueEntry(mod, { slug }), t = e.track, pts = venueArchRoad(t);
    assert.equal(pts.length, 5);
    const len = Math.hypot(pts[4][0] - pts[0][0], pts[4][1] - pts[0][1]);
    assert.ok(Math.abs(len - 40) < 1e-6, `${slug} length ${len}`);
    assert.ok(minGap(pts, t) >= t.half + 4, `${slug} gap ${minGap(pts, t)} < ${t.half + 4}`);
    // leaves the straight beside the grid: the start is level with the grid, square to the straight
    const g = t.at(t.len - 14), along = (pts[0][0] - g.x) * g.fx + (pts[0][1] - g.z) * g.fz;
    assert.ok(Math.abs(along) < 1e-6, `${slug} along ${along}`);
    assert.ok(Math.hypot(pts[4][0], pts[4][1]) < e.terrain.world.radius, `${slug} inside the world`);
    if (!t.home) assert.deepEqual(e.terrain.roads[1].points, pts, `${slug}: a track with no \`home\` keeps the road beside the grid`);
  }
});

// Plan 5 Task 1b (ruling R13 ii) made the Lagoon's road home leave the start straight's outer side and run out to the tree
// belt, 5 m past the tree line (radius − 60). lagoon-v3 (17 Dec 2026): it leaves at s 619 (602 before the Corkscrew was sharpened, 18 Dec), 11 m past T10's exit, the same
// spot the hub's road from Collateral joins (content.js LAGOON_JOIN), and short of the grid
test('venueArchRoad with { s, side, to }: the Lagoon\'s road home leaves the main straight\'s outside at s 619 and ends 5 m into the tree belt', async () => {
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;
  const e = venueEntry(lagoon, { slug: 'lagoon' }), t = e.track, R = e.terrain.world.radius;
  assert.deepEqual(t.home, { s: 619, side: 1 });
  const road = e.terrain.roads[1], pts = road.points;
  assert.deepEqual(pts, venueArchRoad(t, { s: 619, side: 1, to: R - 60 + 5 }));
  assert.equal(pts.length, 5);
  const g = t.at(619), [x0, z0] = pts[0];
  assert.ok(Math.abs((x0 - g.x) * g.fx + (z0 - g.z) * g.fz) < 1e-6, 'square to the straight at s 619');
  assert.ok((x0 - g.x) * g.rx + (z0 - g.z) * g.rz > t.half, 'on the outside (the track\'s right)');
  assert.ok(minGap(pts, t) >= t.half + 4, `clear of the track: ${minGap(pts, t).toFixed(1)}`);
  // past T10's exit (s 608.4) and short of the grid (len − 14) by the road's half width and a margin
  assert.ok(619 - 3.6 > 608.4 + 5, 'the road\'s edge 5 m or more past T10\'s exit');
  assert.ok(619 + 3.6 < t.len - 14 - 10, 'and 10 m or more short of the grid');
  // it ends 5 m into the tree belt (radius − 60), where its arch stood
  assert.ok(Math.abs(Math.hypot(...pts[4]) - (R - 55)) < 0.5, `ends at r ${Math.hypot(...pts[4]).toFixed(2)}, the tree line ${(R - 60).toFixed(2)} + 5`);
  // the grid and the landing are unchanged
  const grid = t.at(t.len - 14);
  assert.ok(Math.abs(e.spawn.x - grid.x) < 1e-9 && Math.abs(e.spawn.z - grid.z) < 1e-9);
});

