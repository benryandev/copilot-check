// A hoarding round a track that has not opened (Ben, 12 Nov 2026): where its panels stand. Pure maths: no scene objects, no DOM.
// The line is the track's convex hull pushed out `offset` m, so every part of the track is inside it. It is cut where the road
// to the track crosses it, and the two cut ends run to the gate's posts, so the only break in the line is the gate itself, which
// is solid too (build.js). The panels are the equal steps of that line.

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The convex hull of [x, z] points, anticlockwise in (x, z), no repeated end point. */
export function hullOf(points) {
  const P = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up.at(-2), up.at(-1), p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** A convex polygon (anticlockwise) pushed out `offset` m, its corners rounded in steps of at most `arc` radians. Closed: the
 * first point is not repeated. */
export function offsetHull(hull, offset, arc = Math.PI / 18) {
  const n = hull.length, out = [];
  const normal = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); return [dz / l, -dx / l]; }; // outward of an anticlockwise edge
  for (let i = 0; i < n; i++) {
    const prev = hull[(i + n - 1) % n], at = hull[i], next = hull[(i + 1) % n];
    const a = normal(prev, at), b = normal(at, next);
    const a0 = Math.atan2(a[1], a[0]);
    let turn = Math.atan2(b[1], b[0]) - a0;
    while (turn < 0) turn += Math.PI * 2; // anticlockwise: the outward normal turns anticlockwise round a corner
    const steps = Math.max(1, Math.ceil(turn / arc));
    for (let k = 0; k <= steps; k++) { const th = a0 + (turn * k) / steps; out.push([at[0] + Math.cos(th) * offset, at[1] + Math.sin(th) * offset]); }
  }
  return out;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Where segment a-b meets segment c-d, as the fraction along a-b, or null. */
function meet(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** Where a road (a list of [x, z] points from its start, outside the line, to its end inside it) first crosses the closed `line`:
 * { x, z, tx, tz } with (tx, tz) the road's direction there, or null if it never does. */
export function gateSpot(line, road) {
  for (let i = 0; i + 1 < road.length; i++) {
    let best = null;
    for (let j = 0; j < line.length; j++) {
      const t = meet(road[i], road[i + 1], line[j], line[(j + 1) % line.length]);
      if (t != null && (best == null || t < best)) best = t;
    }
    if (best == null) continue;
    const dx = road[i + 1][0] - road[i][0], dz = road[i + 1][1] - road[i][1], l = Math.hypot(dx, dz);
    return { x: road[i][0] + dx * best, z: road[i][1] + dz * best, tx: dx / l, tz: dz / l };
  }
  return null;
}

/** The panels of a hoarding along the closed `line`, each about `step` m long: [{ x, z, yaw, len }], (x, z) the panel's middle,
 * yaw three's rotation.y with the panel's length along its local x, len its length. With a `gate` ({ x, z, tx, tz } from
 * gateSpot, and `half`, the half-width of the gate between its posts), the line is cut `clear` m either side of the gate's
 * spot and each cut end runs straight to the nearer post, so the gate is the only opening. */
export function hoardingPanels(line, { step = 6, gate = null, clear = 10 } = {}) {
  // Every 2 m along the line, so a long straight edge has points near the gate to cut at
  const fine = [];
  for (let i = 0; i < line.length; i++) {
    const p = line[i], q = line[(i + 1) % line.length], n = Math.max(1, Math.ceil(dist(p, q) / 2));
    for (let k = 0; k < n; k++) fine.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
  }
  line = fine;
  let path = [...line, line[0]]; // closed, as a run of points
  if (gate) {
    // Rotate the line to start at the point farthest from the gate, so the cut is never across the seam
    const far = line.reduce((m, p, i) => (dist(p, [gate.x, gate.z]) > dist(line[m], [gate.x, gate.z]) ? i : m), 0);
    const ring = [...line.slice(far), ...line.slice(0, far), line[far]];
    const near = (p) => dist(p, [gate.x, gate.z]) < clear;
    const first = ring.findIndex(near), last = ring.length - 1 - [...ring].reverse().findIndex(near);
    const posts = [-1, 1].map((sd) => [gate.x - gate.tz * sd * gate.half, gate.z + gate.tx * sd * gate.half]);
    const before = ring.slice(0, first), after = ring.slice(last + 1);
    const nearer = (p) => (dist(p, posts[0]) <= dist(p, posts[1]) ? posts[0] : posts[1]);
    const a = nearer(before.at(-1)), b = a === posts[0] ? posts[1] : posts[0];
    path = [[...before, a], [b, ...after]];
  } else path = [path];
  const panels = [];
  for (const run of path) {
    let total = 0;
    const seg = run.slice(1).map((p, i) => { const l = dist(run[i], p); total += l; return l; });
    const n = Math.max(1, Math.round(total / step)), each = total / n;
    const at = (s) => {
      let i = 0;
      while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
      const k = seg[i] ? Math.min(1, s / seg[i]) : 0;
      return [run[i][0] + (run[i + 1][0] - run[i][0]) * k, run[i][1] + (run[i + 1][1] - run[i][1]) * k];
    };
    for (let k = 0; k < n; k++) {
      const p = at(k * each), q = at((k + 1) * each), dx = q[0] - p[0], dz = q[1] - p[1];
      panels.push({ x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, yaw: Math.atan2(-dz, dx), len: Math.hypot(dx, dz) });
    }
  }
  return panels;
}
