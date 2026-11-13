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
