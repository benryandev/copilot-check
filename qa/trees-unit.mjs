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

test('the runner: the ring belt on a venue, the world\'s trees on the hub, density from the tier', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.doesNotMatch(src, /buildArchTrees/);
  assert.match(src, /if \(entry\.kind === "venue"\) treeBelts\.push\(buildTreeBelt\(scene, WORLD\.radius, pal\(\), \{ density: treeDensity\(tierName\) \}\)\)/);
  assert.match(src, /treeBelts\.forEach\(\(b\) => b\.userData\.setDensity\(treeDensity\(tierName\)\)\)/);
  // Task 7: the hub's trees, kept clear of the colliders already placed, every trunk box in the colliders, the grid told
  const hub = src.slice(src.indexOf('if (entry.kind === "hub") {'));
  assert.match(hub, /^if \(entry\.kind === "hub"\) \{\s*const woods = buildWorldTrees\(scene, pal\(\), \{ density: treeDensity\(tierName\), near: collidersNear \}\);\s*treeBelts\.push\(woods\);\s*colliders\.push\(\.\.\.woods\.userData\.boxes\);\s*collidersChanged\(\);/);
  // after everything else solid: the boards (the last builder with colliders before the frame loop)
  assert.ok(src.indexOf('buildWorldTrees(scene') > src.indexOf('buildBoard(scene, k, getLive)'), 'built after the boards');
  assert.ok(src.indexOf('buildWorldTrees(scene') > src.indexOf('buildRoadSigns(scene)'), 'and the signposts');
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

// ── The world's trees (tracks-in-world Task 7): scattered over the hub, thicker round the Lagoon, every trunk solid ──
const { buildWorldTrees } = await import('../ecosystem/js/trees.js');
const { flightRange } = await import('../ecosystem/js/jump-math.js');
const { BOOST_CAP } = await import('../ecosystem/js/boost-math.js');
const world = () => buildWorldTrees(new THREE.Scene(), pal);
const W = world(), all = trees(W, W.userData.total);
const TREES_MOD = await import('../ecosystem/js/trees.js');

test('the world\'s trees: one instanced draw over the whole world, on the ground, never closer than 8 m', () => {
  const scene = new THREE.Scene(), mesh = buildWorldTrees(scene, pal);
  let n = 0; scene.traverse((o) => { if (o.isMesh) n++; }); assert.equal(n, 1, 'one mesh');
  assert.ok(mesh.isInstancedMesh && !Array.isArray(mesh.material));
  assert.ok(all.length > 600, `${all.length} trees`);
  for (const t of all) assert.ok(Math.abs(t.y - (T.groundHeight(t.x, t.z) - TREES.sink)) < 1e-4, 'on the ground');
  let least = Infinity;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) least = Math.min(least, Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z));
  assert.ok(least >= 8 - 1e-9, `two trunks ${least.toFixed(2)} m apart`);
  // over the whole world: every quarter has trees, and some stand inside the ring of plazas
  const quarters = [0, 0, 0, 0]; for (const t of all) quarters[(Math.floor((Math.atan2(t.z, t.x) + Math.PI) / (Math.PI / 2))) % 4]++;
  for (const q of quarters) assert.ok(q > all.length / 10, `quarters ${quarters}`);
  assert.ok(all.some((t) => Math.hypot(t.x, t.z) < 150), 'trees inside the ring');
});

test('thicker round the Lagoon: the woods within its extent + 60 m hold at least twice the open ground\'s trees per m²', () => {
  const lagoonTrack = T.tracks().find((t) => t.place), [ax, az] = lagoonTrack.place.at;
  const r = Math.max(...lagoonTrack.pts.map(([x, z]) => Math.hypot(x - ax, z - az))) + 60;
  // per m² of ground a tree may stand on, sampled on a 4 m lattice
  let inA = 0, outA = 0, inN = 0, outN = 0;
  const { worldClear } = TREES_MOD;
  for (let x = -T.WORLD.radius; x <= T.WORLD.radius; x += 4) for (let z = -T.WORLD.radius; z <= T.WORLD.radius; z += 4) if (worldClear(x, z)) { if (Math.hypot(x - ax, z - az) <= r) inA++; else outA++; }
  for (const t of all) { if (Math.hypot(t.x - ax, t.z - az) <= r) inN++; else outN++; }
  const ratio = (inN / inA) / (outN / outA);
  assert.ok(ratio >= 2, `woods ${inN} trees, open ${outN}: ${ratio.toFixed(2)}× as thick`);
});
test('no trunk on a road or its verge, a plaza, in or beside water, in a raceway or its 30 m margin, under a ramp\'s flight, on Chart Ridge\'s band or at the edge (Review Focus 4)', () => {
  const plazas = Object.values(T.districts()).filter((d) => d.plaza !== false && d.centre);
  const ridge = T.roads[T.RIDGE_ROAD];
  // each ramp's flight: from its foot along its line, past the farthest any car flies off it (the tarmac boost) plus 20 m
  const flights = T.jumps.map((j) => ({ j, reach: j.length + flightRange(BOOST_CAP.tarmac, j) + 20 }));
  assert.ok(flights.length >= 8, 'the hub\'s ramps, RealFi\'s and the Lagoon\'s');
  assert.ok(flights.some(({ j }) => j.stunt && j.bank > 0), 'the Lagoon\'s water jump among them');
  for (const t of all) {
    const at = `${t.x.toFixed(1)}, ${t.z.toFixed(1)}`;
    for (const [i, r] of T.roads.entries()) assert.ok(segDist(r.pts, t.x, t.z) > r.half + TREES.roadClear, `a trunk on road ${i}'s verge at ${at}`);
    for (const d of plazas) assert.ok(Math.hypot(t.x - d.centre[0], t.z - d.centre[1]) > d.radius + TREES.plazaClear, `a trunk on a plaza at ${at}`);
    assert.ok(!T.onWater(t.x, t.z), `a trunk in the water at ${at}`);
    for (const w of T.waters) if (w.pts && w.kind !== 'lake') assert.ok(segDist(w.pts, t.x, t.z) > w.half + TREES.waterClear, `a trunk on a bank at ${at}`);
    const w = T.waterInfo(t.x, t.z, 40); assert.ok(w.d - w.half > TREES.waterClear, `a trunk beside water at ${at}`);
    assert.ok(!T.inRaceway(t.x, t.z), `a trunk in a raceway's margin at ${at}`);
    for (const tr of T.tracks()) assert.ok(T.trackDistance(t.x, t.z, tr.id) > 30 || !T.inRaceway(t.x, t.z), `near ${tr.id} at ${at}`);
    for (const { j, reach } of flights) {
      const u = (t.x - j.ox) * j.fx + (t.z - j.oz) * j.fz, v = (t.x - j.ox) * j.rx + (t.z - j.oz) * j.rz;
      assert.ok(!(u >= 0 && u <= reach && Math.abs(v) <= j.width / 2 + 2), `a trunk under a ramp's flight at ${at} (${u.toFixed(1)} m on)`);
    }
    assert.ok(segDist(ridge.pts, t.x, t.z) > ridge.half + T.RIDGE_FADE, `a trunk on Chart Ridge's band at ${at}`);
    assert.ok(Math.hypot(t.x - T.WORLD.cx, t.z - T.WORLD.cz) <= T.WORLD.radius - 10, `a trunk on the edge rise at ${at}`);
    for (const s of T.builderSlots) assert.ok(Math.hypot(t.x - s.x, t.z - s.z) > TREES.stopClear, `a trunk on a Builders' Row plot at ${at}`);
  }
});

test('every drawn trunk is solid and no hidden one is; the phone and low tiers draw half', () => {
  const mesh = world(), N = mesh.userData.total, boxes = mesh.userData.boxes;
  assert.equal(boxes.length, N, 'a box per tree');
  const check = () => {
    const drawn = trees(mesh, N);
    boxes.forEach((b, i) => {
      assert.ok(Math.abs(b.cx - drawn[i].x) < 1e-3 && Math.abs(b.cz - drawn[i].z) < 1e-3, 'the box on its tree'); // the matrix is float32
      assert.equal(b.minX <= b.maxX, i < mesh.count, `tree ${i} of ${mesh.count} drawn: solid ${b.minX <= b.maxX}`);
    });
  };
  assert.equal(mesh.count, N); check();
  mesh.userData.setDensity(treeDensity('phone'));
  assert.ok(Math.abs(mesh.count - N / 2) <= 1, `phone ${mesh.count} of ${N}`); check();
  // The half drawn is spread over the world: each quadrant keeps about half of its own trees. (Measured against the quadrant's
  // own count, not the whole: how many trees a quadrant has is the world's layout, and the Lagoon's woods and RealFi's
  // clearing make them uneven; Task 4b's placement took the south-east quadrant to 9% of the whole.)
  const quad = (list) => { const q = [0, 0, 0, 0]; for (const t of list) q[(Math.floor((Math.atan2(t.z, t.x) + Math.PI) / (Math.PI / 2))) % 4]++; return q; };
  const half = quad(trees(mesh)), whole = quad(trees(mesh, N));
  half.forEach((n, i) => assert.ok(n > whole[i] * 0.35 && n < whole[i] * 0.65, `the phone's half spread over the world: ${half} of ${whole}`));
  mesh.userData.setDensity(treeDensity('high')); assert.equal(mesh.count, N); check();
  const thin = buildWorldTrees(new THREE.Scene(), pal, { density: 0.5 });
  assert.equal(thin.userData.total, N); assert.ok(thin.userData.boxes.slice(thin.count).every((b) => b.minX > b.maxX));
});

test('the same seed gives the same trees on every build', () => {
  const again = trees(world(), W.userData.total);
  assert.equal(again.length, all.length);
  again.forEach((t, i) => assert.ok(t.x === all[i].x && t.z === all[i].z && t.y === all[i].y, `tree ${i} moved`));
});

test('the world\'s trees keep clear of the colliders already placed (signposts, boards, stands)', () => {
  // A signpost-sized box on an open spot that has a tree: with it in `near`, no trunk within objectClear of it
  const t = all.find((x) => Math.hypot(x.x, x.z) < 300);
  const post = { minX: t.x - 0.35, maxX: t.x + 0.35, minZ: t.z - 0.35, maxZ: t.z + 0.35 };
  const near = (x, z, r) => (Math.abs(x - t.x) < r + 1 && Math.abs(z - t.z) < r + 1 ? [post] : []);
  const kept = trees(buildWorldTrees(new THREE.Scene(), pal, { near }), all.length);
  assert.ok(!kept.some((x) => Math.hypot(x.x - t.x, x.z - t.z) < TREES.objectClear), 'a trunk beside the post');
  // another tree's box never pushes a trunk away
  const treeBox = { ...post, tree: true }, nearTree = (x, z, r) => (Math.abs(x - t.x) < r + 1 && Math.abs(z - t.z) < r + 1 ? [treeBox] : []);
  assert.equal(buildWorldTrees(new THREE.Scene(), pal, { near: nearTree }).userData.total, all.length);
});

test('a car driven at a world tree stops at its trunk', () => {
  const mesh = world(), t = trees(mesh, 1)[0], box = mesh.userData.boxes[0];
  car.colliders.length = 0; car.colliders.push(box);
  const hit = driveAt(t.x, t.z);
  assert.ok(hit.past < 0, `never passes it (${hit.past.toFixed(2)} m)`);
  car.colliders.length = 0;
});
