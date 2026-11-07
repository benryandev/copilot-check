// The tree belts (plan 5 Task 1b, trees.js; Ben's amendment 1): a ring of instanced trees round a venue's world between
// radius − 60 and radius, open where the road home and the inlet's channel cross it, thinned on the phone and low tiers; and the
// solid trunks a tree in open play space gets (trunkBox, setTrunks): node --test qa/trees-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const THREE = await import('../ecosystem/vendor/three.module.min.js');
const T = await import('../ecosystem/js/terrain.js');
const { venueEntry } = await import('../ecosystem/js/entries.js');
const { TIERS } = await import('../ecosystem/js/quality-math.js');
const { buildTreeBelt, treeDensity, trunkBox, setTrunks, TREES } = await import('../ecosystem/js/trees.js');
const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;

const hub = T.terrainConfig();
const entry = venueEntry(lagoon, { slug: 'lagoon' }), R = entry.terrain.world.radius;
const pal = { grassA: 0x93bb6c, grassB: 0x75a056, grassBase: 0x4f7d3b, wood: 0x8a6a48 };
const withLagoon = (fn) => { T.configureTerrain(entry.terrain); try { return fn(); } finally { T.configureTerrain(hub); } };
const trees = (mesh, n = mesh.count) => { const m = new THREE.Matrix4(), p = new THREE.Vector3(), out = []; for (let i = 0; i < n; i++) { mesh.getMatrixAt(i, m); p.setFromMatrixPosition(m); out.push({ x: p.x, y: p.y, z: p.z }); } return out; };
const segDist = (pts, x, z) => { let b = Infinity; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)); b = Math.min(b, Math.hypot(x - ax - vx * u, z - az - vz * u)); } return b; };

test('the venue belt: a ring between radius − 60 and radius, one instanced draw, every tree on the ground', () => withLagoon(() => {
  const scene = new THREE.Scene(), belt = buildTreeBelt(scene, R, pal);
  assert.ok(belt.isInstancedMesh && belt.parent === scene);
  let n = 0; scene.traverse((o) => { if (o.isMesh) n++; }); assert.equal(n, 1, 'one mesh, one material');
  assert.ok(!Array.isArray(belt.material));
  const all = trees(belt, belt.userData.total);
  assert.ok(all.length > 1000, `${all.length} trees`);
  for (const t of all) {
    const r = Math.hypot(t.x, t.z);
    assert.ok(r >= R - TREES.band && r <= R, `a tree at r ${r.toFixed(1)}`);
    assert.ok(Math.abs(t.y - (T.groundHeight(t.x, t.z) - TREES.sink)) < 1e-4, `on the ground at ${t.x.toFixed(1)}, ${t.z.toFixed(1)}`);
  }
  assert.equal(TREES.band, 60);
  assert.equal(typeof belt.userData.recolour, 'function'); belt.userData.recolour(pal);
}));

test('the venue belt leaves a gap at the road home and at the channel: no tree on the road, in the water or on their banks', () => withLagoon(() => {
  const belt = buildTreeBelt(new THREE.Scene(), R, pal), all = trees(belt, belt.userData.total);
  const home = T.roads.find((r) => r.to === 'home');
  const end = home.pts.at(-1);
  assert.ok(Math.hypot(...end) > R - TREES.band, 'the road home reaches into the belt');
  for (const t of all) assert.ok(segDist(home.pts, t.x, t.z) > home.half + TREES.roadClear, `a tree ${segDist(home.pts, t.x, t.z).toFixed(1)} m from the road home`);
  const ch = T.waters[0];
  const inBelt = ch.pts.filter(([x, z]) => Math.hypot(x, z) > R - TREES.band && Math.hypot(x, z) < R);
  assert.ok(inBelt.length > 10, 'the channel runs out through the belt');
  for (const t of all) {
    assert.ok(!T.onWater(t.x, t.z), `a tree in the water at ${t.x.toFixed(1)}, ${t.z.toFixed(1)}`);
    assert.ok(segDist(ch.pts, t.x, t.z) > ch.half + TREES.waterClear, `a tree ${(segDist(ch.pts, t.x, t.z) - ch.half).toFixed(1)} m from the channel's bank`);
  }
  // and the belt is a belt either side of both gaps: trees within 25 m of each
  const near = (pts, pad) => all.some((t) => segDist(pts, t.x, t.z) < pad);
  assert.ok(near(home.pts, home.half + TREES.roadClear + 25), 'trees beside the road home');
  assert.ok(near(inBelt, ch.half + TREES.waterClear + 25), 'trees beside the channel');
}));

test('counts per tier: the belt halves on the phone and low tiers', () => withLagoon(() => {
  assert.deepEqual(Object.fromEntries(Object.keys(TIERS).map((k) => [k, treeDensity(k)])), { high: 1, medium: 1, phone: 0.5, low: 0.5 });
  const belt = buildTreeBelt(new THREE.Scene(), R, pal), N = belt.userData.total;
  assert.equal(belt.count, N, 'full by default');
  belt.userData.setDensity(treeDensity('phone'));
  assert.ok(Math.abs(belt.count - N / 2) <= N * 0.05, `phone ${belt.count} of ${N}`);
  const half = trees(belt);
  // the half that stays is spread round the whole ring, not one side of it
  const quadrants = [0, 0, 0, 0]; for (const t of half) quadrants[(Math.floor((Math.atan2(t.z, t.x) + Math.PI) / (Math.PI / 2))) % 4]++;
  for (const q of quadrants) assert.ok(q > half.length / 8, `quadrants ${quadrants}`);
  belt.userData.setDensity(treeDensity('high')); assert.equal(belt.count, N);
  const thin = buildTreeBelt(new THREE.Scene(), R, pal, { density: 0.5 });
  assert.equal(thin.userData.total, N, 'the same trees, fewer drawn');
  assert.ok(Math.abs(thin.count - N / 2) <= N * 0.05);
}));

test('the runner: the ring belt on a venue, no arch belt on the hub (tracks-in-world Task 6), density from the tier', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.doesNotMatch(src, /buildArchTrees/);
  assert.match(src, /if \(entry\.kind === "venue"\) treeBelts\.push\(buildTreeBelt\(scene, WORLD\.radius, pal\(\), \{ density: treeDensity\(tierName\) \}\)\)/);
  assert.match(src, /treeBelts\.forEach\(\(b\) => b\.userData\.setDensity\(treeDensity\(tierName\)\)\)/);
});

// R25 (fix wave C): a tree in open play space is solid, its drawn trunk a box (trunkBox; setTrunks keeps the boxes to the trees
// a tier draws); the venue's rim belt is scenery
const { loadStepCar } = await import('../tools/lapsim/car-node.mjs');
const { TRUNK_HALF } = await import('../ecosystem/js/trees.js');
const car = await loadStepCar();
/** Drives the real stepCar full throttle at (x, z) from `back` m away; the closest the car's centre comes and how far past it ends. */
function driveAt(x, z, back = 14, secs = 3) {
  const a = 0.7, dx = Math.cos(a), dz = Math.sin(a); // a fixed approach direction
  const sx = x - dx * back, sz = z - dz * back;
  const s = { x: sx, y: T.groundHeight(sx, sz), z: sz, heading: Math.atan2(-dx, -dz), speed: 0, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false };
  const c = { s, group: { position: { set() {} }, rotation: {} }, tilt: { rotation: {}, scale: { set() {} } }, wheels: [] };
  let closest = Infinity, past = -Infinity;
  for (let i = 0; i < secs * 60; i++) {
    car.stepCar(c, { up: true, steer: 0 }, 1 / 60);
    closest = Math.min(closest, Math.hypot(c.s.x - x, c.s.z - z));
    past = Math.max(past, (c.s.x - x) * dx + (c.s.z - z) * dz);
  }
  return { closest, past };
}
test('a solid trunk: a car driven at a drawn trunk stops at it, a tree the tier hides lets it through (R25)', () => withLagoon(() => {
  const spots = [{ x: 0, z: -R + 30, k: 1 }, { x: 12, z: -R + 30, k: 1.2 }]; // open ground inside the belt
  const boxes = spots.map(trunkBox);
  boxes.forEach((b, i) => { assert.ok(Math.abs(b.cx - spots[i].x) < 1e-9 && Math.abs(b.cz - spots[i].z) < 1e-9, 'the box is on its trunk'); assert.ok(Math.abs(b.hx - TRUNK_HALF * spots[i].k) < 1e-9); assert.equal(b.top, undefined, 'no top: the camera and clearance() ignore it'); });
  setTrunks(boxes, boxes.length);
  const t = boxes[0];
  car.colliders.length = 0; car.colliders.push(t);
  const hit = driveAt(t.cx, t.cz);
  assert.ok(hit.closest >= car.CAR_R + t.hx - 0.05, `the car stops at the trunk (closest ${hit.closest.toFixed(2)} m)`);
  assert.ok(hit.past < 0, `and never passes it (${hit.past.toFixed(2)} m)`);
  car.colliders.length = 0; const free = driveAt(t.cx, t.cz);
  assert.ok(free.past > 5, `without the box the same drive runs through (${free.past.toFixed(1)} m past)`);
  // A tier that draws one tree of two: the hidden one's box is empty, so it stops nothing
  setTrunks(boxes, 1);
  const hidden = boxes[1];
  assert.ok(hidden.minX > hidden.maxX, 'a hidden tree\'s box is empty');
  car.colliders.length = 0; car.colliders.push(hidden);
  assert.ok(driveAt(hidden.cx, hidden.cz).past > 5, 'a hidden tree lets the car through');
  setTrunks(boxes, 2); assert.ok(hidden.minX < hidden.maxX, 'and is solid again when drawn');
  car.colliders.length = 0;
}));
test('the venue\'s rim belt has no colliders (R17 stands for it)', () => withLagoon(() => {
  const belt = buildTreeBelt(new THREE.Scene(), R, pal);
  assert.equal(belt.userData.boxes, undefined);
}));
