// Where a track's raceway pieces stand (raceway.js builds them): its things to knock about and its top 10 board, from the
// track alone, so every track in the world is placed by the same rule and a placed track's pieces are its venue's moved as a
// whole. Plain data: no three.js, no DOM, so node can test it (qa/raceway-walls-unit.mjs).
import { racewayProps } from "./sponsor-math.js";

/** three's rotation.y for a group whose local +z runs along a track point's forward (fx, fz). */
export const yawOf = (g) => Math.atan2(g.fx, g.fz);

/** The track's crates, cones and bales (sponsor-math.js racewayProps) in the world: { kind, x, z, yaw, lift }; none without a sponsor. */
export function propSpots(track) {
  return racewayProps(track).map((q) => {
    const p = track.at(q.s);
    return { kind: q.kind, x: p.x + p.rx * q.v, z: p.z + p.rz * q.v, yaw: yawOf(p) + q.yaw, lift: q.lift };
  });
}

/** The top 10 board's foot in the world and its yaw: at (-36, -15) in the track's own frame, facing (-78, -40). */
export function boardSpot(track) {
  const [x, z] = track.toWorld(-36, -15), [tx, tz] = track.toWorld(-78, -40);
  return { x, z, yaw: Math.atan2(tx - x, tz - z) };
}
