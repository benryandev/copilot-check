// Ground: rolling hills that flatten under plazas and roads, dirt road ribbons, and jump kickers.
// groundHeight(x, z) is the single source of truth for both the meshes and the car.

import * as THREE from "../vendor/three.module.min.js";
import { createCobbles, metreUVs } from "./cobbles.js";
import { DISTRICTS, ROADS, JUMPS, STOPS, TRACKS, RIVER as HUB_RIVER, WATERS, FLATS } from "./content.js";
import { tint } from "./colours.js";
import { ridgeProfile } from "./ridge-math.js";
import { buildHill } from "./hill-math.js";
import { KERB, kerbGaps, inGap } from "./furniture-math.js";
import { surfaceAt, shownStops, shownTrackName, visitorFlags } from "./track-math.js";
import { standSide } from "./stunt-math.js";
import { deckOf, onFootprint, embankmentShare, armLevel, COARSE_SINK, PARAPET_T, PARAPET_REACH } from "./overpass-math.js";

export const ROAD_HALF = 3.6;
// Everything per world below is filled by configureTerrain(cfg), in place: other modules hold these objects from import.
export const WORLD = { cx: 0, cz: 0, radius: 0 }; // the hub: worldRadiusFor its tracks, 575 with the Lagoon (395 before it, 280 before the raceway)

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── Roads as sampled polylines ─────────────────────────────────────────
// A closed road (the raceway) loops back on itself; its last sample repeats the first.
// A curve through `points`, sampled about 2 m apart, with cumulative distances
function sampled(r) {
  const curve = new THREE.CatmullRomCurve3(r.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), !!r.closed, "centripetal");
  const n = Math.max(160, Math.ceil(curve.getLength() / 2)); // about 2 m apart on long roads
  const half = r.half || ROAD_HALF;
  const pts = curve.getSpacedPoints(n).map((p) => [p.x, p.z]);
  let len = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(len);
  }
  return { ...r, curve, pts, cum, len, half };
}
export const roads = [];

// Segments bucketed on a grid, so lookups only check nearby segments
const CELL = 12;
const cellKey = (i, j) => i * 100003 + j;
function bucket(list) {
  const grid = new Map();
  list.forEach((r, ri) => {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const seg = { ax, az, bx, bz, ri, cum: r.cum[i] };
      const i0 = Math.floor(Math.min(ax, bx) / CELL), i1 = Math.floor(Math.max(ax, bx) / CELL);
      const j0 = Math.floor(Math.min(az, bz) / CELL), j1 = Math.floor(Math.max(az, bz) / CELL);
      for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) {
        const k = cellKey(a, b);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(seg);
      }
    }
  });
  return grid;
}
let grid = new Map();

// Nearest point on any road within maxD: distance, road index, t (0–1), unit tangent.
// Beyond maxD, d is Infinity.
// The nearest road is the one whose EDGE is nearest, not its centreline: the flattening around a road is a function of
// (distance - half), so choosing by edge keeps the ground continuous where a wide road's blend meets a narrow one's.
// (Choosing by centreline put a 0.36 m step in the grass beside the Raceway, which the car took for a wall.)
// On a track (within its half width and onTarmac's 0.3 m), the track's own road wins over any other: a road that joins a track
// (the Lagoon's from Collateral, Task 4b) would otherwise take the track's edge by its end cap, and the surface there with it.
const TRACK_HOLD = 0.3;
export function roadInfo(x, z, maxD = 26) {
  let best = { d: Infinity, road: -1, t: 0, tx: 0, tz: 1, half: ROAD_HALF }, bestEdge = Infinity, own = null;
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), n = Math.ceil(maxD / CELL);
  for (let a = ci - n; a <= ci + n; a++) for (let b = cj - n; b <= cj + n; b++) {
    const list = grid.get(cellKey(a, b));
    if (!list) continue;
    for (const g of list) {
      const vx = g.bx - g.ax, vz = g.bz - g.az;
      const l2 = vx * vx + vz * vz;
      const u = Math.max(0, Math.min(1, ((x - g.ax) * vx + (z - g.az) * vz) / l2));
      const d = Math.hypot(x - (g.ax + vx * u), z - (g.az + vz * u));
      const r = roads[g.ri], edge = d - r.half;
      if (edge < bestEdge && d <= maxD) {
        const l = Math.sqrt(l2);
        bestEdge = edge;
        best = { d, road: g.ri, t: (g.cum + l * u) / r.len, tx: vx / l, tz: vz / l, half: r.half };
      }
      if (r.kind === "track" && edge <= TRACK_HOLD && d <= maxD && (!own || d < own.d)) {
        const l = Math.sqrt(l2);
        own = { d, road: g.ri, t: (g.cum + l * u) / r.len, tx: vx / l, tz: vz / l, half: r.half };
      }
    }
  }
  return own && roads[best.road]?.kind !== "track" ? own : best;
}

// ── Water ──────────────────────────────────────────────────────────────
// A list of bodies, each sampled like a road: { ...body, pts, cum, len, half, depth, level, bridges }. waterInfo gives the
// nearest body (by its edge, like roads), the distance to its centreline, how far along (s, and t as a share), the unit
// tangent and that body's half and depth, so every channel term reads the body it belongs to. A world without water has
// an empty list: waterInfo finds nothing and every water term is zero.
// A lake (kind "lake", from a track's water list) is an ellipse, not a polyline: it sits after every river-shaped body, so
// waters[0] (the river, WATER_LEVEL) is never a lake, and it has no centreline: its half is 0 and its d is the signed
// distance to its shore (negative inside), so d − half is the distance to the bank for every kind.
export const waters = [];
let lakes = []; // the lake bodies of `waters`: none on the hub, so every lake term there is a loop over nothing
const NO_RIVER = { half: 0, depth: 0, level: 0, fords: [], points: [], pts: [], cum: [], len: 0 };
export let river = NO_RIVER; // waters[0], the first river-shaped body, kept for water.js's callers and the tools
let waterGrid = new Map();
let waterReach = 20; // how far from a centreline any body still shapes the ground (its half + 10, at least 20)
let waterMaxHalf = 0;
export let WATER_LEVEL = 0;
// The nearest river-shaped body, by its edge, within maxD of its centreline
function channelInfo(x, z, maxD) {
  let best = { body: -1, d: Infinity, s: 0, t: 0, tx: 0, tz: 1, half: 0, depth: 0 }, bestEdge = Infinity;
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), n = Math.ceil(maxD / CELL);
  for (let a = ci - n; a <= ci + n; a++) for (let b = cj - n; b <= cj + n; b++) {
    const list = waterGrid.get(cellKey(a, b));
    if (!list) continue;
    for (const g of list) {
      const vx = g.bx - g.ax, vz = g.bz - g.az, l2 = vx * vx + vz * vz;
      const u = Math.max(0, Math.min(1, ((x - g.ax) * vx + (z - g.az) * vz) / l2));
      const d = Math.hypot(x - (g.ax + vx * u), z - (g.az + vz * u));
      const w = waters[g.ri], edge = d - w.half;
      if (edge < bestEdge && d <= maxD) {
        const l = Math.sqrt(l2), s = g.cum + l * u;
        bestEdge = edge;
        best = { body: g.ri, d, s, t: s / w.len, tx: vx / l, tz: vz / l, half: w.half, depth: w.depth };
      }
    }
  }
  return best;
}
// The nearest body of any kind; a lake's s and t are 0 and its tangent is its long axis
export function waterInfo(x, z, maxD = 20) {
  let best = channelInfo(x, z, maxD);
  for (let i = 0; i < lakes.length; i++) {
    const L = lakes[i], e = lakeDistance(L, x, z);
    if (e <= maxD && e < best.d - best.half) best = { body: L.body, d: e, s: 0, t: 0, tx: L.ax, tz: L.az, half: 0, depth: L.depth, kind: "lake" };
  }
  return best;
}
export const riverInfo = waterInfo;
// Each water body's bounding box [x0, z0, x1, z1] (a channel's centreline ± its half, a lake's centre ± its longer radius),
// set with the waters. nearWater(x, z, pad) is false only where no body's box comes within pad: a cheap test before
// waterInfo where most points are dry (the hill's build, qa/terrain-hill-unit.mjs)
let waterBoxes = [];
export const nearWater = (x, z, pad = 0) => waterBoxes.some((b) => x >= b[0] - pad && z >= b[1] - pad && x <= b[2] + pad && z <= b[3] + pad);
// Signed distance from (x, z) to a lake's shore, negative inside. The nearest point on the ellipse by four fixed-point
// steps in its first quadrant (well under a centimetre on these shapes; qa/water-bodies-unit.mjs checks it by brute force).
export function lakeDistance(L, x, z) {
  const dx = x - L.cx, dz = z - L.cz, a = L.rx, b = L.ry;
  const px = Math.abs(dx * L.ax + dz * L.az), pz = Math.abs(dz * L.ax - dx * L.az);
  let tx = Math.SQRT1_2, tz = Math.SQRT1_2;
  for (let i = 0; i < 4; i++) {
    const ex = ((a * a - b * b) * tx ** 3) / a, ez = ((b * b - a * a) * tz ** 3) / b; // the centre of curvature
    const r = Math.hypot(a * tx - ex, b * tz - ez), qx = px - ex, qz = pz - ez, q = Math.hypot(qx, qz) || 1e-9;
    tx = Math.min(1, Math.max(0, ((qx * r) / q + ex) / a));
    tz = Math.min(1, Math.max(0, ((qz * r) / q + ez) / b));
    const t = Math.hypot(tx, tz) || 1;
    tx /= t; tz /= t;
  }
  const d = Math.hypot(px - a * tx, pz - b * tz);
  return (px / a) ** 2 + (pz / b) ** 2 < 1 ? -d : d;
}
// A lake's bed at signed distance e: the shore at ground level, shelving to `depth` over LAKE_SHELF m (a slope of 0.4 at
// the edge, so 0.3 m in, where onWater begins, the bed is already 0.12 m down), flat beyond. No cut below the depth.
const LAKE_SHELF = 6;
const lakeBed = (e, depth) => (e >= 0 ? 0 : depth * (1 - (1 - Math.min(-e, LAKE_SHELF) / LAKE_SHELF) ** 2));
// The hills flatten towards a lake over 18 m, not a channel's 8: the infield's hills stand up to 5 m, and coming back over
// 8 m they climbed steeper than the car can (car-math.js MAX_CLIMB) on the lake's bank. 20 m is waterReach's floor.
const lakeFlat = (e) => smooth(2, 20, e);
function lakeBody(trk, w, like) {
  const [cx, cz] = trk.toWorld(w.centre[0], w.centre[1]), [x1, z1] = trk.toWorld(w.centre[0] + 1, w.centre[1]);
  const l = Math.hypot(x1 - cx, z1 - cz); // rx runs along the frame's x
  return { kind: "lake", cx, cz, ax: (x1 - cx) / l, az: (z1 - cz) / l, rx: w.rx, ry: w.ry, depth: w.depth, level: like.level, flow: like.flow, half: 0, pts: [], cum: [], len: 0, fords: [], bridges: false };
}
// The channel: a parabola `depth` deep at the centre, back to ground level at `half`
const riverChannel = (d, half, depth) => (d >= half ? 0 : depth * (1 - (d / half) ** 2));
// Hills flatten towards the water like they do towards a road, and the rim opens where it leaves
const riverFlat = (d, half) => smooth(half + 2, half + 10, d);
const rimOpen = (d, half) => smooth(half + 1, half + 8, d);

// A track's inlet: a straight body across the track at `s`, from 60 m on the inside (the side of the track's right
// vector that points at the centroid of its points) to 14 m on the outside. It never bridges: the track runs through it.
// As a channel it goes on: `inside` and `outside` (points in the track's frame, each listed from the track outward) carry it
// to a lake and to the world's edge. The straight then runs from 30 m inside (or the inlet's own `channelIn`) to the same
// 14 m outside, with two more points 8 m apart on each side in line with it: a Catmull-Rom span is straight when its four
// points are, so the curve (and every sample of it) is exactly the straight inlet's line from 38 m inside (channelIn + 8) to
// 22 m outside, across the track and its banks. Each list's first point lies past those guards (channelIn + 16 inside, 30
// outside), or the line doubles back on them and water.js's strips fold over the water (qa/water-bodies-unit.mjs).
// water.js draws each channel's riverbed as a strip BED_PAD m past its banks (wide enough to cover the ground mesh's pushed-down
// band and the triangles beside it); here so the tests can hold every channel's bends wider than that strip.
export const BED_PAD = 14;
const INLET_IN = 60, INLET_OUT = 14, CHANNEL_IN = 30, CHANNEL_GUARD = 8;
function inletBody(trk, w, like) {
  const p = trk.at(w.s), pts = trk.worldPoints;
  const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cz = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  const sg = (cx - p.x) * p.rx + (cz - p.z) * p.rz >= 0 ? 1 : -1;
  const at = (d) => [p.x + p.rx * sg * d, p.z + p.rz * sg * d], frame = ([x, y]) => trk.toWorld(x, y); // d > 0 inside
  const G = CHANNEL_GUARD;
  const IN = w.channelIn ?? CHANNEL_IN;
  const inner = w.inside ? [...w.inside.map(frame).reverse(), at(IN + 2 * G), at(IN + G), at(IN)] : [at(INLET_IN)];
  const outer = w.outside ? [at(-INLET_OUT), at(-INLET_OUT - G), at(-INLET_OUT - 2 * G), ...w.outside.map(frame)] : [at(-INLET_OUT)];
  return { points: [...inner, ...outer], half: w.halfW, depth: like.depth, level: like.level, flow: like.flow, bridges: false };
}

// Where roads cross a bridged body of water: one entry per crossing, with the road's heading there (local +z along the road,
// so fx = sin(yaw), fz = cos(yaw)), the crossing angle, and whether it gets a bridge or a ford.
export const DECK_Y = 0.18; // deck top
export const DECK_RAMP = 0.8; // metres of ramp past each deck end (0.18 over 0.8: slope 0.23, well under the car's climb limit)
export const crossings = [];
function findCrossings() {
  const out = [];
  waters.forEach((W, wi) => {
    if (W.bridges === false) return;
    roads.forEach((r, ri) => {
      if (r.kind === "track") return; // a track never gets a bridge or a ford
      for (let i = 0; i < W.pts.length - 1; i++) for (let j = 0; j < r.pts.length - 1; j++) {
        const [ax, az] = W.pts[i], [bx, bz] = W.pts[i + 1], [cx, cz] = r.pts[j], [dx, dz] = r.pts[j + 1];
        const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
        if (Math.abs(den) < 1e-9) continue;
        const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const tx = dx - cx, tz = dz - cz, l = Math.hypot(tx, tz), rx = bx - ax, rz = bz - az, rl = Math.hypot(rx, rz);
        const angle = (Math.acos(Math.min(1, Math.abs((tx * rx + tz * rz) / (l * rl)))) * 180) / Math.PI;
        const bridge = !W.fords.includes(r.to);
        const halfLen = (W.half + 2) / Math.sin((angle * Math.PI) / 180) + 0.5; // the deck covers the channel and both banks
        out.push({ body: wi, road: ri, x: ax + (bx - ax) * u, z: az + (bz - az) * u, yaw: Math.atan2(tx / l, tz / l), angle, bridge, half: r.half, halfLen, halfW: r.half + 0.5, s0: r.cum[j] + v * l });
      }
    });
  });
  return out;
}
// Height of a bridge deck at a point: DECK_Y on the deck, a ramp past each end, -Infinity off every bridge. The deck
// follows its road (distance along the road from the crossing, distance from the centreline), so a road that bends
// just past the river keeps the deck under it; the Chains spoke does exactly that.
export function bridgeHeight(x, z, info = roadInfo(x, z)) {
  let h = -Infinity;
  if (info.road < 0) return h;
  for (const c of crossings) {
    if (!c.bridge || c.road !== info.road || info.d > c.halfW) continue;
    const u = Math.abs(info.t * roads[c.road].len - c.s0);
    if (u > c.halfLen + DECK_RAMP) continue;
    h = Math.max(h, u <= c.halfLen ? DECK_Y : DECK_Y * (1 - (u - c.halfLen) / DECK_RAMP));
  }
  return h;
}
export const onBridge = (x, z) => bridgeHeight(x, z) > -Infinity;
export const onWater = (x, z) => {
  const w = waterInfo(x, z, waterMaxHalf);
  return w.d < w.half - 0.3 && !onBridge(x, z);
};

// ── Jumps, placed in each road's local frame ───────────────────────────
// A jump may give `s` (metres along the road) instead of `t`.
export const jumps = [];
function placeJump(jump) {
  if (jump.road == null) { // free-standing: placed by its low end and direction
    const l = Math.hypot(jump.dir[0], jump.dir[1]), fx = jump.dir[0] / l, fz = jump.dir[1] / l;
    return { ...jump, ox: jump.x, oz: jump.z, fx, fz, rx: -fz, rz: fx };
  }
  const r = roads[jump.road];
  const j = jump.s != null ? { ...jump, t: jump.s / r.len } : jump;
  const start = r.curve.getPointAt(j.t);
  const tan = r.curve.getTangentAt(j.t);
  const tx = tan.x, tz = tan.z;
  const l = Math.hypot(tx, tz);
  // Right of travel, looking down the road (heading towards -z means right is -x... use cross product)
  const rx = -tz / l, rz = tx / l;
  const off = j.side * (r.half - j.width / 2 - 0.2);
  return { ...j, ox: start.x + rx * off, oz: start.z + rz * off, fx: tx / l, fz: tz / l, rx, rz };
}

// A track ramp whose line meets one of the track's own inlets within STUNT_REACH m of its lip is a stunt ramp (plan 5 Task 2;
// R5: a lake never counts, and neither does a world's river or another track's inlet: rec.inlets is the waters index range
// [first, end) of the track's own inlets, and channelInfo never answers a lake). It gains `bank`, lip to the far bank along
// the line, and `standSide`, the side of the track its camera takes (stunt-math.js). A track with no inlet (RealFi) returns
// every ramp as it was.
const STUNT_REACH = 30, STUNT_STEP = 0.1;
function waterJump(j, ts, rec) {
  const [first, end] = rec.inlets, track = rec.track;
  if (end <= first) return j;
  const lx = j.ox + j.fx * j.length, lz = j.oz + j.fz * j.length;
  const wet = (u) => { const c = channelInfo(lx + j.fx * u, lz + j.fz * u, waterMaxHalf); return c.body >= first && c.body < end && c.d <= c.half; };
  let u = 0;
  while (u <= STUNT_REACH && !wet(u)) u += STUNT_STEP;
  if (u > STUNT_REACH) return j;
  while (u < STUNT_REACH + 60 && wet(u)) u += STUNT_STEP;
  const p = track.at(ts), pts = track.worldPoints;
  const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cz = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  const outside = (cx - p.x) * p.rx + (cz - p.z) * p.rz >= 0 ? -1 : 1; // away from the centroid, as inletBody reads inside
  return { ...j, stunt: true, bank: +u.toFixed(1), standSide: standSide(ts, track.stands, track.len, outside) };
}

/** The jump whose footprint holds the point, or null. */
export function jumpAt(x, z) {
  for (const j of jumps) {
    const dx = x - j.ox, dz = z - j.oz;
    const u = dx * j.fx + dz * j.fz;
    const v = dx * j.rx + dz * j.rz;
    if (u >= 0 && u <= j.length && Math.abs(v) <= j.width / 2) return j;
  }
  return null;
}
function jumpHeight(x, z) {
  const j = jumpAt(x, z);
  if (!j) return 0;
  const u = (x - j.ox) * j.fx + (z - j.oz) * j.fz;
  return j.height * Math.pow(u / j.length, 1.35);
}
// Free-standing ramps stand on flattened ground (like plazas), so both lips of a pair sit at the same height
const freeJumpPads = [];
const freeJumpPad = (j) => ({ x: j.ox + j.fx * j.length / 2, z: j.oz + j.fz * j.length / 2, r: j.length / 2 + 3 });

// ── Builders' Row: shop plots along the last stretch of the road into Developers ──
// The first slot 8 m back from the road's end (so about 6 m outside the rim, whatever the plaza's radius; 3 Nov 2026,
// when Developers shrank to 42 m a fraction of the road left a 20 m gap), then alternate sides every 13 m, facing the
// road; each slot is flattened.
export const builderSlots = [];
function placeBuilderSlots(stops) {
  const r = roads.find((x) => x.kind === "spoke" && x.to === "developers");
  if (!r) return [];
  return stops.filter((s) => s.row === "builders").map((stop, i) => {
    const t = 1 - (8 + i * 13) / r.len;
    const p = r.curve.getPointAt(t), tan = r.curve.getTangentAt(t);
    const side = i % 2 ? 1 : -1;
    const nx = -tan.z * side, nz = tan.x * side; // away from the road
    const off = ROAD_HALF + 9;
    return { key: stop.key, x: p.x + nx * off, z: p.z + nz * off, face: [p.x, p.z] };
  });
}

// ── Tracks: the raceways, and the one active for racing ───────────────
// One record per configured track (configureTerrain): the resolved Track (track-math.js), its road's index (-1 in a world
// without one), roadS0 (the track's s at the road's first point: 0 unless `start` is elsewhere), its infield polygon, its
// crest (`lifts[0]`), whether any stretch is tarmac, and `inlets`, the waters index range [first, end) of its own inlets.
// Geometry (heights, tarmac, raceway) reads the record of the road roadInfo finds, or the polygon that holds the point, so
// every track shapes the ground at once. Race state (trackDef, raceGates, trackPts, ...) is the active track's.
let recs = [], roadTrack = []; // roadTrack[road index]: that road's record, or undefined for any other road
const trackList = []; // the configured tracks, in order (filled in place)
let hasRaceway = false; // some track has a road: false in a world with none, so inRaceway costs nothing there
// A disc round each track with a tarmac stretch, out to roadInfo's reach past its farthest point: outside them all onTarmac and
// besideTarmac answer false without a road search, so they cost nothing on RealFi (no tarmac) and in the districts
let tarmacZones = [];
const nearTarmac = (x, z) => {
  for (let i = 0; i < tarmacZones.length; i++) { const t = tarmacZones[i]; if ((x - t.x) ** 2 + (z - t.z) ** 2 < t.r2) return true; }
  return false;
};
function tarmacZone(t) {
  const x = t.pts.reduce((a, p) => a + p[0], 0) / t.pts.length, z = t.pts.reduce((a, p) => a + p[1], 0) / t.pts.length;
  const r = Math.max(...t.pts.map((p) => Math.hypot(p[0] - x, p[1] - z))) + 26 + 1; // 26: roadInfo's default reach
  return { x, z, r2: r * r };
}
let track = null; // the active Track, or null in a world with no timed track
export const trackDef = () => track;
export const tracks = () => trackList;
const recOf = (id) => recs.find((r) => r.track.id === id) ?? null;
// A point `s` metres along the active track: position, unit forward and right (right of travel). No track: the origin, facing -z.
export function trackAt(s) {
  if (!track) return { x: 0, z: 0, fx: 0, fz: -1, rx: 1, rz: 0 };
  return track.at(s);
}
// The active track's centreline polyline sampled at even spacing (s = 0 is the start line)
export let trackPts = [], trackCum = [], trackLen = 0, TRACK_HALF = 0;
// Gate 0 is the start/finish line, then each checkpoint in order. A gate is a segment across the
// track, a little wider than it, so cutting across grass beside it doesn't count. GATE_HALF is the default
// half-width; a gate's own `w` (from a per-gate `half` in the track definition) is what counts.
export let GATE_HALF = 0;
export const raceGates = [];
// Each gate keeps its own half-width (a per-gate `half` in the definition); s is rounded as track.checkpoints has it
const gateList = (t) => t.gates.map((g) => { const s = Math.round(g.s); return { i: g.i, s, ...t.at(s), w: g.w }; });
/** A track's gates in raceGates' shape (a new list), or null for an id not configured. */
export function gatesOf(id) {
  const rec = recOf(id);
  return rec ? gateList(rec.track) : null;
}
// The race-facing state, refilled in place for `rec` (null: no track)
function activate(rec) {
  track = rec ? rec.track : null;
  trackPts = track ? track.pts : [];
  trackCum = track ? track.cum : [];
  trackLen = track ? track.len : 0;
  TRACK_HALF = track ? track.half : 0;
  GATE_HALF = track ? track.half + 1.5 : 0;
  raceGates.splice(0, raceGates.length, ...(track ? gateList(track) : []));
}
/** Makes the track `id` the one raced: raceGates, trackPts, trackCum, trackLen, TRACK_HALF, GATE_HALF and trackDef(). False,
 * and nothing changes, for an id not configured. */
export function setActiveTrack(id) {
  const rec = recOf(id);
  if (!rec) return false;
  activate(rec);
  return true;
}
const inPoly = (poly, x, z) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
/** The id of the track whose raceway holds the point (on or within 30 m of its road, or anywhere in its infield), or null. */
export function racewayOf(x, z) {
  if (!hasRaceway) return null;
  for (const rec of recs) if (rec.road >= 0 && inPoly(rec.poly, x, z)) return rec.track.id;
  const info = roadInfo(x, z, 30), rec = roadTrack[info.road];
  return rec && info.d < 30 ? rec.track.id : null;
}
// Inside any track's raceway
export const inRaceway = (x, z) => racewayOf(x, z) !== null;
/** The name of the track whose raceway holds the point (racewayOf), or null. */
export const racewayName = (x, z) => { const id = racewayOf(x, z); return id === null ? null : recOf(id).track.name; };
/** racewayName for a visitor `flags` ({ local, search }) may not see a hidden track's name to: null there (track-math.js shownTrackName). */
export const shownRacewayName = (x, z, flags) => shownTrackName(racewayOf(x, z), tracks(), flags);
/** The name of the configured track `id`, or null. */
export const trackName = (id) => recOf(id)?.track.name ?? null;
// How much a point counts as raceway for the car's grass rule: 1 on or inside one, 0 in open country, and a
// 10 m fade past the 30 m margin so the top speed changes on a slope rather than at an invisible line.
export const RACEWAY_FADE = 10;
export function racewayWeight(x, z) {
  if (!hasRaceway) return 0;
  if (inRaceway(x, z)) return 1;
  const info = roadInfo(x, z, 30 + RACEWAY_FADE);
  if (!roadTrack[info.road]) return 0;
  return Math.max(0, Math.min(1, (30 + RACEWAY_FADE - info.d) / RACEWAY_FADE));
}
// Distance to the nearest point of one track (the active one by default; for skipping it when far away). Infinity for none.
export function trackDistance(x, z, id = track?.id) {
  const rec = recOf(id);
  if (!rec) return Infinity;
  let best = Infinity;
  for (let i = 0; i < rec.poly.length; i += 4) best = Math.min(best, Math.hypot(x - rec.poly[i][0], z - rec.poly[i][1]));
  return best;
}
// A gentle crest along the far side of a track: metres of lift at `s` along it, from its first lift (the hub's:
// { from: 330, to: 425, height: 2.2 }, over the S-bend), or none
const crest = (c, s) => (s <= c.from || s >= c.to ? 0 : c.height * 0.5 * (1 - Math.cos(((s - c.from) / (c.to - c.from)) * Math.PI * 2)));
// A track road's parameter runs from its points[0]; the track's own arc length runs from its `start`.
// These two convert between them (metres, wrapped to a lap); rec.roadS0 is the offset, 0 on the hub.
const wrapLap = (len, s) => (s >= 0 && s < len ? s : ((s % len) + len) % len); // in range: untouched, so the hub's s stay exact
const trackS = (rec, roadS) => wrapLap(rec.track.len, rec.roadS0 + roadS);
const roadS = (rec, sT) => wrapLap(rec.track.len, sT - rec.roadS0);
// The hillsides of the profiled tracks (Lagoon v3): added wherever their grids reach, whichever road is nearest, so the
// ground between two pieces of road is one slope. No profiled track, no cost.
let hillRecs = [];
const lapSamples = (t) => { const n = Math.round(t.len); return Array.from({ length: n }, (_, i) => { const p = t.at((i * t.len) / n); return [p.x, p.z]; }); };
function hillLift(x, z) {
  let h = 0;
  for (let i = 0; i < hillRecs.length; i++) h += hillRecs[i].hill.lift(x, z);
  return h;
}
/** The hillside of track `id` ({ lift(x, z), bounds, cells }), or null when it has no profile or is not configured. */
export const hillOf = (id) => recs.find((r) => r.track.id === id)?.hill ?? null;
function trackLift(info) {
  const rec = roadTrack[info.road];
  if (!rec || !rec.crest.height) return 0;
  // The road's t runs from points[0]; the crest is placed in the track's own arc length, which starts at its `start`
  return crest(rec.crest, trackS(rec, info.t * roads[rec.road].len)) * (1 - smooth(rec.track.half + 3, 22, info.d));
}
// Under a deck the ground is the under arm's: at the crossing roadInfo may find the over arm's centreline, so the lift there is
// the deck track's crest at its under pass (the footprint lies within its half + 3.5 m, so unfaded); any other road's as usual
function deckLift(dk, info) {
  const rec = roadTrack[info.road];
  if (!rec || rec.track.id !== dk.track) return trackLift(info);
  return rec.crest.height ? crest(rec.crest, dk.sUnder) : 0;
}

// ── Bridge decks (a track that crosses itself, overpass-math.js) ─────────
// Each configured track's deck in world coordinates (a resolved track's points are already in the world, its frame applied,
// so deckOf gives a world deck that deckLocal, onFootprint and embankmentShare read with world x, z), with `track` its
// track's id, and `reach`, the distance from its centre past which neither the deck nor its embankments shape anything.
// On a world deck `deckY` is the deck's ABSOLUTE top: the level-0 ground at its centre plus bridge.height, fixed when the
// terrain is configured, so the deck is flat and the clear height at its centre is exactly bridge.height on any ground.
// On a footprint the ground has two levels: 1 the deck, 0 the under arm's ground. Off every footprint there is one, and
// with no deck (the hub) nothing here is ever reached.
export const decks = [];
const inReach = (dk, x, z) => { const dx = x - dk.x, dz = z - dk.z; return dx * dx + dz * dz <= dk.reach * dk.reach; };
export function deckAt(x, z) {
  for (let i = 0; i < decks.length; i++) { const dk = decks[i]; if (inReach(dk, x, z) && onFootprint(dk, x, z)) return dk; }
  return null;
}
// The level for a car set down at (x, z) (car.js s.level): 0 off every footprint; on one, the arm the lap distance `s` is on
// (armLevel: 1 within the deck's span plus run of its over pass), or 0 when the caller gives no lap distance.
export function placeLevel(x, z, s) {
  const dk = decks.length ? deckAt(x, z) : null;
  return dk && s !== undefined ? armLevel(dk, s, recOf(dk.track).track.len) : 0;
}
// The level a car off every footprint meets colliders on (build.js collidersNear): 1 on the upper half of an embankment, where
// a deck's parapets run on past it and its piers stand just below its end, else 0. On a footprint it is the car's own level.
export function bankLevel(x, z) {
  for (let i = 0; i < decks.length; i++) { const dk = decks[i]; if (inReach(dk, x, z) && embankmentShare(dk, x, z) > 0.5) return 1; }
  return 0;
}
// Each track's world deck, its top set from the ground under its centre (after everything else that shapes the ground), and
// `arms`: for the under arm [0] and the over arm [1], the indices of its road's segments within ARM_SPAN of the crossing
function placeDecks() {
  const list = recs.flatMap((rec) => { const d = deckOf(rec.track); return d ? [{ ...d, track: rec.track.id, reach: Math.hypot(d.halfLen + d.run, d.halfW + 5) }] : []; });
  for (const dk of list) dk.arms = [dk.sUnder, dk.sOver].map((s) => armSegments(recOf(dk.track), s));
  decks.splice(0, decks.length, ...list); // embankmentShare is 0 at a deck's own centre, so its height there is the ground's
  for (const dk of list) dk.deckY += groundHeight(dk.x, dk.z, 0);
}

// ── The right arm at a crossing ───────────────────────────────────────────
// At a deck the nearest piece of track (roadInfo) may be either arm. trackInfo gives the one a car at (x, z) is on: on the
// footprint by its level (1 the over arm, anything else the under arm), on an embankment the over arm (the car's level is 0
// there, but the raised road is the over arm's), beside the deck (within its side slopes' 5 m) the under arm, whose ground it
// is. Anywhere else, and where roadInfo's nearest road is another road or already the right arm, it is roadInfo's answer.
// With no deck in the world it is roadInfo with one length check. On a deck the returned object may be a shared scratch
// one (no allocation per frame): read it at once.
const ARM_SPAN = 40; // metres of an arm's centreline either side of its pass that it is projected onto
function armSegments(rec, sTrack) {
  const r = roads[rec.road], from = roadS(rec, sTrack - ARM_SPAN), span = 2 * ARM_SPAN, out = [];
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = wrapLap(r.len, r.cum[i] - from), b = a + (r.cum[i + 1] - r.cum[i]);
    if (a <= span || b >= r.len) out.push(i); // starts within the window, or wraps into it
  }
  return out;
}
const ARM = { d: Infinity, road: -1, t: 0, tx: 0, tz: 1, half: ROAD_HALF };
// The nearest point of the deck's arm `arm` (0 under, 1 over), as roadInfo gives it, in ARM
function armInfo(dk, arm, x, z) {
  const rec = recOf(dk.track), r = roads[rec.road], segs = dk.arms[arm];
  let bd = Infinity;
  for (let k = 0; k < segs.length; k++) {
    const i = segs[k], [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const d = Math.hypot(x - (ax + vx * u), z - (az + vz * u));
    if (d < bd) { const l = Math.sqrt(l2); bd = d; ARM.d = d; ARM.road = rec.road; ARM.t = (r.cum[i] + l * u) / r.len; ARM.tx = vx / l; ARM.tz = vz / l; ARM.half = r.half; }
  }
  return ARM;
}
// Which arm of deck `dk` (x, z) belongs to (0 under, 1 over), or -1 when the point is not one a deck decides
function armOf(dk, x, z, level) {
  const dx = x - dk.x, dz = z - dk.z, fx = Math.sin(dk.yaw), fz = Math.cos(dk.yaw);
  const u = Math.abs(dx * fx + dz * fz), v = Math.abs(-dx * fz + dz * fx);
  if (u <= dk.halfLen) return v <= dk.halfW ? (level === 1 ? 1 : 0) : v <= dk.halfW + 5 ? 0 : -1; // the footprint; beside it
  return u - dk.halfLen < dk.run && v < dk.halfW + 5 ? 1 : -1; // the embankment (embankmentShare > 0)
}
const lapGap = (a, b, len) => Math.abs(wrapLap(len, a - b + len / 2) - len / 2);
export function trackInfo(x, z, level) {
  const info = roadInfo(x, z);
  if (decks.length === 0) return info;
  for (let i = 0; i < decks.length; i++) {
    const dk = decks[i];
    if (!inReach(dk, x, z)) continue;
    const rec = roadTrack[info.road];
    if (!rec || rec.track.id !== dk.track) return info; // another road is nearer than either arm
    const arm = armOf(dk, x, z, level);
    if (arm < 0) return info;
    const s = trackS(rec, info.t * roads[rec.road].len), len = rec.track.len;
    const onArm = lapGap(s, dk.sOver, len) < lapGap(s, dk.sUnder, len) ? 1 : 0; // the arm roadInfo found
    return onArm === arm ? info : armInfo(dk, arm, x, z);
  }
  return info;
}
/** Lap distance (metres from the start line) of the nearest point of the track nearest (x, z), on the arm a car on `level` is
 * on at a crossing (trackInfo); null when the nearest road within roadInfo's reach is not a track's. */
export function lapDistance(x, z, level) {
  const info = trackInfo(x, z, level), rec = roadTrack[info.road];
  return rec ? trackS(rec, info.t * roads[rec.road].len) : null;
}

// ── Height field ───────────────────────────────────────────────────────
const plazas = [];
const flats = []; // cfg.flats: level ground for a stop that stands outside any plaza (content.js FLATS): a disc { x, z, r }, or with x2, z2 a strip r m either side of the line between the two points
const flatD = (f, x, z) => {
  if (f.x2 == null) return Math.hypot(x - f.x, z - f.z);
  const ax = f.x2 - f.x, az = f.z2 - f.z, t = Math.max(0, Math.min(1, ((x - f.x) * ax + (z - f.z) * az) / (ax * ax + az * az)));
  return Math.hypot(x - f.x - ax * t, z - f.z - az * t);
};
/** On a levelled spot (cfg.flats), or within `pad` m of one: no tree stands there (trees.js). */
export const onFlat = (x, z, pad = 0) => flats.some((f) => flatD(f, x, z) <= f.r + pad);
function flatMask(x, z, d, half = ROAD_HALF) {
  let m = smooth(half + 2, half + 16, d);
  for (const p of plazas) {
    const dp = Math.hypot(x - p.centre[0], z - p.centre[1]) - p.radius;
    m *= smooth(1, 14, dp);
  }
  for (const b of builderSlots) m *= smooth(7, 16, Math.hypot(x - b.x, z - b.z));
  for (const j of freeJumpPads) m *= smooth(j.r, j.r + 8, Math.hypot(x - j.x, z - j.z));
  for (const f of flats) m *= smooth(f.r, f.r + 8, flatD(f, x, z));
  return m;
}
function noiseHills(x, z) {
  return (
    1.6 +
    2.0 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.038) +
    1.1 * Math.sin((x + z) * 0.07) +
    0.5 * Math.sin(x * 0.13 - z * 0.11)
  );
}
// A placed track (a venue track moved into this world, track.place) keeps the venue page's hills: within its extent + HILL_FRAME
// m of its centre (the venue bowl's `from`, entries.js) the noise is read in the track's own frame, so its infield, run-off and
// lake banks stand as they did; over the next HILL_BLEND m it blends to this world's hills. None on a world with no placed track,
// and none for a track placed with `hills: false` (Circuito Enzo: it never had a venue page, and a frame its size would move
// the hills under Token & Governance, the river and its jumps).
const HILL_FRAME = 20, HILL_BLEND = 30;
let hillFrames = [];
function hills(x, z) {
  for (let i = 0; i < hillFrames.length; i++) {
    const f = hillFrames[i], dx = x - f.ax, dz = z - f.az, r = Math.hypot(dx, dz);
    if (r >= f.to) continue;
    const own = noiseHills(dx * f.c + dz * f.s, dz * f.c - dx * f.s); // Rot(-turn): world to the venue frame
    return r <= f.from ? own : own + (noiseHills(x, z) - own) * smooth(f.from, f.to, r);
  }
  return noiseHills(x, z);
}
function hillFrame(t) {
  const [ax, az] = t.place.at, extent = Math.max(...t.pts.map(([x, z]) => Math.hypot(x - ax, z - az)));
  return { ax, az, c: Math.cos(t.place.turn), s: Math.sin(t.place.turn), from: extent + HILL_FRAME, to: extent + HILL_FRAME + HILL_BLEND };
}
function edgeRise(x, z) {
  const d = Math.hypot(x - WORLD.cx, z - WORLD.cz);
  return Math.max(0, d - (WORLD.radius - 25)) * 0.55;
}
// A venue's bowl (cfg.bowl = { from, to, height }, entries.js): the ground rises `height` m between `from` and `to` m from
// the world's centre, so the tree belt stands on a rim. Opened where water runs out through it, over BOWL_OPEN m past the
// bank (a gentler valley than the rim's notch), and the same way for any road but the track (the road home runs out into the
// belt, and its ribbon must not climb the rim; the track never reaches the bowl). The hub has none: null, and terrainHeight
// never calls this.
let bowl = null;
const BOWL_OPEN = 24, ROAD_OPEN = 18; // a road's opening is whole 18 m past its edge, inside roadInfo's 26 m reach, so it never steps
function bowlRise(x, z, info) {
  const r = Math.hypot(x - WORLD.cx, z - WORLD.cz);
  if (r <= bowl.from) return 0;
  const w = waterInfo(x, z, waterMaxHalf + BOWL_OPEN);
  const road = info.road >= 0 && roads[info.road].kind !== "track" ? smooth(2, ROAD_OPEN, info.d - info.half) : 1;
  return bowl.height * smooth(bowl.from, bowl.to, r) * smooth(2, BOWL_OPEN, w.d - w.half) * road;
}

// ── Chart Ridge ────────────────────────────────────────────────────────
// The ridge road's lift comes from the last 24 hourly closes (ridge-math.js); it is part of the one height function,
// like the Raceway's crest, so cars, ghosts and remote cars ride it for free. Flat until a series is set.
export let RIDGE_ROAD = -1;
export const RIDGE_FADE = 22; // metres from the road's edge over which the lift fades to the ground
let ridgeState = { closes: [], profile: null };
export function setRidgeSeries(closes) {
  const list = Array.isArray(closes) ? closes.map(Number).filter(Number.isFinite) : [];
  ridgeState = { closes: list, profile: list.length >= 2 && RIDGE_ROAD >= 0 ? ridgeProfile(list, roads[RIDGE_ROAD].len) : null };
}
export const ridgeSeries = () => ridgeState;
function ridgeLift(info) {
  if (info.road !== RIDGE_ROAD || !ridgeState.profile) return 0;
  return ridgeState.profile.h(info.t * roads[RIDGE_ROAD].len) * (1 - smooth(info.half + 3, info.half + RIDGE_FADE, info.d));
}
/** On the ridge road or within its fade (the band whose ground moves when a new series lands). */
export const onRidge = (x, z) => { const info = roadInfo(x, z); return info.road === RIDGE_ROAD && info.d < info.half + RIDGE_FADE; };

// ── Plaza kerb ─────────────────────────────────────────────────────────
// A 12 cm lip round each plaza's rim (furniture-math.js KERB), open where roads come in: in the height function so the
// car feels a bump leaving the cobbles (under its 25 cm allowance, never a wall). The coarse ground mesh is built
// without it (its cells are metres wide); the stone ring (furniture.js) is what you see.
const kerbGapCache = new Map();
export const kerbGapsOf = (plaza) => { let g = kerbGapCache.get(plaza.key); if (!g) { g = kerbGaps(plaza, roads); kerbGapCache.set(plaza.key, g); } return g; };
export function kerbLift(x, z, info = roadInfo(x, z)) {
  if (info.d < info.half + KERB.mouth) return 0; // on or beside a road: the mouth is open
  for (const p of plazas) {
    const dx = x - p.centre[0], dz = z - p.centre[1];
    const u = Math.abs(Math.hypot(dx, dz) - (p.radius - KERB.inset));
    if (u >= KERB.band / 2) continue;
    if (inGap(kerbGapsOf(p), Math.atan2(dz, dx))) return 0;
    return KERB.height * (1 - smooth(0, KERB.band / 2, u));
  }
  return 0;
}

// `banks` false leaves the embankments out: the land beneath them, which the coarse ground mesh draws (groundVertexHeight)
export function terrainHeight(x, z, info = roadInfo(x, z), lift = true, dk = decks.length ? deckAt(x, z) : null, banks = true) {
  const w = channelInfo(x, z, waterReach), rd = w.d;
  let flat = riverFlat(rd, w.half), open = rimOpen(rd, w.half), cut = riverChannel(rd, w.half, w.depth);
  // Where a channel meets a lake the deeper cut wins and the flattening is the stronger, so the ground stays continuous
  for (let i = 0; i < lakes.length; i++) {
    const L = lakes[i], e = lakeDistance(L, x, z);
    if (e > waterReach) continue;
    flat = Math.min(flat, lakeFlat(e)); open = Math.min(open, rimOpen(e, 0)); cut = Math.max(cut, lakeBed(e, L.depth));
  }
  const tl = hillRecs.length ? trackLift(info) + hillLift(x, z) : trackLift(info);
  if (!decks.length) return Math.max(0, hills(x, z)) * flatMask(x, z, info.d, info.half) * flat + tl + edgeRise(x, z) * open + (bowl ? bowlRise(x, z, info) : 0) - cut + (lift ? ridgeLift(info) + kerbLift(x, z, info) : 0);
  // With decks: under a footprint (dk) no lift from the over arm, and each embankment blends the ground up to its deck's top
  // (share 0 on and beside its footprint, 1 at the abutment), so an abutment always meets its deck whatever the ground
  let h = Math.max(0, hills(x, z)) * flatMask(x, z, info.d, info.half) * flat + (dk ? deckLift(dk, info) : tl) + edgeRise(x, z) * open + (bowl ? bowlRise(x, z, info) : 0) - cut + (lift ? ridgeLift(info) + kerbLift(x, z, info) : 0);
  for (let i = 0; banks && i < decks.length; i++) {
    const d = decks[i];
    if (d === dk || !inReach(d, x, z)) continue;
    const k = embankmentShare(d, x, z);
    if (k > 0) h += (d.deckY - h) * k;
  }
  return h;
}
// The one truth for where the ground is: terrain and jumps, or a bridge deck where one spans the river. On a track's deck
// footprint `level` picks the layer: 1 the deck, 0 the ground beneath it, undefined the top surface (the deck). Off every
// footprint all three are the same number.
export function groundHeight(x, z, level) {
  const info = roadInfo(x, z);
  if (!decks.length) return Math.max(terrainHeight(x, z, info) + jumpHeight(x, z), bridgeHeight(x, z, info));
  const dk = deckAt(x, z); // once, for the terrain and the level
  const base = Math.max(terrainHeight(x, z, info, true, dk) + jumpHeight(x, z), bridgeHeight(x, z, info));
  return dk && level !== 0 ? Math.max(base, dk.deckY) : base;
}
// Grass grows where the ground isn't road, plaza or river. Here, in onDirt, besideTarmac and onTarmac, `level` is the car's
// (car.js s.level): at a crossing it picks the arm (trackInfo); under a deck with none given it is the under arm's ground.
export function grassWeight(x, z, level) {
  const info = trackInfo(x, z, level);
  const w = waterInfo(x, z, 8);
  return flatMask(x, z, info.d, info.half) * smooth(w.half + 0.5, w.half + 3, w.d);
}
export const onDirt = (x, z, level) => { const info = trackInfo(x, z, level); return info.d < info.half + 0.3 || jumpHeight(x, z) > 0; };
// Nearest a tarmac stretch of a track's road (within roadInfo's reach), on it or off it: grass there steers as tarmac
// (car-math.js steerSurface). False by any track with no tarmac, as RealFi.
export function besideTarmac(x, z, level) {
  if (!nearTarmac(x, z)) return false;
  const info = trackInfo(x, z, level), rec = roadTrack[info.road];
  if (!rec || !rec.tarmac) return false;
  return surfaceAt(rec.track, trackS(rec, info.t * roads[rec.road].len)) === "tarmac";
}
// Is the point on a track's own road, on a tarmac stretch of its surface list? (False on a track with none, as RealFi.)
export function onTarmac(x, z, level) {
  if (!nearTarmac(x, z)) return false;
  const info = trackInfo(x, z, level), rec = roadTrack[info.road];
  if (!rec || !rec.tarmac || info.d >= info.half + 0.3) return false;
  return surfaceAt(rec.track, trackS(rec, info.t * roads[rec.road].len)) === "tarmac";
}
// A track's tarmac stretches (the active track's by default) in its road's own arc length (what the road mesh is built in),
// sorted by `from`; a stretch that crosses the road's start is split in two.
export function surfaceStretches(id = track?.id) {
  const rec = recOf(id);
  if (!rec) return [];
  const track = rec.track, out = [];
  for (const r of track.surface ?? []) {
    if (r.kind !== "tarmac") continue;
    // The span is kept in track metres so a stretch that wraps in the track's s, or only in the road's s, splits correctly
    const span = r.from <= r.to ? r.to - r.from : track.len - r.from + r.to, from = roadS(rec, r.from), end = from + span;
    if (end <= track.len) out.push({ from, to: end, kind: r.kind });
    else out.push({ from: 0, to: end - track.len, kind: r.kind }, { from, to: track.len, kind: r.kind });
  }
  return out.sort((a, b) => a.from - b.from);
}

// ── Meshes ─────────────────────────────────────────────────────────────
// The grass's 0..1 colour variation at a point (the ground mesh and the riverbed patch share it)
// Three scales: the original mottle a few metres across, broad meadow patches tens of metres wide, and long drifts across
// the whole world, so no hillside is one green
export const groundShade = (x, z) => {
  const mottle = Math.sin(x * 0.21 + Math.cos(z * 0.17) * 2) * Math.cos(z * 0.13);
  const patch = Math.sin(x * 0.043 + Math.sin(z * 0.031) * 1.7) * Math.cos(z * 0.052 - Math.cos(x * 0.027) * 1.3);
  const drift = Math.sin(x * 0.011 + z * 0.007 + 1.3) * Math.cos(z * 0.013 - x * 0.004);
  // Past 0 and 1 on purpose: the two grass tones are close, so the far ends of a patch run a little beyond each
  return Math.max(-0.45, Math.min(1.45, 0.5 + 0.3 * mottle + 0.55 * patch + 0.4 * drift));
};
/** What the coarse ground mesh writes at a vertex. Along the river it sits 15 cm under the analytic surface (the fine
 * riverbed patch draws the channel; this keeps the mesh from poking through between vertices). Under the ridge it is
 * built without the lift and 30 cm low: the fine ridge patch (ridge.js) draws the surface there and is rebuilt when a
 * new series lands, which this mesh never is. Under a bridge's embankment it is the land beneath, COARSE_SINK low: the fine
 * embankment patch (overpass.js) draws the embankment and its vertical end, and no coarse cell slopes up in front of it. */
export function groundVertexHeight(x, z) {
  const info = roadInfo(x, z);
  for (let i = 0; i < decks.length; i++) {
    const d = decks[i];
    if (inReach(d, x, z) && embankmentShare(d, x, z) > 0) return terrainHeight(x, z, info, true, undefined, false) - kerbLift(x, z, info) - COARSE_SINK;
  }
  if (info.road === RIDGE_ROAD && info.d < info.half + RIDGE_FADE && info.t > 0 && info.t < 1) return terrainHeight(x, z, info, false) - 0.3; // along the road only: past its ends roadInfo clamps t and the patch stops
  const w = waterInfo(x, z, waterReach), nearRiver = w.d < w.half + 3;
  return terrainHeight(x, z, info) - kerbLift(x, z, info) - (nearRiver ? 0.15 : 0); // no kerb in the coarse mesh: its cells are metres wide and would alias the lip
}
// The ground keeps its full detail only where something shapes it: the box round every road (with roadInfo's reach), every
// body of water, every placed track's hills and every plaza, GROUND_MARGIN m wider. Outside it the land is plain hills and trees, and the
// grid lines there are GROUND_COARSE times as far apart (tracks-in-world, 7 Nov: the world at 575 m doubled the ground built
// at load; the plain band past the content is about half the vertices and none of the detail).
export const GROUND_COARSE = 2, GROUND_MARGIN = 10;
export function groundDetailBox() {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  const add = (x, z, m) => { b.x0 = Math.min(b.x0, x - m); b.x1 = Math.max(b.x1, x + m); b.z0 = Math.min(b.z0, z - m); b.z1 = Math.max(b.z1, z + m); };
  for (const r of roads) for (const [x, z] of r.pts) add(x, z, r.half + 26 + GROUND_MARGIN);
  for (const w of waters) for (const [x, z] of w.pts || []) add(x, z, waterReach + GROUND_MARGIN);
  for (const f of hillFrames) add(f.ax, f.az, f.to + GROUND_MARGIN);
  // A plaza's disc; a track's district (no plaza) is its track, whose road is already in (Circuito Enzo's circle, 245 m round a
  // long thin 8, reached 140 m past the track's own box)
  for (const d of Object.values(districts())) if (d.centre && d.plaza !== false) add(d.centre[0], d.centre[1], (d.radius || 0) + GROUND_MARGIN);
  return b;
}
/** Grid lines along one axis from lo to hi: `step` m apart (or a little less) across [a, b], `coarse` times that outside,
 * every span even, the first and last lines on lo and hi exactly. */
export function groundLines(lo, hi, a, b, step, coarse = GROUND_COARSE) {
  a = Math.max(lo, Math.min(hi, a)); b = Math.max(a, Math.min(hi, b));
  const out = [];
  const span = (from, to, s) => { const n = Math.max(1, Math.ceil((to - from) / s - 1e-9)); for (let i = 0; i < n; i++) out.push(from + ((to - from) * i) / n); };
  if (a > lo) span(lo, a, step * coarse);
  if (b > a) span(a, b, step);
  if (hi > b) span(b, hi, step * coarse);
  out.push(hi);
  return out;
}
export function buildGround(segments, palette) {
  const size = WORLD.radius * 2 + 40, step = size / segments, box = groundDetailBox();
  const xs = groundLines(WORLD.cx - size / 2, WORLD.cx + size / 2, box.x0, box.x1, step);
  const zs = groundLines(WORLD.cz - size / 2, WORLD.cz + size / 2, box.z0, box.z1, step);
  // A plane with the same vertex order and triangles as before, each vertex moved onto its grid line (no map, so no UVs to fix)
  const geo = new THREE.PlaneGeometry(size, size, xs.length - 1, zs.length - 1);
  geo.rotateX(-Math.PI / 2); // row 0 lands at the plane's −z edge, column 0 at its −x edge
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, xs[i % xs.length], 0, zs[Math.floor(i / xs.length)]);
  const shade = new Float32Array(pos.count); // 0..1 variation, coloured per theme
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    // Along the river the coarse mesh sits 15 cm under the analytic surface: the fine riverbed patch (water.js) draws
    // the channel there, and this keeps the mesh from poking through it between vertices
    pos.setY(i, groundVertexHeight(x, z));
    shade[i] = groundShade(x, z);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.recolour = (p) => {
    const a = new THREE.Color(p.grassA), b = new THREE.Color(p.grassB), c = new THREE.Color();
    const col = geo.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      c.copy(a).lerp(b, shade[i]);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  };
  mesh.userData.recolour(palette);
  return mesh;
}

// Dirt texture: speckles and pebbles, two wheel ruts, and a ragged edge. The edge wanders in and out along the road (a
// wobble that tiles with the texture) and is a few texels sharp, with a darker damp band just inside it, so the road
// reads as worn into the grass, not sprayed on.
function dirtTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(c.width, c.height);
  const TAU = Math.PI * 2, ph = [0, 1, 2, 3, 4, 5].map(() => Math.random() * TAU);
  // 0..1 along the road → how far the edge sits in from the ribbon's side, as a share of its width (whole waves: it tiles)
  const wobble = (v, o) => 0.075 + 0.022 * Math.sin(v * TAU * 2 + ph[o]) + 0.016 * Math.sin(v * TAU * 5 + ph[o + 1]) + 0.01 * Math.sin(v * TAU * 11 + ph[o + 2]);
  for (let y = 0; y < c.height; y++) {
    const v = y / c.height, wl = wobble(v, 0), wr = wobble(v, 3);
    for (let x = 0; x < c.width; x++) {
      const u = x / (c.width - 1);
      const n = Math.random();
      const inFrom = Math.min(u - wl, 1 - u - wr) + (n - 0.5) * 0.006; // past the wandering edge, with a grain of noise
      const rut = Math.exp(-((u - 0.3) ** 2) / 0.002) + Math.exp(-((u - 0.7) ** 2) / 0.002);
      const damp = Math.exp(-Math.max(0, inFrom) / 0.035) * 26; // darker just inside the edge
      const pebble = n > 0.992 ? 22 : n < 0.006 ? -28 : 0;
      const tone = 200 + n * 40 - rut * 30 - damp + pebble;
      const i = (y * c.width + x) * 4;
      img.data[i] = tone;
      img.data[i + 1] = tone * 0.86;
      img.data[i + 2] = tone * 0.68;
      img.data[i + 3] = 255 * Math.max(0, Math.min(1, inFrom / 0.034));
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** One road's ribbon geometry, sat on the ground. `colourAt(s)` (metres along the road → [r, g, b]) adds a vertex
 * colour per sample pair, for a road whose dirt is tinted along its length (the ridge). `shape` (ribbonShape) is for a track
 * road with a bridge deck: its heights come from shape.heightAt and it bends at ±shape.cross m from the centreline. */
export function roadRibbon(r, colourAt = null, shape = null) {
  if (shape) return shapedRibbon(r, shape);
  {
    const n = r.pts.length;
    const cols = colourAt ? new Float32Array(n * 2 * 3) : null;
    const verts = new Float32Array(n * 2 * 3);
    const uvs = new Float32Array(n * 2 * 2);
    const idx = [];
    const w = r.half + 0.6;
    for (let i = 0; i < n; i++) {
      const [x, z] = r.pts[i];
      // A closed road's ends meet, so its neighbours wrap round (the last sample repeats the first)
      const [ax, az] = r.pts[i > 0 ? i - 1 : r.closed ? n - 2 : 0];
      const [bx, bz] = r.pts[i < n - 1 ? i + 1 : r.closed ? 1 : n - 1];
      const tx = bx - ax, tz = bz - az, l = Math.hypot(tx, tz);
      const nx = -tz / l, nz = tx / l;
      // Roads sit on the ground: flat almost everywhere, over the raceway's crest where it rises
      const lx = x + nx * w, lz = z + nz * w, qx = x - nx * w, qz = z - nz * w;
      verts.set([lx, terrainHeight(lx, lz) + 0.14, lz, qx, terrainHeight(qx, qz) + 0.14, qz], i * 6);
      const v = r.cum[i] / 8;
      uvs.set([0, v, 1, v], i * 4);
      if (cols) { const c = colourAt(r.cum[i]); cols.set([c[0], c[1], c[2], c[0], c[1], c[2]], i * 6); }
      if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    if (cols) geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }
}
// A track road at a bridge deck (Task 11b). Two things a plain ribbon gets wrong there. Across the footprint its height came
// from terrainHeight, the ground beneath the deck, so the over arm's tarmac ran under the deck and dropped down each abutment.
// And an embankment's flat top is only the deck's width (halfW, the road's half): its side slopes start inside the ribbon's
// half + 0.6, so a ribbon drawn edge to edge as one straight line sagged in the middle (0.18 m at full height, more than its
// 0.14 m lift) and the grass came through it in patches up both ramps. The shape gives each vertex its height by the arm it is
// on (heightAt, from the road metres), and each row SHAPE_COLS vertices across: its two edges and, between them, a vertex
// wherever the row crosses one of the embankment's side slopes' lines (shape.creases: where they start, every metre down
// them, where they end; a straight arm crosses only the first), the rest spread evenly, so the ribbon bends as the ground does. Same uvs across (0 to 1) as a plain ribbon: the dirt is unchanged.
const SHAPE_COLS = 9;
function shapedRibbon(r, shape) {
  const n = r.pts.length, w = r.half + 0.6, m = SHAPE_COLS;
  const verts = new Float32Array(n * m * 3), uvs = new Float32Array(n * m * 2), idx = [];
  for (let i = 0; i < n; i++) {
    const [x, z] = r.pts[i];
    const [ax, az] = r.pts[i > 0 ? i - 1 : r.closed ? n - 2 : 0];
    const [bx, bz] = r.pts[i < n - 1 ? i + 1 : r.closed ? 1 : n - 1];
    const tx = bx - ax, tz = bz - az, l = Math.hypot(tx, tz), nx = -tz / l, nz = tx / l;
    // Offsets along (nx, nz), from +w (the plain ribbon's first edge) down to -w
    const wr = (r.half > 0 && shape.width?.(x, z, r.cum[i])) || w; // a ribbon (not an edge line) stops at a parapet's inner face
    const cuts = shape.creases(x, z, nx, nz).filter((o) => Math.abs(o) < wr - 0.05).slice(0, m - 2);
    const fill = m - 2 - cuts.length, offs = [wr, ...cuts];
    for (let k = 1; k <= fill; k++) offs.push(wr - (2 * wr * k) / (fill + 1));
    offs.push(-wr);
    offs.sort((p, q) => q - p);
    for (let j = 0; j < m; j++) {
      const o = offs[j], px = x + nx * o, pz = z + nz * o;
      verts.set([px, shape.heightAt(px, pz, r.cum[i]) + 0.14, pz], (i * m + j) * 3);
      uvs.set([(w - o) / (2 * w), r.cum[i] / 8], (i * m + j) * 2);
    }
    if (i < n - 1) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + 1, c = a + m, d = c + 1; idx.push(a, b, c, b, d, c); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
/** The ribbon shape (roadRibbon) of road `i` when it is a track road with a bridge deck, else null. Its heightAt(x, z, roadS)
 * is the deck's top where the over arm (by lap distance) is within the deck's length, else terrainHeight: the embankments, and
 * the ground beneath the deck for the under arm. creases(x, z, nx, nz) gives the offsets along (nx, nz) from (x, z) where that
 * line crosses the embankments' side slope lines (|v| = halfW + 0, 1 .. 5 in the deck's frame; on the footprint too, so the
 * rows either side of an abutment have their vertices in the same places), within the deck's reach; none elsewhere.
 * bare(x, z, roadS) is true on the over arm over the parapets' run (u within halfLen + PARAPET_REACH) and ROAD_NECK m past
 * each end: there the ribbons stop at the parapets' inner faces (width(x, z, roadS), else null) and the edge lines stop
 * (roadLayers), since a layer drawn inside a parapet wins the depth test through its polygon offset seen side on (Task 13 fix
 * round 1). ROAD_NECK is the road's longest sample step, so the row where a ribbon narrows is outside the parapet. */
const ROAD_NECK = 2.5;
export function ribbonShape(i) {
  const rec = roadTrack[i], dk = rec ? decks.find((d) => d.track === rec.track.id) : null;
  if (!dk) return null;
  const len = rec.track.len, fx = Math.sin(dk.yaw), fz = Math.cos(dk.yaw);
  const SLOPE_LINES = [0, 1, 2, 3, 4, 5].flatMap((k) => [-dk.halfW - k, dk.halfW + k]); // the side slopes' creases and a line each metre down them
  return {
    creases: (x, z, nx, nz) => {
      if (!inReach(dk, x, z)) return [];
      const v0 = -(x - dk.x) * fz + (z - dk.z) * fx, dv = -nx * fz + nz * fx;
      return Math.abs(dv) < 1e-6 ? [] : SLOPE_LINES.map((c) => (c - v0) / dv);
    },
    heightAt: (x, z, roadMetres) => {
      if (armLevel(dk, trackS(rec, roadMetres), len) === 1 && Math.abs((x - dk.x) * fx + (z - dk.z) * fz) <= dk.halfLen) return dk.deckY;
      return terrainHeight(x, z);
    },
    bare: (x, z, roadMetres) => armLevel(dk, trackS(rec, roadMetres), len) === 1 && Math.abs((x - dk.x) * fx + (z - dk.z) * fz) <= dk.halfLen + PARAPET_REACH + ROAD_NECK,
    width(x, z, roadMetres) { return this.bare(x, z, roadMetres) ? dk.halfW - PARAPET_T - 0.05 : null; }, // 5 cm in: the road turns a little against the deck's axis
  };
}
// The road's layers, bottom up, and how far each is pulled toward the camera in the depth test (gl.polygonOffset): the dirt
// ribbon, a track's tarmac on the same triangles, the tarmac's edge lines, a gate's line across the road (raceway.js) 3 cm over
// it. The factor scales with a surface's depth slope, which is near nothing looking straight down: from the intro's camera
// 230 m up, where a depth step is about 4 cm, the tarmac's ends (where its triangles stop matching the dirt's) and the gates'
// lines flickered (Task 11b). The units are a constant number of depth steps, so each layer wins at any distance.
export const DECAL_OFFSET = { dirt: { factor: -2, units: 0 }, tarmac: { factor: -3, units: -4 }, line: { factor: -4, units: -8 }, gate: { factor: -4, units: -12 } };
export const decalOffset = (key) => ({ polygonOffset: true, polygonOffsetFactor: DECAL_OFFSET[key].factor, polygonOffsetUnits: DECAL_OFFSET[key].units });
export function dirtMaterial(extra = {}) {
  return new THREE.MeshLambertMaterial({ map: dirtTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, ...decalOffset("dirt"), ...extra });
}

/** Every road layer buildRoads draws, in draw order, as plain data: { road, shape, layer } with layer "dirt" (every road's
 * ribbon but the ridge's), "tarmac" (a tarmac stretch's ribbon) or "line" (one of its two edge lines), each drawn as
 * roadRibbon(road, null, shape). Pure, so node can check the layers (qa/overpass-parapet-unit.mjs). */
export function roadLayers() {
  const out = [];
  for (let i = 0; i < roads.length; i++) {
    if (roads[i].kind === "ridge") continue; // the ridge draws its own ribbon, tinted per candle (ridge.js)
    out.push({ road: roads[i], shape: ribbonShape(i), layer: "dirt" });
  }
  // Tarmac stretches on each track road: a dark ribbon and two edge lines. Nothing is made where there are none (the hub).
  for (const rec of recs) {
    const stretches = surfaceStretches(rec.track.id);
    if (!stretches.length || rec.road < 0) continue;
    const road = roads[rec.road], shape = ribbonShape(rec.road);
    for (const st of stretches) {
      const sub = sliceRoad(road, st.from, st.to);
      if (sub.pts.length < 2) continue;
      out.push({ road: sub, shape, layer: "tarmac" });
      for (const d of [road.half + 0.15, -(road.half + 0.15)]) for (const piece of clearOf(sub, shape)) out.push({ road: offsetRoad(piece, d), shape, layer: "line" });
    }
  }
  return out;
}

export function buildRoads(palette) {
  const mat = dirtMaterial();
  const group = new THREE.Group();
  const tarmacMats = [];
  let ribbonMat = null, lineMat = null; // made with the first stretch, shared by every track
  for (const { road, shape, layer } of roadLayers()) {
    if (layer !== "dirt" && !ribbonMat) {
      const mk = (key, order) => {
        const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...decalOffset(key) });
        m.userData.order = order; tarmacMats.push(m); return m;
      };
      ribbonMat = mk("tarmac", 2); lineMat = mk("line", 3);
      ribbonMat.userData.key = "tarmac"; lineMat.userData.key = "tarmacLine";
    }
    const m = new THREE.Mesh(roadRibbon(road, null, shape), layer === "dirt" ? mat : layer === "tarmac" ? ribbonMat : lineMat);
    m.receiveShadow = true;
    m.renderOrder = layer === "dirt" ? 1 : layer === "tarmac" ? 2 : 3;
    group.add(m);
  }
  group.userData.recolour = (p) => { mat.color.set(p.dirt); for (const m of tarmacMats) m.color.set(p[m.userData.key]); };
  group.userData.recolour(palette);
  return group;
}

// A stretch's runs of samples off a shape's bare stretch (ribbonShape bare: the over arm along its parapets), each a road of two
// samples or more; the whole stretch where there is no shape
function clearOf(sub, shape) {
  if (!shape) return [sub];
  const out = [];
  let cur = null;
  sub.pts.forEach((p, i) => {
    if (shape.bare(p[0], p[1], sub.cum[i])) { cur = null; return; }
    if (!cur) out.push((cur = { pts: [], cum: [], half: sub.half, closed: false }));
    cur.pts.push(p); cur.cum.push(sub.cum[i]);
  });
  return out.filter((r) => r.pts.length >= 2);
}

// The part of a road between two arc lengths, as a road of its own (end points interpolated)
function sliceRoad(r, from, to) {
  const pts = [], cum = [];
  const at = (i, s) => { const k = (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1); return [r.pts[i][0] + (r.pts[i + 1][0] - r.pts[i][0]) * k, r.pts[i][1] + (r.pts[i + 1][1] - r.pts[i][1]) * k]; };
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.cum[i], b = r.cum[i + 1];
    if (b <= from || a >= to) continue;
    if (!pts.length) { pts.push(at(i, Math.max(a, from))); cum.push(Math.max(a, from)); }
    if (b < to) { pts.push(r.pts[i + 1]); cum.push(b); } else { pts.push(at(i, to)); cum.push(to); }
  }
  return { pts, cum, half: r.half, closed: false };
}
// A road's samples shifted sideways by `d` metres (left of travel positive), as a 0.3 m line
function offsetRoad(r, d) {
  const n = r.pts.length;
  const pts = r.pts.map(([x, z], i) => {
    const [ax, az] = r.pts[Math.max(0, i - 1)], [bx, bz] = r.pts[Math.min(n - 1, i + 1)];
    const tx = bx - ax, tz = bz - az, l = Math.hypot(tx, tz) || 1;
    return [x - (tz / l) * d, z + (tx / l) * d];
  });
  return { pts, cum: r.cum, half: -0.45, closed: false };
}

// Kicker: sampled from jumpHeight so the mesh matches the physics exactly
export function buildJumps(palette) {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial();
  const side = new THREE.MeshLambertMaterial();
  for (const j of jumps) {
    const steps = 16;
    const pos = [];
    const P = (u, v, y) => {
      const x = j.ox + j.fx * u + j.rx * v, z = j.oz + j.fz * u + j.rz * v;
      return [x, y + terrainHeight(x, z), z];
    };
    const hw = j.width / 2;
    const top = [];
    for (let s = 0; s <= steps; s++) {
      const u = (s / steps) * j.length;
      const y = j.height * Math.pow(u / j.length, 1.35) + 0.16;
      top.push([u, y]);
    }
    const tri = (a, b, c) => pos.push(...a, ...b, ...c);
    for (let s = 0; s < steps; s++) {
      const [u0, y0] = top[s], [u1, y1] = top[s + 1];
      // top surface
      tri(P(u0, -hw, y0), P(u1, -hw, y1), P(u1, hw, y1));
      tri(P(u0, -hw, y0), P(u1, hw, y1), P(u0, hw, y0));
    }
    const sidePos = [];
    const stri = (a, b, c) => sidePos.push(...a, ...b, ...c);
    for (let s = 0; s < steps; s++) {
      const [u0, y0] = top[s], [u1, y1] = top[s + 1];
      for (const v of [-hw, hw]) {
        stri(P(u0, v, 0), P(u1, v, 0), P(u1, v, y1));
        stri(P(u0, v, 0), P(u1, v, y1), P(u0, v, y0));
      }
    }
    // back face
    const L = j.length, H = j.height + 0.16;
    stri(P(L, -hw, 0), P(L, hw, 0), P(L, hw, H));
    stri(P(L, -hw, 0), P(L, hw, H), P(L, -hw, H));
    const g1 = new THREE.BufferGeometry();
    g1.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g1.computeVertexNormals();
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute("position", new THREE.Float32BufferAttribute(sidePos, 3));
    g2.computeVertexNormals();
    const m1 = new THREE.Mesh(g1, mat);
    const m2 = new THREE.Mesh(g2, side);
    m1.material.side = THREE.DoubleSide;
    m2.material.side = THREE.DoubleSide;
    for (const m of [m1, m2]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  }
  group.userData.recolour = (p) => { mat.color.set(p.dirtTop); side.color.set(p.dirtSide); };
  group.userData.recolour(palette);
  return group;
}

// The plazas' cobble material, for paving that is not a plaza's own disc (build.js: the forecourt and path at Circuito Enzo's
// stop). Null until buildPlazas has run; it follows the theme with the plazas.
let cobbleMat = null;
export const cobbleMaterial = () => cobbleMat;
export function buildPlazas(palette) {
  const group = new THREE.Group();
  // Cobbled: one seamless sett tile repeated in world metres, with a relief map so the sun picks out the joints
  const cobbles = createCobbles(palette);
  const mat = new THREE.MeshStandardMaterial({ map: cobbles.map, bumpMap: cobbles.bump, bumpScale: 0.06, roughness: 0.95, metalness: 0 });
  cobbleMat = mat;
  for (const d of plazas) {
    const geo = new THREE.CircleGeometry(d.radius, 72);
    metreUVs(geo);
    const disc = new THREE.Mesh(geo, mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(d.centre[0], 0.08, d.centre[1]);
    disc.receiveShadow = true;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(d.radius - 0.5, d.radius, 96),
      new THREE.MeshBasicMaterial({ color: tint(d.colour) }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(d.centre[0], 0.12, d.centre[1]);
    ring.userData.colour = d.colour;
    group.add(disc, ring);
  }
  group.userData.recolour = (p) => {
    cobbles.repaint(p);
    group.children.forEach((c) => c.userData.colour && c.material.color.set(tint(c.userData.colour)));
  };
  group.userData.recolour(palette);
  return group;
}

// ── Configuration ──────────────────────────────────────────────────────
// cfg = { world: { cx, cz, radius }, roads, jumps, waters: [river-shaped bodies], tracks: resolved Track[], districts, stops,
// bowl?: { from, to, height } }. `track: Track | null` still works, as `tracks: [track]` (lapsim, the venue entry, older tests),
// and wins over `tracks` when both are given.
// A road of kind "track" names its track (`track: id`, bindRoads). Each track's water list adds an inlet per entry and a lake per entry of
// kind "lake". The first track is active after configuration (setActiveTrack).
// Rebuilds every per-world value in place: objects and arrays keep their identity (importers hold them), scalars read
// by name are reassigned, and the caches are rebuilt or cleared so the old world never answers.
let config = null;
export const terrainConfig = () => config;
// The configured world's districts and stops, read at call time (a venue has none; the hub has content.js's)
export const districts = () => config.districts ?? {};
export const stops = () => config.stops ?? [];
// Each track's road index. A road of kind "track" names its track (`track: id`); every track then needs exactly one road and
// every named road a track, or this throws, so no track can take another's road. Only when no track road names one (older
// configs), or for the older single `cfg.track` (which replaces the world's own track, as `{ ...hubConfig, track }` does),
// does the n-th track road go to the n-th track, and a track past the last road has none (-1).
function bindRoads(list, byOrder) {
  const trackRoads = roads.flatMap((r, i) => (r.kind === "track" ? [i] : []));
  if (byOrder || !trackRoads.some((i) => roads[i].track != null)) return list.map((t, k) => trackRoads[k] ?? -1);
  const ids = new Set(list.map((t) => t.id));
  for (const i of trackRoads) if (!ids.has(roads[i].track)) throw new Error(`configureTerrain: road ${i} is a track road for no track ${roads[i].track}`);
  return list.map((t) => {
    const own = trackRoads.filter((i) => roads[i].track === t.id);
    if (own.length > 1) throw new Error(`configureTerrain: two roads (${own.join(", ")}) claim track ${t.id}`);
    if (!own.length) throw new Error(`configureTerrain: track ${t.id} has no road`);
    return own[0];
  });
}
export function configureTerrain(cfg) {
  config = cfg;
  Object.assign(WORLD, cfg.world);
  roads.splice(0, roads.length, ...cfg.roads.map(sampled));
  grid = bucket(roads);
  RIDGE_ROAD = roads.findIndex((r) => r.kind === "ridge");

  // `track` wins when given, so `{ ...hubConfig, track }` (older tests) is that one track; `track: null` is none
  const list = cfg.track !== undefined ? (cfg.track ? [cfg.track] : []) : cfg.tracks ?? [];
  const road = bindRoads(list, cfg.track !== undefined);
  recs = list.map((t, k) => {
    const ri = road[k];
    return { track: t, road: ri, roadS0: ri >= 0 ? t.sOf(roads[ri].pts[0]) : 0, poly: t.pts, crest: t.lifts?.[0] ?? { height: 0 }, tarmac: !!t.surface?.some((r) => r.kind === "tarmac"), inlets: [0, 0] };
  });
  roadTrack = [];
  for (const rec of recs) if (rec.road >= 0) roadTrack[rec.road] = rec;
  trackList.splice(0, trackList.length, ...list);
  hasRaceway = recs.some((r) => r.road >= 0);
  tarmacZones = recs.filter((r) => r.tarmac).map((r) => tarmacZone(r.track));

  const bodies = (cfg.waters || []).filter((b) => b.points?.length >= 2);
  const inlets = [];
  for (const rec of recs) { // each track's inlets in turn, after the world's own bodies; an inlet is cut and levelled like the hub river
    const own = (rec.track.water || []).filter((w) => w.kind !== "lake").map((w) => inletBody(rec.track, w, HUB_RIVER));
    rec.inlets = [bodies.length + inlets.length, bodies.length + inlets.length + own.length];
    inlets.push(...own);
  }
  const channels = [...bodies, ...inlets].map((b) => ({ fords: [], bridges: true, ...sampled(b) }));
  const lakeList = recs.flatMap((rec) => (rec.track.water || []).filter((w) => w.kind === "lake").map((w) => lakeBody(rec.track, w, HUB_RIVER))).map((L, i) => ({ ...L, body: channels.length + i }));
  waters.splice(0, waters.length, ...channels, ...lakeList); // lakes last: waters[0] is river-shaped whenever there is one
  lakes = lakeList;
  river = channels[0] ?? NO_RIVER;
  waterGrid = bucket(channels);
  waterMaxHalf = waters.reduce((m, w) => Math.max(m, w.half), 0);
  waterReach = Math.max(20, waterMaxHalf + 10);
  waterBoxes = waters.map((w) => {
    if (w.kind === "lake") { const r = Math.max(w.rx, w.ry); return [w.cx - r, w.cz - r, w.cx + r, w.cz + r]; }
    const xs = w.pts.map((q) => q[0] ?? q.x), zs = w.pts.map((q) => q[1] ?? q.z);
    return [Math.min(...xs) - w.half, Math.min(...zs) - w.half, Math.max(...xs) + w.half, Math.max(...zs) + w.half];
  });
  // A track with a profile lifts its ground as one hillside (hill-math.js), built once the water is known: no lift over it.
  // nearWater first, so the full probe runs only inside a water body's box (it was most of the hub's load time, 18 Dec)
  const overWater = (x, z) => { if (!nearWater(x, z, 2)) return false; const w = waterInfo(x, z, 2); return w.d < w.half; };
  for (const rec of recs) rec.hill = rec.track.profile?.length ? buildHill({ pts: lapSamples(rec.track), len: rec.track.len, half: rec.track.half, profile: rec.track.profile, water: [overWater] }) : null;
  hillRecs = recs.filter((r) => r.hill);
  WATER_LEVEL = waters[0]?.level ?? 0;
  crossings.splice(0, crossings.length, ...findCrossings());
  decks.length = 0; // the old world's decks shape nothing while this one is built; placeDecks fills them last

  // Each track's ramps are given in track s; placeJump measures road s from points[0]
  const ramps = recs.flatMap((rec) => (rec.road < 0 ? [] : (rec.track.ramps || []).map(({ s, side, length, height, width }) =>
    waterJump(placeJump({ road: rec.road, s: roadS(rec, s), side, length, height, width }), s, rec))));
  jumps.splice(0, jumps.length, ...(cfg.jumps || []).map(placeJump), ...ramps);
  freeJumpPads.splice(0, freeJumpPads.length, ...jumps.filter((j) => j.road == null).map(freeJumpPad));
  builderSlots.splice(0, builderSlots.length, ...placeBuilderSlots(cfg.stops || []));
  flats.splice(0, flats.length, ...(cfg.flats || []));
  plazas.splice(0, plazas.length, ...Object.values(cfg.districts || {}).filter((d) => d.plaza !== false));

  for (const rec of recs) {
    if (rec.road < 0) continue;
    const drift = Math.abs(roads[rec.road].len - rec.track.len);
    if (drift > 0.5) console.warn(`[eco] raceway: the road is ${roads[rec.road].len.toFixed(1)} m but ${rec.track.id}'s lap is ${rec.track.len.toFixed(1)} m`);
  }
  activate(recs[0] ?? null);
  bowl = cfg.bowl?.height ? cfg.bowl : null;
  hillFrames = list.filter((t) => t.place && t.place.hills !== false).map(hillFrame); // a track never on a venue page (Circuito Enzo) keeps this world's hills

  kerbGapCache.clear();
  setRidgeSeries(ridgeState.closes); // the profile is scaled to the ridge road's length
  placeDecks();
}
// The world's radius: 395 m (the districts and RealFi), or more for a placed track: its farthest point from HQ plus
// TRACK_MARGIN (the edge rise starts 25 m inside the radius, so the track and 15 m either side stay off it), rounded up to 5 m
const HUB_RADIUS = 395, TRACK_MARGIN = 45;
export function worldRadiusFor(tracks) {
  let r = HUB_RADIUS;
  for (const t of tracks) if (t.place) r = Math.max(r, Math.ceil((Math.max(...t.pts.map(([x, z]) => Math.hypot(x, z))) + TRACK_MARGIN) / 5) * 5);
  return r;
}
// The hub, from content.js: one config object, so terrainConfig() === hubConfig() says the hub is what is configured.
// A track's stop is in its list only where the track is shown: localhost, or ?<slug>=1 (track-math.js visitorFlags and isHidden, the
// rule the signs and the Map use). Read once at load, as the world is built once.
// The hub's radius never comes in below 575 m, the Lagoon v2's (17 Dec 2026): v3 is smaller, and Circuito Enzo's run-off, its
// hoarding, the trees, the edge rise and the world room's pose bound were all set inside 575 m
export const HUB_MIN_RADIUS = 575;
const HUB = { world: { cx: 0, cz: 0, radius: Math.max(HUB_MIN_RADIUS, worldRadiusFor(TRACKS.map((t) => t.track))) }, roads: ROADS, jumps: JUMPS, waters: WATERS, tracks: TRACKS.map((t) => t.track), districts: DISTRICTS, flats: FLATS, stops: shownStops(STOPS, TRACKS, visitorFlags()) };
export const hubConfig = () => HUB;
configureTerrain(HUB);
