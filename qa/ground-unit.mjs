// The ground mesh: full detail where the roads, water and tracks are, coarser in the plain band past them (node --test qa/ground-unit.mjs)
import test from 'node:test'; import assert from 'node:assert/strict';
import { buildGround, groundLines, groundDetailBox, groundVertexHeight, roads, waters, WORLD, GROUND_COARSE } from '../ecosystem/js/terrain.js';

const PAL = { grassA: 0x55aa55, grassB: 0x449944 };
const gaps = (xs) => xs.slice(1).map((x, i) => x - xs[i]);

test('groundLines: ends on lo and hi, step apart inside the box, coarse times that outside', () => {
  const xs = groundLines(-100, 100, -30, 50, 4, 2);
  assert.equal(xs[0], -100); assert.equal(xs.at(-1), 100);
  assert.ok(xs.includes(-30) && xs.includes(50), 'a line on each side of the box');
  for (const [i, g] of gaps(xs).entries()) {
    assert.ok(g > 0, 'increasing');
    const mid = (xs[i] + xs[i + 1]) / 2;
    assert.ok(g <= (mid > -30 && mid < 50 ? 4 : 8) + 1e-9, `gap ${g} at ${mid}`);
  }
  assert.deepEqual(groundLines(0, 10, -5, 20, 2.5), [0, 2.5, 5, 7.5, 10], 'a box past both ends: the old even spacing');
});

test('the hub ground: the old spacing over every road, water and track, about a fifth fewer vertices', () => {
  const segments = Math.round((150 * WORLD.radius) / 280); // the phone tier's count (runner.js)
  const size = WORLD.radius * 2 + 40, step = size / segments;
  const mesh = buildGround(segments, PAL), pos = mesh.geometry.attributes.position;
  const box = groundDetailBox();
  for (const r of roads) for (const [x, z] of r.pts) assert.ok(x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1, `road ${r.to ?? r.kind} point ${x.toFixed(0)},${z.toFixed(0)} in the detail box`);
  for (const w of waters) for (const [x, z] of w.pts || []) assert.ok(x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1, 'water in the detail box');
  const nx = mesh.geometry.parameters.widthSegments + 1;
  const xs = Array.from({ length: nx }, (_, i) => pos.getX(i)), zs = Array.from({ length: pos.count / nx }, (_, j) => pos.getZ(j * nx));
  for (const [lines, lo, hi] of [[xs, box.x0, box.x1], [zs, box.z0, box.z1]]) {
    assert.equal(lines[0], -size / 2); assert.equal(lines.at(-1), size / 2);
    gaps(lines).forEach((g, i) => {
      const mid = (lines[i] + lines[i + 1]) / 2;
      assert.ok(g <= (mid > lo && mid < hi ? step : step * GROUND_COARSE) + 1e-9, `gap ${g.toFixed(2)} at ${mid.toFixed(0)}`);
    });
  }
  // 69,168 of 95,481 until Circuito Enzo (Task 8); its road's box adds 8,646 west of the river, where its ground is shaped
  assert.ok(pos.count < 0.82 * (segments + 1) ** 2, `${pos.count} vertices, ${(segments + 1) ** 2} before`);
  for (let i = 0; i < pos.count; i += 97) assert.ok(Math.abs(pos.getY(i) - groundVertexHeight(pos.getX(i), pos.getZ(i))) < 1e-4, 'each vertex at its height');
});
