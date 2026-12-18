// qa/lagoon-dress-unit.mjs: the Lagoon's lighthouse (lagoon-dress.js, laid out by lagoon-dress-math.js; Lagoon v3 Task 8).
// A lighthouse about 14 m tall, white with a red band, outside the summit hairpin at the track's `landmark` (s 310, 18 m right);
// its lamp glows at night and its beam sweeps slowly (held still under reduced motion, hidden by day).
//   - its plinth sits on the ground: its foot under the lowest ground beneath it, its top over the highest;
//   - it stands half + 8 m or more from every piece of road and 3 m or more beyond every tyre wall (outside the run-off);
//   - nothing of it comes within half + 2 m of the road below 8 m over the road, the beam at every angle of its sweep included;
//   - at most 4 draw calls on every tier; one collider box, the same one the lap simulator makes solid;
//   - the stands on the hill sit on the ground along their length.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { buildLagoonDress } from '../ecosystem/js/lagoon-dress.js';
import { landmarkSpot, landmarkBoxes, beamAngle, LIGHTHOUSE, BEAM } from '../ecosystem/js/lagoon-dress-math.js';
import { wallSpots } from '../ecosystem/js/walls-math.js';
import { standBoxes, standLow, STAND } from '../ecosystem/js/stands.js';
import { worldSolids } from '../tools/lapsim/sim.mjs';

const LIGHT = { build: 0xf5f6f8, wood: 0x8a6a48, tarmacLine: 0xf4f4f2, grassBase: 0x4f7d3b };
const DARK = { build: 0x252a31, wood: 0x5e4631, tarmacLine: 0xd9d9d4, grassBase: 0x182a16 };

T.configureTerrain(T.hubConfig());
const track = T.tracks().find((t) => t.id === 'lagoon-v3');
const build = (opts) => { const g = buildLagoonDress(track, LIGHT, opts); g.updateMatrixWorld(true); return g; };
const group = build({});
const meshes = (g) => { const out = []; g.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
const named = (g, n) => meshes(g).find((m) => m.name === n);
const spot = landmarkSpot(track);
const samples = Array.from({ length: Math.round(track.len * 2) }, (_, i) => track.at(i / 2));
const roadDist = (x, z) => samples.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.z - z)), Infinity);
const worldVerts = (mesh) => {
  const pos = mesh.geometry.attributes.position, v = new THREE.Vector3(), out = [];
  for (let i = 0; i < pos.count; i++) out.push(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone());
  return out;
};
// The ground under the plinth's footprint (its outline and centre)
const groundUnder = () => {
  const out = [T.terrainHeight(spot.x, spot.z)];
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) for (const r of [LIGHTHOUSE.plinthR / 2, LIGHTHOUSE.plinthR]) out.push(T.terrainHeight(spot.x + r * Math.cos(a), spot.z + r * Math.sin(a)));
  return out;
};

test('the lighthouse stands at the track\'s landmark (s 310, 18 m right), about 14 m tall, white with a red band', () => {
  assert.deepEqual(track.landmark, { s: 310, off: 18, kind: 'lighthouse' });
  const p = track.at(310);
  assert.ok(Math.hypot(spot.x - (p.x + p.rx * 18), spot.z - (p.z + p.rz * 18)) < 1e-9, 'at s 310, 18 m to the right');
  const tower = named(group, 'lighthouse'), box = new THREE.Box3().setFromObject(group.getObjectByName('lighthouse'));
  const ground = T.terrainHeight(spot.x, spot.z), top = box.max.y - ground;
  assert.ok(top > 13 && top < 15.5, `${top.toFixed(2)} m over the ground at its centre`);
  // white and red among the tower's vertex colours, by day
  const col = tower.geometry.attributes.color, seen = new Set();
  for (let i = 0; i < col.count; i++) seen.add(col.getX(i) > 0.85 && col.getY(i) > 0.85 && col.getZ(i) > 0.85 ? 'white' : col.getX(i) > 0.5 && col.getY(i) < 0.3 && col.getZ(i) < 0.3 ? 'red' : 'other');
  assert.ok(seen.has('white') && seen.has('red'), `the tower's colours ${[...seen]}`);
});

test('its base sits on the ground: the plinth\'s foot under the lowest ground beneath it, its top over the highest', () => {
  const ys = worldVerts(named(group, 'lighthouse')).map((v) => v.y), g = groundUnder();
  const foot = Math.min(...ys), lo = Math.min(...g), hi = Math.max(...g);
  assert.ok(foot <= lo - 0.2, `foot ${foot.toFixed(2)} under the lowest ground ${lo.toFixed(2)}`);
  assert.ok(group.userData.plinthTop >= hi + 0.2, `plinth top ${group.userData.plinthTop.toFixed(2)} over the highest ground ${hi.toFixed(2)}`);
});

test('it stands half + 8 m or more from every piece of road and 3 m or more beyond every tyre wall', () => {
  const need = track.half + 8;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
    const x = spot.x + LIGHTHOUSE.plinthR * Math.cos(a), z = spot.z + LIGHTHOUSE.plinthR * Math.sin(a);
    assert.ok(roadDist(x, z) >= need, `the plinth's edge ${roadDist(x, z).toFixed(1)} m from the road, under ${need}`);
  }
  const tyres = wallSpots(track), nearest = Math.min(...tyres.map((w) => Math.hypot(w.x - spot.x, w.z - spot.z))) - LIGHTHOUSE.plinthR;
  assert.ok(nearest >= 3, `the plinth ${nearest.toFixed(1)} m from the nearest tyre`);
  assert.ok(roadDist(spot.x, spot.z) > track.half + 1.2 + LIGHTHOUSE.plinthR + 3, 'beyond the wall line, not in the run-off');
});

test('nothing of it comes within half + 2 m of the road below 8 m over the road, the beam at every angle of its sweep', () => {
  const g = build({});
  const check = (label) => {
    g.updateMatrixWorld(true);
    for (const m of meshes(g)) for (const v of worldVerts(m)) {
      const d = roadDist(v.x, v.z);
      if (d >= track.half + 2) continue;
      const road = T.groundHeight(v.x, v.z);
      assert.ok(v.y - road >= 8, `${m.name} (${label}) ${(v.y - road).toFixed(2)} m over the road, ${d.toFixed(1)} m from its centre`);
    }
  };
  for (let k = 0; k < 24; k++) { g.userData.setBeam((k / 24) * Math.PI * 2); check(`beam at ${k * 15}°`); }
});

test('at most 4 draw calls on every tier, one material each; one collider box with the tower\'s top', () => {
  const ms = meshes(group);
  assert.ok(ms.length <= 4, `${ms.length} meshes: ${ms.map((m) => m.name)}`);
  for (const m of ms) assert.ok(!Array.isArray(m.material), `${m.name} has one material`);
  assert.deepEqual(group.userData.boxes.map(({ top, ...b }) => b), landmarkBoxes(track));
  const [b] = group.userData.boxes, box = new THREE.Box3().setFromObject(group.getObjectByName('lighthouse'));
  assert.equal(b.kind, 'lighthouse'); assert.ok(Math.abs(b.top - box.max.y) < 1e-6, 'top is the tower\'s top, for the chase camera');
  assert.deepEqual(landmarkBoxes(T.tracks().find((t) => t.id === 'enzo-v1')), [], 'no landmark, no box');
  assert.equal(buildLagoonDress(T.tracks().find((t) => t.id === 'enzo-v1'), LIGHT, {}), null, 'no landmark, no dressing');
});

test('the beam sweeps once every BEAM.period seconds, holds still under reduced motion and shows only at night; the lamp glows brighter at night', () => {
  assert.ok(BEAM.period >= 8 && BEAM.period <= 20, 'slowly');
  assert.ok(Math.abs(beamAngle(BEAM.period / 4) - Math.PI / 2) < 1e-9); assert.ok(Math.abs(beamAngle(BEAM.period) % (Math.PI * 2)) < 1e-9);
  const g = build({}), beam = named(g, 'lighthouse-beam'), lamp = named(g, 'lighthouse-lamp');
  g.userData.recolour(LIGHT, false, false);
  assert.equal(beam.visible, false, 'no beam by day'); const day = lamp.material.emissiveIntensity;
  g.userData.recolour(DARK, true, false);
  assert.equal(beam.visible, true, 'the beam at night'); assert.ok(lamp.material.emissiveIntensity > day, 'the lamp brighter at night');
  g.userData.tick(100); const r0 = beam.rotation.y; g.userData.tick(100 + BEAM.period / 8);
  assert.ok(Math.abs(((beam.rotation.y - r0 + Math.PI * 2) % (Math.PI * 2)) - Math.PI / 4) < 1e-9, 'an eighth of a turn in an eighth of the period, on the world\'s clock');
  const still = build({ reduceMotion: true }), sb = named(still, 'lighthouse-beam'), s0 = sb.rotation.y;
  still.userData.tick(3);
  assert.equal(sb.rotation.y, s0, 'still under reduced motion');
  assert.equal(beam.userData.live, true, 'the beam is marked live, so the freeze leaves it turning');
});

test('the stands on the hill sit on the ground along their length: footings under the lowest ground, the uphill ground under the first tier', () => {
  for (const b of standBoxes(track)) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), y0 = T.terrainHeight(b.cx, b.cz);
    let hi = -Infinity;
    for (let u = -b.hx; u <= b.hx; u += 1) for (let v = -b.hz; v <= b.hz; v += 1) hi = Math.max(hi, T.terrainHeight(b.cx + u * c + v * s, b.cz - u * s + v * c));
    assert.ok(hi - y0 < STAND.first, `stand at s ${b.s}: the ground ${(hi - y0).toFixed(2)} m over its seats' level, under the first tier's ${STAND.first}`);
    assert.ok(y0 - (Math.max(0, y0 - standLow(b)) + STAND.base) <= standLow(b), 'its footings reach under the lowest ground');
  }
});

test('the lap simulator makes the lighthouse solid as the world does', () => {
  const solids = worldSolids(track).filter((b) => b.kind === 'lighthouse');
  assert.deepEqual(solids, landmarkBoxes(track).map(({ kind, cx, cz, hx, hz, yaw }) => ({ kind, cx, cz, hx, hz, yaw })));
});
