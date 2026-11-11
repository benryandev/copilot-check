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

// The top 10 board stands where its track's data puts it: track.board { at, face } in the track's own frame (toWorld), so a
// placed track's board is its venue's moved and turned with it. Ben, 7 Nov 2026: "Where the RealFi one was positioned is
// fine. It's just the lagoons board was placed behind where you line up for a race so you couldn't see it." RealFi's is
// where it has stood since 30 Oct; the Lagoon's was chosen to be seen whole from its grid (qa/raceway-walls-unit.mjs).
export const BOARD_LIFT = 5; // m from the board's foot to its panel's bottom edge: its legs
export const GANTRY_TOP = 7.6; // m from the start gantry's foot to the top of its beam (raceway.js buildGantry)
/** The board's foot in the world and its yaw (three's rotation.y), turned to face track.board.face. */
export function boardSpot(track) {
  const [x, z] = track.toWorld(...track.board.at), [tx, tz] = track.toWorld(...track.board.face);
  return { x, z, yaw: Math.atan2(tx - x, tz - z) };
}

// The board's two legs (raceway.js buildBoard, its numbers pinned by qa/lapsim-solids-unit.mjs): cylinders of radius `r`, `in` m inside each end of the `width` m panel, at the
// board's foot. Each is solid as build.js addCollider(leg, 0) makes it: a box the cylinder's width, turned with the board.
export const BOARD_LEGS = { r: 0.35, in: 1.5, width: 14 };
/** The board's leg colliders in the world: [{ cx, cz, hx, hz, yaw }] (yaw three's rotation.y, local x along (cos yaw, −sin yaw)). */
export function boardLegBoxes(track) {
  const at = boardSpot(track), c = Math.cos(at.yaw), s = Math.sin(at.yaw), u = BOARD_LEGS.width / 2 - BOARD_LEGS.in;
  return [-u, u].map((lx) => ({ cx: at.x + lx * c, cz: at.z - lx * s, hx: BOARD_LEGS.r, hz: BOARD_LEGS.r, yaw: at.yaw }));
}
