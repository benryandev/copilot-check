// The hillside height field (hill-math.js): a track's profile on its road, one continuous slope between pieces of road,
// nothing beyond the fade or over water. The test track is a 60 by 40 m rounded rectangle: the bottom side at 0, the top at 6.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileAt, buildHill } from '../ecosystem/js/hill-math.js';

/** A closed rounded rectangle (half-sides a, b, corner radius r) sampled every metre from (-a + r, -b), heading +x. */
function roundedRect(a, b, r) {
  const segs = [];
  const line = (x0, z0, x1, z1) => segs.push({ len: Math.hypot(x1 - x0, z1 - z0), at: (u) => [x0 + (x1 - x0) * u, z0 + (z1 - z0) * u] });
  const arc = (cx, cz, a0) => segs.push({ len: (Math.PI / 2) * r, at: (u) => [cx + r * Math.cos(a0 + (u * Math.PI) / 2), cz + r * Math.sin(a0 + (u * Math.PI) / 2)] });
  line(-a + r, -b, a - r, -b); arc(a - r, -b + r, -Math.PI / 2);
  line(a, -b + r, a, b - r); arc(a - r, b - r, 0);
  line(a - r, b, -a + r, b); arc(-a + r, b - r, Math.PI / 2);
  line(-a, b - r, -a, -b + r); arc(-a + r, -b + r, Math.PI);
  const len = segs.reduce((t, s) => t + s.len, 0), n = Math.round(len), pts = [];
  for (let i = 0; i < n; i++) {
    let s = (i * len) / n;
    for (const g of segs) { if (s <= g.len) { pts.push(g.at(s / g.len)); break; } s -= g.len; }
  }
  return { pts, len };
}
const HALF = 6, FADE = 22, BAND = HALF + 3;
const R = roundedRect(30, 20, 10); // bottom straight s 0..40, top straight s 91.4..131.4
const C = (Math.PI / 2) * 10, TOP0 = 40 + C + 20 + C, TOP1 = TOP0 + 40;
const PROFILE = [[0, 0], [40, 0], [TOP0, 6], [TOP1, 6], [R.len, 0]];
const POND = { c: [0, 52], r: 8 };
const inPond = (x, z) => Math.hypot(x - POND.c[0], z - POND.c[1]) < POND.r;
const hill = buildHill({ pts: R.pts, len: R.len, half: HALF, profile: PROFILE, fade: FADE, water: [inPond] });
const nearest = (x, z, pts = R.pts) => { let d = Infinity, i = 0; pts.forEach((p, k) => { const e = Math.hypot(p[0] - x, p[1] - z); if (e < d) { d = e; i = k; } }); return { d, s: (i * R.len) / pts.length }; };

test('profileAt: each knot at its s, the eased midpoint, continuous across the wrap', () => {
  for (const [s, h] of PROFILE.slice(0, -1)) assert.ok(Math.abs(profileAt(PROFILE, s, R.len) - h) < 1e-9, `knot ${s}`);
  assert.ok(Math.abs(profileAt(PROFILE, (40 + TOP0) / 2, R.len) - 3) < 1e-9, 'eased midpoint');
  assert.ok(Math.abs(profileAt(PROFILE, R.len - 1e-6, R.len) - profileAt(PROFILE, 0, R.len)) < 1e-4, 'wrap');
  const P = [[10, 2], [50, 4]]; // the last knot short of the lap: the wrap eases from 50 (4) round to 110 (2)
  assert.ok(Math.abs(profileAt(P, 99.9999, 100) - profileAt(P, 0, 100)) < 1e-4, 'wrap between the last and the first knot');
  assert.ok(Math.abs(profileAt(P, 80, 100) - 3) < 1e-9, 'halfway round the wrap');
  assert.ok(Math.abs(profileAt(P, 230, 100) - profileAt(P, 30, 100)) < 1e-9, 's wraps to the lap');
});

// On the centreline the lift is the profile (within 5 cm). Across the road it may stray up to 15 cm, only on the inside of a
// tight corner whose height changes fast: a step sideways there is several metres along the lap, and the shoulder averages
// the nearest samples (hill-math.js TAU). The test track's 10 m corners are tighter than any real one (the Lagoon's are 11+).
test('on the road the lift is the profile at the nearest s: 5 cm on the centreline, 15 cm to the road\'s edges', () => {
  let centre = 0, road = 0;
  for (let i = 0; i < R.pts.length; i += 3) {
    const [x, z] = R.pts[i], [x2, z2] = R.pts[(i + 1) % R.pts.length], L = Math.hypot(x2 - x, z2 - z), nx = -(z2 - z) / L, nz = (x2 - x) / L;
    centre = Math.max(centre, Math.abs(hill.lift(x, z) - profileAt(PROFILE, (i * R.len) / R.pts.length, R.len)));
    for (const off of [-HALF, -HALF / 2, HALF / 2, HALF]) {
      const px = x + nx * off, pz = z + nz * off, q = nearest(px, pz);
      road = Math.max(road, Math.abs(hill.lift(px, pz) - profileAt(PROFILE, q.s, R.len)));
    }
  }
  assert.ok(centre < 0.05, `centreline ${centre.toFixed(3)} m`);
  assert.ok(road < 0.15, `road ${road.toFixed(3)} m`);
});

test('one continuous slope: on a 0.25 m grid no step over 0.2 m, so no slope over 0.8', () => {
  const [x0, z0, x1, z1] = hill.bounds, d = 0.25;
  let worst = 0, at = null;
  for (let x = x0; x < x1; x += d) for (let z = z0; z < z1; z += d) {
    const h = hill.lift(x, z), e = Math.max(Math.abs(hill.lift(x + d, z) - h), Math.abs(hill.lift(x, z + d) - h));
    assert.ok(Number.isFinite(h));
    if (e > worst) { worst = e; at = [x, z]; }
  }
  assert.ok(worst <= 0.2, `step ${worst.toFixed(3)} m at ${at}`);
});

test('between the two sides the ground is a hillside, not a ditch or a ridge', () => {
  const mid = hill.lift(0, 0); // 20 m from both straights: 0 below, 6 above
  assert.ok(mid > 2.2 && mid < 3.8, `mid ${mid.toFixed(2)}`);
  let prev = -Infinity; // and it climbs all the way from the low side's edge to the high side's
  for (let z = -20 + BAND; z <= 20 - BAND; z += 0.5) { const h = hill.lift(0, z); assert.ok(h >= prev - 1e-6, `dips at z ${z}`); prev = h; }
});

test('nothing beyond the fade, and the field is flat ground outside its bounds', () => {
  for (let x = -90; x <= 90; x += 3) for (let z = -80; z <= 80; z += 3) {
    if (nearest(x, z).d > HALF + FADE + 3) assert.equal(hill.lift(x, z), 0, `at ${x}, ${z}`);
  }
  assert.equal(hill.lift(500, 500), 0);
});

test('two hills whose fades nearly meet join in one slope: no ditch held at 0 between them', () => {
  // two parallel straights 66 m apart (centre to centre), both 6 m up: their fades (half + 3 + 22) leave a strip about 4 m wide
  const pts = [], L = 2 * 200 + 2 * 66;
  for (let x = -100; x < 100; x++) pts.push([x, -33]);
  for (let z = -33; z < 33; z++) pts.push([100, z]);
  for (let x = 100; x > -100; x--) pts.push([x, 33]);
  for (let z = 33; z > -33; z--) pts.push([-100, z]);
  const h = buildHill({ pts, len: L, half: HALF, profile: [[0, 6], [L, 6]], fade: FADE });
  let worst = 0;
  for (let z = -33; z < 33; z += 0.25) worst = Math.max(worst, Math.abs(h.lift(0, z + 0.25) - h.lift(0, z)) / 0.25);
  assert.ok(worst <= 0.5, `steepest ${worst.toFixed(2)} across the gap`);
  assert.ok(h.lift(0, 0) > 3, `the middle stays up (${h.lift(0, 0).toFixed(2)}), not a ditch at 0`);
});

// Two pieces of road 21 m apart (centre to centre) at heights 2.5 m apart: held 10.5 m either side of each (half + 3 + 1.5),
// the two held strips met and the whole 2.5 m fell in a metre between them (the Lagoon v3's T8, whose legs diverge 21 m apart
// at 3.5 and 1 m: 0.85 m in 0.5 m, Lagoon v3 Task 5, 18 Dec 2026). Near another piece of road only the road and a metre beside
// it are held, so the ground between is one slope.
test('two pieces of road 21 m apart at different heights: the ground between them is one slope, no step over 0.2 m in 0.25 m', () => {
  const pts = [], r = 10.5;
  for (let x = -60; x < 60; x++) pts.push([x, -r]);
  for (let k = 0; k < 33; k++) { const a = -Math.PI / 2 + (Math.PI * k) / 33; pts.push([60 + r * Math.cos(a), r * Math.sin(a)]); }
  for (let x = 60; x > -60; x--) pts.push([x, r]);
  for (let k = 0; k < 33; k++) { const a = Math.PI / 2 + (Math.PI * k) / 33; pts.push([-60 + r * Math.cos(a), r * Math.sin(a)]); }
  const L = pts.length, h = buildHill({ pts, len: L, half: HALF, profile: [[0, 0], [120, 0], [153, 2.5], [273, 2.5], [L, 0]], fade: FADE });
  let worst = 0, at = null;
  for (let x = -40; x <= 40; x += 0.25) for (let z = -r; z < r; z += 0.25) {
    const e = Math.abs(h.lift(x, z + 0.25) - h.lift(x, z));
    if (e > worst) { worst = e; at = [x, z]; }
  }
  assert.ok(worst <= 0.2, `step ${worst.toFixed(3)} m at ${at}`);
  assert.ok(Math.abs(h.lift(0, -r) - 0) < 0.05 && Math.abs(h.lift(0, r) - 2.5) < 0.05, 'each road at its own height');
});

test('no lift over water, and the shore meets it at a slope under the limit', () => {
  for (let a = 0; a < 2 * Math.PI; a += 0.3) for (const r of [0, 3, 7.5]) assert.equal(hill.lift(POND.c[0] + r * Math.cos(a), POND.c[1] + r * Math.sin(a)), 0);
  assert.ok(hill.lift(0, 52 - 8 - 6) > 0.3, 'the hill comes down to the pond, it does not stop short');
});

test('a profile of zeros lifts nothing', () => {
  const flat = buildHill({ pts: R.pts, len: R.len, half: HALF, profile: [[0, 0], [100, 0]], fade: FADE });
  for (let x = -60; x <= 60; x += 2.5) for (let z = -50; z <= 50; z += 2.5) assert.equal(flat.lift(x, z), 0);
});

test('a venue-sized track stays inside the phone build budget', () => {
  const big = roundedRect(130, 130, 30);
  const h = buildHill({ pts: big.pts, len: big.len, half: HALF, profile: [[0, 0], [big.len / 2, 7]], fade: FADE });
  assert.ok(h.cells <= 120000, `cells ${h.cells}`);
});
