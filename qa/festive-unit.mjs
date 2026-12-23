// The Christmas dressing (festive-math.js, festive.js and the snow options on trees.js and enzo-dress.js): its dates, where the
// tree stands, and that nothing about the driving changes with it. node --test qa/festive-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const THREE = await import('../ecosystem/vendor/three.module.min.js');
const T = await import('../ecosystem/js/terrain.js');
const { FESTIVE, SNOW, TREE, isFestive, snowCount, treeTop, crownRadius, lightSpots, baubleSpots } = await import('../ecosystem/js/festive-math.js');
const { buildFestiveTree, createSnow } = await import('../ecosystem/js/festive.js');
const { buildWorldTrees } = await import('../ecosystem/js/trees.js');
const { buildEnzoDress } = await import('../ecosystem/js/enzo-dress.js');
const { brandFor } = await import('../ecosystem/js/sponsor-math.js');
const { TIERS } = await import('../ecosystem/js/quality-math.js');
const { SPAWN } = await import('../ecosystem/js/content.js');
const CAR_R = Number(/export const CAR_R = ([\d.]+)/.exec(readFileSync(new URL('../ecosystem/js/car.js', import.meta.url), 'utf8'))[1]); // car.js itself needs a browser
const pal = { grassA: 0x93bb6c, grassB: 0x75a056, grassBase: 0x4f7d3b, wood: 0x8a6a48, build: 0xf5f6f8, tarmacLine: 0xf4f4f2, snow: 0xf4f8fc };
const segDist = ([ax, az], [bx, bz], x, z) => { const vx = bx - ax, vz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz))); return Math.hypot(x - ax - vx * u, z - az - vz * u); };

test('up from 24 December to the end of 1 January, UTC, and down by itself', () => {
  const at = (s) => isFestive(Date.parse(s));
  assert.equal(at('2026-12-23T23:59:59Z'), false);
  assert.equal(at('2026-12-24T00:00:00Z'), true);
  assert.equal(at('2027-01-01T23:59:59Z'), true);
  assert.equal(at('2027-01-02T00:00:00Z'), false);
  assert.equal(at('2027-12-25T00:00:00Z'), false, 'not again next year without a new date');
});

test('?xmas=1 previews it on any date, ?xmas=0 leaves it off, and `up` false switches it off for everyone else', () => {
  const xmas = Date.parse('2026-12-25T00:00:00Z'), june = Date.parse('2027-06-01T00:00:00Z');
  assert.equal(isFestive(june, '1'), true); assert.equal(isFestive(xmas, '0'), false);
  assert.equal(isFestive(june, 'yes'), false, 'any other value is no value');
  const off = { ...FESTIVE, up: false };
  assert.equal(isFestive(xmas, null, off), false); assert.equal(isFestive(xmas, '1', off), true);
});

test('fewer flakes tier by tier, and none falling under reduced motion', () => {
  const counts = ['high', 'medium', 'phone', 'low'].map((t) => snowCount(t));
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i] < counts[i - 1], counts.join(' > '));
  assert.ok(counts.at(-1) > 0);
  for (const t of Object.keys(TIERS)) { assert.ok(SNOW[t], `${t} has a count`); assert.equal(snowCount(t, true), 0); }
  const s = createSnow(snowCount('phone'), pal);
  assert.ok(s.isPoints && s.geometry.attributes.position.count === SNOW.phone);
});

test('the tree stands on the HQ plaza out of the way: clear of the spawn, its road mouths, the pads and the straight lines out', () => {
  const hub = T.districts().hub, reach = TREE.solid * Math.SQRT2 + CAR_R; // the collider's corner and the car's own radius
  assert.ok(Math.hypot(TREE.x - hub.centre[0], TREE.z - hub.centre[1]) + TREE.crown[0].r < hub.radius, 'on the plaza');
  assert.ok(Math.hypot(TREE.x - SPAWN.x, TREE.z - SPAWN.z) > 20, 'well ahead of the spawn');
  const mouths = T.roads.filter((r) => r.from === 'hub' || r.to === 'hub').map((r) => [r.pts[0], r.pts.at(-1)].sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0]);
  assert.ok(mouths.length >= 9, `${mouths.length} roads leave HQ`);
  for (const m of mouths) assert.ok(segDist([SPAWN.x, SPAWN.z], m, TREE.x, TREE.z) > reach, `the line to the mouth at ${m.map((n) => n.toFixed(1))} passes ${segDist([SPAWN.x, SPAWN.z], m, TREE.x, TREE.z).toFixed(1)} m away`);
  assert.ok(T.roadInfo(TREE.x, TREE.z, 30).d - 3.6 > TREE.solid, 'off every road');
  assert.ok(Math.hypot(TREE.x + 5.8, TREE.z + 1.6) > 3 + reach, "off Strike HQ's own pad at (-5.8, -1.6)");
});

test('the lights are one evenly spaced string on the crown, none floating off it or buried in it', () => {
  const l = lightSpots();
  assert.ok(l.length > 100 && l.length < 260, `${l.length} lights`);
  for (const p of l) assert.ok(Math.abs(Math.hypot(p.x, p.z) - crownRadius(p.y) - 0.1) < 1e-6);
  for (let i = 1; i < l.length; i++) assert.ok(Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y, l[i].z - l[i - 1].z) > 0.25, `lights ${i - 1} and ${i} bunch up`);
  assert.equal(crownRadius(treeTop() + 1), 0);
  assert.ok(baubleSpots().length >= 20);
});

test('the tree is five draws, follows the theme, dims its lights in turn, and is kept out of the geometry merge', () => {
  const g = buildFestiveTree(pal), meshes = []; g.traverse((o) => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 5); assert.equal(g.userData.keep, true);
  let lights = 0; g.traverse((o) => { if (o.isLight) lights++; }); assert.equal(lights, 0, 'no light source added to the scene');
  const sets = meshes.filter((m) => m.name === 'festive-lights'), peak = (m) => Math.max(...m.geometry.attributes.color.array);
  g.userData.recolour(pal, false, true); const day = peak(sets[0]);
  g.userData.recolour(pal, true, true); assert.ok(peak(sets[0]) > day * 1.1, 'pushed through the bloom at night');
  g.userData.recolour(pal, true, false); assert.ok(peak(sets[0]) <= 1, 'plain colour with no bloom (phones)');
  g.userData.tick(1); assert.ok(new Set(sets.map((m) => m.material.color.r.toFixed(3))).size > 1);
  for (let t = 0; t < 8; t += 0.1) { g.userData.tick(t); for (const m of sets) assert.ok(m.material.color.r > 0.4 && m.material.color.r <= 1.0001, 'never out, never over'); }
});

test('snow on the woods moves nothing: the same trees, trunks and counts, in one draw', () => {
  const a = buildWorldTrees(new THREE.Scene(), pal), scene = new THREE.Scene(), b = buildWorldTrees(scene, pal, { snow: true });
  assert.deepEqual(b.instanceMatrix.array, a.instanceMatrix.array);
  assert.deepEqual(b.userData.boxes, a.userData.boxes);
  a.userData.setDensity(0.5); b.userData.setDensity(0.5); assert.equal(b.count, a.count);
  let n = 0; scene.traverse((o) => { if (o.isMesh) n++; }); assert.equal(n, 1);
  const extra = b.geometry.attributes.position.count - a.geometry.attributes.position.count;
  assert.equal(extra, 2 * 7 * 3, 'two open seven-sided caps');
  const top = (m) => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox.max; };
  assert.ok(top(b).y - top(a).y < 0.15 && Math.abs(top(b).x - top(a).x) < 1e-6, 'no taller or wider to look at');
});

test('snow on the Enzo cypresses leaves its solid pieces as they were', () => {
  const t = T.tracks().find((x) => x.dress), a = buildEnzoDress(t, brandFor(t.sponsor), pal), b = buildEnzoDress(t, brandFor(t.sponsor), pal, { snow: true });
  assert.deepEqual(b.userData.boxes, a.userData.boxes);
  assert.equal(b.children.length, a.children.length, 'no extra draw');
});

test('the runner dresses the hub only, by the date or ?xmas, and the snow never reaches the car', () => {
  const src = readFileSync(new URL('../ecosystem/js/runner.js', import.meta.url), 'utf8');
  assert.match(src, /const festive = entry\.kind === "hub" && isFestive\(Date\.now\(\), new URLSearchParams\(location\.search\)\.get\("xmas"\)\)/);
  assert.ok(src.indexOf('buildFestiveTree(pal()') > src.indexOf('buildWorldTrees(scene'), 'placed after the woods, so no tree moves for it');
  for (const f of ['car.js', 'car-math.js', 'terrain.js', 'race.js', 'race-post.js']) assert.doesNotMatch(readFileSync(new URL(`../ecosystem/js/${f}`, import.meta.url), 'utf8'), /festive|xmas/i, `${f} knows nothing of it`);
});
