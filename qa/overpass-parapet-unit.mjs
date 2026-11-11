// qa/overpass-parapet-unit.mjs: no road layer is drawn inside a parapet (Circuito Enzo Task 13, fix round 1, review I1). The
// parapets stand over the ribbon's outer edge (|v| halfW - 0.35 to halfW + 0.6, the slab's underside to PARAPET over the deck,
// u within halfLen + PARAPET_REACH), and a layer drawn inside one won the depth test through its polygon offset when seen side
// on: the edge line and the tarmac showed across the band. So on the over arm, over the parapets' run and ROAD_NECK m past each
// end, the dirt and tarmac ribbons stop at the parapet's inner face and the edge lines stop. Drawn only: every surface query
// the car makes is unchanged (the floor lines replay; qa/lapsim-unit.mjs), and every road with no deck is drawn as before.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { bridgeParts, deckLocal, armLevel } from '../ecosystem/js/overpass-math.js';
import { restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

const geoOf = (l) => T.roadRibbon(l.road, null, l.shape);
// Every vertex and a grid over every triangle, in the world
function* points(geo, SUB = 3) {
  const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count, v = new THREE.Vector3();
  const at = (i) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).clone();
  for (let i = 0; i < n; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    for (let p = 0; p <= SUB; p++) for (let q = 0; p + q <= SUB; q++) yield a.clone().multiplyScalar(1 - (p + q) / SUB).addScaledVector(b, p / SUB).addScaledVector(c, q / SUB);
  }
}
const inside = (deck, parts, p, eps = 1e-3) => {
  const { u, v } = deckLocal(deck, p.x, p.z);
  return parts.some((q) => Math.abs(u - q.u) < q.hu - eps && Math.abs(v - q.v) < q.hv - eps && p.y > q.y0 + eps && p.y < q.y1 - eps);
};

test('no road layer (dirt, tarmac or edge line) is drawn inside a parapet', () => {
  restoreHub();
  const deck = T.decks[0], parts = bridgeParts(deck).filter((q) => q.kind === 'parapet');
  const near = (l) => l.road.pts.some(([x, z]) => Math.hypot(x - deck.x, z - deck.z) < deck.reach);
  const counts = {};
  for (const l of T.roadLayers().filter(near)) {
    for (const p of points(geoOf(l))) {
      counts[l.layer] = (counts[l.layer] ?? 0) + 1;
      assert.ok(!inside(deck, parts, p), `${l.layer} at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}): inside a parapet (deck frame ${JSON.stringify(deckLocal(deck, p.x, p.z))})`);
    }
  }
  assert.ok(counts.dirt > 1000 && counts.tarmac > 1000 && counts.line > 100, JSON.stringify(counts));
});

test('the over arm keeps its road up to the parapets\' inner faces; the under arm\'s ribbon is full width', () => {
  restoreHub();
  const deck = T.decks[0], track = T.tracks().find((t) => t.id === deck.track);
  const dirt = T.roadLayers().find((l) => l.layer === 'dirt' && l.shape);
  const geo = geoOf(dirt), rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const hit = (x, z) => { rc.set(new THREE.Vector3(x, 200, z), down); return rc.intersectObject(mesh).length > 0; };
  // On the deck: drawn out to 0.1 m short of the parapet's inner face on both sides
  const p = track.at(deck.sOver);
  for (const v of [-(deck.halfW - 0.45), deck.halfW - 0.45, 0]) assert.ok(hit(p.x + p.rx * v, p.z + p.rz * v), `the over arm at ${v}`);
  // Under the deck, the under arm's ribbon is its full width (half + 0.6 less a little)
  for (const k of [-30, -12, 12, 30]) {
    const q = track.at(deck.sUnder + k);
    assert.equal(armLevel(deck, deck.sUnder + k, track.len), 0);
    for (const v of [-(track.half + 0.5), track.half + 0.5]) assert.ok(hit(q.x + q.rx * v, q.z + q.rz * v), `the under arm ${k} m from the crossing at ${v}`);
  }
});

test('every road with no deck has no shape and both its edge lines whole: two per tarmac stretch', () => {
  restoreHub();
  const layers = T.roadLayers(), deckRoads = new Set(layers.filter((l) => l.shape).map((l) => l.shape));
  assert.equal(deckRoads.size <= 2, true); // the deck track's dirt ribbon and its tarmac stretches, nothing else
  const lines = layers.filter((l) => l.layer === 'line' && !l.shape), tarmac = layers.filter((l) => l.layer === 'tarmac' && !l.shape);
  assert.ok(tarmac.length > 0);
  assert.equal(lines.length, tarmac.length * 2);
});
