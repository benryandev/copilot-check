// car.js pushOut over the collider grid gives exactly what a loop over every collider gives: node --test qa/collider-grid-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { loadStepCar } from '../tools/lapsim/car-node.mjs';
import { createColliderGrid } from '../ecosystem/js/collider-grid.js';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const box = (cx, cz, hx, hz, yaw) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const ex = Math.abs(hx * c) + Math.abs(hz * s), ez = Math.abs(hx * s) + Math.abs(hz * c);
  return { cx, cz, hx, hz, c, s, minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez };
};
function fixture(rand, n = 3000, span = 600) {
  return Array.from({ length: n }, (_, i) => {
    const cx = (rand() - 0.5) * span, cz = (rand() - 0.5) * span;
    const hx = 0.2 + rand() * (i % 50 === 0 ? 20 : 3), hz = 0.2 + rand() * 3; // a few long walls span several cells
    return box(cx, cz, hx, hz, i % 2 ? rand() * Math.PI : 0); // mixed oriented and axis-aligned
  });
}
// The linear loop pushOut had before the grid
function linear(list, px, pz, r) {
  for (const k of list) {
    if (px < k.minX - r || px > k.maxX + r || pz < k.minZ - r || pz > k.maxZ + r) continue;
    const dx = px - k.cx, dz = pz - k.cz;
    const lx = dx * k.c - dz * k.s, lz = dx * k.s + dz * k.c;
    const nx = Math.max(-k.hx, Math.min(lx, k.hx)), nz = Math.max(-k.hz, Math.min(lz, k.hz));
    const ex = lx - nx, ez = lz - nz;
    if (ex * ex + ez * ez >= r * r) continue;
    return k;
  }
  return null;
}

test('pushOut through the grid equals the linear loop on 2,000 random points', async () => {
  const { pushOut, colliders } = await loadStepCar({ grid: true });
  const rand = rng(7);
  colliders.push(...fixture(rand));
  let hits = 0;
  for (let i = 0; i < 2000; i++) {
    const x = (rand() - 0.5) * 640, z = (rand() - 0.5) * 640, r = 0.5 + rand() * 2.5;
    const a = pushOut(x, z, r), want = linear(colliders, x, z, r);
    if (want) hits++;
    // Same box means the same push-out: the expected result comes from the plain list in a fresh car module
    assert.equal(!!a, !!want, `point ${i}`);
    if (a) assert.ok(Math.hypot(a.x - x, a.z - z) > 0, `point ${i} moved`);
  }
  assert.ok(hits > 100, `the fixture is dense enough to hit (${hits})`);
});

test('pushOut results are identical to a plain-list car module', async () => {
  const plain = await loadStepCar(), grid = await loadStepCar({ grid: true });
  const rand = rng(11), list = fixture(rand);
  plain.colliders.push(...list); grid.colliders.push(...list);
  for (let i = 0; i < 2000; i++) {
    const x = (rand() - 0.5) * 640, z = (rand() - 0.5) * 640, r = 0.5 + rand() * 2.5;
    assert.deepEqual(grid.pushOut(x, z, r), plain.pushOut(x, z, r), `point ${i}`);
  }
});

test('a box replaced at an index is seen by the next query', async () => {
  const { pushOut, colliders, collidersChanged } = await loadStepCar({ grid: true });
  colliders.push(box(0, 0, 1, 1, 0), box(100, 100, 1, 1, 0));
  assert.ok(pushOut(0, 0, 1), 'old box is solid');
  assert.equal(pushOut(50, 50, 1), null);
  colliders[0] = box(50, 50, 1, 1, 0); // as build.js swaps a blockout for a model's footprint
  collidersChanged();
  assert.equal(pushOut(0, 0, 1), null, 'old spot is clear');
  assert.ok(pushOut(50, 50, 1), 'new box is solid');
});

test('near() lists a box once, in list order, and finds boxes spanning cells', () => {
  const list = [box(0, 0, 40, 1, 0), box(5, 0, 1, 1, 0), box(-3, 0, 1, 1, 0)];
  const g = createColliderGrid(list);
  assert.deepEqual(g.near(0, 0, 20), list);
  assert.deepEqual(g.near(35, 0, 1), [list[0]]);
  list.push(box(300, 300, 1, 1, 0)); // a push is noticed by the length alone
  assert.deepEqual(g.near(300, 300, 1), [list[3]]);
});

test('a box whose bounds are blanked and restored is found again after changed()', () => {
  const b = box(10, 10, 0.3, 0.3, 0), list = [box(-50, 0, 1, 1, 0), b];
  const g = createColliderGrid(list);
  assert.deepEqual(g.near(10, 10, 1), [b]);
  const { minX, maxX, minZ, maxZ } = b; // trees.js setTrunks hides a box this way
  b.minX = b.minZ = Infinity; b.maxX = b.maxZ = -Infinity;
  g.changed();
  assert.deepEqual(g.near(10, 10, 1), [], 'a hidden box sits in no cell');
  Object.assign(b, { minX, maxX, minZ, maxZ });
  assert.deepEqual(g.near(10, 10, 1), [], 'without changed() the grid still has the old bounds');
  g.changed();
  assert.deepEqual(g.near(10, 10, 1), [b]);
});

test('runner.js tells the grid when a tier change moves the tree trunks', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../ecosystem/js/runner.js', import.meta.url), 'utf8');
  const line = src.split('\n').findIndex((l) => l.includes('userData.setDensity('));
  assert.ok(line > 0, 'setDensity call found');
  assert.match(src.split('\n').slice(line, line + 2).join('\n'), /collidersChanged\(\)/);
});

test('near() with a level leaves out the boxes on the other level, keeps unlevelled ones, in list order', () => {
  const rand = rng(19), list = fixture(rand, 600, 200);
  list.forEach((b, i) => { if (i % 3) b.level = i % 3 === 1 ? 0 : 1; }); // a third unlevelled, a third on each level
  const g = createColliderGrid(list);
  for (let i = 0; i < 300; i++) {
    const x = (rand() - 0.5) * 220, z = (rand() - 0.5) * 220, r = 0.5 + rand() * 4, all = g.near(x, z, r);
    assert.deepEqual(g.near(x, z, r, undefined), all);
    for (const level of [0, 1]) assert.deepEqual(g.near(x, z, r, level), all.filter((b) => b.level === undefined || b.level === level), `point ${i} level ${level}`);
  }
});

test('pushOut with a level is the same over the grid and over the plain list', async () => {
  const plain = await loadStepCar(), grid = await loadStepCar({ grid: true });
  const rand = rng(23), list = fixture(rand, 2000);
  list.forEach((b, i) => { if (i % 3) b.level = i % 3 === 1 ? 0 : 1; });
  plain.colliders.push(...list); grid.colliders.push(...list);
  let differs = 0;
  for (let i = 0; i < 2000; i++) {
    const x = (rand() - 0.5) * 640, z = (rand() - 0.5) * 640, r = 0.5 + rand() * 2.5;
    for (const level of [undefined, 0, 1]) assert.deepEqual(grid.pushOut(x, z, r, level), plain.pushOut(x, z, r, level), `point ${i} level ${level}`);
    if (JSON.stringify(grid.pushOut(x, z, r, 0)) !== JSON.stringify(grid.pushOut(x, z, r, 1))) differs++;
  }
  assert.ok(differs > 20, `the levels change some push-outs (${differs})`);
});
