// A small test track: an 8 about 240 by 120 m (two lobes), its arms crossing at the origin at about 90 degrees.
// Points follow x = 120 sin t, z = 60 sin 2t every 30 degrees, so the arms leave the origin along (1, 1) and (-1, 1).
export default {
  id: "figure8-test",
  name: "Figure 8 (test)",
  sponsor: null,
  half: 6,
  points: [
    [0, 0], [60, 52], [104, 52], [120, 0], [104, -52], [60, -52],
    [0, 0], [-60, 52], [-104, 52], [-120, 0], [-104, -52], [-60, -52],
  ],
  start: [120, 0],
  gates: [{ at: [85, 60] }, { at: [85, -60] }, { at: [-85, 60] }, { at: [-85, -60] }],
  bridge: { height: 4.6, run: 46, over: "second" },
  board: { at: [95, 0], face: [120, 0] }, // in the east lobe facing the grid, 95 m from the crossing: the world builds every track's board
};
