// Where a checkpoint's two flags stand, in the gate's frame (x across the road, +z along it). Pure: raceway.js builds
// from it, qa/ghost-flags-unit.mjs tests it. Flags at the road's edges replaced the banner over the road (6 Nov 2026),
// which hid the track ahead, the Lagoon's ramp most of all.

export const FLAG_W = 1.3, FLAG_H = 5.2; // m
export const FLAG_BASE = 1.2; // m: the flag's bottom edge, above the tyre walls (stacks 1.08 m tall) that some gates stand at
export const FLAG_GAP = 0.6; // m between the gate's half-width and a flag's inner edge
export const FLAG_TOE = 0.26; // rad (about 15 degrees): each flag turned in towards a car coming up to it

/** The two flags at a gate of half-width `half`: [{ side, x, y, yaw }], left (-1) first. y is the flag's centre. */
export function checkpointFlags(half) {
  return [-1, 1].map((side) => ({ side, x: side * (half + FLAG_GAP + FLAG_W / 2), y: FLAG_BASE + FLAG_H / 2, yaw: side * FLAG_TOE }));
}
