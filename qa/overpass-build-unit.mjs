// qa/overpass-build-unit.mjs: the bridge as built (overpass.js, Circuito Enzo Task 13). The deck's top face is at deckY, the
// structure leaves the under arm 3.5 m clear (nothing of it, its colour band or its night glow stands within the under arm's
// road plus 1 m below that height), the parapets carry the sponsor's band on both faces, the slab's underside and the piers
// carry a strip in the sponsor's accent that glows at night, a theme change recolours what changes with it, and the whole
// bridge is at most 6 draw calls (one mesh, one material each), as the phone tier's budget asks.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { buildOverpass } from '../ecosystem/js/overpass.js';
import { deckLocal, SLAB, PARAPET, bridgeParts } from '../ecosystem/js/overpass-math.js';
import { brandFor } from '../ecosystem/js/sponsor-math.js';
import { glowIntensity } from '../ecosystem/js/post.js';
import { restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

// The runner's palettes, the keys the bridge reads (runner.js PALETTE)
const LIGHT = { grassA: 0x93bb6c, grassB: 0x75a056, cobbleA: 0xded6c8 };
const DARK = { grassA: 0x2d4b2a, grassB: 0x223a20, cobbleA: 0x2b3139 };

const setup = () => {
  restoreHub();
  const deck = T.decks[0], track = T.tracks().find((t) => t.id === deck.track);
  const group = buildOverpass(LIGHT);
  group.updateMatrixWorld(true);
  const meshes = []; group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const named = (n) => meshes.find((m) => m.name === n);
  return { deck, track, group, meshes, named };
};
// Points over every triangle (its corners and a grid of SUB steps across it), in the world
const SUB = 6;
function* points(mesh) {
  const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index, v = new THREE.Vector3();
  const n = idx ? idx.count : pos.count, at = (i) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld).clone();
  for (let i = 0; i < n; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    for (let p = 0; p <= SUB; p++) for (let q = 0; p + q <= SUB; q++) yield a.clone().multiplyScalar(1 - (p + q) / SUB).addScaledVector(b, p / SUB).addScaledVector(c, q / SUB);
  }
}

test('the bridge is at most 6 draw calls: one material per mesh, the patch, the structure, the band and the glow', () => {
  const { meshes, named } = setup();
  assert.ok(meshes.length <= 6, `${meshes.length} meshes`);
  for (const m of meshes) assert.ok(!Array.isArray(m.material), `${m.name}: one material`);
  for (const n of ['embankments', 'bridge', 'bridge-band', 'bridge-glow']) assert.ok(named(n), n);
});

test('the deck\'s top face is at deckY across the road\'s width on the span', () => {
  const { deck, named } = setup();
  let top = -Infinity, n = 0;
  for (const p of points(named('bridge'))) {
    const { u, v } = deckLocal(deck, p.x, p.z);
    if (Math.abs(u) <= deck.halfLen - 0.01 && Math.abs(v) <= deck.halfW - 0.4) { top = Math.max(top, p.y); n++; }
  }
  assert.ok(n > 0);
  assert.ok(Math.abs(top - deck.deckY) < 1e-4, `top ${top} vs deckY ${deck.deckY}`);
});

test('nothing of the bridge stands in the under arm\'s road plus 1 m below 3.5 m over its ground; the slab\'s underside clears it', () => {
  const { deck, track, meshes } = setup();
  const under = { ...deck, yaw: deck.yawUnder };
  let checked = 0, lowest = Infinity;
  for (const m of meshes) {
    if (m.name === 'embankments') continue; // the ground itself, beside the under arm (overpass-ground-unit.mjs)
    for (const p of points(m)) {
      if (Math.abs(deckLocal(under, p.x, p.z).v) >= track.half + 1) continue;
      const clear = p.y - T.groundHeight(p.x, p.z, 0);
      checked++; lowest = Math.min(lowest, clear);
      assert.ok(clear >= 3.5 - 1e-6, `${m.name} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}): ${clear.toFixed(2)} m over the under arm`);
    }
  }
  assert.ok(checked > 50, `${checked} points over the under arm`);
  console.log(`the lowest of the bridge over the under arm: ${lowest.toFixed(2)} m`);
});

test('the band: the sponsor\'s band colour on both faces of both parapets, within the parapets\' height', () => {
  const { deck, track, named } = setup();
  const band = named('bridge-band'), brand = brandFor(track.sponsor);
  assert.equal('#' + band.material.color.getHexString(), brand.band);
  const parapets = bridgeParts(deck).filter((p) => p.kind === 'parapet');
  const faces = { outer: 0, inner: 0 };
  for (const p of points(band)) {
    const { u, v } = deckLocal(deck, p.x, p.z), par = parapets.find((q) => Math.sign(q.v) === Math.sign(v));
    assert.ok(Math.abs(u - par.u) <= par.hu + 1e-3, `along the parapet (u ${u.toFixed(2)})`);
    const inner = Math.abs(par.v) - par.hv, outer = Math.abs(par.v) + par.hv;
    assert.ok(Math.abs(v) >= inner - 0.05 && Math.abs(v) <= outer + 0.05, `on the parapet's faces (v ${v.toFixed(2)})`);
    if (Math.abs(v) > outer) faces.outer++; if (Math.abs(v) < inner) faces.inner++;
    assert.ok(p.y >= deck.deckY - SLAB - 1e-3 && p.y <= deck.deckY + PARAPET + 1e-3, `y ${p.y.toFixed(2)}`);
  }
  assert.ok(faces.outer > 0 && faces.inner > 0, JSON.stringify(faces));
});

test('the glow: the sponsor\'s accent under the slab\'s edges and on the piers, brighter at night', () => {
  const { deck, track, group, named } = setup();
  const glow = named('bridge-glow'), brand = brandFor(track.sponsor), base = deck.deckY - SLAB;
  assert.equal('#' + glow.material.emissive.getHexString(), brand.accent);
  let soffit = 0, pier = 0;
  for (const p of points(glow)) { if (p.y < base && p.y > base - 0.3) soffit++; if (p.y < base - 1) pier++; }
  assert.ok(soffit > 0 && pier > 0, `soffit ${soffit}, piers ${pier}`);
  group.userData.recolour(LIGHT, false, false);
  assert.equal(glow.material.emissiveIntensity, 0.3);
  group.userData.recolour(DARK, true, false);
  assert.equal(glow.material.emissiveIntensity, 0.6);
  group.userData.recolour(DARK, true, true);
  assert.ok(Math.abs(glow.material.emissiveIntensity - glowIntensity(glow.material.emissive)) < 1e-9);
});

test('a theme change recolours the concrete; the band and accent are the sponsor\'s in both themes', () => {
  const { group, named } = setup();
  group.userData.recolour(DARK, true, false);
  assert.equal(named('bridge').material.color.getHex(), new THREE.Color(DARK.cobbleA).getHex());
  const band = named('bridge-band').material.color.getHex();
  group.userData.recolour(LIGHT, false, false);
  assert.equal(named('bridge').material.color.getHex(), new THREE.Color(LIGHT.cobbleA).getHex());
  assert.equal(named('bridge-band').material.color.getHex(), band);
});
