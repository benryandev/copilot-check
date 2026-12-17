// The chase camera's framing, kept free of three.js so it can be tested in node (qa/camera-unit.mjs).
// On the grid in portrait the start gantry (18.2 m wide, 14 m ahead of the car) is wider than the view, so the camera stands
// further back and looks a little higher until the car pulls away. Everywhere else the framing is the long-standing one.
export const GRID_BACK = 21, GRID_LIFT = 1.6;

/** How far behind the car the camera stands (back), and where it looks (ahead and lift, m in front of and above the car). */
export function chaseFrame({ aspect, speed, grid }) {
  const portrait = aspect < 1;
  const frame = { back: 11 + Math.max(0, speed) * 0.12, ahead: portrait ? 1 : 4, lift: portrait ? 0.6 : 2.2 };
  if (grid && portrait) { frame.back = GRID_BACK; frame.lift = GRID_LIFT; }
  return frame;
}

/** True when the car (x, z) is 0 to `max` m before the line { x, z, fx, fz } along its direction and within `half` m of its centre (the track's half width plus 2 m, 8 on both tracks). */
export function behindLine(car, line, max = 24, half = 8) {
  const dx = line.x - car.x, dz = line.z - car.z;
  const ahead = dx * line.fx + dz * line.fz, side = dx * -line.fz + dz * line.fx;
  return ahead >= 0 && ahead <= max && Math.abs(side) <= half;
}

// Under a bridge deck (a track that crosses itself, Circuito Enzo): the chase camera normally stands 6.5 m over the car,
// which beneath a deck 4.6 m up puts it in or over the deck. Within `reach` m of the deck's footprint side (halfW + reach of
// its centre: the camera stands 11 to 14 m behind a moving car, so it is still under the deck as the car leaves) a car on
// level 0 has the camera come down to `above` m over it, and never higher than `clear` m under the deck's top.
export const UNDER_DECK = { reach: 16, above: 2.7, clear: 0.9 };

/** The chase camera's height `wantY` near a deck { halfW, deckY (absolute top) } for a car at height carY on `level` (1 the deck,
 * else the ground beneath it) `dist` m from the deck's centre. Unchanged on the deck or farther than halfW + reach; otherwise
 * min(wantY, carY + above), and never above deckY - clear. The same in portrait (`portrait`, the 390 by 844 phone): the portrait
 * frame (chaseFrame) changes how far back the camera stands and where it looks, not how high it may go under a deck. */
export function underDeckCamera({ wantY, carY, level, deck, dist, portrait }) {
  if (level === 1 || dist > deck.halfW + UNDER_DECK.reach) return wantY;
  return Math.min(wantY, carY + UNDER_DECK.above, deck.deckY - UNDER_DECK.clear);
}

/** The chase camera's eased step (mutates and returns `pos`): a share `k` of the way to `want`, then at least `clear` m above
 * the ground under where it lands. The aim is already clear of the ground; this keeps the eased path clear too, so a camera
 * lagging behind the car over a crest or down a hillside (the Lagoon's) never dips into it. `ground(x, z)` is the height. */
export function followCamera(pos, want, k, ground, clear = 1) {
  pos.x += (want.x - pos.x) * k; pos.y += (want.y - pos.y) * k; pos.z += (want.z - pos.z) * k;
  pos.y = Math.max(pos.y, ground(pos.x, pos.z) + clear);
  return pos;
}
