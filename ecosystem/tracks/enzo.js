// Circuito Enzo (design 2026-11-11-circuito-enzo-design.md 7.3) as a track definition (see track-math.js for the shape).
// Plain data, placed in the hub by content.js (ENZO_PLACE) west of the river. Points are in the track's own frame: x east,
// y north (placeTrack turns it by ENZO_PLACE.turn, 0). A figure 8 whose arms cross near the origin: the north lobe is driven
// anticlockwise and the south lobe clockwise, the over arm (the first pass) running north west to south east over the deck
// and the under arm south west to north east beneath it. Both arms are straight for 100 m or more either side of the
// crossing, so the embankments (overpass-math.js, laid along the deck's axis) sit on the road.
// Every `s` below was computed once with resolveTrack on these points (lap 1181.3 m) and is written as a number; the comment
// names the point it came from (qa/track-enzo-unit.mjs checks each). It ships hidden (track-math.js isHidden) and its layout
// may still move until it opens (the id stays enzo-v1 until then: no lap has been stored on it); once open, a layout change
// needs a new id. Task 9 (11 Nov 2026)
// reshaped Turn 1, the hairpin and the south west corner and moved tarmac into the last two (Turn 1 already was), so
// each is a lift decision on this car (dirt corners are taken flat on a wide line, tight tarmac ones are not); the rounds
// are in tools/lapsim/results/targets.md.
// floorMs is the lap optimiser's best clean lap (tools/lapsim/results/enzo.json, Task 9).
export default {
  id: "enzo-v1",
  name: "Circuito Enzo",
  hidden: true,
  sponsor: { name: "enzoBTC", logo: "lorenzo", colour: 0x0095ab }, // colour: Lorenzo Protocol's primary, https://lorenzo-protocol.xyz/brand-kit (sponsor-math.js)
  half: 6,
  // Each corner is an exact arc (the points along it about 9 m apart), so the radius the lap is built round is the one driven.
  // They came from this polygon, corner by corner [x, y, radius] (a radius of 0 is the vertex itself), the arms crossing at
  // 86 degrees:
  // [62, 67.4, 18], [62, 265, 12], [-85, 265, 55], [-85, 92.4, 55], [85.2, -92.7, 22], [91.1, -119.2, 9],
  // [59, -102.5, 14], [32, -148, 12], [5, -117, 12], [-100, -109, 12].
  points: [
    // 1. The start straight
    [62, 74.4], [62, 84.3], [62, 94.3], [62, 104.2], [62, 114.1], [62, 124],
    [62, 133.9], [62, 143.9], [62, 153.8], [62, 163.7], [62, 173.6], [62, 183.5],
    [62, 193.5], [62, 203.4], [62, 213.3], [62, 223.2], [62, 233.2], [62, 243.1],
    // 2. Turn 1
    [62, 253], [60.4, 259], [56, 263.4], [50, 265],
    // 3. The long curve
    [40, 265], [30, 265], [20, 265], [10, 265], [0, 265], [-10, 265],
    [-20, 265], [-30, 265], [-38.6, 264.3], [-47, 262.3], [-55, 259], [-62.3, 254.5],
    [-68.9, 248.9], [-74.5, 242.3], [-79, 235], [-82.3, 227], [-84.3, 218.6], [-85, 210],
    [-85, 200.4], [-85, 190.8], [-85, 181.2], [-85, 171.5], [-85, 161.9], [-85, 152.3],
    [-85, 142.7], [-85, 133.1], [-85, 123.5], [-85, 113.8], [-84.4, 105.7], [-82.6, 97.7],
    [-79.6, 90.1], [-75.6, 83], [-70.5, 76.6], [-63.9, 69.4], [-57.3, 62.3], [-50.7, 55.1],
    // 4. The over arm
    [-44.1, 47.9], [-37.5, 40.8], [-30.9, 33.6], [-24.3, 26.4], [-17.7, 19.2], [-11.1, 12.1],
    [-4.5, 4.9], [2.1, -2.3], [8.7, -9.5], [15.3, -16.6], [21.8, -23.8], [28.4, -31],
    [35, -38.1], [41.6, -45.3], [48.2, -52.5], [54.8, -59.7], [61.4, -66.8], [68, -74],
    [74.6, -81.2],
    // 5. The hairpin
    [81.2, -88.4], [83.5, -91.4], [85.3, -94.8], [86.5, -98.5], [86.9, -100.3], [85.8, -106.9],
    [80.6, -111], [74, -110.3], [70.7, -108.6],
    // 6. The esses
    [63.9, -107], [57.2, -109], [52.2, -113.9], [48.3, -120.5], [44.4, -127.1], [40.5, -133.7],
    [34.9, -138.6], [27.5, -139.3], [21.1, -135.5], [14.7, -128.1], [8.2, -120.7], [5.9, -118.7],
    [3.1, -117.3], [0.1, -116.6], [-9.3, -115.9], [-18.8, -115.2], [-28.2, -114.5], [-37.6, -113.8],
    [-47.1, -113], [-56.5, -112.3], [-65.9, -111.6],
    // 7. The south west corner
    [-75.4, -110.9], [-83.2, -107.1], [-86.4, -98.9], [-83.3, -90.8],
    // 8. The under arm
    [-76.6, -83.5], [-69.9, -76.2], [-63.2, -68.9], [-56.5, -61.6], [-49.8, -54.4], [-43.1, -47.1],
    [-36.4, -39.8], [-29.7, -32.5], [-23.1, -25.2], [-16.4, -17.9], [-9.7, -10.6], [-3, -3.3],
    [3.7, 3.9], [10.4, 11.2], [17.1, 18.5], [23.8, 25.8], [30.5, 33.1], [37.2, 40.4],
    [43.9, 47.7], [50.6, 54.9],
    // 9. The last corner
    [57.3, 62.2], [59.8, 65.9], [61.5, 70],
  ],
  start: [62, 140],
  // Ten gates after the start line, each on one of the points, none within 30 m of either pass of the crossing (s 539.1 over,
  // 1017.4 under), so no gate can be taken from the wrong level
  gates: [
    { at: [50, 265] }, // s 131.5, Turn 1's exit
    { at: [-85, 210] }, // s 297.7, the long curve
    { at: [-85, 113.8] }, // s 393.7, the long curve's second arc
    { at: [-44.1, 47.9] }, // s 473.5, the climb
    { at: [68, -74] }, // s 639.3, the foot of the drop
    { at: [63.9, -107] }, // s 703.4, the hairpin's exit (the walls' end)
    { at: [-9.3, -115.9] }, // s 801.5, the esses' exit
    { at: [-56.5, -112.3] }, // s 849.4, into the south west corner
    { at: [-43.1, -47.1] }, // s 953.5, past the ramp's landing
    { at: [62, 74.4] }, // s 1115.3, the last corner's exit
  ],
  // On the right half (the south west corner's inside) of the straight out of it, its lip 20 m before [-43.1, -47.1]
  // (s 933.5), 83.9 m before the under pass: the landing comes well before the deck, and the left
  // half of the road is the safer line beside it
  ramps: [{ s: 925.5, side: 1, length: 8, height: 1.9, width: 5.4 }],
  // The hairpin, walled both sides from [81.2, -88.4] (s 659.3) to its exit [63.9, -107] (s 703.4);
  // and Turn 1's inside from [62, 243.1] (s 101.8) to [40, 265] (s 141.9), so its line stays on the road
  // (cut across the grass inside, it is flat at tarmac top)
  walls: [{ from: 659.3, to: 703.4, sides: [-1, 1] }, { from: 101.8, to: 141.9, sides: [-1] }],
  // Tarmac from [-23.1, -25.2] (s 983.5) under the bridge, round the last corner, along the start straight and through Turn 1
  // to [50, 265] (s 131.5); over the bridge from [-24.3, 26.4] (s 503.5) to [21.8, -23.8] (s 571.4), so both arms
  // are tarmac 30 m or more either side of the crossing;
  // the hairpin from [81.2, -88.4] (s 659.3) to [63.9, -107] (s 703.4);
  // the south west corner from [-47.1, -113] (s 839.5) to [-76.6, -83.5] (s 903.6);
  // 505 m, 43% of the lap. Those two corners are tarmac so that each is a lift (on dirt the car takes them flat)
  surface: [
    { from: 983.5, to: 131.5, kind: "tarmac" }, { from: 503.5, to: 571.4, kind: "tarmac" },
    { from: 659.3, to: 703.4, kind: "tarmac" },
    { from: 839.5, to: 903.6, kind: "tarmac" },
  ],
  lifts: [],
  water: [],
  // The main stand on the start straight's outside (east: + is the track's right), from s -20 to 60, clear of the road from
  // Token, which joins 45 m behind the line (content.js ENZO_JOIN)
  stands: [{ s: 20, off: 16, len: 80 }],
  // The top 10 board in the north lobe's infield, 36 m past the line and 33 m off it, turned to the grid's chase camera
  board: { at: [29, 176], face: [62, 115] },
  // The trackside models (enzo-dress.js, Task 13), by lap distance and offset (+ the track's right): the timing tower 21 m
  // behind the line on the infield side, 12 m out, facing the cars coming off the last corner (out of the grid's view, so it
  // never stands between the grid and the board, and the start gantry's beam never cuts across it); the banner arch across
  // the straight 75 m past the line, its feet 11.5 m out, past the stand's end and short of Turn 1's walls; cypresses 13 m off
  // the infield side, from the last corner's exit towards the tower and from past the board to Turn 1, leaving the grid's
  // view of the board open. The stand's side (the right) is left to the stand. The kerbs need no data: they go on the inside
  // of every tarmac corner (enzo-dress-math.js kerbRuns).
  dress: {
    tower: { s: 1160, off: -12 },
    arch: { s: 75, span: 11.5 },
    cypress: { off: -13, step: 8, runs: [[1120, 1144], [56, 96]] },
  },
  bridge: { height: 4.6, run: 46, over: "first" },
  floorMs: 38963,
};
