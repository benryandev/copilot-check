// qa/overpass-ground-unit.mjs: how the ground and the bridge are drawn at a deck (Circuito Enzo Task 11b). The coarse ground
// mesh's vertices are metres apart, so it cannot draw an embankment's end as a wall: a cell straddling the abutment sloped
// from the deck's top down to the ground under it, in front of the end, and showed as a grass wedge there. Now the coarse mesh
// draws the land beneath each embankment (groundVertexHeight, COARSE_SINK under it), a fine patch (overpass.js, laid out by
// patchLines) draws the embankment at the analytic height with a vertical face at its end, and bridgeParts lays out the deck's
// slab, parapets and piers on the boxes the colliders use. Pure numbers here; the pixels are the Task 11b shots.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../ecosystem/js/terrain.js';
import { deckBoxes, embankmentShare, deckLocal, patchLines, bridgeParts, tuftFree, COARSE_SINK, PATCH_MARGIN } from '../ecosystem/js/overpass-math.js';
import { restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

const worldOf = (deck) => { const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw); return (u, v) => [deck.x + fx * u - fz * v, deck.z + fz * u + fx * v]; };
const decksUnderTest = async () => { restoreHub(); const enzo = T.decks[0]; return [enzo]; };

test('the coarse ground sits COARSE_SINK under the land beneath an embankment, and is unchanged everywhere else', async () => {
  for (const deck of await decksUnderTest()) {
    const W = worldOf(deck);
    let sunk = 0, plain = 0;
    for (let u = -deck.halfLen - deck.run - 12; u <= deck.halfLen + deck.run + 12; u += 0.7) for (let v = -deck.halfW - 14; v <= deck.halfW + 14; v += 0.7) {
      const [x, z] = W(u, v), g = T.groundVertexHeight(x, z), info = T.roadInfo(x, z);
      if (embankmentShare(deck, x, z) > 0) {
        // the land with no embankment on it (terrainHeight with banks off), less the sink: under the patch and under the
        // level-0 ground in front of the abutment, whatever the slope between two vertices
        assert.ok(Math.abs(g - (T.terrainHeight(x, z, info, true, undefined, false) - T.kerbLift(x, z, info) - COARSE_SINK)) < 1e-9, `(${u.toFixed(1)}, ${v.toFixed(1)})`);
        assert.ok(g <= T.groundHeight(x, z) - COARSE_SINK + 1e-9);
        sunk++;
      } else {
        const w = T.waterInfo(x, z, 40), near = w.d < w.half + 3;
        assert.ok(Math.abs(g - (T.terrainHeight(x, z, info) - T.kerbLift(x, z, info) - (near ? 0.15 : 0))) < 1e-9, `(${u.toFixed(1)}, ${v.toFixed(1)}) off the embankments`);
        plain++;
      }
    }
    assert.ok(sunk > 1000 && plain > 1000, `${sunk} sunk, ${plain} plain`);
  }
});

test('the coarse ground never rises in front of an abutment: at most the level-0 ground on the footprint and beside it', async () => {
  for (const deck of await decksUnderTest()) {
    const W = worldOf(deck);
    for (let u = -deck.halfLen; u <= deck.halfLen; u += 0.5) for (let v = -deck.halfW - 6; v <= deck.halfW + 6; v += 0.5) {
      const [x, z] = W(u, v);
      assert.ok(T.groundVertexHeight(x, z) <= T.groundHeight(x, z, 0) + 1e-9, `(${u}, ${v})`);
    }
  }
});

test('patchLines covers every sunk vertex with PATCH_MARGIN to spare (a low-tier cell is 7.5 m across), and bends where the slopes do', async () => {
  for (const deck of await decksUnderTest()) {
    const { along, across } = patchLines(deck);
    assert.equal(along[0], 0); assert.ok(along.at(-1) >= deck.run + PATCH_MARGIN - 1e-9);
    assert.ok(across[0] <= -(deck.halfW + 5 + PATCH_MARGIN) + 1e-9 && across.at(-1) >= deck.halfW + 5 + PATCH_MARGIN - 1e-9);
    assert.ok(PATCH_MARGIN >= 7.5);
    for (const a of [along, across]) for (let i = 1; i < a.length; i++) assert.ok(a[i] > a[i - 1], 'increasing');
    for (let i = 1; i < along.length; i++) assert.ok(along[i] - along[i - 1] <= 2 + 1e-9, 'rows 2 m apart or less');
    // across the side slopes (halfW to halfW + 5) a line every 0.5 m or less; on the slopes' creases exactly
    for (const sv of [-1, 1]) {
      for (const c of [deck.halfW, deck.halfW + 5]) assert.ok(across.some((v) => Math.abs(v - sv * c) < 1e-9), `a line at ${sv * c}`);
      const slope = across.filter((v) => sv * v >= deck.halfW - 1e-9 && sv * v <= deck.halfW + 5 + 1e-9).sort((a, b) => a - b);
      for (let i = 1; i < slope.length; i++) assert.ok(slope[i] - slope[i - 1] <= 0.5 + 1e-9);
    }
  }
});

test('bridgeParts: the slab over the footprint, the parapets on their colliders, the piers on theirs from the ground to the slab', async () => {
  for (const deck of await decksUnderTest()) {
    const parts = bridgeParts(deck), boxes = deckBoxes(deck);
    const kinds = parts.map((p) => p.kind);
    assert.deepEqual(kinds, ['slab', 'parapet', 'parapet', 'pier', 'pier', 'pier', 'pier']);
    const [slab, ...rest] = parts;
    assert.ok(Math.abs(slab.u) < 1e-9 && Math.abs(slab.v) < 1e-9 && Math.abs(slab.hu - deck.halfLen) < 1e-9, 'the footprint\'s length');
    assert.ok(slab.hv >= deck.halfW + 0.6 - 1e-9, 'under the whole ribbon (half + 0.6)');
    assert.equal(slab.y1, deck.deckY); assert.ok(deck.deckY - slab.y0 >= 0.5 && deck.deckY - slab.y0 <= 0.7, 'about 0.6 m thick');
    assert.ok(slab.y0 - 0.9 >= deck.deckY - 1.6, 'the chase camera (0.9 m under the top at most) stays under the slab');
    for (const [k, p] of rest.slice(0, 2).entries()) {
      const b = boxes[k], { u, v } = deckLocal(deck, b.cx, b.cz);
      assert.ok(Math.abs(p.u - u) < 1e-9 && Math.abs(p.hu - b.hx) < 1e-9, 'the collider\'s length');
      const inner = Math.abs(v) - b.hz, pin = Math.abs(p.v) - p.hv, pout = Math.abs(p.v) + p.hv;
      assert.ok(Math.sign(p.v) === Math.sign(v) && Math.abs(pin - inner) < 1e-9, 'its inner face on the collider\'s');
      assert.ok(pout >= deck.halfW + 0.6 - 1e-9, 'out over the ribbon\'s edge and its edge line');
      assert.ok(p.y1 >= deck.deckY + 0.8 && p.y0 <= slab.y0 + 1e-9, 'from the slab\'s underside to 0.8 m or more over the deck');
    }
    for (const [k, p] of rest.slice(2).entries()) {
      const b = boxes[2 + k], { u, v } = deckLocal(deck, b.cx, b.cz);
      assert.ok(Math.abs(p.u - u) < 1e-9 && Math.abs(p.v - v) < 1e-9 && p.hu === b.hx && p.hv === b.hz, 'on its collider');
      assert.equal(p.y0, 'ground'); assert.equal(p.y1, slab.y0);
    }
  }
});

test('tuftFree: no grass tuft on the footprint (under the deck) or within 1 m of an abutment face; anywhere else, yes', async () => {
  for (const deck of await decksUnderTest()) {
    const W = worldOf(deck);
    for (const [u, v] of [[0, 0], [deck.halfLen - 0.2, 3], [-deck.halfLen + 0.5, -deck.halfW], [deck.halfLen + 0.8, deck.halfW + 4], [-deck.halfLen - 0.5, 0], [0, deck.halfW + 4.9]]) {
      assert.equal(tuftFree(deck, ...W(u, v)), false, `(${u}, ${v})`);
    }
    for (const [u, v] of [[deck.halfLen + 2, 0], [-deck.halfLen - 10, deck.halfW + 3], [0, deck.halfW + 6], [deck.halfLen + deck.run, 0], [200, 0]]) {
      assert.equal(tuftFree(deck, ...W(u, v)), true, `(${u}, ${v})`);
    }
  }
});
