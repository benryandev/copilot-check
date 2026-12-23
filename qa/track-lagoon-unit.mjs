// qa/track-lagoon-unit.mjs: the Lagoon v3's layout (ecosystem/tracks/lagoon.js; design ~/Dev/Strike/docs/superpowers/specs/
// 2026-12-17-lagoon-v3-design.md, section 6) resolved by track-math.js, and placed in the hub
import test from 'node:test'; import assert from 'node:assert/strict';
import { resolveTrack, inStretch } from '../ecosystem/js/track-math.js';
import { RAMP, LIP_SETBACK } from '../ecosystem/js/jump-math.js';
import { profileAt } from '../ecosystem/js/hill-math.js';
import { cutLine } from '../tools/lapsim/cut.mjs';
import * as T from '../ecosystem/js/terrain.js';
import { TRACKS, LAGOON_JOIN, trackJoin } from '../ecosystem/js/content.js';
import { boardSpot } from '../ecosystem/js/raceway-math.js';
import { standBoxes } from '../ecosystem/js/stands.js';
import lagoon from '../ecosystem/tracks/lagoon.js';
import { worldTreeSpots } from '../ecosystem/js/trees.js';

// in its frame (track-math.js frameToWorld: y north), so a side (+ the track's right) is the side the world builds
const t = resolveTrack({ ...lagoon, frame: { origin: [0, 0], angle: 0 } }), L = t.len;
const H = (s) => profileAt(lagoon.profile, s, L);
// The resolved centreline's turning radius at s (three points 3 m apart) and its heading change over a stretch
const radiusAt = (s) => { const a = t.at(s - 3), b = t.at(s), c = t.at(s + 3); const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ca = Math.hypot(a.x - c.x, a.z - c.z); const ar = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2; return ar > 1e-9 ? (ab * bc * ca) / (4 * ar) : Infinity; };
const heading = (s) => Math.atan2(t.at(s).fz, t.at(s).fx);
const turn = (a, b) => { let d = 0; for (let s = a; s < b; s += 1) { let e = heading(s + 1) - heading(s); while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI; d += e; } return Math.abs(d) * 180 / Math.PI; };
// The corners (lagoon.js's header and the design's table): [name, from s, to s] where the centreline is curved
const CORNERS = [['T1', 63.9, 81.9], ['T1x', 83.9, 99.8], ['T2', 115.9, 137.8], ['T3', 141.7, 161.7], ['T4', 165.7, 187.6], ['T5', 218, 243.3], ['T6', 289.9, 309.5], ['T6x', 311.4, 328.6], ['T7', 423.4, 444.1], ['T8', 459.9, 478.4], ['T9', 490.4, 505.2], ['T10', 586.4, 608.4]]; // T7 to T10 after the Corkscrew was sharpened (18 Dec)

test('lagoon-v3 resolves: about 655 m, ten gates in order, no sector under 36 m, the start on the main straight', () => {
  assert.equal(lagoon.id, 'lagoon-v3'); assert.equal(lagoon.name, 'The Lagoon'); assert.equal(lagoon.sponsor, null); assert.equal(t.half, 6);
  assert.deepEqual(lagoon.start, [-40, -70]);
  assert.ok(L > 600 && L < 680, `lap ${L}`);
  assert.equal(t.gates.length - 1, 10); assert.equal(t.checkpoints.length, 10);
  assert.ok(t.gates.every((g, i) => i === 0 || g.s > t.gates[i - 1].s), 'in lap order');
  const gaps = t.gates.map((g, i) => (t.gates[(i + 1) % t.gates.length].s - g.s + L) % L);
  assert.ok(Math.min(...gaps) >= 36, `shortest sector ${Math.min(...gaps).toFixed(1)}`);
  assert.deepEqual(lagoon.lifts, [], 'the hill is the profile, not a crest');
});

test('every corner of 45° or more is tight (16 m or less); the only wide bend is the kink, under 30°', () => {
  for (const [name, a, b] of CORNERS) {
    const deg = turn(a - 3, b + 3), r = Math.min(...Array.from({ length: Math.ceil(b - a) + 1 }, (_, i) => radiusAt(a + i)));
    assert.ok(deg >= 45, `${name} turns ${deg.toFixed(0)}°`); assert.ok(r <= 16, `${name}'s tightest radius ${r.toFixed(1)} m`);
  }
  assert.ok(turn(360, 385) < 30, `the kink turns ${turn(360, 385).toFixed(0)}°`);
  // between the corners nothing else turns 45°: the straights and the kink only
  const touches = (s) => CORNERS.some(([, a, b]) => s + 20 >= a - 3 && s <= b + 3); // a 20 m window that reaches a corner
  for (let s = 0; s < L; s += 5) if (!touches(s)) assert.ok(turn(s, s + 20) < 45, `a sweeper at s ${s}`);
});

test('the longest run with no bend over 10° in 20 m is the main straight, 120 m at most', () => {
  let run = 0, longest = 0, at = 0;
  for (let s = 0; s < 2 * L; s += 2) { if (turn(s, s + 20) < 10) { run += 2; if (run > longest) { longest = run; at = s; } } else run = 0; }
  assert.ok(longest <= 120, `${longest} m ending at s ${(at % L).toFixed(0)}`);
});

test('the hill: 7 to 8 m at its peak, the brow 10 to 15 m before T5\'s apex, grades 22% at most, flat at the start and the jump', () => {
  const peak = Math.max(...lagoon.profile.map(([, h]) => h));
  assert.ok(peak >= 7 && peak <= 8, `peak ${peak}`);
  const [brow] = lagoon.profile.find(([, h]) => h === peak), t5Apex = (218 + 243.3) / 2;
  assert.ok(t5Apex - brow >= 10 && t5Apex - brow <= 15, `the brow ${(t5Apex - brow).toFixed(1)} m before T5's apex`);
  let grade = 0; for (let s = 0; s < L; s += 0.5) grade = Math.max(grade, Math.abs(H(s + 0.5) - H(s)) / 0.5);
  assert.ok(grade <= 0.22, `steepest grade ${(grade * 100).toFixed(1)}%`);
  for (const s of [L - 30, 0, 30, 100]) assert.equal(H(s), 0, `level at s ${s}`);
  // the summit is level through its hairpin, so both legs and the stand inside it stand at one height
  for (let s = 280; s <= 340; s += 5) assert.equal(H(s), 7, `the summit at s ${s}`);
});

test('the jump: ramp and inlet on the flat foot of the hill, the lip on the near bank, a gate 10.5 m past the far bank, tarmac run-up', () => {
  const [r] = lagoon.ramps, w = lagoon.water[0];
  assert.deepEqual({ side: r.side, length: r.length, height: r.height, width: r.width }, { side: 0, length: 8, height: 1.9, width: 5.4 });
  assert.equal(r.s, w.s - w.halfW - RAMP.length - LIP_SETBACK, 'the lip on the near bank');
  for (let s = r.s - 10; s <= w.s + w.halfW + 10; s += 1) assert.equal(H(s), 0, `flat at s ${s}`);
  assert.ok(t.gates.some((g) => Math.abs(g.s - (w.s + w.halfW + 10.5)) < 0.01), 'a gate 10.5 m past the far bank');
  // On dirt (top 24) no car clears a 19 m inlet (92% of tarmac's top is needed): the whole run-up from T9's exit is tarmac
  const [tarmac] = lagoon.surface, t9out = CORNERS.find(([n]) => n === 'T9')[2];
  for (let s = Math.floor(t9out); s <= r.s + r.length; s += 1) assert.ok(inStretch(s, tarmac.from, tarmac.to, L), `tarmac at s ${s} on the run-up`);
});

// Dirt down the Corkscrew (17 Dec) let the floor line take all three corners flat out: on dirt the car turns as sharply at its
// top (24 m/s) as when slow. Ben's option 2 (18 Dec): the Corkscrew on tarmac, dirt on the summit straight only
test('surface: tarmac everywhere but the summit straight, dirt from the hairpin\'s exit to the kink', () => {
  const [tm] = lagoon.surface; assert.equal(lagoon.surface.length, 1); assert.equal(tm.kind, 'tarmac');
  for (const s of [0, 82, 150, 217, 310, 380, 434, 469, 498, 540, 600]) assert.ok(inStretch(s, tm.from, tm.to, L), `tarmac at s ${s}`);
  for (const s of [332, 345, 360, 368]) assert.ok(!inStretch(s, tm.from, tm.to, L), `dirt at s ${s}`);
});

test('two pieces of road more than 60 m apart along the lap are at least 24 m apart, and walled where under 30 m', () => {
  const walledAt = (s, side) => lagoon.walls.some((w) => inStretch(s, w.from, w.to, L) && w.sides.includes(side));
  let closest = Infinity;
  for (let a = 0; a < L; a += 2) for (let b = a + 60; b < L; b += 2) {
    if (L - (b - a) < 60) continue;
    const p = t.at(a), q = t.at(b), d = Math.hypot(p.x - q.x, p.z - q.z);
    closest = Math.min(closest, d);
    if (d >= 30) continue;
    const sideA = Math.sign((q.x - p.x) * p.rx + (q.z - p.z) * p.rz), sideB = Math.sign((p.x - q.x) * q.rx + (p.z - q.z) * q.rz);
    assert.ok(walledAt(a, sideA) && walledAt(b, sideB), `s ${a} and s ${b}, ${d.toFixed(1)} m apart, walled on the sides that face`);
  }
  assert.ok(closest >= 24 - 0.5, `closest ${closest.toFixed(1)} m`);
});

// v2's rule was 88% through the gates alone. On a lap of 11 to 16 m corners and a 12 m road the shortest line takes every
// corner's inside, so even 15 gates reach 82.6% (ruling, Lagoon v3 Task 4): v3's ten hold 80% alone and 87% with its walls
// as windows, and the lap optimiser (which drives the grass, legal) sets the floor from what a real line can do. The sharper
// Corkscrew (18 Dec) took gates alone to 79.0% (no placing of its two gates passes 79.2%): its walls, solid in the world, are
// what holds the line there, and with them the lap is still over 87%
test('the cut line: over 78% of the lap through the gates alone, over 87% with the walls', () => {
  const g = cutLine(t, { wallsAsGates: false }), w = cutLine(t);
  assert.ok(g.ratio > 0.78, `gates alone ${g.ratio.toFixed(3)}`); assert.ok(w.ratio > 0.87, `with the walls ${w.ratio.toFixed(3)}`);
});

test('in the hub: the grid, the board, the board camera\'s spot, both stands and the road\'s join stand on level ground', () => {
  const P = TRACKS.find((x) => x.key === 'lagoon').track;
  const spread = (pts) => { const h = pts.map(([x, z]) => T.groundHeight(x, z)); return Math.max(...h) - Math.min(...h); };
  const g = P.at(P.len - 14), grid = [-2, 0, 2].flatMap((u) => [-4, 0, 4].map((v) => [g.x + g.fx * u + g.rx * v, g.z + g.fz * u + g.rz * v]));
  assert.ok(spread(grid) < 0.3, `the grid ${spread(grid).toFixed(2)} m`);
  const b = boardSpot(P), c = Math.cos(b.yaw), sn = Math.sin(b.yaw), board = [[b.x, b.z], ...[-5.5, 5.5].map((l) => [b.x + l * c, b.z - l * sn])];
  assert.ok(spread(board) < 0.3, `the board ${spread(board).toFixed(2)} m`);
  // the board zoom's camera stands in front of the panel at its height (focus-math.js focusPose): level ground out to 40 m in
  // front keeps it well clear (the panel's foot is 5 m up on its legs)
  const front = Array.from({ length: 9 }, (_, i) => [b.x + sn * i * 5, b.z + c * i * 5]);
  assert.ok(Math.max(...front.map(([x, z]) => T.groundHeight(x, z))) < T.groundHeight(b.x, b.z) + 2, 'level in front of the board');
  // a stand stands on footings a metre below its lowest ground (stands.js standLow), so a slope of up to a metre is covered
  for (const s of standBoxes(P)) {
    const k = Math.cos(s.yaw), q = Math.sin(s.yaw), pts = [];
    for (const u of [-s.hx, 0, s.hx]) for (const v of [-s.hz, 0, s.hz]) pts.push([s.cx + u * k + v * q, s.cz - u * q + v * k]);
    assert.ok(spread(pts) <= 1, `the stand at s ${s.s}: ${spread(pts).toFixed(2)} m`);
  }
  const j = trackJoin(P, LAGOON_JOIN), join = [0, 10, 20, 30].map((k) => [j.x + j.nx * k, j.z + j.nz * k]);
  assert.ok(spread(join) < 0.3, `the join ${spread(join).toFixed(2)} m`);
});

// The lake from the summit (Task 8 shoot, 18 Dec: from the summit straight the woods hid it): from 3 m over the road at the
// track's vista (s 290, past the summit stand, which stands in the line from further back) the lines of sight to the lake's
// middle and to either side of it pass every tree: a tree (trees.js: its top 8.1 m and its crown 2.3 m wide at scale k) blocks
// a line that passes within its crown's radius below its top
test('the lake shows from the summit: no tree stands in the view from the vista to the lake', () => {
  T.configureTerrain(T.hubConfig());
  const P = T.tracks().find((t) => t.id === 'lagoon-v3'), lake = lagoon.water.find((w) => w.kind === 'lake');
  assert.deepEqual(P.vista, { s: 290 });
  const o = P.at(P.vista.s), oy = T.groundHeight(o.x, o.z) + 3, { list } = worldTreeSpots();
  const targets = [[0, 0], [0, 0.5], [0, -0.5]].map(([a, b]) => P.toWorld(lake.centre[0] + lake.rx * a, lake.centre[1] + lake.ry * b));
  const blocked = [];
  for (const [lx, lz] of targets) {
    const vx = lx - o.x, vz = lz - o.z, l2 = vx * vx + vz * vz;
    for (const t of list) {
      const u = ((t.x - o.x) * vx + (t.z - o.z) * vz) / l2;
      if (u <= 0 || u >= 1) continue;
      const d = Math.hypot(t.x - o.x - vx * u, t.z - o.z - vz * u), y = oy + (T.WATER_LEVEL - oy) * u;
      if (d < 2.3 * t.k && y < T.groundHeight(t.x, t.z) + 8.1 * t.k) blocked.push(`${t.x.toFixed(0)},${t.z.toFixed(0)}`);
    }
  }
  assert.equal(blocked.length, 0, `${blocked.length} trees in the view: ${[...new Set(blocked)].slice(0, 6).join(' ')}`);
});

// The lake reads from the summit (Ben, 18 Dec: "probably worth fixing"): 160 m off and 73° to the right of the road, it showed
// as a thin band at the frame's edge, 1.5° of the view from near shore to far. From 3 m over the road at the vista its near and
// far shores now lie 6° or more apart, its middle within 45° of the road's heading (in the chase camera's view as the car
// climbs to the hairpin), and the ground clears the line to its near shore
test('the lake fills the view from the summit: 6° or more from near shore to far, within 45° of the road ahead', () => {
  T.configureTerrain(T.hubConfig());
  const P = T.tracks().find((t) => t.id === 'lagoon-v3'), lake = lagoon.water.find((w) => w.kind === 'lake');
  const o = P.at(P.vista.s), oy = T.groundHeight(o.x, o.z) + 3;
  let near = Infinity, far = 0, nearAt = null;
  for (let a = 0; a < 2 * Math.PI; a += 0.02) {
    const [x, z] = P.toWorld(lake.centre[0] + lake.rx * Math.cos(a), lake.centre[1] + lake.ry * Math.sin(a)), d = Math.hypot(x - o.x, z - o.z);
    if (d < near) { near = d; nearAt = [x, z]; }
    far = Math.max(far, d);
  }
  const span = (Math.atan((oy - T.WATER_LEVEL) / near) - Math.atan((oy - T.WATER_LEVEL) / far)) * 180 / Math.PI;
  assert.ok(span >= 6, `the lake spans ${span.toFixed(2)}° of the view (near shore ${near.toFixed(0)} m, far ${far.toFixed(0)} m)`);
  const [cx, cz] = P.toWorld(lake.centre[0], lake.centre[1]);
  let off = (Math.atan2(cz - o.z, cx - o.x) - Math.atan2(o.fz, o.fx)) * 180 / Math.PI;
  off = ((off + 540) % 360) - 180;
  assert.ok(Math.abs(off) <= 45, `the lake's middle ${off.toFixed(0)}° off the road's heading`);
  for (let k = 0.05; k < 1; k += 0.05) {
    const x = o.x + (nearAt[0] - o.x) * k, z = o.z + (nearAt[1] - o.z) * k;
    assert.ok(T.groundHeight(x, z) < oy + (T.WATER_LEVEL - oy) * k, `the ground blocks the near shore ${(k * 100).toFixed(0)}% of the way`);
  }
});
test('the lake lies east of the summit\'s hairpin, in sight of it, and no hill stands over any water', () => {
  const P = TRACKS.find((x) => x.key === 'lagoon').track, hill = T.hillOf(P.id);
  const lake = lagoon.water.find((w) => w.kind === 'lake');
  assert.ok(lake.centre[0] > 40, 'east of the summit hairpin (x 40) in the frame');
  for (const w of lagoon.water.filter((x) => x.kind === 'lake')) {
    for (let a = 0; a < 2 * Math.PI; a += 0.3) for (const k of [0, 0.5, 0.9]) {
      const [x, z] = P.toWorld(w.centre[0] + w.rx * k * Math.cos(a), w.centre[1] + w.ry * k * Math.sin(a));
      assert.equal(hill.lift(x, z), 0, `no hill over the lake at ${w.centre}`);
    }
  }
  // in sight: from 2 m above the summit's apex (s 310) the line to the lake's open water (its middle, toward the track) clears the ground
  const s = P.at(310), y0 = T.groundHeight(s.x, s.z) + 2, [lx, lz] = P.toWorld(lake.centre[0], lake.centre[1] + lake.ry * 0.6);
  for (let k = 0.05; k < 1; k += 0.05) { const x = s.x + (lx - s.x) * k, z = s.z + (lz - s.z) * k; assert.ok(T.groundHeight(x, z) < y0 + (0 - y0) * k + 0.5, `the view is blocked ${(k * 100).toFixed(0)}% of the way`); }
});

// The Christmas card (Ben, 23 Dec) took over from the Lagoon's launch card, which shared the world page from 19 Dec. The dressing
// takes itself down on 2 January (festive-math.js) but these tags are static: put og.png back with a deploy then.
test("the world page shares the Christmas card while the dressing is up", async () => {
  const { readFileSync, statSync } = await import('node:fs');
  const page = readFileSync(new URL('../ecosystem/index.html', import.meta.url), 'utf8');
  assert.match(page, /<meta property="og:image" content="https:\/\/strikedrive\.xyz\/ecosystem\/img\/og-xmas\.png">/);
  assert.match(page, /<meta name="twitter:image" content="https:\/\/strikedrive\.xyz\/ecosystem\/img\/og-xmas\.png">/);
  assert.match(page, /<meta property="og:image:alt" content="[^"]*Christmas tree[^"]*">/);
  assert.ok(statSync(new URL('../ecosystem/img/og-xmas.png', import.meta.url)).size > 0);
});
