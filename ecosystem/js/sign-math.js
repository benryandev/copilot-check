// Where a district's signpost stands and whether its arms clear the district's gate. No three.js and no DOM, so
// qa/sign-unit.mjs runs it in node and build.js (buildRoadSigns, buildArch, buildSignpost) uses the same numbers.
// Boxes are plan quads (four [x, z] corners) with a height range [y0, y1].

import { ROAD_HALF, roadInfo } from "./terrain.js";

export const GATE_GAP = 0.5; // metres an arm keeps from the gate's pillars, panel and bar, at its full length (the test's floor)
const PREFER_GAP = 1, PREFER_SHOP = 1; // the placement looks for this much from the gate and from a shop, so a spot is not chosen on the edge of the rule
// buildSignpost: an arm's board runs from 0.15 to 5.55 m out along its direction, 1.12 m tall, 0.12 m thick; the i-th arm hangs at 4.8 - 1.35 i
export const ARM = { from: 0.15, to: 5.55, h: 1.12, thick: 0.12, y: 4.8, step: 1.35 };
export const POST_Y1 = 6.1; // the post's cone tip

/** The gate (buildArch): its centre, heading and half width across the road. `back` metres before the end of the road. */
export function archFrame(road, back, start = false) {
  const t = start ? back / road.len : 1 - back / road.len;
  const p = road.curve.getPointAt(t), tan = road.curve.getTangentAt(t);
  return { x: p.x, z: p.z, ry: Math.atan2(tan.x, tan.z) + (start ? Math.PI : 0), half: road.half + 1.6 };
}
// A plan box from its centre in the gate's local frame (lx across, lz along), half sizes and a height range
function local(f, lx, lz, hx, hz, y0, y1) {
  const c = Math.cos(f.ry), s = Math.sin(f.ry);
  const at = (a, b) => [f.x + (lx + a) * c + (lz + b) * s, f.z - (lx + a) * s + (lz + b) * c];
  return { q: [at(-hx, -hz), at(hx, -hz), at(hx, hz), at(-hx, hz)], y0, y1 };
}
/** The gate's solid parts: two pillars, the panel and the bar over it. */
export function archBoxes(f) {
  const bw = f.half * 2 + 1, bh = bw * (160 / 1024);
  return [
    local(f, -f.half, 0, 0.4, 0.4, 0, 6.4), local(f, f.half, 0, 0.4, 0.4, 0, 6.4),
    local(f, 0, 0, (bw + 0.2) / 2, 0.5, 5.4 - (bh + 0.2) / 2, 5.4 + (bh + 0.2) / 2),
    local(f, 0, 0, f.half + 0.7, 0.5, 6.4, 6.7),
  ];
}
/** A signpost's arms at full length: one box each, in the direction it points. arms[i].dir is a plan direction. */
export function armBoxes(x, z, arms) {
  const shaft = { q: [[x - 0.22, z - 0.22], [x + 0.22, z - 0.22], [x + 0.22, z + 0.22], [x - 0.22, z + 0.22]], y0: 0, y1: POST_Y1 }; // the post itself
  return [shaft, ...arms.map((a, i) => {
    const l = Math.hypot(a.dir[0], a.dir[1]) || 1, dx = a.dir[0] / l, dz = a.dir[1] / l, nx = -dz, nz = dx, w = ARM.thick / 2;
    const p = (u, v) => [x + dx * u + nx * v, z + dz * u + nz * v];
    const y = ARM.y - i * ARM.step;
    return { q: [p(ARM.from, -w), p(ARM.to, -w), p(ARM.to, w), p(ARM.from, w)], y0: y - ARM.h / 2, y1: y + ARM.h / 2 };
  })];
}
// ── Plan distance between two convex quads (0 when they touch or cross) ──
const segDist = (a, b, c, d) => {
  const pd = (p, s, e) => { const vx = e[0] - s[0], vz = e[1] - s[1], l2 = vx * vx + vz * vz || 1, u = Math.max(0, Math.min(1, ((p[0] - s[0]) * vx + (p[1] - s[1]) * vz) / l2)); return Math.hypot(p[0] - s[0] - vx * u, p[1] - s[1] - vz * u); };
  return Math.min(pd(a, c, d), pd(b, c, d), pd(c, a, b), pd(d, a, b));
};
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segsCross = (a, b, c, d) => { const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d); return d1 * d2 < 0 && d3 * d4 < 0; };
const inside = (p, q) => { let s = 0; for (let i = 0; i < 4; i++) { const c = cross(q[i], q[(i + 1) % 4], p); if (c !== 0) s = s || Math.sign(c); if (c !== 0 && Math.sign(c) !== s) return false; } return true; };
export function planDistance(A, B) {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (segsCross(A[i], A[(i + 1) % 4], B[j], B[(j + 1) % 4])) return 0;
  if (inside(A[0], B) || inside(B[0], A)) return 0;
  let m = Infinity;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) m = Math.min(m, segDist(A[i], A[(i + 1) % 4], B[j], B[(j + 1) % 4]));
  return m;
}
/** Distance between two solids: the plan distance, or Infinity when their heights never meet. */
export const solidGap = (a, b) => (a.y1 < b.y0 || b.y1 < a.y0 ? Infinity : planDistance(a.q, b.q));
/** The smallest gap between any arm (or the post's shaft) and any of the other solids. */
export const minGap = (arms, others) => Math.min(Infinity, ...arms.flatMap((a) => others.map((o) => solidGap(a, o))));

/** Metres from the nearest road's edge to the nearest point of the post and its arms (negative: over a road). Arms are sampled every 0.5 m. */
export function roadEdgeGap(boxes) {
  let m = Infinity;
  boxes.forEach((b, i) => {
    const pts = i === 0 ? [[(b.q[0][0] + b.q[2][0]) / 2, (b.q[0][1] + b.q[2][1]) / 2]]
      : Array.from({ length: Math.round((ARM.to - ARM.from) / 0.5) + 1 }, (_, k) => { const u = k / Math.round((ARM.to - ARM.from) / 0.5); return [b.q[0][0] + (b.q[1][0] - b.q[0][0]) * u + (b.q[3][0] - b.q[0][0]) / 2, b.q[0][1] + (b.q[1][1] - b.q[0][1]) * u + (b.q[3][1] - b.q[0][1]) / 2]; });
    for (const [x, z] of pts) { const r = roadInfo(x, z); if (r) m = Math.min(m, r.d - r.half); }
  });
  return m;
}
export const ROAD_GAP = 0.3; // an arm keeps this far from every road's edge, in plan, so none hangs over a road a car drives

/** Row shops' footprints (shop.glb 8.4 x 7.6 m, front towards slot.face), as solids 0 to 11 m. */
export function slotBoxes(slots) {
  return slots.map((s) => {
    const dx = s.face[0] - s.x, dz = s.face[1] - s.z, l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l, nx = -fz, nz = fx;
    const p = (u, v) => [s.x + fx * u + nx * v, s.z + fz * u + nz * v];
    return { q: [p(-3.8, -4.2), p(3.8, -4.2), p(3.8, 4.2), p(-3.8, 4.2)], y0: 0, y1: 11 };
  });
}

/**
 * The signpost at a district's end of its spoke: back to HQ and along the ring roads. It starts where it always stood (the
 * verge at 5 percent from the end, 3.4 m off the road edge, on the side with no Builders' Row plot) and moves out along the
 * road and sideways, nearest first, until no arm comes within GATE_GAP of the gate or a shop's footprint. `ok(x, z)` lets
 * the caller veto a spot (the world checks buildings' clearance).
 */
export function districtPost(r, to, districts, { slots = [], roads = [], hidden = () => false, ok = () => true } = {}) {
  const gate = archBoxes(archFrame(r, to.key === "chains" ? 1 : 5));
  const shops = slotBoxes(slots);
  const side = (t, s) => {
    const p = r.curve.getPointAt(t), tan = r.curve.getTangentAt(t);
    return { x: p.x - tan.z * s, z: p.z + tan.x * s, tx: tan.x, tz: tan.z };
  };
  const t0 = 0.95, p0 = r.curve.getPointAt(t0), tn0 = r.curve.getTangentAt(t0);
  const row = slots[0] ? Math.sign((slots[0].x - p0.x) * -tn0.z + (slots[0].z - p0.z) * tn0.x) || 1 : 1; // the verge the first plot is on
  const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  const armsAt = (b) => {
    const arms = [{ text: "Strike HQ", colour: districts.hub.colour, dir: [-b.tx, -b.tz] }];
    for (const e of to.exits) {
      if (hidden(e.to)) continue;
      const n = districts[e.to];
      arms.push({ text: n.name, colour: n.colour, dir: unit(e.at[0] - b.x, e.at[1] - b.z) });
    }
    for (const l of roads) { // link roads and drives out of this district (Partners to the raceway, Perps to the Fill Yard)
      if ((l.kind !== "link" && l.kind !== "drive") || l.from !== to.key) continue;
      const n = districts[l.to];
      arms.push({ text: n.name, colour: n.colour, dir: unit(l.pts[0][0] - b.x, l.pts[0][1] - b.z) });
    }
    return arms;
  };
  // nearest the original spot first: along the road before the gate, then out sideways on the same verge
  const tries = [];
  for (const back of [0, 4, 8, 12, 16, 20, 24]) for (const off of [3.4, 5, 7, 9]) tries.push({ t: t0 - back / r.len, off });
  tries.sort((a, b) => (t0 - a.t) * r.len + a.off * 0.01 - ((t0 - b.t) * r.len + b.off * 0.01));
  const place = (c) => side(c.t, -(ROAD_HALF + c.off) * (slots[0] ? row : 1));
  let best = null;
  for (const c of tries) {
    const b = place(c);
    if (!ok(b.x, b.z)) continue;
    const arms = armsAt(b), boxes = armBoxes(b.x, b.z, arms), gg = minGap(boxes, gate), sg = minGap(boxes, shops), gap = Math.min(gg, sg);
    if (roadEdgeGap(boxes) < ROAD_GAP) continue; // an arm over a road, or the post on one
    if (gg >= PREFER_GAP && sg >= PREFER_SHOP) return { ...b, arms, gap };
    if (!best || gap > best.gap) best = { ...b, arms, gap }; // nothing reached the preferred gap: the widest one
  }
  if (best) return best;
  const b = place(tries[0]), arms = armsAt(b);
  return { ...b, arms, gap: minGap(armBoxes(b.x, b.z, arms), [...gate, ...shops]) };
}
/** The original rule alone, for the test that shows the bug: 5 percent from the end, 3.4 m off the road edge, opposite the first plot. */
export function originalPost(r, to, districts, slots = [], roads = []) {
  const p = r.curve.getPointAt(0.95), tan = r.curve.getTangentAt(0.95);
  const row = slots[0] ? Math.sign((slots[0].x - p.x) * -tan.z + (slots[0].z - p.z) * tan.x) || 1 : 1;
  const s = -(ROAD_HALF + 3.4) * (slots[0] ? row : 1);
  const b = { x: p.x - tan.z * s, z: p.z + tan.x * s, tx: tan.x, tz: tan.z };
  const arms = [{ text: "Strike HQ", colour: districts.hub.colour, dir: [-b.tx, -b.tz] }];
  for (const e of to.exits) { const n = districts[e.to], l = Math.hypot(e.at[0] - b.x, e.at[1] - b.z) || 1; arms.push({ text: n.name, colour: n.colour, dir: [(e.at[0] - b.x) / l, (e.at[1] - b.z) / l] }); }
  for (const l of roads) { if ((l.kind !== "link" && l.kind !== "drive") || l.from !== to.key) continue; const n = districts[l.to], d = Math.hypot(l.pts[0][0] - b.x, l.pts[0][1] - b.z) || 1; arms.push({ text: n.name, colour: n.colour, dir: [(l.pts[0][0] - b.x) / d, (l.pts[0][1] - b.z) / d] }); }
  return { ...b, arms };
}

/** Points along an arm where no tree may grow ({ x, z, r }): every 1.4 m of its length, 4.2 m round (trees.js treeKeepOut). */
export function keepOutPoints(x, z, dir) {
  const l = Math.hypot(dir[0], dir[1]) || 1, out = [];
  for (let u = 0; u <= 5.6; u += 1.4) out.push({ x: x + (dir[0] * u) / l, z: z + (dir[1] * u) / l, r: 4.2 });
  return out;
}
