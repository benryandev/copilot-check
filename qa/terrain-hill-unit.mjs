// qa/terrain-hill-unit.mjs: a track with a `profile` (the Lagoon v3's) lifts its ground as one hillside (Lagoon v3 Task 2), and nothing else in
// the world moves. The fingerprint (qa/fixtures/hub-heights-hill.json) was written from main (0c8809d) before the hill
// existed: groundHeight on a 4 m grid over the whole world, leaving out the Lagoon's district (centre, radius + 60 m) and the
// rim past 480 m, whose ground a new Lagoon layout may move on purpose. It is a SHA-256 of the raw doubles, so "unchanged"
// means bit for bit. Run with FP_WRITE=1 to rewrite it (only on main, never to make a failing change pass).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as T from '../ecosystem/js/terrain.js';
import { placeTrack } from '../ecosystem/js/track-math.js';
import { profileAt } from '../ecosystem/js/hill-math.js';
import { TRACKS, LAGOON_PLACE, DISTRICTS } from '../ecosystem/js/content.js';
import lagoonDef from '../ecosystem/tracks/lagoon.js';

const FP_FILE = 'qa/fixtures/hub-heights-hill.json';
const hub = T.terrainConfig();
const LZ = { c: DISTRICTS.lagoon.centre, r: DISTRICTS.lagoon.radius + 60 };
function fingerprint() {
  const vals = [];
  for (let x = -480; x <= 480; x += 4) for (let z = -480; z <= 480; z += 4) {
    if (Math.hypot(x, z) > 480 || Math.hypot(x - LZ.c[0], z - LZ.c[1]) < LZ.r) continue;
    vals.push(T.groundHeight(x, z));
  }
  return { n: vals.length, sha: createHash('sha256').update(Buffer.from(new Float64Array(vals).buffer)).digest('hex') };
}

test('away from the Lagoon the world\'s ground is bit for bit what main built', () => {
  T.configureTerrain(hub);
  const fp = fingerprint();
  if (process.env.FP_WRITE) writeFileSync(FP_FILE, JSON.stringify(fp, null, 2) + '\n');
  assert.deepEqual(fp, JSON.parse(readFileSync(FP_FILE, 'utf8')));
});

// The Lagoon v3 is profiled; the same layout with no profile is the flat ground the hill is measured against
const LAGOON = TRACKS.find((t) => t.key === 'lagoon').track;
const PROFILE = lagoonDef.profile;
const withHill = LAGOON;
const without = placeTrack({ ...lagoonDef, profile: undefined }, LAGOON_PLACE);
const cfg = (t) => ({ ...hub, tracks: hub.tracks.map((x) => (x.id === LAGOON.id ? t : x)) });

test('only a track with a profile has a hill: the Lagoon', () => {
  T.configureTerrain(hub);
  for (const t of hub.tracks) assert.equal(!!T.hillOf(t.id), t.id === LAGOON.id, t.id);
  assert.ok(PROFILE.length > 2, 'the Lagoon has a profile');
  T.configureTerrain(cfg(without));
  assert.equal(T.hillOf(LAGOON.id), null, 'and without one, no hill');
  T.configureTerrain(hub);
});

test('on the centreline the ground rises by the profile, the ramp and the inlet aside', () => {
  const ss = [], wet = [lagoonDef.ramps[0].s, lagoonDef.water[0].s];
  for (let s = 0; s < withHill.len; s += 2) if (wet.every((w) => Math.abs(s - w) > 25)) ss.push(s);
  T.configureTerrain(cfg(without)); const base = ss.map((s) => { const p = withHill.at(s); return T.groundHeight(p.x, p.z); });
  T.configureTerrain(cfg(withHill)); const up = ss.map((s) => { const p = withHill.at(s); return T.groundHeight(p.x, p.z); });
  let worst = 0;
  ss.forEach((s, i) => { worst = Math.max(worst, Math.abs(up[i] - base[i] - profileAt(PROFILE, s, withHill.len))); });
  assert.ok(worst < 0.05, `worst ${worst.toFixed(3)} m`);
  T.configureTerrain(hub);
});

test('the hill in the world: one continuous slope, nothing over water, the same height in the coarse mesh', () => {
  T.configureTerrain(cfg(withHill));
  const hill = T.hillOf(LAGOON.id), [x0, z0, x1, z1] = hill.bounds, d = 0.5;
  let worst = 0;
  for (let x = x0; x < x1; x += d) for (let z = z0; z < z1; z += d) {
    const h = hill.lift(x, z);
    worst = Math.max(worst, Math.abs(hill.lift(x + d, z) - h), Math.abs(hill.lift(x, z + d) - h));
  }
  assert.ok(worst <= 0.4, `step ${worst.toFixed(3)} m per ${d} m`);
  let wetPts = 0;
  for (let x = x0; x < x1; x += 3) for (let z = z0; z < z1; z += 3) {
    const w = T.waterInfo(x, z, 2);
    if (w.d < w.half - 0.5) { wetPts++; assert.equal(hill.lift(x, z), 0, `water at ${x}, ${z}`); }
  }
  assert.ok(wetPts > 100, `the district has water to test (${wetPts})`);
  // groundHeight and the coarse ground mesh carry the same lift: with minus without is the field, at points off the road
  const pts = [];
  for (let i = 0; i < 400; i++) { const x = x0 + ((i * 37) % 101) / 101 * (x1 - x0), z = z0 + ((i * 59) % 97) / 97 * (z1 - z0); pts.push([x, z]); }
  const up = pts.map(([x, z]) => [T.groundHeight(x, z), T.groundVertexHeight(x, z), hill.lift(x, z)]);
  T.configureTerrain(cfg(without));
  pts.forEach(([x, z], i) => {
    if (T.jumpAt(x, z)) return;
    assert.ok(Math.abs(up[i][0] - T.groundHeight(x, z) - up[i][2]) < 1e-9, `groundHeight at ${x}, ${z}`);
    assert.ok(Math.abs(up[i][1] - T.groundVertexHeight(x, z) - up[i][2]) < 1e-9, `coarse mesh at ${x}, ${z}`);
  });
  T.configureTerrain(hub);
});

// The hill is built when terrain.js is configured, on every page load, so its water probe is kept cheap (whole-branch review,
// 18 Dec: the hub's configureTerrain took 139 ms with the hill against 23 ms without, most of it waterInfo on every cell in
// reach). nearWater(x, z, pad) answers from each water body's bounding box: true wherever there is water (it never misses
// any), false over most of the hill, where the full probe is then skipped
test('the hill probes water only near it: nearWater covers every wet point and leaves most of the hill out', () => {
  T.configureTerrain(hub);
  assert.equal(typeof T.nearWater, 'function', 'terrain.js exports nearWater');
  const [x0, z0, x1, z1] = T.hillOf('lagoon-v3').bounds;
  let n = 0, out = 0;
  for (let x = x0; x <= x1; x += 1) for (let z = z0; z <= z1; z += 1) {
    n++;
    const near = T.nearWater(x, z, 2), w = T.waterInfo(x, z, 2);
    if (!near) out++;
    if (w.d < w.half) assert.ok(near, `water at ${x.toFixed(0)}, ${z.toFixed(0)} that nearWater misses`);
  }
  assert.ok(out / n > 0.7, `${((100 * out) / n).toFixed(0)}% of the hill's points skip the probe`);
});
