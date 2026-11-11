// Where Circuito Enzo's trackside models stand (enzo-dress.js builds them). Pure maths: no scene objects, no DOM.
// Everything comes from the track's own data: the kerbs from its shape and surface, the rest from its `dress` field (lap
// distance `s` and offset `off`, + the track's right), so the models move with the track.
import { surfaceAt } from "./track-math.js";

// The kerbs: on tarmac, wherever the track turns tighter than `radius` m (measured over `probe` m either side), on the inside
// of the turn, run on `pad` m past either end while the tarmac lasts; a run shorter than `min` m is dropped. Across the road
// from `inner` m inside its edge to `outer` m past it (over the edge line, inside the ribbon's 0.6 m), in stripes `stripe` m
// long, `lift` m over the ground: a gate line's height (raceway.js lineAcross), over the tarmac's edge line.
export const KERB = { radius: 40, probe: 3, pad: 4, min: 6, inner: 1, outer: 0.45, stripe: 1, lift: 0.17, gate: 0.5 };
// The tower (m): body width, depth and height, its plinth, its cap; the face's size and its foot
export const TOWER = { w: 2.4, d: 1.6, h: 12, plinth: 0.6, cap: 1, faceW: 2, faceH: 10, faceY: 1.3 };
// The arch (m): its apex over the ground, the tube's radius, the feet; the banner board and its canvas, over the road, high
// enough that the chase camera (6.5 m over the car) passes under it
export const ARCH = { apex: 11, tube: 0.4, foot: 1.6, footH: 0.9, boardW: 8.8, boardH: 1.6, boardY: 7.6, boardD: 0.16 };
// A cypress's solid foot (m, half width): the foliage's foot, not just the trunk
export const CYPRESS_FOOT = 0.6;
// A kerb stops `gate` m short of a checkpoint line (raceway.js lineAcross: 1.6 m deep at the start, 0.6 at the others), which
// sits at the kerb's height with the same decal offset, so the two never overlap and shimmer (review I2). The world draws a
// line where terrain.js gatesOf puts it, its s rounded to the metre, so the gate's span covers both the exact and the rounded s
const gateSpans = (track) => (track.gates ?? []).map((g) => {
  const h = (g.i === 0 ? 0.8 : 0.3) + KERB.gate, r = Math.round(g.s);
  return [Math.min(g.s, r) - h, Math.max(g.s, r) + h];
});

const clamp1 = (v) => Math.max(-1, Math.min(1, v));
/** The kerb runs of a track: [{ from, to, side }], side the inside of the turn (+1 the track's right, -1 its left). */
export function kerbRuns(track) {
  const runs = [];
  let cur = null;
  for (let s = 0; s < Math.floor(track.len); s += 1) {
    const a = track.at(s - KERB.probe), b = track.at(s + KERB.probe), p = track.at(s);
    const turn = Math.asin(clamp1(a.fx * b.fz - a.fz * b.fx)) / (2 * KERB.probe);
    const tight = Math.abs(turn) > 1 / KERB.radius && surfaceAt(track, s) === "tarmac";
    if (!tight) { cur = null; continue; }
    const side = (b.fx - a.fx) * p.rx + (b.fz - a.fz) * p.rz > 0 ? 1 : -1;
    if (cur && cur.side === side && s - cur.to <= 1) cur.to = s;
    else runs.push((cur = { from: s, to: s, side }));
  }
  const tarmac = (s) => surfaceAt(track, s) === "tarmac";
  for (const r of runs) {
    let f = r.from, t = r.to;
    while (r.from - f < KERB.pad && tarmac(f - 0.5)) f -= 0.5;
    while (t - r.to < KERB.pad && tarmac(t + 0.5)) t += 0.5;
    r.from = f; r.to = t;
  }
  // Cut each run round any checkpoint line's span, keeping the pieces either side
  let out = runs;
  for (const [a, b] of gateSpans(track)) out = out.flatMap((r) => (b <= r.from || a >= r.to ? [r] : [{ ...r, to: Math.min(r.to, a) }, { ...r, from: Math.max(r.from, b) }]).filter((q) => q.to > q.from));
  return out.filter((r) => r.to - r.from >= KERB.min);
}

// A point `off` m to the right of the track at lap distance s, with the track's frame there
const beside = (track, s, off) => { const p = track.at(s); return { x: p.x + p.rx * off, z: p.z + p.rz * off, p }; };

/** The models' spots from track.dress: { tower: { x, z, fx, fz, rx, rz, side }, arch: { x, z, rx, rz, span }, cypress: [{ x, z }] },
 * fx, fz the track's direction there and rx, rz its right; side the tower's side of the road. Null with no dress. */
export function dressSpots(track) {
  const d = track.dress;
  if (!d) return null;
  const t = beside(track, d.tower.s, d.tower.off), a = track.at(d.arch.s);
  const cypress = [];
  for (const [from, to] of d.cypress.runs) for (let s = from; s <= to + 1e-9; s += d.cypress.step) { const c = beside(track, s, d.cypress.off); cypress.push({ x: c.x, z: c.z, s }); }
  return {
    tower: { x: t.x, z: t.z, fx: t.p.fx, fz: t.p.fz, rx: t.p.rx, rz: t.p.rz, side: Math.sign(d.tower.off) || 1 },
    arch: { x: a.x, z: a.z, rx: a.rx, rz: a.rz, span: d.arch.span },
    cypress,
  };
}

/** The tower's facing: it faces the cars coming onto the straight and turns a little towards the road. (nx, nz) is its face's
 * normal (local +z) and yaw three's rotation.y for it. `t` is dressSpots(track).tower. */
export function towerYaw(t) {
  const toRoad = -t.side, lx = -t.fx + t.rx * toRoad * 0.6, lz = -t.fz + t.rz * toRoad * 0.6, l = Math.hypot(lx, lz);
  const nx = lx / l, nz = lz / l;
  return { nx, nz, yaw: Math.atan2(nx, nz) };
}

/** The dressing's solid pieces as collider boxes ({ kind, cx, cz, hx, hz, yaw }, local x along (cos yaw, −sin yaw) as build.js
 * orientedBox), in the order enzo-dress.js makes them solid: the tower's plinth, the arch's two feet, then each cypress. The world
 * (enzo-dress.js, which adds the tower's `top`) and the lap simulator (tools/lapsim/sim.mjs) both read them. [] with no dress. */
export function dressBoxes(track) {
  const spots = dressSpots(track);
  if (!spots) return [];
  const t = spots.tower, a = spots.arch, across = Math.atan2(-a.rz, a.rx);
  return [
    { kind: "tower", cx: t.x, cz: t.z, hx: (TOWER.w + 0.8) / 2, hz: (TOWER.d + 0.8) / 2, yaw: towerYaw(t).yaw },
    ...[-1, 1].map((su) => ({ kind: "arch", cx: a.x + a.rx * su * a.span, cz: a.z + a.rz * su * a.span, hx: ARCH.foot / 2, hz: ARCH.foot / 2, yaw: across })),
    ...spots.cypress.map((c) => ({ kind: "cypress", cx: c.x, cz: c.z, hx: CYPRESS_FOOT, hz: CYPRESS_FOOT, yaw: 0 })),
  ];
}
