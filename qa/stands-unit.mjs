// The Lagoon's grandstands (plan 5 Task 1b, stands.js): one per `track.stands` entry, on its side of the track, one collider
// box each, clear of the track's edge by 2 m or more, the crowd one instanced draw: node --test qa/stands-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../ecosystem/vendor/three.module.min.js';
import * as T from '../ecosystem/js/terrain.js';
import { venueEntry, hubEntry } from '../ecosystem/js/entries.js';
import lagoon from '../ecosystem/tracks/lagoon.js';
import { buildStands, STAND, standLayout, standColour } from '../ecosystem/js/stands.js';
import { mergeStatic } from '../ecosystem/js/merge.js';

const hub = T.terrainConfig();
const entry = venueEntry(lagoon, { slug: 'lagoon' }), trk = entry.track;
const pal = { build: 0xf5f6f8, trim: 0x0d0d0d, wood: 0x8a6a48 };
const withLagoon = (fn) => { T.configureTerrain(entry.terrain); try { return fn(); } finally { T.configureTerrain(hub); } };
/** Distance from (x, z) to the track's centreline polyline */
const centreDist = (x, z) => {
  let best = Infinity; const p = trk.pts;
  for (let i = 0; i < p.length - 1; i++) {
    const [ax, az] = p[i], [bx, bz] = p[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(x - ax - vx * u, z - az - vz * u));
  }
  return best;
};
/** Points round a collider box's outline, every metre or so */
const outline = (b) => {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw), pts = [];
  const at = (u, v) => [b.cx + u * c + v * s, b.cz - u * s + v * c]; // local x along (cos yaw, −sin yaw), as orientedBox
  for (let u = -b.hx; u <= b.hx + 1e-9; u += Math.min(1, b.hx)) for (const v of [-b.hz, b.hz]) pts.push(at(u, v));
  for (let v = -b.hz; v <= b.hz + 1e-9; v += Math.min(1, b.hz)) for (const u of [-b.hx, b.hx]) pts.push(at(u, v));
  return pts;
};

test('the Lagoon has two stands: outside the Pier hairpin by the lake, and on the summit\'s plateau inside its hairpin (lagoon-v3)', () => {
  assert.deepEqual(trk.stands, [{ s: 82, off: 17, len: 30 }, { s: 265, off: -15, len: 30 }]);
  // the summit stand sits on the level summit (the profile's 7 m from s 280 to 340 is ahead of it; it stands on the rise's end)
  for (const st of trk.stands) assert.ok(Math.abs(st.off) >= trk.half + 3 + 4, `stand at s ${st.s} clear of the shoulder`);
});

test('buildStands: one stand per entry at its s and on its side, 8 m deep, one collider box each and nothing else solid', () => withLagoon(() => {
  const scene = new THREE.Scene();
  const g = buildStands(scene, trk, pal);
  assert.ok(g && g.parent === scene, 'added to the scene');
  const boxes = g.userData.boxes;
  assert.equal(boxes.length, trk.stands.length, 'one box per stand');
  trk.stands.forEach((st, i) => {
    const b = boxes[i], p = trk.at(st.s);
    const along = (b.cx - p.x) * p.fx + (b.cz - p.z) * p.fz, side = (b.cx - p.x) * p.rx + (b.cz - p.z) * p.rz;
    assert.ok(Math.abs(along) < 0.5, `stand ${i} centred on s ${st.s} (${along.toFixed(2)} m along)`);
    assert.ok(Math.sign(side) === Math.sign(st.off) && Math.abs(side - st.off) < 0.5, `stand ${i} at off ${st.off} (${side.toFixed(2)})`);
    assert.ok(Math.abs(b.hx * 2 - st.len) < 1e-6, `stand ${i} ${st.len} m long`);
    assert.equal(b.hz * 2, STAND.depth, `stand ${i} ${STAND.depth} m deep`);
    assert.equal(STAND.depth, 8);
  });
  assert.equal(typeof g.userData.recolour, 'function'); g.userData.recolour(pal);
}));

test('no stand comes nearer than 2 m to the track\'s edge', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  g.userData.boxes.forEach((b, i) => {
    const gap = Math.min(...outline(b).map(([x, z]) => centreDist(x, z))) - trk.half;
    assert.ok(gap >= 2, `stand ${i}: ${gap.toFixed(2)} m from the edge`);
  });
}));

test('every stand sits on the ground along its whole length: its boxes\' bottom at or below the ground mesh every metre along both long edges', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  const stands = g.children.filter((o) => o.isGroup);
  assert.equal(stands.length, trk.stands.length);
  g.updateMatrixWorld(true);
  g.userData.boxes.forEach((b, i) => {
    let bottom = Infinity; const bb = new THREE.Box3();
    stands[i].children.forEach((m) => { if (m.isMesh) bottom = Math.min(bottom, bb.setFromObject(m).min.y); });
    // Every footing, not only the lowest: each one reaches the same depth, so no tier front, stairway or end shows a gap either
    // (the seats, roof and what hangs off it stand on a footing, not the ground)
    const footings = stands[i].children.filter((m) => m.isMesh && m.userData.footing);
    for (const name of ['tier', 'aisle', 'front', 'back', 'end']) assert.ok(footings.some((m) => m.name === name), `stand ${i}: the ${name} is a footing`);
    const lows = footings.map((m) => bb.setFromObject(m).min.y);
    assert.ok(Math.max(...lows) - Math.min(...lows) < 1e-6, `stand ${i}: every footing reaches the same depth`);
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    let worst = -Infinity;
    for (let u = -b.hx; u <= b.hx + 1e-9; u += 1) for (const v of [-b.hz, b.hz]) {
      const x = b.cx + u * c + v * s, z = b.cz - u * s + v * c, y = T.groundVertexHeight(x, z); // what buildGround writes
      worst = Math.max(worst, bottom - y);
      assert.ok(bottom <= y, `stand ${i} at u ${u.toFixed(0)} v ${v}: bottom ${bottom.toFixed(2)} above the ground ${y.toFixed(2)}`);
    }
    assert.ok(worst <= -0.9, `stand ${i}: at least 0.9 m into the ground everywhere (closest ${(-worst).toFixed(2)} m)`);
  });
}));

test('the crowd is one instanced draw for every stand, and sways only with motion allowed', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  const inst = []; g.traverse((o) => { if (o.isInstancedMesh) inst.push(o); });
  assert.equal(inst.length, 1, 'one crowd mesh');
  assert.ok(inst[0].count > 200, `${inst[0].count} in the crowd`);
  assert.equal(typeof g.userData.tick, 'function', 'a tick for the sway');
  const still = buildStands(new THREE.Scene(), trk, pal, { reduceMotion: true });
  assert.equal(still.userData.tick, null, 'no tick under reduced motion');
}));

test('a track without stands builds nothing (the hub\'s Raceway)', () => {
  const scene = new THREE.Scene();
  assert.equal(buildStands(scene, T.trackDef(), pal), null);
  assert.equal(scene.children.length, 0);
});

test('the runner builds every track\'s stands into its raceway group under builders.stands and makes their boxes solid; venues have the builder, the hub too', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(src, /entry\.builders\.stands \? racewayGroups\.map\([^\n]*buildStands\(g, t, pal\(\), \{ reduceMotion \}\)/);
  assert.match(src, /st\.userData\.boxes\.map\(\(b\) => orientedBox\(b\.cx, b\.cz, b\.hx, b\.hz, b\.yaw\)\)/);
  assert.equal(venueEntry(lagoon, { slug: 'lagoon' }).builders.stands, true);
  assert.equal(hubEntry().builders.stands, true);
});

test('no tier\'s back face sits flush with the back wall\'s outer face (coplanar faces z-fight into a staircase on the outside)', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  const stand = g.children[0]; // the first stand's group
  const box = (m) => new THREE.Box3().setFromObject(m);
  const wall = stand.children.find((m) => m.name === 'back');
  const wallBack = box(wall).max.z, wallInner = box(wall).min.z;
  const tiers = stand.children.filter((m) => m.name === 'tier' || m.name === 'aisle');
  assert.equal(tiers.filter((m) => m.name === 'tier').length, STAND.tiers * standLayout(trk.stands[0].len).blocks.length);
  for (const t of tiers) {
    const zmax = box(t).max.z;
    assert.ok(Math.abs(zmax - wallBack) > 0.05, `a tier's back face (${zmax.toFixed(3)}) is clear of the wall's outer face (${wallBack.toFixed(3)})`);
    assert.ok(zmax <= wallInner + 1e-6, 'and stops at the wall\'s inner face');
  }
}));

// The redesign (11 Nov 2026): a seating bank of fine tiers in blocks between stairways, under a roof, a crowd of seated people
const LENS = [40, 80, 90]; // the Lagoon's jump and start stands, Enzo's start stand

test('standLayout: eight tiers from the front wall to the back wall, the bank 4.5 to 5.5 m high at the back, blocks 12 to 20 m between stairways', () => {
  for (const len of LENS) {
    const L = standLayout(len);
    assert.equal(L.tiers.length, STAND.tiers); assert.ok(STAND.tiers >= 7 && STAND.tiers <= 9, `${STAND.tiers} tiers`);
    assert.ok(L.top >= 4.5 && L.top <= 5.5, `${len} m: the top tier ${L.top.toFixed(2)} m high`);
    L.tiers.forEach((t, i) => { if (i) { assert.ok(Math.abs(t.z0 - L.tiers[i - 1].z1) < 1e-9, 'tiers meet'); assert.ok(t.top > L.tiers[i - 1].top, 'and rise'); } });
    assert.ok(L.tiers[0].z0 >= -STAND.depth / 2 && L.tiers.at(-1).z1 <= STAND.depth / 2, 'inside the footprint\'s depth');
    for (const b of L.blocks) assert.ok(b.x1 - b.x0 >= 12 && b.x1 - b.x0 <= 20, `${len} m: a block ${(b.x1 - b.x0).toFixed(1)} m wide`);
    assert.equal(L.aisles.length, L.blocks.length - 1, 'a stairway between each two blocks');
    assert.ok(L.blocks[0].x0 >= -len / 2 && L.blocks.at(-1).x1 <= len / 2, 'the blocks inside the ends');
  }
});

/** Every vertex of every mesh in a stand, in the stand's own frame (x along, z away from the track, y up from the seats' level) */
const localVerts = (stand, fn) => {
  stand.updateMatrixWorld(true);
  const inv = stand.matrixWorld.clone().invert(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  stand.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) fn(v.fromBufferAttribute(p, i).applyMatrix4(m), o);
  });
};

test('nothing is drawn outside the footprint, nor in front of its front edge, but a roof edge 5 m or more above the ground, 1.5 m at most', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  g.children.filter((o) => o.name === 'stand').forEach((stand, i) => {
    const b = g.userData.boxes[i], c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    let high = -Infinity; // the highest ground along the front edge, above the seats' level
    for (let u = -b.hx; u <= b.hx + 1e-9; u += 1) high = Math.max(high, T.groundVertexHeight(b.cx + u * c - b.hz * s, b.cz - u * s - b.hz * c), T.groundHeight(b.cx + u * c - b.hz * s, b.cz - u * s - b.hz * c));
    high -= stand.position.y;
    let worst = null;
    localVerts(stand, (p, o) => {
      assert.ok(Math.abs(p.x) <= b.hx + 1e-6 && p.z <= b.hz + 1e-6, `stand ${i}: the ${o.name} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) is outside the footprint`);
      if (p.z < -b.hz - 1e-6) {
        assert.ok(p.z >= -b.hz - 1.5, `stand ${i}: the ${o.name} overhangs the front by ${(-b.hz - p.z).toFixed(2)} m`);
        assert.ok(p.y - high >= 5, `stand ${i}: the ${o.name} is in front of the footprint ${(p.y - high).toFixed(2)} m above the ground`);
        worst = Math.min(worst ?? Infinity, p.y - high);
      }
    });
  });
}));

test('the roof: over the upper rows, its underside 2.4 m or more above every tier it covers and 5 m or more above the ground at its front edge', () => withLagoon(() => {
  for (const len of LENS) {
    const L = standLayout(len), r = L.roof;
    const under = (z) => r.yBack + ((r.yFront - r.yBack) * (r.z1 - z)) / (r.z1 - r.z0);
    assert.ok(r.yFront > r.yBack, 'tilted up toward the track');
    const covered = L.tiers.filter((t) => t.z1 > r.z0);
    assert.ok(covered.length >= STAND.tiers / 2 && covered.length < STAND.tiers, `${covered.length} tiers covered, the front ones open`);
    for (const t of covered) assert.ok(under(Math.max(t.z0, r.z0)) - t.top >= 2.4 && under(t.z1) - t.top >= 2.4, `${len} m: ${(under(t.z1) - t.top).toFixed(2)} m over a tier`);
  }
  // Built: the roof 2.4 m or more over the ground under every point of it (the ground behind a stand can stand above its seats'
  // level: 3 m at the Lagoon's start stand), its fascia 5 m or more
  const g = buildStands(new THREE.Scene(), trk, pal);
  g.updateMatrixWorld(true);
  const w = new THREE.Vector3();
  g.children.filter((o) => o.name === 'stand').forEach((stand, i) => {
    let roof = Infinity, fascia = Infinity;
    localVerts(stand, (p, o) => {
      if (o.name !== 'roof' && o.name !== 'fascia') return;
      w.copy(p).applyMatrix4(stand.matrixWorld);
      const clear = w.y - Math.max(T.groundVertexHeight(w.x, w.z), T.groundHeight(w.x, w.z));
      if (o.name === 'roof') roof = Math.min(roof, clear); else fascia = Math.min(fascia, clear);
    });
    assert.ok(roof >= 2.4, `stand ${i}: the roof ${roof.toFixed(2)} m over the ground at its lowest`);
    assert.ok(fascia >= 5, `stand ${i}: the fascia ${fascia.toFixed(2)} m over the ground at its lowest`);
  });
}));

test('the crowd: everyone seated on a row of the bank, inside a block, none on a stairway or past an end', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  const crowd = g.userData.crowd, m = new THREE.Matrix4(), p = new THREE.Vector3();
  const frames = g.userData.boxes.map((b, i) => ({ b, L: standLayout(b.hx * 2), y0: g.children.filter((o) => o.name === 'stand')[i].position.y }));
  const per = frames.map(() => 0);
  for (let i = 0; i < crowd.count; i++) {
    crowd.getMatrixAt(i, m); p.setFromMatrixPosition(m);
    const hit = frames.findIndex(({ b }) => { const dx = p.x - b.cx, dz = p.z - b.cz, c = Math.cos(b.yaw), s = Math.sin(b.yaw); return Math.abs(dx * c - dz * s) <= b.hx && Math.abs(dx * s + dz * c) <= b.hz; });
    assert.ok(hit >= 0, `person ${i} is on no stand`);
    const { b, L, y0 } = frames[hit], c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = p.x - b.cx, dz = p.z - b.cz;
    const u = dx * c - dz * s, v = dx * s + dz * c;
    assert.ok(L.blocks.some((k) => u >= k.x0 + 0.2 && u <= k.x1 - 0.2), `person ${i} at ${u.toFixed(2)} m is in no block (a stairway or an end)`);
    assert.ok(L.rows.some((r) => Math.abs(r.z - v) < 1e-3 && Math.abs(r.y + y0 - p.y) < 1e-3), `person ${i} is not seated on a row`);
    per[hit]++;
  }
  frames.forEach(({ b }, k) => assert.ok(per[k] / (b.hx * 2) > 8, `stand ${k}: ${per[k]} people, ${(per[k] / (b.hx * 2)).toFixed(1)} a metre`));
}));

test('the draw budget: four materials or fewer for every stand of a track, the crowd one instanced mesh, the static parts one mesh a material once merged', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  const mats = new Set(); let inst = 0;
  g.traverse((o) => { if (o.isMesh) { mats.add(o.material); if (o.isInstancedMesh) inst++; } });
  assert.ok(mats.size <= 4, `${mats.size} materials`);
  assert.ok(inst >= 1 && inst <= 2, `${inst} crowd meshes`);
  const holder = new THREE.Group(); holder.add(g);
  mergeStatic(holder);
  const meshes = []; holder.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) meshes.push(o); });
  assert.ok(meshes.length <= mats.size - inst, `${meshes.length} static meshes after the merge`);
  assert.ok(meshes.every((o) => o.name === 'merged'), 'every static part merged');
}));

test('recolour on a theme change: the concrete takes the palette\'s build colour, the seats keep the track\'s colour', () => withLagoon(() => {
  const g = buildStands(new THREE.Scene(), trk, pal);
  const dark = { build: 0x252a31, trim: 0xf9fafb, wood: 0x5e4631 };
  g.userData.recolour(dark);
  const byName = (n) => { let f = null; g.traverse((o) => { if (!f && o.name === n) f = o; }); return f; };
  assert.equal(byName('tier').material.color.getHex(), new THREE.Color(dark.build).getHex());
  assert.equal(byName('seats').material.color.getHex(), new THREE.Color(standColour(trk, undefined)).getHex());
  assert.equal(byName('fascia').material, byName('seats').material, 'the fascia, band and seats one colour');
  assert.equal(byName('band').material, byName('seats').material);
}));

test('standColour: the raceway\'s rule, the district\'s colour, else the sponsor\'s, else a neutral grey', () => {
  assert.equal(standColour({ sponsor: { colour: 0x123456 } }, 'nowhere'), 0x123456);
  assert.equal(standColour({ sponsor: null }, 'nowhere'), 0x9aa4ad);
  // On the hub (configured here between tests) the district's colour wins, as it does on the raceway's gantry: the Lagoon's cyan
  assert.equal(standColour({ sponsor: { colour: 0x123456 } }, 'lagoon'), T.districts().lagoon.colour);
  assert.equal(standColour({ sponsor: { colour: 0x0095ab, logo: 'lorenzo' } }, 'lagoon'), 0x0095ab, 'a track in Lorenzo\'s colours wears them over its district\'s, as its gantry does');
  assert.equal(T.districts().lagoon.colour, 0x2fa7c9);
});
