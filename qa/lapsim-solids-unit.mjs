// qa/lapsim-solids-unit.mjs: the lap simulator sees what the world makes solid (final review I6, 12 Nov 2026). Beyond the
// walls and the gantry (walls-math.js trackBoxes), the runner makes solid each track's stands, Circuito Enzo's dressing (the
// timing tower, the arch's feet, the cypresses), each board's legs and the hub's trees. sim.mjs worldSolids reads the same
// pure layouts the world builds from, and every recorded floor line clears all of them.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { dressBoxes } from '../ecosystem/js/enzo-dress-math.js';
import { boardSpot, boardLegBoxes, BOARD_LEGS, BOARD_LIFT } from '../ecosystem/js/raceway-math.js';
import { worldTreeSpots, trunkBox, buildWorldTrees } from '../ecosystem/js/trees.js';
import { makeSim, trackForCli, worldSolids } from '../tools/lapsim/sim.mjs';// lagoon-v3 (17 Dec 2026): the Lagoon's v2 lines, ghosts and laps do not drive the new layout; the tests that replay them are
// skipped until Lagoon v3 Task 5 records the v3 floor line and re-pins them
const V3 = 'lagoon-v3: re-recorded on the new layout in Lagoon v3 Task 5';


T.configureTerrain(T.hubConfig());
const enzo = () => T.tracks().find((t) => t.id === 'enzo-v1');

test('dressBoxes: the boxes enzo-dress.js makes solid, in its order (the tower carries its camera top as well)', async () => {
  const { buildEnzoDress } = await import('../ecosystem/js/enzo-dress.js');
  const { brandFor } = await import('../ecosystem/js/sponsor-math.js');
  const t = enzo(), built = buildEnzoDress(t, brandFor(t.sponsor), { build: 0xf5f6f8, wood: 0x8a6a48, tarmacLine: 0xf4f4f2, grassBase: 0x4f7d3b }).userData.boxes;
  assert.deepEqual(built.map(({ top, ...b }) => b), dressBoxes(t));
  assert.deepEqual(dressBoxes(t).map((b) => b.kind), ['tower', 'arch', 'arch', ...Array(dressBoxes(t).length - 3).fill('cypress')]);
  assert.ok(built[0].top > 10, 'the tower is tall for the camera');
  assert.deepEqual(dressBoxes(T.tracks().find((x) => x.id === 'lagoon-v3')), [], 'no dressing, no boxes');
});

test('boardLegBoxes: the legs raceway.js builds, boxed as build.js addCollider(leg, 0) boxes them', () => {
  const src = readFileSync('ecosystem/js/raceway.js', 'utf8');
  // raceway.js buildBoard: a 1400 px canvas at 100 a metre, legs of radius 0.35 m, 1.5 m in from each end, 8-sided
  assert.match(src, /const W = 1400, H = 1000;/); assert.equal(BOARD_LEGS.width, 1400 / 100);
  assert.match(src, /const legs = \[cyl\(0\.35, BOARD_LIFT, M\.trim, -pw \/ 2 \+ 1\.5, 0, 0, 8\), cyl\(0\.35, BOARD_LIFT, M\.trim, pw \/ 2 - 1\.5, 0, 0, 8\)\];/);
  assert.equal(BOARD_LEGS.r, 0.35); assert.equal(BOARD_LEGS.in, 1.5);
  assert.match(src, /legs\.forEach\(\(l\) => addCollider\(l, 0\)\);/);
  for (const t of T.tracks()) {
    // the board's group as raceway.js places it, each leg a cylinder as build.js cyl makes it, and obbOf's box with inset 0
    const at = boardSpot(t), g = new THREE.Group();
    g.position.set(at.x, 0, at.z); g.rotation.y = at.yaw;
    const legs = [-1, 1].map((sd) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(BOARD_LEGS.r, BOARD_LEGS.r, BOARD_LIFT, 8)); m.position.set(sd * (BOARD_LEGS.width / 2 - BOARD_LEGS.in), BOARD_LIFT / 2, 0); g.add(m); return m; });
    g.updateMatrixWorld(true);
    const want = legs.map((m) => {
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox, c = bb.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld);
      const yaw = new THREE.Euler().setFromRotationMatrix(m.matrixWorld, 'YXZ').y;
      return { cx: c.x, cz: c.z, hx: (bb.max.x - bb.min.x) / 2, hz: (bb.max.z - bb.min.z) / 2, yaw };
    });
    boardLegBoxes(t).forEach((b, i) => {
      for (const k of ['cx', 'cz', 'hx', 'hz']) assert.ok(Math.abs(b[k] - want[i][k]) < 1e-6, `${t.id} leg ${i} ${k}: ${b[k]} vs ${want[i][k]}`);
      assert.ok(Math.abs(Math.sin(b.yaw - want[i].yaw)) < 1e-6 && Math.cos(b.yaw - want[i].yaw) > 0, `${t.id} leg ${i} yaw`);
    });
  }
});

test('worldTreeSpots: the trees buildWorldTrees draws and makes solid, at both densities', () => {
  const near = (x, z) => (Math.abs(x) < 60 ? [{ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5 }] : []);
  for (const opts of [{}, { near }]) {
    const { list, half } = worldTreeSpots(opts), mesh = buildWorldTrees(new THREE.Scene(), { grassB: 0x335533, wood: 0x664422 }, opts);
    assert.deepEqual(mesh.userData.boxes, list.map(trunkBox));
    mesh.userData.setDensity(0.5);
    assert.equal(mesh.count, half ?? Math.round(list.length / 2));
  }
});

test('worldSolids: the stand, the dressing, the board and the trees round Circuito Enzo; the phone tier keeps fewer trees', () => {
  const t = enzo(), all = worldSolids(t), phone = worldSolids(t, { treeDensity: 0.5 });
  const count = (l, k) => l.filter((b) => b.kind === k).length;
  assert.equal(count(all, 'stand'), (t.stands ?? []).length);
  assert.equal(count(all, 'tower'), 1); assert.equal(count(all, 'arch'), 2); assert.equal(count(all, 'cypress'), dressBoxes(t).length - 3);
  assert.equal(count(all, 'board'), 2);
  assert.ok(count(all, 'tree') > 1000, `the hub's trees (${count(all, 'tree')})`);
  assert.ok(count(phone, 'tree') < count(all, 'tree') * 0.6, 'the phone tier draws about half');
});

// Every recorded floor line: with the world's solids in place the lap is the same, clean, and the car (radius car.js CAR_R)
// never touches one of them on any frame
const floors = [
  ['realfi', 'qa/fixtures/lapsim/line-realfi-22914.json'],
  ['lagoon', 'qa/fixtures/lapsim/line-lagoon-29694.json'],
  ['enzo', `qa/fixtures/lapsim/line-enzo-${JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8')).floorMs}.json`],
];
const boxDist = (b, x, z) => {
  const dx = x - b.cx, dz = z - b.cz, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
  return Math.hypot(Math.max(0, Math.abs(lx) - b.hx), Math.max(0, Math.abs(lz) - b.hz));
};
for (const [id, file] of floors) {
  test(`the ${id} floor line clears every solid thing the world puts round its track`, { skip: id === 'lagoon' && V3 }, async () => {
    const hub = T.terrainConfig();
    try {
      const t = await trackForCli(id), line = JSON.parse(readFileSync(file, 'utf8'));
      const world = await makeSim({ track: t }), bare = await makeSim({ track: t, solids: 'track' });
      const run = (sim) => sim.runLap(sim.pathFrom(line.ctrl, line.DS), { look: line.look, thrFn: line.thr ? sim.throttleFrom(line.thr, line.DS) : undefined, log: true, logAll: true });
      const a = run(world), b = run(bare);
      assert.ok(a.valid, a.reason); assert.equal(a.wallHits, 0, 'clean');
      assert.equal(a.ms, b.ms, 'the world\'s solids change nothing on the floor line');
      assert.ok(world.world.length > 0, 'something stands within reach');
      const { CAR_R } = await (await import('../tools/lapsim/car-node.mjs')).loadStepCar();
      let worst = { d: Infinity };
      for (const p of a.path) for (const o of world.world) { const d = boxDist(o, p[7], p[8]); if (d < worst.d) worst = { d, kind: o.kind, s: p[1] }; }
      assert.ok(worst.d > CAR_R, `closest: ${worst.kind} at s ${worst.s}, ${worst.d.toFixed(2)} m from the car's centre`);
    } finally { T.configureTerrain(hub); }
  });
}
