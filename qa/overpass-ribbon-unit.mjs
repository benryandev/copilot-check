// qa/overpass-ribbon-unit.mjs: the drawn road follows the bridge (Circuito Enzo Task 11b). A track road with a deck has its
// ribbons shaped by ribbonShape (terrain.js): across the footprint the over arm's ribbon is on the deck, not on the ground
// beneath it, and across the embankments it bends where the side slopes start (halfW from the centreline, inside the ribbon's
// half + 0.6), so its middle no longer sags under the embankment's flat top. Measured on Circuito Enzo in the hub and on the
// figure 8 fixture: the ribbon, as its triangles draw it, sampled every 0.5 m along the over arm and every 0.5 m across,
// stands 0.07 to 0.2 m over the surface a car on that arm drives on (0.03 on the fixture, whose arm curves off the top). Any road with no deck has no shape (roadRibbon as before).
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { armLevel } from '../ecosystem/js/overpass-math.js';
import { figure8World, restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

const rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
function drawnAt(mesh, x, z) { rc.set(new THREE.Vector3(x, 200, z), down); const h = rc.intersectObject(mesh); return h.length ? h[0].point.y : null; }

function checkOverArm(deck, track, lo) {
  const i = T.roads.findIndex((r) => r.kind === 'track' && r.track === deck.track);
  const shape = T.ribbonShape(i);
  assert.ok(shape, 'a deck track road has a ribbon shape');
  const mesh = new THREE.Mesh(T.roadRibbon(T.roads[i], null, shape), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const reach = deck.halfLen + deck.run + 4;
  let n = 0, worst = { lo: Infinity, hi: -Infinity };
  for (let k = -reach; k <= reach; k += 0.5) {
    const s = ((deck.sOver + k) % track.len + track.len) % track.len, p = track.at(s), level = armLevel(deck, s, track.len);
    for (let v = -track.half + 0.5; v <= track.half - 0.5 + 1e-9; v += 0.5) { // the drivable width (the parapets stand at the edges)
      const x = p.x + p.rx * v, z = p.z + p.rz * v, y = drawnAt(mesh, x, z);
      if (y === null) continue;
      const lift = y - T.groundHeight(x, z, level); n++;
      worst.lo = Math.min(worst.lo, lift); worst.hi = Math.max(worst.hi, lift);
      assert.ok(lift >= lo && lift <= 0.2, `${deck.track} ${k.toFixed(1)} m from the deck's centre, ${v} m across: the ribbon is ${lift.toFixed(3)} m over the surface`);
    }
  }
  assert.ok(n > 4000, `${n} samples`);
  return worst;
}

// 0.07, not 0.08, since fix round 1 of Task 13: where the ribbon narrows to the parapets' inner faces (ROAD_NECK past their
// ends, terrain.js ribbonShape) one row is full width and the next narrow, and that taper's triangles sag 4 mm at the edge
test('Circuito Enzo: the over arm\'s ribbon rides 0.07 to 0.2 m over the embankments and the deck', () => {
  restoreHub();
  const deck = T.decks[0], track = T.tracks().find((t) => t.id === deck.track);
  const worst = checkOverArm(deck, track, 0.07);
  console.log(`enzo: the ribbon ${worst.lo.toFixed(3)} to ${worst.hi.toFixed(3)} m over the surface`);
});

// The fixture's small 8 curves within 30 m of the crossing, so its over arm runs off the embankment's straight top onto the side
// slope there (the ground a car drives is cambered); the ribbon still covers it, by less
test('the figure 8 fixture: 0.03 to 0.2 m', async () => {
  const { track, deck } = await figure8World();
  checkOverArm(deck, track, 0.03);
});

test('roads with no deck have no ribbon shape', () => {
  restoreHub();
  T.roads.forEach((r, i) => { if (!(r.kind === 'track' && r.track === T.decks[0].track)) assert.equal(T.ribbonShape(i), null, `road ${i}`); });
});
