// Where the tyre walls stand and how they group into solid pieces. Pure: the world (raceway.js) and the
// lap simulator both read it, so the tool and the world agree on the walls.
import { deckOf, deckBoxes, deckLocal, armLevel } from "./overpass-math.js";

// Spots every `step` m: "auto" walls the outside of any turn tighter than a 34 m radius; a list walls
// the listed sides between `from` and `to`. Returns [{ s, side, x, z, fx, fz }]. On a bridged track the over arm has no
// spots within the deck's span (overpass-math.js deckBoxes' parapets are its walls there), so none are drawn or solid.
export function wallSpots(track, step = 1) {
  const spots = rawSpots(track, step), deck = spots.length ? deckOf(track) : null;
  if (!deck) return spots;
  return spots.filter((p) => armLevel(deck, p.s, track.len) !== 1 || Math.abs(deckLocal(deck, p.x, p.z).u) > deck.halfLen);
}
function rawSpots(track, step) {
  const spots = [];
  if (track.walls === "auto") {
    const off = track.half + 3;
    for (let s = 0; s < Math.floor(track.len); s += step) {
      const a = track.at(s - 4), b = track.at(s + 4);
      const turn = Math.asin(Math.max(-1, Math.min(1, a.fx * b.fz - a.fz * b.fx)));
      if (Math.abs(turn) / 8 < 1 / 34) continue; // gentler than a 34 m radius: no wall
      const p = track.at(s);
      // Inside of the corner is the way the track turns; the wall goes on the other side
      const ix = b.fx - a.fx, iz = b.fz - a.fz;
      const side = ix * p.rx + iz * p.rz > 0 ? -1 : 1;
      spots.push({ s, side, x: p.x + p.rx * off * side, z: p.z + p.rz * off * side, fx: p.fx, fz: p.fz });
    }
  } else if (Array.isArray(track.walls)) {
    const off = track.half + 1.2;
    for (const w of track.walls) {
      for (const side of w.sides ?? [-1, 1]) {
        for (let s = w.from; s <= w.to + 1e-9; s += step) {
          const p = track.at(s);
          spots.push({ s, side, x: p.x + p.rx * off * side, z: p.z + p.rz * off * side, fx: p.fx, fz: p.fz });
        }
      }
    }
  }
  return spots;
}

// Pieces of four tyres, each turned along the track; a run longer than 6 m or shorter than two is one box per tyre, square to
// the track's own frame: `turn` is a placed track's (track.place.turn, track-math.js placeTrack), so its lone tyres turn with it.
// levelOf(spots), when given, is the level (0 or 1) the box made of those spots blocks, or undefined for both (trackBoxes).
export function wallBoxes(spots, turn = 0, levelOf = null) {
  const boxes = [], yaw0 = turn ? -turn : 0;
  const add = (b, run) => { const level = levelOf ? levelOf(run) : undefined; if (level !== undefined) b.level = level; boxes.push(b); };
  for (let i = 0; i < spots.length; i += 4) {
    const run = spots.slice(i, i + 4);
    // four tyres from two runs (the side changes, or s steps back to the next listed wall's start) are one box per tyre too: as
    // one piece, the right-hand wall's end and the next left-hand wall's start were a box across the road (Lagoon v3, 18 Dec 2026)
    const two = run.some((p, k) => k && (p.side !== run[k - 1].side || p.s <= run[k - 1].s));
    if (two || run.length < 2 || Math.abs(run.at(-1).s - run[0].s) > 6) {
      for (const p of run) add({ cx: p.x, cz: p.z, hx: 0.5, hz: 0.5, yaw: yaw0 }, [p]);
      continue;
    }
    const cx = run.reduce((t, p) => t + p.x, 0) / run.length, cz = run.reduce((t, p) => t + p.z, 0) / run.length;
    const dx = run.at(-1).x - run[0].x, dz = run.at(-1).z - run[0].z;
    add({ cx, cz, hx: Math.hypot(dx, dz) / 2 + 0.5, hz: 0.5, yaw: Math.atan2(-dz, dx) }, run);
  }
  return boxes;
}

// Every solid box a track brings, for the world (raceway.js) and the lap simulator alike: its tyre walls (from the spots
// raceway.js draws) and, on a track with a bridge, its deck's parapets and piers (overpass-math.js deckBoxes) last. With no
// deck the walls are wallBoxes' exactly. The over arm has no walls in the span (wallSpots); an under-arm wall reaching under
// the deck (or within 2 m of its sides) is beneath it, so it blocks level 0 only (build.js collidersNear). Every other wall,
// the embankments' included, blocks both: off the footprint there is one ground.
export function trackBoxes(track, spots = wallSpots(track)) {
  const deck = deckOf(track);
  if (!deck) return wallBoxes(spots, track.place?.turn);
  const levelOf = (run) => {
    if (armLevel(deck, run[0].s, track.len) === 1) return undefined;
    for (const p of run) { const { u, v } = deckLocal(deck, p.x, p.z); if (Math.abs(u) <= deck.halfLen + 1 && Math.abs(v) <= deck.halfW + 2) return 0; }
    return undefined;
  };
  return [...wallBoxes(spots, track.place?.turn, levelOf), ...deckBoxes(deck)];
}
