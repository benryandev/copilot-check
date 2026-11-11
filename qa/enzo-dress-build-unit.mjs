// qa/enzo-dress-build-unit.mjs: Circuito Enzo's trackside models (enzo-dress.js, laid out by enzo-dress-math.js; Task 13).
// Kerbs, the timing tower, the banner arch and the cypress row, placed from the track's own data (lap distance and offsets).
//   - kerbs: red and white, flat on the road's edge (a decal 0.17 m over the ground, as a gate's line), only on tarmac, on the
//     inside of the tarmac corners, each one where the floor line runs to within 1.5 m of the road's edge on its side; never
//     solid, so no lap time can move;
//   - everything solid (the tower, the arch's feet, the cypresses) is a collider box, clear of the road by 2.5 m, of the floor
//     line as driven by 3 m, of the stand's footprint by 4 m, of the board and its marker by 8 m, of the grid and of the bridge;
//     nothing drawn stands over the road below 7.2 m (the chase camera rides 6.5 m over the car), and only the arch crosses it;
//   - at most 6 draw calls, a theme change recolours the kerbs and the models, the glow is brighter at night.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { buildEnzoDress } from '../ecosystem/js/enzo-dress.js';
import { kerbRuns, dressSpots } from '../ecosystem/js/enzo-dress-math.js';
import { brandFor } from '../ecosystem/js/sponsor-math.js';
import { surfaceAt } from '../ecosystem/js/track-math.js';
import { standBoxes } from '../ecosystem/js/stands.js';
import { boardSpot } from '../ecosystem/js/raceway-math.js';
import { markerPos } from '../ecosystem/js/focus-math.js';
import { gridSlot } from '../ecosystem/js/race-live-math.js';
import { readFileSync } from 'node:fs';

const LIGHT = { build: 0xf5f6f8, wood: 0x8a6a48, tarmacLine: 0xf4f4f2, grassBase: 0x4f7d3b };
const DARK = { build: 0x252a31, wood: 0x5e4631, tarmacLine: 0xd9d9d4, grassBase: 0x182a16 };

T.configureTerrain(T.hubConfig());
const track = T.tracks().find((t) => t.id === 'enzo-v1'), deck = T.decks.find((d) => d.track === track.id);
const brand = brandFor(track.sponsor);
const group = buildEnzoDress(track, brand, LIGHT);
group.updateMatrixWorld(true);
const meshes = []; group.traverse((o) => { if (o.isMesh) meshes.push(o); });
const named = (n) => meshes.find((m) => m.name === n);
const boxes = group.userData.boxes;

// The floor line as the car drives it (results/enzo.json's floor), every frame: [s, lateral, x, z]
const { trackForCli, makeSim } = await import('../tools/lapsim/sim.mjs');
const line = await (async () => {
  const hub = T.terrainConfig(), t = await trackForCli('enzo'), sim = await makeSim({ track: t });
  const floorMs = JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8')).floorMs;
  const l = JSON.parse(readFileSync(`qa/fixtures/lapsim/line-enzo-${floorMs}.json`, 'utf8'));
  const r = sim.runLap(sim.pathFrom(l.ctrl, l.DS), { look: l.look, thrFn: sim.throttleFrom(l.thr, l.DS), log: true });
  T.configureTerrain(hub);
  assert.equal(r.ms, floorMs);
  return r.path.map((p) => [p[1], p[2], p[7], p[8]]);
})();

// Distance from (x, z) to the centreline polyline
const centreDist = (x, z) => {
  let best = Infinity; const p = track.pts;
  for (let i = 0; i < p.length - 1; i++) {
    const [ax, az] = p[i], [bx, bz] = p[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(x - ax - vx * u, z - az - vz * u));
  }
  return best;
};
// A collider box's corners (local x along (cos yaw, -sin yaw), as orientedBox and standBoxes)
const corners = (b) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw); return [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([i, j]) => [b.cx + i * b.hx * c + j * b.hz * s, b.cz - i * b.hx * s + j * b.hz * c]); };
const boxDist = (b, x, z) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.cx, dz = z - b.cz; const u = dx * c - dz * s, v = dx * s + dz * c; return Math.hypot(Math.max(0, Math.abs(u) - b.hx), Math.max(0, Math.abs(v) - b.hz)); };
const boxGap = (a, b) => Math.min(...corners(a).map(([x, z]) => boxDist(b, x, z)), ...corners(b).map(([x, z]) => boxDist(a, x, z)));
// Points over every triangle (its corners and a grid of SUB steps across it), in the world
const SUB = 4;
function* points(mesh) {
  const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index, v = new THREE.Vector3();
  const n = idx ? idx.count : pos.count, at = (i) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld).clone();
  for (let i = 0; i < n; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    for (let p = 0; p <= SUB; p++) for (let q = 0; p + q <= SUB; q++) yield a.clone().multiplyScalar(1 - (p + q) / SUB).addScaledVector(b, p / SUB).addScaledVector(c, q / SUB);
  }
}

test('at most 6 draw calls: the kerbs, the models, the arch\'s banner, the tower\'s face and the glow, one material each', () => {
  assert.ok(meshes.length <= 6, `${meshes.length} meshes`);
  for (const m of meshes) assert.ok(!Array.isArray(m.material), `${m.name}: one material`);
  for (const n of ['kerbs', 'enzo-models', 'arch-banner', 'tower-face', 'enzo-glow']) assert.ok(named(n), n);
});

test('the dressing is placed from the track\'s data: the tower, the arch and the cypress row at their lap distances and offsets', () => {
  const d = dressSpots(track);
  const p = track.at(track.dress.tower.s);
  assert.ok(Math.hypot(d.tower.x - (p.x + p.rx * track.dress.tower.off), d.tower.z - (p.z + p.rz * track.dress.tower.off)) < 1e-9);
  const a = track.at(track.dress.arch.s);
  assert.ok(Math.hypot(d.arch.x - a.x, d.arch.z - a.z) < 1e-9);
  assert.ok(d.cypress.length >= 10, `${d.cypress.length} cypresses`);
});

test('kerbs: on tarmac only, on the inside of each tarmac corner, each used by the floor line on its side', () => {
  const runs = kerbRuns(track);
  assert.ok(runs.length >= 4, `${runs.length} runs: ${JSON.stringify(runs)}`);
  for (const r of runs) {
    for (let s = r.from; s <= r.to; s += 0.5) assert.equal(surfaceAt(track, s), 'tarmac', `kerb at s ${s.toFixed(1)}`);
    const a = track.at(r.from), b = track.at(r.to), turn = a.fx * b.fz - a.fz * b.fx; // + a left turn in the world's x, z (x right of forward is +rx)
    const mid = track.at((r.from + r.to) / 2), inside = ((b.fx - a.fx) * mid.rx + (b.fz - a.fz) * mid.rz) > 0 ? 1 : -1;
    assert.equal(r.side, inside, `the kerb at s ${r.from}–${r.to} is on the corner's inside (${turn})`);
    const near = line.filter(([s]) => s >= r.from && s <= r.to).map(([, lat]) => lat * r.side);
    assert.ok(near.length && Math.max(...near) >= track.half - 1.5, `the floor line comes to ${Math.max(...near).toFixed(1)} m on the kerb's side at s ${r.from}–${r.to}`);
  }
  // Turn 1, the hairpin, the south west corner and the last corner each have one
  for (const s of [120, 680, 880, 1108]) assert.ok(runs.some((r) => s >= r.from && s <= r.to), `a kerb at s ${s}`);
});

// The checkpoint lines (raceway.js lineAcross: the start line 1.6 m deep, the others 0.6) sit at the kerbs' height with the same
// decal offset: a kerb under one would shimmer. The world draws each line where terrain.js gatesOf puts it (s rounded to the
// metre); the track's own gate s is unrounded, so both count
test('kerbs: every run ends 0.5 m or more short of any checkpoint line', () => {
  for (const r of kerbRuns(track)) for (const g of track.gates) {
    const half = g.i === 0 ? 0.8 : 0.3;
    for (const s of [g.s, Math.round(g.s)]) {
      const gap = Math.max(r.from - (s + half), (s - half) - r.to);
      assert.ok(gap >= 0.5 - 1e-9, `the kerb s ${r.from}–${r.to} is ${gap.toFixed(2)} m from gate ${g.i}'s line (s ${s.toFixed(2)})`);
    }
  }
});

test('kerbs: flat on the road\'s edge (0.17 m over the ground, the gate line\'s height), never solid', () => {
  const k = named('kerbs');
  let n = 0;
  for (const p of points(k)) {
    const g = T.terrainHeight(p.x, p.z);
    assert.ok(Math.abs(p.y - (g + 0.17)) < 0.03, `kerb at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) ${(p.y - g).toFixed(3)} m over the ground`);
    const d = centreDist(p.x, p.z); // the 2 m sampled centreline sits up to 0.1 m inside the curve the kerb is laid on, at the hairpin
    assert.ok(d >= track.half - 1.0 - 0.15 && d <= track.half + 0.6 + 0.15, `on the edge: ${d.toFixed(3)} m from the centreline`);
    n++;
  }
  assert.ok(n > 100);
  assert.equal(k.castShadow, false);
  for (const b of boxes) assert.ok(b.kind !== 'kerb', 'no kerb is a collider');
});

test('everything solid is a collider box, clear of the road, the floor line, the stand, the board, the grid and the bridge', () => {
  assert.ok(boxes.length >= 13, `${boxes.length} boxes`);
  const stands = standBoxes(track), board = boardSpot(track), mark = markerPos({ x: board.x, z: board.z, fx: Math.sin(board.yaw), fz: Math.cos(board.yaw) });
  const grid = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => { const g = gridSlot(k), p = track.at(track.len - g.back); return [p.x + p.rx * g.v, p.z + p.rz * g.v]; });
  for (const b of boxes) {
    const cs = corners(b);
    const road = Math.min(...cs.map(([x, z]) => centreDist(x, z)), centreDist(b.cx, b.cz));
    assert.ok(road >= track.half + 2.5, `${b.kind}: ${road.toFixed(1)} m from the centreline`);
    const ln = Math.min(...line.map(([, , x, z]) => boxDist(b, x, z)));
    assert.ok(ln >= 3, `${b.kind} at (${b.cx.toFixed(1)}, ${b.cz.toFixed(1)}): ${ln.toFixed(1)} m from the floor line`);
    for (const st of stands) assert.ok(boxGap(b, st) >= 4, `${b.kind}: ${boxGap(b, st).toFixed(1)} m from the stand`);
    assert.ok(boxDist(b, board.x, board.z) >= 8 + 7, `${b.kind}: clear of the board`); // the board is 14 m wide
    assert.ok(boxDist(b, mark.x, mark.z) >= 8, `${b.kind}: clear of the board's marker`);
    for (const [x, z] of grid) assert.ok(boxDist(b, x, z) >= 8, `${b.kind}: clear of the grid`);
    assert.ok(Math.hypot(b.cx - deck.x, b.cz - deck.z) > deck.reach + 10, `${b.kind}: clear of the bridge`);
  }
});

test('nothing drawn stands over the road below 7.2 m, and only the arch crosses it', () => {
  for (const m of meshes) {
    if (m.name === 'kerbs') continue;
    for (const p of points(m)) {
      if (centreDist(p.x, p.z) >= track.half + 1.5) continue;
      assert.ok(p.y - T.terrainHeight(p.x, p.z) >= 7.2, `${m.name} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) ${(p.y - T.terrainHeight(p.x, p.z)).toFixed(2)} m over the road`);
      const a = dressSpots(track).arch;
      assert.ok(Math.hypot(p.x - a.x, p.z - a.z) < 14, `${m.name}: only the arch is over the road`);
    }
  }
});

test('a theme change recolours the kerbs and the models; the glow is brighter at night', () => {
  const k = named('kerbs'), models = named('enzo-models'), glow = named('enzo-glow');
  const snap = (m) => Array.from(m.geometry.attributes.color.array);
  group.userData.recolour(LIGHT, false, false);
  const lk = snap(k), lm = snap(models);
  assert.equal(glow.material.emissiveIntensity, 0.3);
  group.userData.recolour(DARK, true, false);
  assert.notDeepEqual(snap(k), lk); assert.notDeepEqual(snap(models), lm);
  assert.equal(glow.material.emissiveIntensity, 0.6);
  group.userData.recolour(LIGHT, false, false);
  assert.deepEqual(snap(k), lk); assert.deepEqual(snap(models), lm);
});

test('the arch reads the track\'s name; the tower and the arch carry the sponsor\'s band and accent', () => {
  assert.equal(group.userData.archText, 'CIRCUITO ENZO');
  assert.equal('#' + named('enzo-glow').material.emissive.getHexString(), brand.accent);
  assert.equal(named('enzo-glow').castShadow, false, 'the glow strips cast no shadow');
});
