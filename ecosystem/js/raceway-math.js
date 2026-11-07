// Where a track's raceway pieces stand (raceway.js builds them): its things to knock about and its top 10 board, from the
// track alone, so every track in the world is placed by the same rule and a placed track's pieces are its venue's moved as a
// whole. Plain data: no three.js, no DOM, so node can test it (qa/raceway-walls-unit.mjs).
import { racewayProps } from "./sponsor-math.js";
import { chaseFrame } from "./camera-math.js";

/** three's rotation.y for a group whose local +z runs along a track point's forward (fx, fz). */
export const yawOf = (g) => Math.atan2(g.fx, g.fz);

/** The track's crates, cones and bales (sponsor-math.js racewayProps) in the world: { kind, x, z, yaw, lift }; none without a sponsor. */
export function propSpots(track) {
  return racewayProps(track).map((q) => {
    const p = track.at(q.s);
    return { kind: q.kind, x: p.x + p.rx * q.v, z: p.z + p.rz * q.v, yaw: yawOf(p) + q.yaw, lift: q.lift };
  });
}

// The top 10 board (Ben, 7 Nov 2026: "from the start line, you should be able to clearly see the leaderboard"). It stands
// BOARD.s m past the start line, BOARD.off m to the left of the centreline (the infield on both tracks: clear of RealFi's race
// control and the Lagoon's start-line stand), turned to face the chase camera on the grid (race.js toStart puts the car
// GRID m short of the line; camera-math.js chaseFrame, 6.5 m up). Its legs are tall enough that, from that camera, the
// panel's bottom edge clears the line over the top of the start gantry's beam (raceway.js buildGantry, GANTRY_TOP above its
// foot) by BOARD.clear m, so the gantry hides none of its rows; never shorter than BOARD.minLift (the board before 7 Nov).
// At 1440 by 900 the whole board is then in view from the grid, and on a phone it is above the gantry, cropped at most at
// its edge (qa/raceway-walls-unit.mjs and the 4b shots).
export const BOARD = { s: 50, off: -18, minLift: 5, clear: 0.5 };
export const GANTRY_TOP = 7.6;
const GRID = 14, CAM_UP = 6.5, CAM_CLEAR = 2; // race.js toStart (trackLen - 14) and runner.js placeCamera (6.5 m up, never under 2 m off the ground); keep in step
/** The board's foot in the world, its yaw and `lift`, the height of its panel's bottom edge above its foot. `height(x, z)` is the
 * ground (terrain.js terrainHeight); without it the ground is flat and the lift is BOARD.minLift's or more. */
export function boardSpot(track, height = () => 0) {
  const p = track.at(BOARD.s), x = p.x + p.rx * BOARD.off, z = p.z + p.rz * BOARD.off;
  const g = track.at(track.len - GRID), back = chaseFrame({ aspect: 16 / 9, speed: 0, grid: true }).back;
  const cx = g.x - g.fx * back, cz = g.z - g.fz * back, cy = Math.max(height(g.x, g.z) + CAM_UP, height(cx, cz) + CAM_CLEAR), gate = track.at(0);
  const toBeam = Math.hypot(gate.x - cx, gate.z - cz), toBoard = Math.hypot(x - cx, z - cz);
  const line = cy + ((height(gate.x, gate.z) + GANTRY_TOP - cy) * toBoard) / toBeam; // the sight line over the beam, at the board
  return { x, z, yaw: Math.atan2(cx - x, cz - z), lift: Math.max(BOARD.minLift, line + BOARD.clear - height(x, z)) };
}
