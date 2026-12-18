// The Lagoon as a track definition (see track-math.js for the shape; design ~/Dev/Strike/docs/superpowers/specs/2026-12-17-lagoon-v3-design.md).
// Plain data, in the venue's frame (x east, y north; placeTrack moves it into the hub at content.js LAGOON_PLACE).
// Every `s` below was computed once with resolveTrack on these points (lap 654.5 m) and is written as a number, with
// the point or corner it came from. Once the track is open (it holds board records), a layout change needs a new id so
// old laps and ghosts do not sit on a new layout: lagoon-v1 opened 6 Nov 2026, the lagoon-v2 relay the same day.
// lagoon-v3 (17 Dec 2026, Ben: "a shorter, more technical and more visually exciting course", "lean away from long sweeping
// corners", "elevation change could also be fun"): a 655 m street-style lap up a hill beside the water. The points are
// the sketch's filleted polygon (design/lagoon-v3/layout.mjs) sampled for the spline, so each corner's radius is the
// sketch's less 1 to 2 m. Lap order: the main straight east, the Pier hairpin (T1, left, on the lake's shore), the Climb
// (T2 right, T3 left, T4 right), the Lookout brow (7.6 m, blind) into T5 (right), the summit (7 m) and its hairpin (T6,
// left, the lighthouse outside it), the kink, the Corkscrew down (T7 left, T8 right, T9 left), the water jump on the west
// run and the Boathouse (T10, left) onto the main straight.
// The Corkscrew was sharpened on 18 Dec (Lagoon v3 Task 5, Ben's "option 2"): on the sketch's 61 to 70° corners the optimiser's
// line ran flat out for 9 s from the summit to T10, so T7 moved 8.9 m, T8 6.7 m and T9 10 m and each radius came in 3 m
// (T7 103° r 11, T8 113° r 9, T9 95° r 9), walled both sides, on tarmac (design/lagoon-v3/build.mjs makes these points).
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
    [37.2, 67.7], [34, 70.4], [30.1, 71.8], [16.2, 74.3], [2.3, 76.9], [-11.6, 79.4], [-15, 79.8], [-18.4, 79.7],
    [-33.7, 78.2], [-49, 76.8], [-64.2, 75.3], [-68, 74.2], [-71.2, 71.9], [-73.3, 68.6], [-74.2, 64.8], [-73.6, 60.9],
    [-68.3, 44.9], [-67.9, 41.4], [-68.8, 38], [-71, 35.3], [-74.1, 33.5], [-77.6, 33.1], [-90.3, 34.2], [-93.9, 33.7],
    [-97.1, 31.8], [-99.2, 28.8], [-100, 25.2], [-100, 4.9], [-100, -15.4], [-100, -35.7], [-100, -56], [-98.9, -61.4],
    [-95.9, -65.9], [-91.4, -68.9], [-86, -70], [-67.7, -70], [-49.3, -70], [-31, -70], [-12.7, -70], [5.7, -70],
  ],
  start: [-40, -70],
  // 10 gates in lap order, by s: the Pier hairpin's middle, T2 to T3, T4's apex, 22 m past T5 (35 m past the brow, so
  // none is taken in the air), the summit hairpin's apex, the kink, T7's apex, between T8 and T9, 10 m past the inlet's far
  // bank (water s 550 + halfW 9.5 + 10.5, a whole metre so it rounds the same in every frame), and T10's exit. No sector is
  // shorter than 36 m.
  gates: [{ s: 82 }, { s: 140 }, { s: 176 }, { s: 252 }, { s: 310 }, { s: 374 }, { s: 434 }, { s: 484 }, { s: 570 }, { s: 608 }],
  // The ramp's low end at water s − 18 (halfW 9.5 + RAMP.length 8 + LIP_SETBACK 0.5, jump-math.js): its lip on the near
  // bank, 27 m past T9's exit (s 505.2) on the flat foot of the hill (the profile is 0 from s 514)
  ramps: [{ s: 532, side: 0, length: 8, height: 1.9, width: 5.4 }],
  // The inlet crosses the west run at [-100, -19.6] (s 550), along the frame's x: its `inside` channel runs straight east
  // into the infield pond, its `outside` west into a reed pool. The straight is held 14 m each side of the track
  // (`channelIn`, terrain.js inletBody), not the default 30 inside: past 46 m in, the Climb's hillside and road begin, so
  // the pond sits on the line 34 m in, where the infield is flat. Each list starts past the guards (30 m each side): the
  // first layout's points, short of them, doubled the channel back and folded its riverbed over the water (Ben, 18 Dec).
  // The lagoon itself (the lake) lies east of the Climb, between the Pier hairpin and the summit, below the lighthouse: from
  // the vista its shores lie 7.8° apart, 35° right of the road ahead. At [90, -98], south east of the Pier hairpin, it lay
  // 126 m off and 73° right, a thin band at the frame's edge (Ben, 18 Dec: "probably worth fixing"). rx runs along the frame's x.
  water: [
    { s: 550, halfW: 9.5, channelIn: 14, inside: [[-64, -19.6]], outside: [[-144, -22.6], [-158, -29]] },
    { kind: "lake", centre: [100, 5], rx: 40, ry: 28, depth: 1.2 },
    { kind: "lake", centre: [-66, -19.6], rx: 12, ry: 11, depth: 1 },
    { kind: "lake", centre: [-158, -29], rx: 14, ry: 10, depth: 1 },
  ],
  // Walls where two pieces of road pass within 30 m (the main straight and T1's exit run, the summit hairpin's legs), at
  // the brow's shoulders (so the line takes the brow), and both sides of the Corkscrew's three corners (so its line cannot
  // straighten them across the grass).
  // sides: −1 the track's left, +1 its right.
  walls: [
    { from: 24, to: 64, sides: [-1] }, // the main straight's infield side, beside T1's exit run (24 m away)
    { from: 60, to: 104, sides: [-1, 1] }, // the Pier hairpin, T1 to T1's exit
    { from: 100, to: 132, sides: [-1] }, // T1's exit run and T2's outside, beside the main straight
    { from: 205, to: 235, sides: [-1, 1] }, // the Lookout brow and T5's entry
    { from: 270, to: 352, sides: [-1] }, // the summit hairpin's inside, both legs
    { from: 286, to: 334, sides: [1] }, // the summit hairpin's outside (the drop to the lighthouse)
    { from: 421, to: 446, sides: [-1, 1] }, // T7 (s 423.4 to 444.1)
    { from: 458, to: 480, sides: [-1, 1] }, // T8 (s 459.9 to 478.4)
    { from: 488, to: 507, sides: [-1, 1] }, // T9 (s 490.4 to 505.2)
  ],
  // Tarmac everywhere but the summit straight: dirt from the hairpin's exit (s 328) to the kink (s 370). It was dirt down the
  // Corkscrew (17 Dec), but on dirt the car turns as sharply at its top (24 m/s) as when slow, so no corner there needed a lift
  // (Lagoon v3 Task 5, Ben's "option 2", 18 Dec)
  surface: [{ from: 370, to: 328, kind: "tarmac" }],
  lifts: [],
  // The hill (terrain.js, hill-math.js): metres at s, eased between knots. Level to T2 (s 126), the Climb to the brow
  // (7.6 m at s 217, 12.6 m before T5's apex), a level summit at 7 m through the hairpin (s 280 to 340), down through the
  // kink and the Corkscrew to the flat at s 514. Steepest grade 21% (the brow).
  profile: [[0, 0], [120, 0], [205, 6], [217, 7.6], [229, 6.4], [280, 7], [340, 7], [375, 6.3], [403, 6], [436, 4.5], [499, 0.4], [514, 0]],
  // s is the stand's centre, off its signed offset from the centreline (+ the track's right)
  stands: [
    { s: 82, off: 17, len: 30 }, // outside the Pier hairpin (T1), between it and the lake
    { s: 265, off: -15, len: 30 }, // on the summit's plateau inside the hairpin, facing the lake across the T5 run
  ],
  // The lighthouse (lagoon-dress.js): outside the summit hairpin's apex, on the brow of the drop
  landmark: { s: 310, off: 18, kind: "lighthouse" },
  // The view from the summit to the lake (trees.js keeps the woods out of it): from the road at s 290, past the summit stand,
  // in a wedge widening to the lake. Without it the woods on the slope hid the lake from the top (Task 8 shoot, 18 Dec)
  vista: { s: 290 },
  // The top 10 board (raceway-math.js boardSpot): south of the main straight, turned to the grid's chase camera.
  // From the grid it must sit 25 to 28° off the camera's line (nearer the middle the gantry hides it, further out it leaves
  // the screen); the S-bends fill that band on the infield side, so this is the nearest spot that shows whole at 1024 to 1920:
  // its rows are 10.6 px at 1440, under the 11 of v2's board (ruling, Lagoon v3 Task 4)
  board: { at: [8, -106], face: [-62, -70] },
  // The road home (entries.js venueEntry) and the hub's road from Collateral & Stablecoins (content.js LAGOON_JOIN) meet the
  // main straight's lake side at s 619, 11 m past T10's exit and short of the grid
  home: { s: 619, side: 1 },
  floorMs: 21697,
  limits: { maxSpeed: 35.8, segMaxSpeed: 41.2 },
};
