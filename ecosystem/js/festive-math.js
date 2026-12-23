// The Christmas dressing's dates, layout and counts (no three.js, no DOM). Drawn by festive.js; unit tests: qa/festive-unit.mjs.
// Decoration only: no grip, no lap line and no tree in the woods changes with it, so a lap set in the snow is the same lap.

// Fixed UTC instants, not each visitor's own midnight, so everyone in the room sees the same world; it takes itself down.
// `up` false switches it off for everyone, whatever the date.
export const FESTIVE = { up: true, from: Date.parse("2026-12-24T00:00:00Z"), until: Date.parse("2027-01-02T00:00:00Z") };

/** Whether this visit is dressed: ?xmas=1 shows it on any date, ?xmas=0 leaves it off, else the dates decide. */
export function isFestive(now, param = null, f = FESTIVE) {
  if (param === "1") return true;
  if (param === "0" || !f.up) return false;
  return now >= f.from && now < f.until;
}

// Flakes per quality tier, in a box that travels with the camera
export const SNOW = { high: 4000, medium: 2800, phone: 1100, low: 500, box: [44, 24, 44] };
// Snow lying on something is lit as the rest is, and a white cone's shaded faces read as grey card by day: its colour is lifted
// past white there (still under the bloom's threshold once lit). Not at night, where the moonlit blue is right.
export const SNOW_LIFT = 1.35;
export const snowCount = (tierName, reduceMotion = false) => (reduceMotion ? 0 : SNOW[tierName] ?? SNOW.low);

// The tree on the HQ plaza: left of the way out to Perpetuals, in view from the spawn, clear of the road mouths and the pads.
// Metres. `solid` is the half-width of its collider, which with the car's own radius stops the nose under the lowest branches.
export const TREE = {
  x: -6, z: -14, solid: 1.4,
  pot: { r: 1.25, h: 1.1 }, trunk: { r: 0.42, h: 1.4 },
  crown: [{ y: 2.1, r: 3.0, h: 3.9 }, { y: 4.2, r: 2.4, h: 3.5 }, { y: 6.2, r: 1.75, h: 3.0 }, { y: 7.9, r: 1.15, h: 2.4 }],
  sides: 9, star: 0.85,
};
export const treeTop = (t = TREE) => { const c = t.crown.at(-1); return c.y + c.h; };
/** The crown's radius at height y: the widest cone there (0 above and below it). */
export const crownRadius = (y, t = TREE) => t.crown.reduce((r, c) => (y >= c.y && y <= c.y + c.h ? Math.max(r, c.r * (1 - (y - c.y) / c.h)) : r), 0);

/** The fairy lights: one string wound up the crown, evenly spaced along it. [{ x, y, z, i }] from the tree's foot. */
export function lightSpots({ turns = 8, gap = 0.62, out = 0.1 } = {}, t = TREE) {
  const y0 = t.crown[0].y + 0.2, y1 = treeTop(t) - 0.35, STEPS = 4000, spots = [];
  let last = null, run = gap; // the first light sits at the string's start
  for (let k = 0; k <= STEPS; k++) {
    const u = k / STEPS, y = y0 + (y1 - y0) * u, a = u * turns * Math.PI * 2, r = crownRadius(y, t) + out;
    const p = { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
    // Stepping from one cone to the next the string jumps outwards: that jump is not counted, so no lights bunch up on it
    if (last) run += Math.min(0.1, Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z));
    last = p;
    if (run >= gap) { spots.push({ ...p, i: spots.length }); run = 0; }
  }
  return spots;
}

/** The baubles: a ring round the foot of each cone, turned a little ring to ring. */
export function baubleSpots(t = TREE) {
  return t.crown.flatMap((c, k) => {
    const n = Math.max(5, Math.round(c.r * 4));
    return Array.from({ length: n }, (_, i) => { const a = ((i + k * 0.4) / n) * Math.PI * 2; return { x: Math.cos(a) * c.r * 0.95, y: c.y - 0.12, z: Math.sin(a) * c.r * 0.95, i: i + k }; });
  });
}
