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

// The bridge deck of a track: { x, z, yaw, halfLen, halfW, deckY, run, sOver, sUnder }, or null when the track has no
// bridge or never crosses itself. `yaw` is the over arm's direction; halfLen runs along it, halfW across. The span is the under
// road's width plus 3.5 m each side, measured along the over arm, so it grows as 1 / sin(angle); arms crossing under 60° throw.
// Here deckY is the bridge's height over the ground (terrain.js makes it a world height on its world decks).
export function deckOf(track) {
  if (!track.bridge) return null;
  const c = findCrossing(track);
  if (!c) return null;
  if (c.angle < 60) throw new Error(`the arms must cross at 60° or more (${track.id ?? "a track"} crosses at ${c.angle.toFixed(1)}°)`);
  return {
    x: c.x, z: c.z, yaw: c.yawOver, halfLen: (track.half + 3.5) / Math.sin((c.angle * Math.PI) / 180), halfW: track.half,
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

// 1 when lap distance `s` is within halfLen + run of the deck's over pass (wrapped round a lap of `len`), else 0.
export function armLevel(deck, s, len) {
  const d = Math.abs(wrap(s - deck.sOver + len / 2, len) - len / 2);
  return d <= deck.halfLen + deck.run ? 1 : 0;
}
