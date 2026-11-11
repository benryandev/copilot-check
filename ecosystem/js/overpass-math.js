// Deck geometry for a track whose centreline crosses itself (a figure 8 with a bridge). Pure maths: no scene objects, no DOM.
// Everything is in the track's own coordinates; `s` is lap distance as the resolved track measures it (from its start).

const smooth = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const wrap = (v, m) => ((v % m) + m) % m;

// The one place the sampled centreline crosses itself: { x, z, sUnder, sOver, yawOver, yawUnder, angle } or null when it never
// does. `sOver` is the pass named by track.bridge.over ("first" or "second" in lap order); yaws are the arms' directions
// (fx = sin, fz = cos); angle is the acute crossing angle in degrees. More than one crossing throws.
export function findCrossing(track) {
  const pts = track.pts, cum = track.cum, last = pts.length - 2; // pts[last + 1] repeats pts[0]
  const found = [];
  for (let i = 0; i <= last; i++) for (let j = i + 2; j <= last; j++) {
    if (i === 0 && j === last) continue; // the closing segment is next to the first
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], [cx, cz] = pts[j], [dx, dz] = pts[j + 1];
    const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
    if (Math.abs(den) < 1e-9) continue;
    const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue; // half open, so a crossing on a vertex counts once
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(dx - cx, dz - cz);
    const cos = Math.abs(((bx - ax) * (dx - cx) + (bz - az) * (dz - cz)) / (l1 * l2));
    found.push({
      x: ax + (bx - ax) * u, z: az + (bz - az) * u,
      sA: cum[i] + u * l1, sB: cum[j] + v * l2,
      yawA: Math.atan2(bx - ax, bz - az), yawB: Math.atan2(dx - cx, dz - cz),
      angle: (Math.acos(Math.min(1, cos)) * 180) / Math.PI,
    });
  }
  if (found.length > 1) throw new Error("a track may cross itself once");
  if (!found.length) return null;
  const over = track.bridge ? track.bridge.over : "second"; // with no bridge field the later pass is taken
  if (over !== "first" && over !== "second") throw new Error(`bridge.over must be "first" or "second", got ${JSON.stringify(over)}`);
  const f = found[0], overFirst = over === "first"; // pass A comes first in lap order (i < j)
  return {
    x: f.x, z: f.z, angle: f.angle,
    sOver: overFirst ? f.sA : f.sB, sUnder: overFirst ? f.sB : f.sA,
    yawOver: overFirst ? f.yawA : f.yawB, yawUnder: overFirst ? f.yawB : f.yawA,
  };
}

// The bridge deck of a track: { x, z, yaw, yawUnder, halfLen, halfW, deckY, run, sOver, sUnder }, or null when the track has no
// bridge or never crosses itself. `yaw` is the over arm's direction (yawUnder the under arm's); halfLen runs along it, halfW across. The span is the under
// road's width plus 3.5 m each side, measured along the over arm, so it grows as 1 / sin(angle); arms crossing under 60° throw.
// Here deckY is the bridge's height over the ground (terrain.js makes it a world height on its world decks).
export function deckOf(track) {
  if (!track.bridge) return null;
  const c = findCrossing(track);
  if (!c) return null;
  if (c.angle < 60) throw new Error(`the arms must cross at 60° or more (${track.id ?? "a track"} crosses at ${c.angle.toFixed(1)}°)`);
  return {
    x: c.x, z: c.z, yaw: c.yawOver, yawUnder: c.yawUnder, halfLen: (track.half + 3.5) / Math.sin((c.angle * Math.PI) / 180), halfW: track.half,
    deckY: track.bridge.height, run: track.bridge.run, sOver: c.sOver, sUnder: c.sUnder,
  };
}

// A point in the deck's frame: u along the over arm, v across it (right of travel is +v, as the track's rx, rz).
export function deckLocal(deck, x, z) {
  const dx = x - deck.x, dz = z - deck.z, fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw);
  return { u: dx * fx + dz * fz, v: -dx * fz + dz * fx };
}

// Is (x, z) on the deck itself (inside its rectangle)?
export function onFootprint(deck, x, z) {
  const { u, v } = deckLocal(deck, x, z);
  return Math.abs(u) <= deck.halfLen && Math.abs(v) <= deck.halfW;
}

// How far up the embankment (x, z) is, 0 to 1, outside the footprint: a smoothstep over `run` along the over arm from 1 at
// the abutment, and a 5 m smoothstep side slope past halfW. 0 inside the footprint and beyond the run, and 0 beside the
// deck (|u| within halfLen), where the under arm runs out from beneath it.
export function embankmentShare(deck, x, z) {
  const { u, v } = deckLocal(deck, x, z);
  if (Math.abs(u) <= deck.halfLen) return 0;
  const along = Math.abs(u) - deck.halfLen, side = Math.max(0, Math.abs(v) - deck.halfW);
  return (1 - smooth(along / deck.run)) * (1 - smooth(side / 5));
}
// Metres of embankment rise at (x, z) over flat ground: deckY of the share
export const embankment = (deck, x, z) => deck.deckY * embankmentShare(deck, x, z);

// A deck's solid boxes, as walls-math.js wallBoxes gives them ({ cx, cz, hx, hz, yaw }, local x along the over arm), each with
// the level it blocks (build.js collidersNear): two parapets on level 1, 0.35 m thick with their outer faces on the deck's
// edges, one piece each from 6 m up one embankment to 6 m up the other, so a car on the deck keeps its centre inside the
// half width less the parapet and its own radius, with no gap at the ends or corners; then four 0.9 m square piers on level 0
// under the corners, 0.6 m in from both edges, or slid in along the deck's end until they stand clear of the under arm's road
// plus 1 m (at a sharp corner of a skewed crossing the road runs close to it).
export const PARAPET_T = 0.35, PARAPET_REACH = 6; // a parapet's thickness, and how far past the footprint's ends it runs
export function deckBoxes(deck) {
  const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), yaw = deck.yaw - Math.PI / 2; // local x along (fx, fz)
  const at = (u, v, hx, hz, level) => ({ cx: deck.x + fx * u - fz * v, cz: deck.z + fz * u + fx * v, hx, hz, yaw, level });
  const T = PARAPET_T, P = 0.45;
  const boxes = [-1, 1].map((side) => at(0, side * (deck.halfW - T / 2), deck.halfLen + PARAPET_REACH, T / 2, 1));
  // The under arm's centreline in the deck's frame runs along (du, dv) through the centre; a pier's nearest point to it
  const r = deck.yawUnder - deck.yaw, du = Math.cos(r), dv = -Math.sin(r), need = deck.halfW + 1 + P * (Math.abs(du) + Math.abs(dv));
  const u0 = deck.halfLen - 0.6 - P, v0 = deck.halfW - 0.6 - P;
  for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    let v = sv * v0;
    while (Math.abs(su * u0 * dv - v * du) < need) {
      v -= sv * 0.05;
      if (sv * v < -v0) throw new Error("no room for a pier clear of the under arm");
    }
    boxes.push(at(su * u0, v, P, P, 0));
  }
  return [...boxes, ...abutmentBoxes(deck)];
}

// The two abutments (Task 11b): where each embankment ends at the under arm its end is a wall to a car on level 0, not ground to
// climb (the climb rule alone stopped the car 0.5 m short, its pitch reading the embankment's top 1.6 m ahead stood it on its
// tail). One box per end on level 0, its face ABUT_INSET m inside the footprint's end, so a car held off it by its radius never
// reads past the end, ABUT_DEPTH m deep into the embankment (a 30 m/s frame at 1/30 s is 1 m: no tunnelling), across the deck
// and its side slopes to halfW + ABUT_SIDE, where the face is 0.13 m high. Never wider than the embankment; at a skewed crossing
// each side is cut back until every corner keeps the under arm's road plus 1 m clear, as the piers do.
export const ABUT_INSET = 0.1, ABUT_DEPTH = 2, ABUT_SIDE = 4.5;
export function abutmentBoxes(deck) {
  const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), yaw = deck.yaw - Math.PI / 2;
  const r = deck.yawUnder - deck.yaw, du = Math.cos(r), dv = -Math.sin(r), need = deck.halfW + 1;
  const near = deck.halfLen - ABUT_INSET, far = deck.halfLen + ABUT_DEPTH, full = deck.halfW + ABUT_SIDE;
  const f = (u, v) => u * dv - v * du; // signed distance from the under arm's centreline
  return [-1, 1].map((su) => {
    const sign = Math.sign(f(su * near, 0)), clear = (v) => [near, far].every((u) => sign * f(su * u, v) >= need);
    const ext = [-1, 1].map((sv) => { let v = full; while (v > 0 && !clear(sv * v)) v -= 0.05; return sv * Math.max(0, v); });
    const um = su * (near + far) / 2, vm = (ext[0] + ext[1]) / 2;
    return { cx: deck.x + fx * um - fz * vm, cz: deck.z + fz * um + fx * vm, hx: (far - near) / 2, hz: (ext[1] - ext[0]) / 2, yaw, level: 0 };
  });
}

// 1 when lap distance `s` is within halfLen + run of the deck's over pass (wrapped round a lap of `len`), else 0.
export function armLevel(deck, s, len) {
  const d = Math.abs(wrap(s - deck.sOver + len / 2, len) - len / 2);
  return d <= deck.halfLen + deck.run ? 1 : 0;
}

// ── Drawing the bridge (Task 11b; overpass.js draws what these lay out) ──────────────────────────────
// The coarse ground mesh's vertices are metres apart: a cell straddling an abutment sloped from the deck's top to the ground
// beneath it, in front of the end. So under an embankment (embankmentShare > 0) the coarse mesh draws the land beneath, COARSE_SINK m
// low (terrain.js groundVertexHeight), and a fine patch draws the embankment: rows `along` m from the abutment, out PATCH_MARGIN m
// past the run (a low tier's coarse cell is 7.5 m corner to corner, so every cell the sink touches is under it), and lines
// `across` the over arm, every 0.5 m down the side slopes (whose smoothstep falls 4.6 m in 5) and on their creases.
export const COARSE_SINK = 0.15, PATCH_MARGIN = 8;
export function patchLines(deck) {
  const along = [];
  const end = deck.run + PATCH_MARGIN, rows = Math.ceil(end / 2);
  for (let i = 0; i <= rows; i++) along.push((end * i) / rows);
  const side = [];
  for (let k = 0; k <= 10; k++) side.push(deck.halfW + k * 0.5); // the slope: halfW to halfW + 5
  for (let v = deck.halfW + 6; v < deck.halfW + 5 + PATCH_MARGIN; v += 1.5) side.push(v);
  side.push(deck.halfW + 5 + PATCH_MARGIN);
  const top = [0];
  for (let v = 1.5; v < deck.halfW - 0.5; v += 1.5) top.push(v);
  const half = [...top, ...side];
  return { along, across: [...half.slice(1).map((v) => -v).reverse(), ...half] };
}

// The deck's solid parts, each a box in the deck's frame { kind, u, v, hu, hv, y0, y1 } (centre, half extents along and across
// the over arm, bottom and top heights; y0 "ground" stands on the level-0 ground). The slab: the footprint's length and the
// ribbon's width (half + 0.6), its top the deck's, SLAB m thick (the chase camera stays 0.9 m under the top, under it). The
// parapets: each collider's length and inner face, out over the ribbon's edge and its edge line, from the slab's underside to
// PARAPET m over the deck (beyond the footprint they stand on the embankment's top, whose side slope has fallen less than 0.6 m
// 6 m out). The piers: on their colliders, from the ground to the slab. The abutment faces are drawn with the patch.
export const SLAB = 0.6, PARAPET = 0.9;
export function bridgeParts(deck) {
  const boxes = deckBoxes(deck), y0 = deck.deckY - SLAB, out = deck.halfW + 0.6;
  const local = (b) => deckLocal(deck, b.cx, b.cz);
  const parts = [{ kind: "slab", u: 0, v: 0, hu: deck.halfLen, hv: out, y0, y1: deck.deckY }];
  for (const b of boxes.slice(0, 2)) {
    const { u, v } = local(b), inner = Math.abs(v) - b.hz;
    parts.push({ kind: "parapet", u, v: Math.sign(v) * (inner + out) / 2, hu: b.hx, hv: (out - inner) / 2, y0, y1: deck.deckY + PARAPET });
  }
  for (const b of boxes.slice(2, 6)) { const { u, v } = local(b); parts.push({ kind: "pier", u, v, hu: b.hx, hv: b.hz, y0: "ground", y1: y0 }); }
  return parts;
}

/** May a grass tuft (effects.js createGrass) stand at (x, z)? Not under the deck (on its footprint, where nothing grows in its
 * shade and a tuft read as grass on the under arm's verge through the slab), nor within 1 m of either abutment face across its
 * whole width (halfW + 5), where a clump would poke through the wall. */
export function tuftFree(deck, x, z) {
  const { u, v } = deckLocal(deck, x, z);
  return !(Math.abs(u) <= deck.halfLen + 1 && Math.abs(v) <= deck.halfW + 5);
}
