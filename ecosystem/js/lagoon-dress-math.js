// Where the Lagoon's lighthouse stands and how its beam turns (lagoon-dress.js builds it). Pure maths: no scene objects, no DOM.
// Everything comes from the track's own `landmark` ({ s, off, kind: "lighthouse" }: lap distance and offset, + the track's
// right), so the lighthouse moves with the track; the lap simulator (tools/lapsim/sim.mjs worldSolids) reads its box.

// The lighthouse (m): the plinth's radius and how far it reaches past the ground under it (down under the lowest, up over the
// highest); the tower's height over the plinth, its radius at the foot and the top, the red band's span up it; the gallery's
// radius and depth, its rail's height; the lantern's radius and height; the cap's radius, height and the vent over it
export const LIGHTHOUSE = {
  plinthR: 2.6, plinthSink: 0.3, plinthRise: 0.4,
  h: 10, r0: 1.9, r1: 1.3, band: [4.2, 6.2],
  galleryR: 2.05, galleryT: 0.25, rail: 0.8,
  lanternR: 1, lanternH: 1.5,
  capR: 1.35, capH: 1.2, vent: 0.3,
};
// The beam (m, s): its reach either side of the lamp, its radius at the far end, one turn every `period` seconds
export const BEAM = { length: 36, radius: 2.2, period: 12 };

/** The lighthouse's spot: { x, z, fx, fz, rx, rz, side } (fx, fz the track's direction there, rx, rz its right, side the
 * lighthouse's side of the road), or null for a track with no lighthouse. */
export function landmarkSpot(track) {
  const l = track.landmark;
  if (l?.kind !== "lighthouse") return null;
  const p = track.at(l.s);
  return { x: p.x + p.rx * l.off, z: p.z + p.rz * l.off, fx: p.fx, fz: p.fz, rx: p.rx, rz: p.rz, side: Math.sign(l.off) || 1 };
}

/** The plinth's foot and top over uneven ground: the ground sampled under its outline and half way in, `groundAt(x, z)`. */
export function plinthSpan(spot, groundAt) {
  let lo = groundAt(spot.x, spot.z), hi = lo;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) for (const r of [LIGHTHOUSE.plinthR / 2, LIGHTHOUSE.plinthR]) {
    const g = groundAt(spot.x + r * Math.cos(a), spot.z + r * Math.sin(a));
    lo = Math.min(lo, g); hi = Math.max(hi, g);
  }
  return { foot: lo - LIGHTHOUSE.plinthSink, top: hi + LIGHTHOUSE.plinthRise };
}

/** The lighthouse's solid piece as a collider box ({ kind, cx, cz, hx, hz, yaw }, as build.js orientedBox): its plinth's square.
 * The world (lagoon-dress.js, which adds the tower's `top`) and the lap simulator both read it. [] with no lighthouse. */
export function landmarkBoxes(track) {
  const s = landmarkSpot(track);
  return s ? [{ kind: "lighthouse", cx: s.x, cz: s.z, hx: LIGHTHOUSE.plinthR, hz: LIGHTHOUSE.plinthR, yaw: 0 }] : [];
}

/** The beam's heading (radians, three's rotation.y) `t` seconds into its sweep: one turn every BEAM.period seconds. */
export const beamAngle = (t) => (((t / BEAM.period) * Math.PI * 2) % (Math.PI * 2));
