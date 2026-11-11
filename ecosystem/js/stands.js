// A venue's grandstands (plan 5 Task 1; redesigned 11 Nov 2026): for each { s, off, len } in track.stands a covered seating bank
// 8 m deep along the track at lateral `off` (+ the track's right, − its left), its rows rising away from the track. Eight
// fine tiers, each with a row of seats in the track's colour; dark stairways split the rows into blocks every 14 to 18 m;
// raked end walls follow the rake; a low front wall carries a band in the track's colour; a cantilevered roof, tilted up
// toward the track, covers the upper rows on slim columns at the back, with a fascia along its front edge and an arm over
// each column. A long stand adds a commentary box on the roof. Everything static shares three materials (concrete, steel,
// the track's colour) across every stand, so the merge (merge.js) makes each one draw; the crowd is one instanced mesh of
// seated people (a shirt, a head, a lap) for every stand, one more material and one draw, swaying in the vertex shader (one
// uniform a frame, nothing under reduced motion). The layout is plain numbers (standLayout), so node checks its rules.
// One collider box per stand, returned for the runner to make solid (userData.boxes, the shape walls-math.js wallBoxes gives:
// { cx, cz, hx, hz, yaw }, local x along the track); nothing else here is solid. Each stand's footings reach a metre below
// the lowest ground under its footprint (standLow), so it sits on the ground on any slope. Nothing is drawn outside the
// footprint. Imports three.js and terrain.js only, so node can build it (qa/stands-unit.mjs).

import * as THREE from "../vendor/three.module.min.js";
import { terrainHeight, groundHeight, groundVertexHeight, districts } from "./terrain.js";

// m: depth, tier count, each tier's rise, the first tier's height, seat pitch along a row, how far the footings sink below
// the lowest ground, footprint sample spacing
export const STAND = { depth: 8, tiers: 8, rise: 0.56, first: 0.7, seat: 0.55, base: 1, sample: 3 };
const WALL = 0.3; // m: the front, back and end walls' thickness
const FRONT = { top: 1.2, band: 0.26 }; // m: the front wall's height and the coloured band along its top
const BENCH = { h: 0.42, d: 0.42, back: 0.12 }; // m: a row of seats: height, depth, its gap to the riser behind
const AISLE = { w: 1.1, block: 16 }; // m: a stairway's width and the block of seats aimed for between two (12 to 20 m as built)
const ROOF = { from: 3, clear: 2.9, tilt: 0.8, t: 0.22, fascia: 0.55, arm: 0.75, col: 0.3 }; // the first tier it covers, its height over the top tier at the back, its rise to the front, thickness, fascia depth, arm height, column size
const FLAG = { mast: 1.8, h: 0.6, len: 1.1 }; // m: a pennant's mast above its arm, its height and length (it flies toward the track)
const NEUTRAL = 0x9aa4ad; // a track with no colour of its own (the raceway's own default)
const CROWD = [0xe4572e, 0x2fa7c9, 0xf3b61f, 0x76b041, 0xf5f6f8, 0x7d5ba6, 0xef8a17, 0xd94f8a, 0x3c6fd1]; // shirts, the same in both themes

// A seeded random, so the crowd is the same on every load (the scene's fingerprint is stable)
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** The stands' footprints: centre, yaw (three's rotation.y: local +x along the track, local +z away from it) and half sizes. */
export function standBoxes(track) {
  return (track.stands || []).map(({ s, off, len }) => {
    const p = track.at(s), sgn = Math.sign(off) || 1;
    const nx = p.rx * sgn, nz = p.rz * sgn; // away from the track
    return { s, cx: p.x + p.rx * off, cz: p.z + p.rz * off, hx: len / 2, hz: STAND.depth / 2, yaw: Math.atan2(nx, nz) };
  });
}

/** The lowest ground under a stand's footprint: sampled every STAND.sample m or closer along both long edges, the centreline
 * and both ends, from the analytic ground and from what the ground mesh writes (groundVertexHeight), whichever is lower. */
export function standLow(b) {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  const nu = Math.max(1, Math.ceil((b.hx * 2) / STAND.sample)), nv = Math.max(1, Math.ceil((b.hz * 2) / STAND.sample));
  let low = Infinity;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    if (i > 0 && i < nu && j > 0 && j < nv && j * 2 !== nv) continue; // the outline and the centreline
    const u = -b.hx + (b.hx * 2 * i) / nu, v = -b.hz + (b.hz * 2 * j) / nv;
    const x = b.cx + u * c + v * s, z = b.cz - u * s + v * c;
    low = Math.min(low, groundHeight(x, z), groundVertexHeight(x, z));
  }
  return low;
}

/** A stand's layout in its own frame (x along the track from −len/2, z from −depth/2 at the front to +depth/2 at the back, y up
 * from the seats' level): the tiers (front z0, back z1, top), the stairways' centres, the blocks of seats between them (x0, x1),
 * the rows of seats, the roof (z0 at the front edge to z1, the underside's height at each end, before the fascia) and its
 * columns' x. Plain numbers: qa/stands-unit.mjs checks the rules on them. */
export function standLayout(len) {
  const D = STAND.depth / 2, hx = len / 2;
  const z0 = -D + WALL, z1 = D - WALL, td = (z1 - z0) / STAND.tiers;
  const tiers = Array.from({ length: STAND.tiers }, (_, i) => ({ z0: z0 + td * i, z1: z0 + td * (i + 1), top: STAND.first + STAND.rise * i }));
  const inner = len - 2 * WALL, n = Math.max(1, Math.round(inner / AISLE.block));
  const bw = (inner - (n - 1) * AISLE.w) / n; // each block's width
  const blocks = [], aisles = [];
  for (let i = 0; i < n; i++) {
    const x0 = -hx + WALL + i * (bw + AISLE.w);
    blocks.push({ x0, x1: x0 + bw });
    if (i < n - 1) aisles.push(x0 + bw + AISLE.w / 2);
  }
  const rows = tiers.map((t) => ({ y: t.top + BENCH.h, z: t.z1 - BENCH.back - BENCH.d / 2 })); // where a seated body sits
  const top = tiers[STAND.tiers - 1].top;
  const back = top + ROOF.clear; // the roof's underside over the back wall
  const roof = { z0: tiers[ROOF.from].z0, z1: D, yBack: back, yFront: back + ROOF.tilt };
  const columns = [-hx + 0.6, ...aisles, hx - 0.6];
  return { tiers, blocks, aisles, rows, roof, columns, top, hx };
}

/** A prism: a profile in the stand's (z, y) plane, from x0 to x1 along it. */
function prism(profile, x0, x1) {
  const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: x1 - x0, bevelEnabled: false });
  // shape (sx, sy) and extrusion sz to (x1 − sz, sy, sx): a rotation, so the faces keep their winding
  return g.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, x1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
}

/** The track's colour for its seats, fascia and front band: the raceway's own rule (its district's colour on the hub, else its
 * sponsor's, else the neutral grey), read as a plain number, so the gantry and the stands always agree. */
export const standColour = (track, key) => (track.sponsor?.logo === "lorenzo" ? track.sponsor.colour : districts()[key]?.colour) ?? track.sponsor?.colour ?? NEUTRAL; // the gantry's rule (raceway.js lookOf): a track in Lorenzo's colours wears them, any other its district's

/** Builds every stand of `track` into one group added to `scene`; null (and nothing added) for a track with none. */
export function buildStands(scene, track, palette, { reduceMotion = false } = {}) {
  const boxes = standBoxes(track);
  if (!boxes.length) return null;
  const group = new THREE.Group();
  group.name = "stands";
  const accent = standColour(track, scene.userData?.key);
  const mats = {
    concrete: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
    steel: new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1 }),
    accent: new THREE.MeshStandardMaterial({ roughness: 0.7, color: accent }),
  };
  for (const [k, m] of Object.entries(mats)) m.name = `stand-${k}`;
  const rand = rng(5);
  const spots = [];
  for (const b of boxes) {
    const g = new THREE.Group();
    g.name = "stand";
    const y0 = terrainHeight(b.cx, b.cz); // the seats' level
    // Every footing reaches STAND.base below the lowest ground under the footprint, so a stand on a slope or a hump (the start
    // stand's centre is 2.9 m above its ends) shows no gap anywhere; the part below the seats is a plain plinth
    const sink = Math.max(0, y0 - standLow(b)) + STAND.base;
    g.position.set(b.cx, y0, b.cz);
    g.rotation.y = b.yaw;
    const L = b.hx * 2, D = STAND.depth / 2, hx = b.hx;
    const lay = standLayout(L);
    const add = (geo, mat, name, footing = false) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.userData.footing = footing; g.add(m); return m; };
    const box = (x0, x1, ya, yb, za, zb, mat, name, footing) => {
      const m = add(new THREE.BoxGeometry(x1 - x0, yb - ya, zb - za), mat, name, footing);
      m.position.set((x0 + x1) / 2, (ya + yb) / 2, (za + zb) / 2);
      return m;
    };
    const lo = -sink;
    // The bank: each tier a step up and back in every block, from the footing up
    for (const { x0, x1 } of lay.blocks) for (const t of lay.tiers) box(x0, x1, lo, t.top, t.z0, t.z1, mats.concrete, "tier", true);
    // The seats: a strip along the back of each tier's tread, block by block, in the track's colour
    for (const { x0, x1 } of lay.blocks) for (const [i, t] of lay.tiers.entries()) {
      const r = lay.rows[i];
      box(x0 + 0.15, x1 - 0.15, t.top, t.top + BENCH.h, r.z - BENCH.d / 2, r.z + BENCH.d / 2, mats.accent, "seats");
    }
    // The stairways: two steel steps a tier, between the blocks, down to the footing like the tiers beside them
    for (const a of lay.aisles) for (const t of lay.tiers) {
      const half = (t.z1 - t.z0) / 2;
      box(a - AISLE.w / 2, a + AISLE.w / 2, lo, t.top - STAND.rise / 2, t.z0, t.z0 + half, mats.steel, "aisle", true);
      box(a - AISLE.w / 2, a + AISLE.w / 2, lo, t.top, t.z0 + half, t.z1, mats.steel, "aisle", true);
    }
    // The front: a low wall the stand's length between the ends, its top a band in the track's colour
    box(-hx + WALL, hx - WALL, lo, FRONT.top - FRONT.band, -D, -D + WALL, mats.concrete, "front", true);
    box(-hx + WALL, hx - WALL, FRONT.top - FRONT.band, FRONT.top, -D, -D + WALL, mats.accent, "band");
    // The back wall, a parapet above the top row
    const backTop = lay.top + 1.1;
    box(-hx, hx, lo, backTop, D - WALL, D, mats.concrete, "back", true);
    // The ends: raked, from the front wall's height up the line of the seats to the parapet
    const rake = [[-D, lo], [-D, FRONT.top], [lay.tiers[0].z1, FRONT.top], [D - WALL, backTop], [D - WALL, lo]];
    add(prism(rake, -hx, -hx + WALL), mats.concrete, "end", true);
    add(prism(rake, hx - WALL, hx), mats.concrete, "end", true);
    // The roof: a slab tilted up toward the track, its underside lay.roof.yBack over the back wall, on a column at each end
    // and over each stairway (standing on the back wall), an arm along the top over each column, a fascia along the front
    const { z0: rz0, z1: rz1, yBack, yFront } = lay.roof;
    const under = (z) => yBack + ((yFront - yBack) * (rz1 - z)) / (rz1 - rz0); // the underside's height at z
    add(prism([[rz0, yFront], [rz1, yBack], [rz1, yBack + ROOF.t], [rz0, yFront + ROOF.t]], -hx + 0.02, hx - 0.02), mats.concrete, "roof");
    // The fascia's front stands 4 cm proud of the roof's front face and the roof's ends 2 cm inside the fascia's: coplanar, the two faces
    // fought and the roof speckled through the band
    add(prism([[rz0 - 0.04, yFront - ROOF.fascia], [rz0 + 0.18, yFront - ROOF.fascia], [rz0 + 0.18, yFront + ROOF.t + 0.08], [rz0 - 0.04, yFront + ROOF.t + 0.08]], -hx, hx), mats.accent, "fascia");
    const cz = D - WALL / 2;
    for (const x of lay.columns) {
      box(x - ROOF.col / 2, x + ROOF.col / 2, backTop - 0.2, under(cz) + 0.01, cz - ROOF.col / 2 + 0.03, cz + ROOF.col / 2 - 0.03, mats.steel, "column");
      const t = under(rz1) + ROOF.t, f = yFront + ROOF.t;
      add(prism([[rz0 + 0.2, f - 0.05], [rz1 - 0.05, t - 0.05], [rz1 - 0.05, t + ROOF.arm], [rz1 - 0.6, t + ROOF.arm]], x - 0.12, x + 0.12), mats.steel, "arm");
      // a pennant over each column, in the track's colour, on a mast from the arm's back end
      box(x - 0.05, x + 0.05, t + ROOF.arm - 0.1, t + ROOF.arm + FLAG.mast, rz1 - 0.35, rz1 - 0.25, mats.steel, "mast");
      add(prism([[rz1 - 0.3, t + ROOF.arm + FLAG.mast - 0.05], [rz1 - 0.3, t + ROOF.arm + FLAG.mast - 0.05 - FLAG.h], [rz1 - 0.3 - FLAG.len, t + ROOF.arm + FLAG.mast - 0.05 - FLAG.h / 2]], x - 0.03, x + 0.03), mats.accent, "pennant");
    }
    // A long stand's commentary box, on the roof at its middle: steel, glazed in a dark band, under a strip of the track's colour
    if (L >= 60) {
      const zb0 = rz1 - 3.2, zb1 = rz1 - 0.4, base = under(zb0) + ROOF.t;
      box(-4, 4, base - 0.7, base + 2.2, zb0, zb1, mats.concrete, "booth");
      box(-3.7, 3.7, base + 0.75, base + 1.85, zb0 - 0.06, zb1 - 0.4, mats.steel, "booth-glass");
      box(-4.2, 4.2, base + 2.2, base + 2.45, zb0 - 0.25, zb1 + 0.1, mats.accent, "booth-roof");
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    group.add(g);

    // The crowd: a seat every STAND.seat m along each row of each block, about four in five taken
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    for (const r of lay.rows) for (const { x0, x1 } of lay.blocks) {
      for (let u = x0 + 0.4; u <= x1 - 0.4; u += STAND.seat) {
        if (rand() > 0.8) continue;
        const lu = u + (rand() - 0.5) * 0.12;
        spots.push({ x: b.cx + lu * c + r.z * s, z: b.cz - lu * s + r.z * c, y: y0 + r.y, yaw: b.yaw, k: 0.92 + rand() * 0.16, col: CROWD[Math.floor(rand() * CROWD.length)] });
      }
    }
  }

  // One person: a body, a head and a lap, its parts tagged (0 shirt, 1 skin, 2 trousers) for the shader; the seat at y 0,
  // facing −z (the track)
  const part = (geo, k, x, y, z) => {
    geo.setIndex(Array.from(geo.index.array).filter((_, i) => i < 18 || i >= 24)); // no bottom face (on a seat or a body): a sixth fewer triangles
    geo.translate(x, y, z);
    geo.setAttribute("part", new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(k), 1));
    return geo.toNonIndexed();
  };
  const person = mergeParts([
    part(new THREE.BoxGeometry(0.36, 0.5, 0.24), 0, 0, 0.27, 0.06),
    part(new THREE.BoxGeometry(0.2, 0.22, 0.2), 1, 0, 0.66, 0.04),
    part(new THREE.BoxGeometry(0.32, 0.13, 0.36), 2, 0, 0.07, -0.16),
  ]);
  const uniforms = { uTime: { value: 0 } };
  const crowdMat = new THREE.MeshLambertMaterial();
  crowdMat.onBeforeCompile = (shader) => { // a sway and a bob, each person on its own phase from their seat; the head a skin tone, the lap dark
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float part;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = ip.x * 1.37 + ip.z * 0.91;
        transformed.x += sin(uTime * 2.3 + ph) * 0.06 * position.y;
        transformed.y += max(0.0, sin(uTime * 3.1 + ph * 0.7)) * 0.07;`)
      .replace("#include <color_vertex>", `#include <color_vertex>
        vec3 ic = instanceMatrix[3].xyz;
        float hh = fract(sin(dot(ic.xz, vec2(12.9898, 78.233))) * 43758.5453), hl = fract(hh * 7.31);
        vec3 skin = hh < 0.3 ? vec3(0.96, 0.80, 0.67) : hh < 0.55 ? vec3(0.84, 0.64, 0.47) : hh < 0.8 ? vec3(0.62, 0.43, 0.29) : vec3(0.40, 0.27, 0.18);
        vec3 legs = hl < 0.5 ? vec3(0.17, 0.24, 0.38) : hl < 0.8 ? vec3(0.16, 0.16, 0.18) : vec3(0.55, 0.50, 0.40);
        vColor = part < 0.5 ? vColor : pow(part < 1.5 ? skin : legs, vec3(2.2)); // the tones are sRGB, the shader's colours linear`);
  };
  crowdMat.customProgramCacheKey = () => "stand-crowd-people";
  const crowd = new THREE.InstancedMesh(person, crowdMat, spots.length);
  crowd.name = "crowd";
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  spots.forEach((d, i) => {
    q.setFromAxisAngle(up, d.yaw);
    sc.set(d.k, d.k, d.k);
    pos.set(d.x, d.y, d.z);
    crowd.setMatrixAt(i, m.compose(pos, q, sc));
    crowd.setColorAt(i, col.set(d.col));
  });
  crowd.instanceMatrix.needsUpdate = true;
  crowd.castShadow = false;
  crowd.receiveShadow = true;
  crowd.computeBoundingSphere();
  group.add(crowd);

  group.userData.boxes = boxes.map(({ cx, cz, hx, hz, yaw }) => ({ cx, cz, hx, hz, yaw }));
  group.userData.crowd = crowd;
  group.userData.tick = reduceMotion ? null : (t) => { uniforms.uTime.value = t; };
  group.userData.recolour = (pal) => {
    const light = new THREE.Color(pal.build).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
    mats.concrete.color.set(pal.build);
    mats.steel.color.set(light ? 0x3a414b : 0x56606c); // dark against white concrete by day, lighter than the dark concrete by night
    mats.accent.color.set(accent);
  };
  group.userData.recolour(palette);
  scene.add(group);
  return group;
}

/** Joins non-indexed geometries with the same attributes (BufferGeometryUtils would add a vendor import node does not need). */
function mergeParts(geos) {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geos[0].attributes)) {
    const size = geos[0].attributes[name].itemSize;
    out.setAttribute(name, new THREE.Float32BufferAttribute(geos.flatMap((g) => Array.from(g.attributes[name].array)), size));
  }
  return out;
}
