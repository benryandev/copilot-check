// The Lagoon as a track definition (see track-math.js for the shape; design ~/Dev/Strike/docs/superpowers/specs/2026-12-17-lagoon-v3-design.md).
// Plain data, in the venue's frame (x east, y north; placeTrack moves it into the hub at content.js LAGOON_PLACE).
// Every `s` below was computed once with resolveTrack on these points (lap 637.0 m) and is written as a number, with
// the point or corner it came from. Once the track is open (it holds board records), a layout change needs a new id so
// old laps and ghosts do not sit on a new layout: lagoon-v1 opened 6 Nov 2026, the lagoon-v2 relay the same day.
// lagoon-v3 (17 Dec 2026, Ben: "a shorter, more technical and more visually exciting course", "lean away from long sweeping
// corners", "elevation change could also be fun"): a 637 m street-style lap up a hill beside the water. The points are
// the sketch's filleted polygon (design/lagoon-v3/layout.mjs) sampled for the spline, so each corner's radius is the
// sketch's less 1 to 2 m. Lap order: the main straight east, the Pier hairpin (T1, left, on the lake's shore), the Climb
// (T2 right, T3 left, T4 right), the Lookout brow (7.6 m, blind) into T5 (right), the summit (7 m) and its hairpin (T6,
// left, the lighthouse outside it), the kink, the Corkscrew down (T7 left, T8 right, T9 left), the water jump on the west
// run and the Boathouse (T10, left) onto the main straight.
// floorMs and limits are tools/lapsim/results/lagoon.json (analyse --write on the optimiser's best clean lap).
export default {
  id: "lagoon-v3",
  name: "The Lagoon",
  sponsor: null,
  half: 6,
  points: [
    [24, -70], [28.2, -69.2], [31.8, -66.8], [34.2, -63.2], [35, -59], [35, -57], [34.2, -52.8], [31.8, -49.2],
    [28.2, -46.8], [24, -46], [8, -46], [3, -45], [-1.2, -42.2], [-4, -38], [-5, -33], [-5, -28],
    [-6, -23], [-8.8, -18.8], [-13, -16], [-18, -15], [-22, -15], [-27, -14], [-31.2, -11.2], [-34, -7],
    [-35, -2], [-35, 13.5], [-35, 29], [-33.8, 35.1], [-30.3, 40.3], [-25.1, 43.8], [-19, 45], [-3.3, 45],
    [12.3, 45], [28, 45], [32.6, 45.9], [36.5, 48.5], [39.1, 52.4], [40, 57], [40, 60], [39.3, 64.1],
    [37.2, 67.7], [34, 70.4], [30.1, 71.8], [9.8, 75.5], [-10.5, 79.2], [-15, 79.6], [-19.5, 79.2], [-39, 75.6],
    [-58.5, 72.1], [-63, 70.4], [-66.7, 67.3], [-69.2, 63.1], [-70, 58.3], [-70, 43.6], [-71, 38.8], [-73.9, 34.8],
    [-78.2, 32.3], [-91.8, 27.7], [-96.1, 25.2], [-99, 21.2], [-100, 16.4], [-100, -1.7], [-100, -19.8], [-100, -37.9],
    [-100, -56], [-98.9, -61.4], [-95.9, -65.9], [-91.4, -68.9], [-86, -70], [-67.7, -70], [-49.3, -70], [-31, -70],
    [-12.7, -70], [5.7, -70],
  ],
  start: [-40, -70],
  // 10 gates in lap order, by s: the Pier hairpin's middle, T2 to T3, T4's apex, 22 m past T5 (35 m past the brow, so
  // none is taken in the air), the summit hairpin's apex, the kink, T7, between T8 and T9, 10 m past the inlet's far bank
  // (water s 533 + halfW 9.5 + 10.5, a whole metre so it rounds the same in every frame), and T10's exit. No sector is shorter than 36 m.
  gates: [{ s: 82 }, { s: 140 }, { s: 176 }, { s: 252 }, { s: 310 }, { s: 374 }, { s: 428 }, { s: 474 }, { s: 553 }, { s: 591 }],
  // The ramp's low end at water s − 18 (halfW 9.5 + RAMP.length 8 + LIP_SETBACK 0.5, jump-math.js): its lip on the near
  // bank, 18 m past T9's exit (s 496.7) on the flat foot of the hill (the profile is 0 from s 505)
  ramps: [{ s: 515, side: 0, length: 8, height: 1.9, width: 5.4 }],
  // The inlet crosses the west run at [-100, -20] (s 533): its `inside` channel runs east into the infield pond, its
  // `outside` west into a reed pool. The lagoon itself (the lake) lies south east of the Pier hairpin, by the main
  // straight, in sight of the summit; rx runs along the frame's x.
  water: [
    { s: 533, halfW: 9.5, inside: [[-86, -22], [-77, -30], [-70, -37]], outside: [[-116, -21], [-132, -22], [-146, -27]] },
    { kind: "lake", centre: [90, -98], rx: 40, ry: 28, depth: 1.2 },
    { kind: "lake", centre: [-66, -43], rx: 12, ry: 8, depth: 1 },
    { kind: "lake", centre: [-158, -29], rx: 14, ry: 10, depth: 1 },
  ],
  // Walls where two pieces of road pass within 30 m (the main straight and T1's exit run, the summit hairpin's legs), at
  // the brow's shoulders (so the line takes the brow), and on the Corkscrew's outsides where the hill falls away.
  // sides: −1 the track's left, +1 its right.
  walls: [
    { from: 24, to: 64, sides: [-1] }, // the main straight's infield side, beside T1's exit run (24 m away)
    { from: 60, to: 104, sides: [-1, 1] }, // the Pier hairpin, T1 to T1's exit
    { from: 100, to: 132, sides: [-1] }, // T1's exit run and T2's outside, beside the main straight
    { from: 205, to: 235, sides: [-1, 1] }, // the Lookout brow and T5's entry
    { from: 270, to: 352, sides: [-1] }, // the summit hairpin's inside, both legs
    { from: 286, to: 334, sides: [1] }, // the summit hairpin's outside (the drop to the lighthouse)
    { from: 418, to: 437, sides: [1] }, // T7's outside
    { from: 451, to: 467, sides: [-1] }, // T8's outside
    { from: 481, to: 497, sides: [1] }, // T9's outside
  ],
  // Tarmac from T10 (s 560) round through the main straight, T1, the Climb and the summit to the kink (s 360); dirt down
  // the Corkscrew to the jump (Ben, 17 Dec: "go with yours")
  surface: [{ from: 497, to: 360, kind: "tarmac" }],
  lifts: [],
  // The hill (terrain.js, hill-math.js): metres at s, eased between knots. Level to T2 (s 126), the Climb to the brow
  // (7.6 m at s 217, 12.6 m before T5's apex), a level summit at 7 m through the hairpin (s 280 to 340), down through the
  // kink and the Corkscrew to the flat at s 505. Steepest grade 21% (the brow).
  profile: [[0, 0], [120, 0], [205, 6], [217, 7.6], [229, 6.4], [280, 7], [340, 7], [375, 6.3], [400, 6], [430, 4.5], [490, 0.4], [505, 0]],
  // s is the stand's centre, off its signed offset from the centreline (+ the track's right)
  stands: [
    { s: 82, off: 17, len: 30 }, // outside the Pier hairpin (T1), between it and the lake
    { s: 265, off: -15, len: 30 }, // on the summit's plateau inside the hairpin, facing the lake across the T5 run
  ],
  // The lighthouse (lagoon-dress.js): outside the summit hairpin's apex, on the brow of the drop
  landmark: { s: 310, off: 18, kind: "lighthouse" },
  // The top 10 board (raceway-math.js boardSpot): south of the main straight by the lake, turned to the grid's chase camera.
  // From the grid it must sit 25 to 28° off the camera's line (nearer the middle the gantry hides it, further out it leaves
  // the screen); the S-bends fill that band on the infield side, so this is the nearest spot that shows whole at 1024 to 1920:
  // its rows are 10.6 px at 1440, under the 11 of v2's board (ruling, Lagoon v3 Task 4)
  board: { at: [8, -106], face: [-62, -70] },
  // The road home (entries.js venueEntry) and the hub's road from Collateral & Stablecoins (content.js LAGOON_JOIN) meet the
  // main straight's lake side at s 600, 9 m past T10's exit and short of the grid
  home: { s: 602, side: 1 },
  floorMs: null,
  limits: null,
};
