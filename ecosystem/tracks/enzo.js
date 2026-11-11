// Circuito Enzo (design 2026-11-11-circuito-enzo-design.md 7.3) as a track definition (see track-math.js for the shape).
// Plain data, placed in the hub by content.js (ENZO_PLACE) west of the river. Points are in the track's own frame: x east,
// y north (placeTrack turns it by ENZO_PLACE.turn, 0). A figure 8 whose arms cross at the origin: the north lobe is driven
// anticlockwise and the south lobe clockwise, the over arm (the first pass) running north west to south east over the deck
// and the under arm south west to north east beneath it. Both arms are straight for 100 m or more either side of the
// crossing, so the embankments (overpass-math.js, laid along the deck's axis) sit on the road.
// Every `s` below was computed once with resolveTrack on these points (lap 1215.4 m) and is written as a number; the comment
// names the point it came from (qa/track-enzo-unit.mjs checks each). It ships hidden (track-math.js isHidden) and its layout
// may still move (the optimiser task may move points); once it opens, a layout change needs a new id.
export default {
  id: "enzo-v1",
  name: "Circuito Enzo",
  hidden: true,
  sponsor: null, // a later task sets { name: "enzoBTC", logo: "lorenzo", colour } once sponsor-math.js knows a second sponsor
  half: 6,
  // Each corner is an exact arc (the points along it about 9 m apart), so the radius the lap is built round is the one driven.
  // They came from this polygon, corner by corner [x, y, radius] (a radius of 0 is the vertex itself), the arms crossing at
  // 85 degrees: [62, 67.4, 18], [62, 265, 21], [-85, 265, 55], [-85, 92.4, 55], [85, -92.4, 30], [85, -140, 9],
  // [55, -144, 0], [32, -154, 12], [6, -138, 12], [-22, -152, 12], [-46, -140, 0], [-88, -140, 20], [-88, -95.7, 40].
  points: [
    // 1. The start straight, tarmac, north up the east side of the north lobe (the road from Token joins its outside)
    [62, 74.4], [62, 116.8], [62, 159.2], [62, 201.6],
    // 2. Turn 1, a fast sweeper left (radius 21) into the top of the lobe
    [62, 244], [60.4, 252], [55.8, 258.8], [49, 263.4], [41, 265],
    // 3. The long curve: over the top, left round a 55 m radius, down the west side and left round another onto the arm
    [5.5, 265], [-30, 265], [-38.6, 264.3], [-47, 262.3], [-55, 259], [-62.3, 254.5], [-68.9, 248.9], [-74.5, 242.3],
    [-79, 235], [-82.3, 227], [-84.3, 218.6], [-85, 210], [-85, 178], [-85, 145.9], [-85, 113.9], [-84.4, 105.7],
    [-82.6, 97.8], [-79.6, 90.2], [-75.6, 83.1], [-70.5, 76.7],
    // 4. The climb and the bridge: the over arm, straight south east through the crossing
    [-41, 44.6], [-11.5, 12.5], [18.1, -19.6], [47.6, -51.7], [77.1, -83.8],
    // 5. The drop into the south lobe and the hairpin that tightens, right: a 30 m radius, then a 9 m one
    [81.4, -89.9], [84.1, -96.8], [85, -104.1], [85, -132.1], [82.8, -138], [77.2, -141],
    // 6. The dirt esses west: two flicks, each a 12 m radius
    [55, -144], [37.7, -151.5], [32.1, -152.5], [26.7, -150.7], [11.7, -141.5], [5.9, -139.7], [0, -141], [-16.6, -149.3],
    [-22, -150.6], [-27.4, -149.3], [-46, -140],
    // 7. The south west corner, right: west to north round a 20 m radius, then north east round a 40 m one
    [-68, -140], [-75.7, -138.5], [-82.1, -134.1], [-86.5, -127.7], [-88, -120], [-88, -111.3], [-87.3, -103.9],
    [-85.3, -96.8], [-81.9, -90.1], [-77.4, -84.2],
    // 8. The ramp's straight, then under the bridge: the under arm, straight north east through the crossing
    [-50.5, -54.9], [-23.6, -25.6], [3.4, 3.7], [30.3, 33],
    // 9. The last corner, left (radius 18) onto the start straight
    [57.2, 62.3], [60.8, 67.9],
  ],
  start: [62, 140],
  // Ten gates after the start line, each on one of the points, none within 30 m of either pass of the crossing (s 535.1 over,
  // 1051.5 under), so no gate can be taken from the wrong level
  gates: [
    { at: [41, 265] }, // s 135.5, Turn 1's exit
    { at: [-85, 210] }, // s 293.1, the long curve's first arc's end
    { at: [-85, 113.9] }, // s 390.5, the long curve's second arc's start
    { at: [-41, 44.6] }, // s 474.0, the climb, 61 m before the over pass
    { at: [77.1, -83.8] }, // s 649.2, the foot of the drop, 114 m past it
    { at: [77.2, -141] }, // s 711.3, the hairpin's exit (the walls' end)
    { at: [0, -141] }, // s 794.9, the esses
    { at: [-68, -140] }, // s 868.0, into the south west corner
    { at: [-50.5, -54.9] }, // s 977.5, past the ramp's landing, 74 m before the under pass
    { at: [62, 74.4] }, // s 1149.4, the last corner's exit, 98 m past the under pass
  ],
  // On the right half (the south west corner's inside) of the straight out of it, its lip 20 m before [-50.5, -54.9] (s 957.5),
  // 94 m before the under pass: the landing comes well before the deck, and the left half of the road is the safer line beside it
  ramps: [{ s: 949.5, side: 1, length: 8, height: 1.9, width: 5.4 }],
  // The hairpin, walled both sides from [77.1, -83.8] (s 649.2, 58 m past the embankment's foot) to its exit [77.2, -141] (s 711.3)
  walls: [{ from: 649.2, to: 711.3, sides: [-1, 1] }],
  // Tarmac from [-50.5, -54.9] (s 977.5) under the bridge, round the last corner, along the start straight and through Turn 1
  // to [41, 265] (s 135.5), and over the bridge from [-41, 44.6] (s 474.0) to [47.6, -51.7] (s 605.4): 505 m, 42% of the lap.
  // Both arms are tarmac 60 m or more either side of the crossing
  surface: [{ from: 977.5, to: 135.5, kind: "tarmac" }, { from: 474.0, to: 605.4, kind: "tarmac" }],
  lifts: [],
  water: [],
  // The main stand on the start straight's outside (east: + is the track's right), from s -20 to 60, clear of the road from
  // Token, which joins 45 m behind the line (content.js ENZO_JOIN)
  stands: [{ s: 20, off: 16, len: 80 }],
  // The top 10 board in the north lobe's infield, 36 m past the line and 33 m off it, turned to the grid's chase camera
  board: { at: [29, 176], face: [62, 115] },
  bridge: { height: 4.6, run: 46, over: "first" },
  floorMs: null,
};
