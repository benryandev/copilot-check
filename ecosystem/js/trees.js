// Trees. buildWorldTrees (tracks-in-world Task 7, Ben 7 Nov: "a combination of both") scatters trees over the hub's open
// ground, thicker round each placed track (the Lagoon) so it still sits in woodland, never a closed ring, every trunk solid.
// Tree belts (plan 5 Task 1, Ben's amendment 1: the Lagoon is hidden in a forest). buildTreeBelt rings a venue's world with
// low-poly trees between radius − 60 and radius, standing on the bowl's rim: one InstancedMesh with one material (trunk and
// crown in one geometry, coloured per vertex), so one draw call; nothing moves. The venue's belt is not solid (scenery behind
// the rim). A tree in open play space is solid: trunkBox and setTrunks give each drawn trunk a small box the car stops at
// (R25; the hub's world trees use them).
// No tree on a road or its verge (and a short lane is kept open past a road's end), in or beside water, on a plaza or in the
// Raceway. The phone and low tiers draw half the trees (setDensity; the half kept is every other cell of the grid, so it
// thins evenly). Spots come from a seeded random, so the scene is the same on every load. Imports three.js, terrain.js and
// pure maths modules only, so node can build it (qa/trees-unit.mjs).

import * as THREE from "../vendor/three.module.min.js";
import { boardSpot } from "./raceway-math.js";
import { roads, roadInfo, waterInfo, onWater, groundHeight, districts, racewayOf, jumps, stops, builderSlots, tracks, WORLD, RIDGE_ROAD, RIDGE_FADE, WATER_LEVEL, onFlat } from "./terrain.js";
import { flightRange } from "./jump-math.js";
import { stuntPose } from "./stunt-math.js";
import { BOOST_CAP } from "./boost-math.js";
import { SNOW_LIFT } from "./festive-math.js";

/** Spots no tree grows on: { x, z, r }. build.js adds a few along every signpost arm, before the trees are placed (an arm is not a collider: it hangs above the car). */
export const treeKeepOut = [];
export const TREES = {
  band: 60, // m deep, the venue ring: radius − band to radius
  cell: 6.5, // m, one tree per cell of a jittered grid (about 1,900 on the Lagoon)
  sink: 0.3, // m below the ground at the trunk, so a slope never shows the base
  roadClear: 4, // m from a road's edge to the nearest trunk
  waterClear: 3, // m from a bank
  plazaClear: 8, // m from a plaza's rim
  lane: 10, // m past the road home's end kept open in a venue's ring, so the road runs on into the trees rather than into a wall
  // The hub's trees (buildWorldTrees). The two cells were set by eye from above and from the chase camera (Task 7 report).
  worldCell: 24, // m, the open ground's jittered grid
  woodCell: 10, // m, within `woods` of a placed track's extent
  woods: 60, // m past a placed track's extent (its farthest point from its centre) the woodland runs
  gap: 8, // m, the least distance between two trunks, so there is a way through anywhere
  edge: 10, // m inside the world's radius, clear of the edge rise
  flightPad: 20, // m past a ramp's longest flight kept clear, so no landing meets a trunk
  flightSide: 6, // m either side of a ramp's width along its flight
  stopClear: 10, // m round a stop's spot (the plazas hold most; this covers Builders' Row)
  objectClear: 5, // m from any collider already in the world (signposts, boards, stands, bollards), so none is hidden
  viewPad: 4, // m either side of the stunt camera's view of a jump kept clear: a crown's widest radius (2.3 m at scale 1.4 is 3.2) and more
  viewCam: 8, // m round the stunt camera's spot kept clear
  vistaNear: 8, // m either side of a track's vista where it leaves the road (lagoon.js `vista`), widening to the lake's half-width at its middle
  trackClear: 30, // m from any track's centreline kept clear: the raceway's margin, as racewayOf counts it
  boardClear: 14, // m from a track's board's foot: its 14 m panel and its legs, with the 5 m every collider keeps
  approach: 40, // m past the rim of the plaza a late track's road leaves (Token & Governance for Circuito Enzo): no added woods
  approachRoad: 25, // m from that road's centreline: no added woods (its flattened verge reaches about 20 m)
};

/** The share of trees a tier draws: all on high and medium, half on the phone and low tiers. */
export const treeDensity = (tierName) => (tierName === "phone" || tierName === "low" ? 0.5 : 1);

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// The open lane past each venue road's end: a segment from the end, `lane` m on along the road's last direction
const lanes = (lane) => (lane > 0 ? roads.filter((r) => r.kind === "venue") : []).map((r) => {
  const p = r.pts, [x1, z1] = p[p.length - 1], [x0, z0] = p[p.length - 2], l = Math.hypot(x1 - x0, z1 - z0) || 1;
  return { ax: x1, az: z1, bx: x1 + ((x1 - x0) / l) * lane, bz: z1 + ((z1 - z0) / l) * lane, half: r.half };
});
const segD = (s, x, z) => { const vx = s.bx - s.ax, vz = s.bz - s.az, u = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / (vx * vx + vz * vz))); return Math.hypot(x - s.ax - vx * u, z - s.az - vz * u); };

/** Whether a trunk may stand at (x, z) in the configured world. `skip` (worldClear's) leaves out a late track's roads and
 * raceway, as if it were not in the world. */
function clear(x, z, open, skip = null) {
  if (onFlat(x, z, 2)) return false; // levelled, paved ground (a stop's forecourt and path): no trunk on it or at its edge
  const info = roadInfo(x, z, 30);
  if (info.d - info.half <= TREES.roadClear) {
    if (!skip?.roads.has(info.road)) return false;
    // the nearest road is a skipped one: any other road's edge within roadClear (roadInfo's nearest by edge, the others in turn)
    for (let i = 0; i < roads.length; i++) if (!skip.roads.has(i) && lineD(roads[i].pts, x, z) - roads[i].half <= TREES.roadClear) return false;
  }
  for (const s of open) if (segD(s, x, z) - s.half <= TREES.roadClear) return false;
  const w = waterInfo(x, z, 40);
  if (w.d - w.half <= TREES.waterClear || onWater(x, z)) return false;
  for (const d of Object.values(districts())) if (d.plaza !== false && d.centre && Math.hypot(x - d.centre[0], z - d.centre[1]) <= d.radius + TREES.plazaClear) return false;
  // A skipped track's raceway is open ground; every other track stands over 100 m from it (qa/trees-unit.mjs), so no other
  // raceway is hidden behind it
  const rw = racewayOf(x, z);
  return rw === null || !!skip?.tracks.has(rw);
}

// Off a ramp's flight: the corridor from the ramp's foot along its line, past the farthest a car flies off it (the tarmac
// boost's top, the fastest any car leaves a ramp) plus flightPad, flightSide wider than the ramp each side
const flightClear = (j) => j.length + flightRange(BOOST_CAP.tarmac, j) + TREES.flightPad;
function underFlight(x, z, skip = null) {
  for (const j of jumps) {
    if (skip && skip.roads.has(j.road)) continue;
    const dx = x - j.ox, dz = z - j.oz, u = dx * j.fx + dz * j.fz, v = dx * j.rx + dz * j.rz;
    if (u >= -TREES.flightSide && u <= flightClear(j) && Math.abs(v) <= j.width / 2 + TREES.flightSide) return true;
  }
  return false;
}
// Out of the stunt camera's view of a jump: in plan, the triangle from the camera's spot (stuntPose, as the runner places it,
// so a moved track keeps it) to the flight, lip to the longest landing (the tarmac boost's), viewPad wider all round, and
// viewCam round the camera. One per stunt ramp, kept per placed ramp (configureTerrain makes new ones)
const views = new WeakMap();
function stuntView(j) {
  if (!views.has(j)) {
    const c = stuntPose(j, jumps, waterInfo, WATER_LEVEL), lx = j.ox + j.fx * j.length, lz = j.oz + j.fz * j.length, r = flightRange(BOOST_CAP.tarmac, j);
    views.set(j, { c, tri: [[c.x, c.z], [lx, lz], [lx + j.fx * r, lz + j.fz * r]] });
  }
  return views.get(j);
}
const triD = ([a, b, c], x, z) => {
  const side = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]), s1 = side(a, b), s2 = side(b, c), s3 = side(c, a);
  if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return 0;
  return Math.min(...[[a, b], [b, c], [c, a]].map(([p, q]) => segD({ ax: p[0], az: p[1], bx: q[0], bz: q[1] }, x, z)));
};
// A track's vista ({ s }): the view from its road at s to the middle of its first lake, kept clear of trunks in a wedge TREES.vistaNear
// either side at the road, widening to the lake's half-width (ry) at its middle, so a tree's crown never stands in it
const vistas = new WeakMap();
function vistaOf(t) {
  if (!vistas.has(t)) {
    const lake = t.vista && t.water?.find((w) => w.kind === "lake");
    if (!lake) vistas.set(t, null);
    else { const o = t.at(t.vista.s), [lx, lz] = t.toWorld(lake.centre[0], lake.centre[1]); vistas.set(t, { ox: o.x, oz: o.z, vx: lx - o.x, vz: lz - o.z, far: lake.ry }); }
  }
  return vistas.get(t);
}
function inVista(x, z, skip = null) {
  for (const t of tracks()) {
    const v = !skip?.tracks?.has(t.id) && vistaOf(t);
    if (!v) continue;
    const l2 = v.vx * v.vx + v.vz * v.vz, u = ((x - v.ox) * v.vx + (z - v.oz) * v.vz) / l2;
    if (u < 0 || u > 1) continue;
    if (Math.hypot(x - v.ox - v.vx * u, z - v.oz - v.vz * u) <= TREES.vistaNear + (v.far - TREES.vistaNear) * u) return true;
  }
  return false;
}
function inStuntView(x, z, skip = null) {
  for (const j of jumps) {
    if (!j.stunt || (skip && skip.roads.has(j.road))) continue;
    const v = stuntView(j);
    if (Math.hypot(x - v.c.x, z - v.c.z) <= TREES.viewCam || triD(v.tri, x, z) <= TREES.viewPad) return true;
  }
  return false;
}
// Distance to a road's sampled centreline
const lineD = (pts, x, z) => { let b = Infinity; for (let i = 0; i < pts.length - 1; i++) b = Math.min(b, segD({ ax: pts[i][0], az: pts[i][1], bx: pts[i + 1][0], bz: pts[i + 1][1] }, x, z)); return b; };
// Within a track's raceway margin, measured to each track's own centreline. inRaceway asks for the nearest road, so beside a
// road that meets a track (RealFi's link road, the Lagoon's junction) it reads open country 10 to 20 m off the track. Each
// track's box (its points, `trackClear` wider) skips the line test for most of the world; kept per track (configureTerrain
// makes new ones)
const trackBoxes = new WeakMap();
function nearTrack(x, z, skip = null) {
  for (const t of tracks()) {
    if (skip?.tracks.has(t.id)) continue;
    if (!trackBoxes.has(t)) {
      const xs = t.pts.map((p) => p[0]), zs = t.pts.map((p) => p[1]), m = TREES.trackClear;
      trackBoxes.set(t, { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, z0: Math.min(...zs) - m, z1: Math.max(...zs) + m });
    }
    const b = trackBoxes.get(t);
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && lineD(t.pts, x, z) <= TREES.trackClear) return true;
  }
  return false;
}

/** Whether a hub trunk may stand at (x, z): the venue rules, inside the world's edge, off every track's margin, off Chart Ridge's road and its fade band
 * (that ground moves when a new series lands), off every ramp's flight and out of the stunt camera's view of it, and clear of
 * the stops. `skip` ({ tracks, roads }: sets of track ids and road indices) answers as if those tracks and their roads were not
 * in the world (buildWorldTrees, for the trees that were there before a late track). */
export function worldClear(x, z, skip = null) {
  if (Math.hypot(x - WORLD.cx, z - WORLD.cz) > WORLD.radius - TREES.edge) return false;
  if (!clear(x, z, [], skip) || nearTrack(x, z, skip)) return false;
  if (RIDGE_ROAD >= 0 && lineD(roads[RIDGE_ROAD].pts, x, z) <= roads[RIDGE_ROAD].half + RIDGE_FADE + TREES.roadClear) return false;
  if (underFlight(x, z, skip) || inStuntView(x, z, skip) || inVista(x, z, skip)) return false;
  for (const s of stops()) if (s.pos && Math.hypot(x - s.pos[0], z - s.pos[1]) <= TREES.stopClear) return false;
  for (const s of builderSlots) if (Math.hypot(x - s.x, z - s.z) <= TREES.stopClear) return false;
  // A track's top 10 board keeps a clearing of its own (Lagoon v3: its board stands by the lake, past the track's margin)
  for (const t of tracks()) if (t.board && !skip?.tracks?.has(t.id)) { const b = boardSpot(t); if (Math.hypot(x - b.x, z - b.z) <= TREES.boardClear) return false; }
  return true;
}

// Even cells first (a count of about half draws a checkerboard), then no trunk within `gap` of one already kept: the even
// half is checked first, so the phone's half loses the fewest
function spaced(spots, gap) {
  const ordered = [...spots.filter((t) => !t.odd), ...spots.filter((t) => t.odd)], cells = new Map(), out = [];
  const key = (i, j) => i * 100003 + j;
  for (const t of ordered) {
    const i = Math.floor(t.x / gap), j = Math.floor(t.z / gap);
    let near = false;
    for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) for (const o of cells.get(key(i + a, j + b)) ?? []) if (Math.hypot(o.x - t.x, o.z - t.z) < gap) { near = true; break; }
    if (near) continue;
    const k = key(i, j); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t);
    out.push(t);
  }
  return out;
}

// Jittered grid cells in a frame (origin o, unit axes a and b) over [u0, u1] × [v0, v1], kept where `keep` says; each spot
// carries its cell's parity, and the even cells come first so a count of about half draws a checkerboard
function grid(o, a, b, [u0, u1], [v0, v1], cell, keep, seed) {
  const rand = rng(seed), even = [], odd = [];
  for (const t of cells(o, a, b, [u0, u1], [v0, v1], cell, keep, rand)) (t.odd ? odd : even).push(t);
  return [...even, ...odd];
}
// The kept spots of a jittered grid, in scan order, each with its cell's parity
function cells(o, a, b, [u0, u1], [v0, v1], cell, keep, rand) {
  const out = [];
  for (let i = Math.floor(u0 / cell); i * cell <= u1; i++) for (let j = Math.floor(v0 / cell); j * cell <= v1; j++) {
    const u = (i + 0.5 + (rand() - 0.5) * 0.8) * cell, v = (j + 0.5 + (rand() - 0.5) * 0.8) * cell;
    const k = 0.8 + rand() * 0.6, yaw = rand() * Math.PI * 2, shade = 0.85 + rand() * 0.3; // drawn every cell, so the spots never shift
    if (u < u0 || u > u1 || v < v0 || v > v1) continue;
    const x = o[0] + a[0] * u + b[0] * v, z = o[1] + a[1] * u + b[1] * v;
    if (!keep(x, z)) continue;
    out.push({ x, z, k, yaw, shade, odd: !!((i + j) & 1) });
  }
  return out;
}

// One tree: a five-sided trunk under two stacked seven-sided cones, in one non-indexed geometry with a colour per vertex.
// `snow` (the Christmas dressing, festive-math.js) lays an open white cone over the top of each, a little proud of it: the same
// draw call and the same tree, in the same place
function treeGeometry(snow = false) {
  const parts = [
    [new THREE.CylinderGeometry(0.22, 0.32, 2.4, 5, 1, true), 1.2, "trunk"],
    [new THREE.ConeGeometry(2.3, 4.2, 7), 3.9, "crown"],
    [new THREE.ConeGeometry(1.6, 3.4, 7), 6.4, "crown"],
    ...(snow ? [[new THREE.ConeGeometry(1.62, 2.7, 7, 1, true), 4.72, "snow"], [new THREE.ConeGeometry(0.95, 1.8, 7, 1, true), 7.27, "snow"]] : []),
  ];
  const pos = [], nor = [], kind = [];
  for (const [g, y, k] of parts) {
    g.translate(0, y, 0);
    const n = g.toNonIndexed();
    pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
    for (let i = 0; i < n.attributes.position.count; i++) kind.push(k === "trunk" ? 0 : k === "crown" ? 1 : 2);
    g.dispose(); n.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  geo.userData.kind = kind;
  return geo;
}

function instanced(parent, spots, palette, density, half = null, snow = false) {
  const geo = treeGeometry(snow);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  spots.forEach((t, i) => {
    p.set(t.x, groundHeight(t.x, t.z) - TREES.sink, t.z);
    q.setFromAxisAngle(up, t.yaw);
    s.set(t.k, t.k * (0.9 + (t.shade - 0.85)), t.k);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    mesh.setColorAt(i, c.setScalar(t.shade));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = false; // one instanced mesh is culled whole, so casting would draw every tree into the sun's map each frame
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  const total = spots.length;
  mesh.userData.total = total;
  // `half` (buildWorldTrees with a late track): the count the phone and low tiers draw, the list being ordered for it; any
  // density under 1 draws it (treeDensity gives 1 or 0.5 only)
  mesh.userData.setDensity = (d) => { mesh.count = d >= 1 ? total : half ?? Math.round(total * d); };
  mesh.userData.setDensity(density);
  mesh.userData.recolour = (pal, dark = false) => {
    const col = geo.attributes.color, kind = geo.userData.kind;
    const crown = new THREE.Color(pal.grassB).multiplyScalar(0.72), trunk = new THREE.Color(pal.wood), by = [trunk, crown, new THREE.Color(pal.snow ?? 0xffffff).multiplyScalar(dark ? 1 : SNOW_LIFT)];
    for (let i = 0; i < kind.length; i++) { const k = by[kind[i]]; col.setXYZ(i, k.r, k.g, k.b); }
    col.needsUpdate = true;
  };
  mesh.userData.recolour(palette);
  parent.add(mesh);
  return mesh;
}

// Solid trunks: userData.boxes, one per tree in draw order; setDensity keeps them to the trees it draws
function solid(mesh, spots) {
  const boxes = spots.map(trunkBox), draw = mesh.userData.setDensity;
  mesh.userData.boxes = boxes;
  mesh.userData.setDensity = (d) => { draw(d); setTrunks(boxes, mesh.count); };
  setTrunks(boxes, mesh.count);
  return mesh;
}

// A trunk's collider: the car.js pushOut box (orientedBox's shape, unturned) the width of the trunk's base at its scale. No
// `top`, so the camera's sightline test and clearance() (build.js) ignore it, as they do the bollards.
export const TRUNK_HALF = 0.3; // m at scale 1, the trunk's base radius is 0.32
export function trunkBox(t) {
  const h = TRUNK_HALF * t.k;
  return { cx: t.x, cz: t.z, hx: h, hz: h, c: 1, s: 0, minX: t.x - h, maxX: t.x + h, minZ: t.z - h, maxZ: t.z + h, tree: true };
}
// Only the drawn trees are solid: the first `count` boxes (the spots' order, even cells first, as mesh.count draws them). A
// hidden tree's box keeps its place in the shared list (build.js holds indices into it) with an empty extent, which
// pushOut's bounds test always skips.
export function setTrunks(boxes, count) {
  boxes.forEach((b, i) => {
    if (i < count) { b.minX = b.cx - b.hx; b.maxX = b.cx + b.hx; b.minZ = b.cz - b.hz; b.maxZ = b.cz + b.hz; }
    else { b.minX = b.minZ = Infinity; b.maxX = b.maxZ = -Infinity; }
  });
}

/** A venue's belt: the ring from radius − TREES.band to radius round the world's centre (the venue origin). */
export function buildTreeBelt(scene, radius, palette, { density = 1 } = {}) {
  const inner = radius - TREES.band, open = lanes(TREES.lane);
  const keep = (x, z) => { const r = Math.hypot(x, z); return r >= inner && r <= radius - 1 && clear(x, z, open); };
  const spots = grid([0, 0], [1, 0], [0, 1], [-radius, radius], [-radius, radius], TREES.cell, keep, 17);
  const mesh = instanced(scene, spots, palette, density);
  mesh.name = "tree-belt";
  return mesh;
}

// The even spots, then the odd ones (spaced() keeps that order), each group in a seeded random order
function shuffledHalves(spots, rand) {
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return [...shuffle(spots.filter((t) => !t.odd)), ...shuffle(spots.filter((t) => t.odd))];
}
/** The hub's trees: a jittered grid of worldCell over the open ground and of woodCell within TREES.woods of each placed track's
 * extent, every spot under worldClear, `gap` apart, and clear of `near(x, z, r)`'s colliders (the runner's collidersNear; none
 * in node). One InstancedMesh, seeded, so the same trees on every load; every drawn trunk solid (userData.boxes).
 * A track placed with `lateWoods` (Circuito Enzo) never moves a tree already in the world: the trees are first laid out as if
 * it were not there (worldClear's skip), in the same seeded order and halves as before it, then those on its own ground are
 * dropped and its woods, from a generator of their own, go after them (lateTrees). */
export function buildWorldTrees(scene, palette, { density = 1, near = null, snow = false } = {}) {
  const { list, half } = worldTreeSpots({ near });
  const mesh = solid(instanced(scene, list, palette, density, half, snow), list);
  mesh.name = "world-trees";
  return mesh;
}

/** Where buildWorldTrees puts the hub's trees, with no scene: { list, half }, the spots ({ x, z, k, yaw, shade, odd }) in draw
 * order and the count the phone and low tiers draw (null: half the list, rounded, as setDensity draws it). `near` as
 * buildWorldTrees'. Each spot's trunk is trunkBox(spot). The lap simulator reads it (tools/lapsim/sim.mjs), so the trees it
 * steers round are the world's. */
export function worldTreeSpots({ near = null } = {}) {
  const late = tracks().filter((t) => t.place?.lateWoods);
  const skip = late.length ? lateSkip(late) : null;
  const woods = tracks().filter((t) => t.place && !t.place.lateWoods).map((t) => {
    const [ax, az] = t.place.at;
    return { x: ax, z: az, r: Math.max(...t.pts.map(([x, z]) => Math.hypot(x - ax, z - az))) + TREES.woods };
  });
  const inWoods = (x, z) => woods.some((w) => Math.hypot(x - w.x, z - w.z) <= w.r);
  const nearFree = (x, z) => {
    for (const k of treeKeepOut) if (Math.hypot(x - k.x, z - k.z) < k.r) return false; // under a signpost's arm, which stands 4 m up and reaches 5.5 m
    if (near) for (const c of near(x, z, TREES.objectClear)) {
      if (c.tree || !(c.minX <= c.maxX)) continue;
      if (x > c.minX - TREES.objectClear && x < c.maxX + TREES.objectClear && z > c.minZ - TREES.objectClear && z < c.maxZ + TREES.objectClear) return false;
    }
    return true;
  };
  const free = (x, z) => worldClear(x, z) && nearFree(x, z);
  const before = (x, z) => worldClear(x, z, skip) && nearFree(x, z); // as the world was before its late tracks (all of it with none)
  const R = WORLD.radius, rand = rng(29);
  const open = cells([WORLD.cx, WORLD.cz], [1, 0], [0, 1], [-R, R], [-R, R], TREES.worldCell, (x, z) => !inWoods(x, z) && before(x, z), rand);
  const wood = woods.flatMap((w) => cells([w.x, w.z], [1, 0], [0, 1], [-w.r, w.r], [-w.r, w.r], TREES.woodCell, (x, z) => Math.hypot(x - w.x, z - w.z) <= w.r && before(x, z), rand));
  // Each parity shuffled (seeded): the even trees outnumber half, so in scan order the phone's half would drop the last
  // cells scanned, the east of the world; shuffled, every part of the world keeps about half its trees (Task 4b)
  const spots = shuffledHalves(spaced([...wood, ...open], TREES.gap), rand);
  return late.length ? lateTrees(spots, late, free, inWoods) : { list: spots, half: null };
}

// The roads and track ids of the late tracks, for worldClear's skip: each one's own track road, the track roads into its
// district, and (through them) the ramps on its track
function lateSkip(late) {
  const ids = new Set(late.map((t) => t.id)), own = roads.flatMap((r, i) => (r.kind === "track" && ids.has(r.track) ? [[i, r.from]] : []));
  const keys = new Set(own.map(([, k]) => k));
  return { tracks: ids, roads: new Set([...own.map(([i]) => i), ...roads.flatMap((r, i) => (r.kind === "track-road" && keys.has(r.to) ? [i] : []))]) };
}
// A late track's woods: woodCell within TREES.woods of its centreline (not a circle round its centre: a long 8's circle reached
// Token & Governance), kept TREES.approach clear of the plaza its road leaves from and TREES.approachRoad clear of that road,
// from a generator seeded for it alone, gap apart from every tree already kept. The world's own trees (`spots`, in their
// halves' order) lose only those on the late track's ground; the phone and low tiers draw the half each tree was in before
// (the first round(n / 2) of `spots`, as setDensity drew them) plus the first half of the new woods, so the list runs: the
// old drawn half, the new drawn half, the old rest, the new rest, with `half` the count of the first two.
function lateTrees(spots, late, free, inWoods) {
  const n0 = Math.round(spots.length / 2);
  const oldOn = spots.slice(0, n0).filter((t) => free(t.x, t.z)), oldOff = spots.slice(n0).filter((t) => free(t.x, t.z));
  let kept = [...oldOn, ...oldOff];
  const addOn = [], addOff = [];
  late.forEach((t, k) => {
    const key = roads.find((r) => r.kind === "track" && r.track === t.id)?.from;
    const inRoads = roads.filter((r) => r.kind === "track-road" && r.to === key);
    const plazas = inRoads.map((r) => districts()[r.from]).filter((d) => d && d.plaza !== false);
    const xs = t.pts.map((p) => p[0]), zs = t.pts.map((p) => p[1]), m = TREES.woods;
    const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, z0 = Math.min(...zs) - m, z1 = Math.max(...zs) + m;
    const keep = (x, z) => lineD(t.pts, x, z) <= TREES.woods && !inWoods(x, z) &&
      plazas.every((d) => Math.hypot(x - d.centre[0], z - d.centre[1]) > d.radius + TREES.approach) &&
      inRoads.every((r) => lineD(r.pts, x, z) > TREES.approachRoad) && free(x, z);
    const rand = rng(31 + k);
    const own = shuffledHalves(spacedAfter(kept, cells([0, 0], [1, 0], [0, 1], [x0, x1], [z0, z1], TREES.woodCell, keep, rand), TREES.gap), rand);
    const half = Math.round(own.length / 2);
    addOn.push(...own.slice(0, half)); addOff.push(...own.slice(half));
    kept = [...kept, ...own];
  });
  return { list: [...oldOn, ...addOn, ...oldOff, ...addOff], half: oldOn.length + addOn.length };
}
// spaced() for spots added to a list already kept: none within `gap` of a kept tree or of one added before it
function spacedAfter(kept, spots, gap) {
  const cellsOf = new Map(), key = (i, j) => i * 100003 + j, put = (t) => { const k = key(Math.floor(t.x / gap), Math.floor(t.z / gap)); if (!cellsOf.has(k)) cellsOf.set(k, []); cellsOf.get(k).push(t); };
  kept.forEach(put);
  const out = [];
  for (const t of [...spots.filter((q) => !q.odd), ...spots.filter((q) => q.odd)]) {
    const i = Math.floor(t.x / gap), j = Math.floor(t.z / gap);
    let near = false;
    for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) for (const o of cellsOf.get(key(i + a, j + b)) ?? []) if (Math.hypot(o.x - t.x, o.z - t.z) < gap) { near = true; break; }
    if (near) continue;
    put(t); out.push(t);
  }
  return out;
}
