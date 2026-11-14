// A district's signpost keeps its arms clear of the district's gate: node --test qa/sign-unit.mjs
// (14 Nov 2026: the Developers post's "Partners & Integrations" arm ran through the gate's left pillar; the original rule put
// eight of the nine spokes' posts within a hand of their gate.) Real arm lengths and gate geometry, sign-math.js, the same numbers build.js draws.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../ecosystem/js/terrain.js';
import { DISTRICTS } from '../ecosystem/js/content.js';
import { archFrame, archBoxes, armBoxes, minGap, slotBoxes, districtPost, originalPost, planDistance, GATE_GAP, ARM } from '../ecosystem/js/sign-math.js';

const spokes = T.roads.filter((r) => r.kind === 'spoke');
const slotsFor = (r) => (r.to === 'developers' ? T.builderSlots : []);
const gateOf = (r) => archBoxes(archFrame(r, DISTRICTS[r.to].key === 'chains' ? 1 : 5));
const post = (r, hidden) => districtPost(r, DISTRICTS[r.to], DISTRICTS, { slots: slotsFor(r), roads: T.roads, hidden });

test('plan distance: apart, touching and crossing quads', () => {
  const sq = (x, z, s = 1) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
  assert.equal(planDistance(sq(0, 0), sq(3, 0)), 2);
  assert.equal(planDistance(sq(0, 0), sq(1, 0)), 0);
  assert.equal(planDistance(sq(0, 0, 4), sq(1, 1, 1)), 0);
  assert.ok(Math.abs(planDistance(sq(0, 0), sq(2, 2)) - Math.SQRT2) < 1e-9);
});

test('every district signpost: no arm, at its full length, comes within 0.5 m of its gate\'s pillars, panel or bar', () => {
  assert.ok(spokes.length >= 9);
  for (const r of spokes) for (const hidden of [() => false, () => true]) {
    const p = post(r, hidden), g = minGap(armBoxes(p.x, p.z, p.arms), gateOf(r));
    assert.ok(g >= GATE_GAP, `${r.to}: an arm is ${g.toFixed(2)} m from the gate`);
  }
});

test('the old rule failed it: the Developers post (and most others) put an arm through or beside the gate', () => {
  const dev = spokes.find((r) => r.to === 'developers'), o = originalPost(dev, DISTRICTS.developers, DISTRICTS, T.builderSlots, T.roads);
  assert.ok(minGap(armBoxes(o.x, o.z, o.arms), gateOf(dev)) < GATE_GAP, 'the bug the owner saw');
  const failing = spokes.filter((r) => { const o2 = originalPost(r, DISTRICTS[r.to], DISTRICTS, slotsFor(r), T.roads); return minGap(armBoxes(o2.x, o2.z, o2.arms), gateOf(r)) < GATE_GAP; }).map((r) => r.to);
  assert.ok(failing.includes('developers'));
  console.log('# districts whose old post failed:', failing.join(', '));
});

test('on Developers\' road the arms also clear every Builders\' Row shop, and the post stands off the road on the verge opposite the first plot', () => {
  const dev = spokes.find((r) => r.to === 'developers'), p = post(dev, () => false);
  assert.ok(minGap(armBoxes(p.x, p.z, p.arms), slotBoxes(T.builderSlots)) >= GATE_GAP);
  const info = T.roadInfo(p.x, p.z);
  assert.ok(info.d - info.half > 2.5, `the post is ${(info.d - info.half).toFixed(1)} m off the road edge`);
  const s0 = T.builderSlots[0], other = Math.sign((p.x - T.roads[T.roads.indexOf(dev)].curve.getPointAt(0.95).x) * -p.tz + (p.z - dev.curve.getPointAt(0.95).z) * p.tx);
  const slotSide = Math.sign((s0.x - dev.curve.getPointAt(0.95).x) * -p.tz + (s0.z - dev.curve.getPointAt(0.95).z) * p.tx);
  assert.notEqual(other, slotSide, 'not on the first plot\'s verge');
});

test('the arms still point the right ways: back to HQ along the road, and at each exit', () => {
  for (const r of spokes) {
    const p = post(r, () => false), to = DISTRICTS[r.to];
    assert.ok(p.arms[0].dir[0] * -p.tx + p.arms[0].dir[1] * -p.tz > 0.999, `${r.to}: Strike HQ arm points back down the road`);
    to.exits.forEach((e, i) => {
      const a = p.arms[1 + i], l = Math.hypot(e.at[0] - p.x, e.at[1] - p.z);
      assert.ok((a.dir[0] * (e.at[0] - p.x) + a.dir[1] * (e.at[1] - p.z)) / l > 0.999, `${r.to}: ${a.text} arm points at its exit`);
    });
  }
  assert.ok(Math.abs(ARM.to - ARM.from - 5.4) < 1e-9);
});

// ── What else a post could stand in or reach over (14 Nov 2026 pass over all nine) ──
import { roadEdgeGap, ROAD_GAP, keepOutPoints } from '../ecosystem/js/sign-math.js';
import { polePositions } from '../ecosystem/js/windsock-math.js';
import { rimLampSpots } from '../ecosystem/js/furniture-math.js';
import { treeKeepOut, worldTreeSpots } from '../ecosystem/js/trees.js';
const sq = (x, z, h) => [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]];
const dot = (x, z, h = 0.1) => ({ q: sq(x, z, h), y0: 0, y1: 12 });

test('the post stands off every road and no arm hangs over one', () => {
  for (const r of spokes) {
    const p = post(r, () => false), boxes = armBoxes(p.x, p.z, p.arms);
    assert.ok(roadEdgeGap(boxes) >= ROAD_GAP, `${r.to}: ${roadEdgeGap(boxes).toFixed(2)} m from a road's edge`);
    const info = T.roadInfo(p.x, p.z);
    assert.ok(info.d - info.half >= 1.5, `${r.to}: the post is ${(info.d - info.half).toFixed(1)} m off the road`);
  }
});
test('no arm reaches a jump', () => {
  for (const r of spokes) {
    const p = post(r, () => false), arms = armBoxes(p.x, p.z, p.arms);
    for (const j of T.jumps) {
      const nx = -j.fz, nz = j.fx, w = j.width / 2, P = (u, v) => [j.ox + j.fx * u + nx * v, j.oz + j.fz * u + nz * v];
      const box = { q: [P(0, -w), P(j.length, -w), P(j.length, w), P(0, w)], y0: 0, y1: 12 };
      assert.ok(minGap(arms, [box]) >= 0.5, `${r.to}: a jump at ${j.ox.toFixed(0)}, ${j.oz.toFixed(0)}`);
    }
  }
});
test('the funding windsocks\' poles (Perps) and every plaza\'s near-rim lamps are clear of the posts and their arms', () => {
  const sp = spokes.find((r) => r.to === 'perps'), pp = polePositions(sp.len);
  const at = (s, v) => { const u = Math.min(1, Math.max(0, s / sp.len)), p = sp.curve.getPointAt(u), t = sp.curve.getTangentAt(u), l = Math.hypot(t.x, t.z); return [p.x + (-t.z / l) * (sp.half + v), p.z + (t.x / l) * (sp.half + v)]; };
  const poles = [...pp.strike, ...pp.cex, pp.board].map((q) => at(q.s, q.v));
  assert.ok(poles.length > 9);
  for (const r of spokes) {
    const p = post(r, () => false), arms = armBoxes(p.x, p.z, p.arms), d = DISTRICTS[r.to];
    const lamps = rimLampSpots(d, T.kerbGapsOf(d)).map((s) => dot(s.x, s.z));
    assert.ok(minGap(arms, lamps) >= 1, `${r.to}: a rim lamp is ${minGap(arms, lamps).toFixed(2)} m from an arm`);
    if (r.to === 'perps') assert.ok(minGap(arms, poles.map(([x, z]) => dot(x, z, 0.2))) >= 1, 'a windsock pole');
  }
});
test('no tree grows under an arm: the keep-out points the build registers hold every tree away', () => {
  treeKeepOut.length = 0;
  for (const r of spokes) { const p = post(r, () => false); for (const a of p.arms) treeKeepOut.push(...keepOutPoints(p.x, p.z, a.dir)); }
  try {
    const { list } = worldTreeSpots({});
    for (const r of spokes) {
      const p = post(r, () => false);
      for (const a of p.arms) for (let u = 0; u <= 5.6; u += 0.7) {
        const x = p.x + a.dir[0] * u, z = p.z + a.dir[1] * u;
        assert.ok(!list.some((t) => Math.hypot(t.x - x, t.z - z) < 3), `${r.to}: a tree trunk within 3 m of the ${a.text} arm`);
      }
    }
  } finally { treeKeepOut.length = 0; }
});
