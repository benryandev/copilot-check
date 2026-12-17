// qa/track-enzo-unit.mjs: Circuito Enzo's layout (ecosystem/tracks/enzo.js, design 7.3) and its place in the hub (content.js),
// shipped hidden (track-math.js isHidden): a figure 8 west of the river whose arms cross on a bridge (overpass-math.js).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveTrack, surfaceAt, isHidden, hiddenDistrict, shownStops } from '../ecosystem/js/track-math.js';
import { findCrossing, deckOf, deckLocal } from '../ecosystem/js/overpass-math.js';
import { trackBoxes } from '../ecosystem/js/walls-math.js';
import { mapTracks } from '../ecosystem/js/map-math.js';
import { generate } from '../tools/tracks-json.mjs';
import { trackListings } from '../tools/site-pages.mjs';
import * as T from '../ecosystem/js/terrain.js';
import { worldClear } from '../ecosystem/js/trees.js';
import { ROADS, DISTRICTS, RIVER, TRACKS, ENZO, ENZO_PLACE, STOPS } from '../ecosystem/js/content.js';
import enzo from '../ecosystem/tracks/enzo.js';

const t = resolveTrack(enzo); // in its own frame, as tracks.json resolves it
// The gating tests hold in both states of the flag (final review I5): opening the track is removing `hidden: true` from enzo.js.
// While hidden they prove it is left out for a plain visitor; once open, that it is listed like any other track. The flag's
// own rule (isHidden) is checked on a copy with the flag set, so it stays proven after the opening.
const HIDDEN = enzo.hidden === true, closed = { ...enzo, hidden: true };
// Each written s in enzo.js and the point it was computed from: [what, s, point]
const NAMED = [
  ['the ramp\'s lip, 20 m before', enzo.ramps[0].s + enzo.ramps[0].length + 20, [-43.1, -47.1]],
  ['the hairpin\'s walls from', enzo.walls[0].from, [81.2, -88.4]], ['the hairpin\'s walls to', enzo.walls[0].to, [63.9, -107]],
  ['Turn 1\'s inside wall from', enzo.walls[1].from, [62, 243.1]], ['Turn 1\'s inside wall to', enzo.walls[1].to, [40, 265]],
  ['tarmac from', enzo.surface[0].from, [-23.1, -25.2]], ['tarmac to', enzo.surface[0].to, [50, 265]],
  ['the bridge\'s tarmac from', enzo.surface[1].from, [-24.3, 26.4]], ['the bridge\'s tarmac to', enzo.surface[1].to, [21.8, -23.8]],
  ['the hairpin\'s tarmac from', enzo.surface[2].from, [81.2, -88.4]], ['the hairpin\'s tarmac to', enzo.surface[2].to, [63.9, -107]],
  ['the south west corner\'s tarmac from', enzo.surface[3].from, [-47.1, -113]], ['the south west corner\'s tarmac to', enzo.surface[3].to, [-76.6, -83.5]],
];
// The s each gate's comment gives (the gates themselves are placed by their points)
const GATE_S = [131.5, 297.7, 393.7, 473.5, 639.3, 703.4, 801.5, 849.4, 953.5, 1115.3];
// Where the drivable lap lifts (lap distance ranges): the centreline is not a racing line, so it coasts into the corners it
// cannot take flat
const LIFTS = [[55, 110], [620, 675]]; // Turn 1 and the hairpin: the centreline cannot take either flat (it runs wide of gate 1, and into the hairpin's wall)
const lapDist = (a, b, len) => { const d = Math.abs(a - b) % len; return Math.min(d, len - d); };
const ahead = (from, to, len) => (to - from + len) % len; // metres from `from` forward to `to` in lap order
const segDist = (pts, x, z) => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(x - ax - vx * u, z - az - vz * u));
  }
  return best;
};

test('the module: enzo-v1, hidden until it opens, wearing enzoBTC, the bridge as the design gives it, the floor the lap optimiser found', () => {
  assert.equal(enzo.id, 'enzo-v1'); assert.equal(enzo.name, 'Circuito Enzo');
  assert.ok(enzo.hidden === true || !('hidden' in enzo), 'hidden: true, or no flag at all once it opens');
  assert.deepEqual(enzo.sponsor, { name: 'enzoBTC', logo: 'lorenzo', colour: 0x0095ab }, 'enzoBTC (qa/enzo-dressing-unit.mjs)');
  assert.equal(enzo.half, 6);
  assert.deepEqual(Object.keys(enzo.bridge).sort(), ['height', 'over', 'run']);
  assert.equal(enzo.bridge.height, 4.6); assert.equal(enzo.bridge.run, 46); assert.ok(['first', 'second'].includes(enzo.bridge.over));
  assert.equal(enzo.floorMs, JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8')).floorMs, 'results/enzo.json (Task 9)');
  for (const k of ['points', 'start', 'gates', 'ramps', 'walls', 'surface', 'lifts', 'stands', 'board']) assert.ok(k in enzo, k);
});

test('a lap of 1,100 to 1,300 m, the gates in lap order, no sector under 30 m', () => {
  assert.ok(t.len > 1100 && t.len < 1300, `lap ${t.len.toFixed(1)} m`);
  assert.ok(t.gates.every((g, i) => i === 0 || g.s > t.gates[i - 1].s), 'gates in lap order');
  const gaps = t.gates.map((g, i) => (t.gates[(i + 1) % t.gates.length].s - g.s + t.len) % t.len);
  assert.ok(Math.min(...gaps) > 30, `shortest sector ${Math.min(...gaps).toFixed(1)}`);
});

test('exactly one crossing, at 75 degrees or more; its deck resolves in the track\'s frame and in the hub', () => {
  const c = findCrossing(t); // throws on a second crossing
  assert.ok(c, 'the arms cross');
  assert.ok(c.angle >= 75, `the arms cross at ${c.angle.toFixed(1)} degrees`);
  const d = deckOf(t), hub = deckOf(ENZO);
  assert.ok(d && hub);
  assert.ok(Math.abs(d.sOver - hub.sOver) < 0.5 && Math.abs(d.sUnder - hub.sUnder) < 0.5, 'the same passes once placed');
  assert.ok(T.decks.some((dk) => dk.track === 'enzo-v1'), 'the hub builds its deck');
});

test('no gate, the start line included, within 30 m of lap distance of either pass of the crossing', () => {
  const { sOver, sUnder } = findCrossing(t);
  for (const g of t.gates) for (const [what, s] of [['over', sOver], ['under', sUnder]]) {
    assert.ok(lapDist(g.s, s, t.len) >= 30, `gate ${g.i} at s ${g.s.toFixed(1)} is ${lapDist(g.s, s, t.len).toFixed(1)} m from the ${what} pass`);
  }
});

test('the ramp: on one side (a safer line beside it), its lip 60 m or more before the under pass, 60 m or more off the embankments', () => {
  const { sOver, sUnder } = findCrossing(t), d = deckOf(t);
  assert.equal(t.ramps.length, 1);
  const r = t.ramps[0];
  assert.ok(r.side === 1 || r.side === -1, 'a half-width ramp, the other half of the road a way past it');
  const lip = r.s + r.length;
  assert.ok(ahead(lip, sUnder, t.len) >= 60, `lip ${ahead(lip, sUnder, t.len).toFixed(1)} m before the under pass`);
  assert.ok(ahead(sOver, r.s, t.len) < ahead(sOver, sUnder, t.len), 'in the second lobe, between the passes');
  // Every point of the ramp's footprint (its length by its width, set off the centreline) against the embankments' ground:
  // along the over arm halfLen to halfLen + run from the deck's centre, out to halfW + 5 either side
  let near = Infinity;
  for (let s = r.s; s <= lip + 1e-9; s += 0.5) for (const k of [-1, 0, 1]) {
    const p = t.at(s), off = r.side * (t.half - r.width / 2) + (k * r.width) / 2;
    const { u, v } = deckLocal(d, p.x + p.rx * off, p.z + p.rz * off);
    const du = Math.max(0, d.halfLen - Math.abs(u), Math.abs(u) - d.halfLen - d.run), dv = Math.max(0, Math.abs(v) - d.halfW - 5);
    near = Math.min(near, Math.hypot(du, dv));
  }
  assert.ok(near >= 60, `the ramp ${near.toFixed(1)} m from an embankment`);
});

test('no river bridge, ford or other ramp within 60 m of the deck\'s embankments in the hub', () => {
  const d = T.decks.find((dk) => dk.track === 'enzo-v1');
  const fromBanks = (x, z) => { const { u, v } = deckLocal(d, x, z); return Math.hypot(Math.max(0, Math.abs(u) - d.halfLen - d.run), Math.max(0, Math.abs(v) - d.halfW - 5)); };
  for (const c of T.crossings) assert.ok(fromBanks(c.x, c.z) > 60, `a river crossing at (${c.x.toFixed(0)}, ${c.z.toFixed(0)})`);
  for (const j of T.jumps) assert.ok(fromBanks(j.ox, j.oz) > 60, `a ramp at (${j.ox.toFixed(0)}, ${j.oz.toFixed(0)})`);
});

test('both arms carry one surface for 30 m either side of the crossing: tarmac, so under the bridge is tarmac', () => {
  const { sOver, sUnder } = findCrossing(t);
  for (let k = -30; k <= 30; k += 0.5) {
    assert.equal(surfaceAt(t, sUnder + k), 'tarmac', `under arm at ${k}`);
    assert.equal(surfaceAt(t, sOver + k), 'tarmac', `over arm at ${k}`);
  }
});

test('tarmac is 35 to 45% of the lap, and the start line is on it', () => {
  let on = 0;
  for (let s = 0; s < t.len; s += 0.5) if (surfaceAt(t, s) === 'tarmac') on += 0.5;
  assert.ok(on / t.len >= 0.35 && on / t.len <= 0.45, `tarmac ${(100 * on / t.len).toFixed(1)}%`);
  assert.equal(surfaceAt(t, 0), 'tarmac');
});

// The site (design 7.1): west of the river, near (-385, 0), its long axis north to south. The track and 20 m of run-off past
// its edges stay 25 m from every other road, plaza, water and track, and inside the world's radius less 45 m (the edge rise
// starts 25 m inside the radius)
test('placed west of the river near (-385, 0), long axis north to south, with run-off clear of everything and inside the edge', () => {
  assert.ok(Math.hypot(ENZO_PLACE.at[0] + 385, ENZO_PLACE.at[1]) < 30, `centred at ${ENZO_PLACE.at}`);
  const xs = ENZO.pts.map((p) => p[0]), zs = ENZO.pts.map((p) => p[1]);
  assert.ok(Math.max(...zs) - Math.min(...zs) > 1.5 * (Math.max(...xs) - Math.min(...xs)), 'longer north to south than east to west');
  const reach = ENZO.half + 20; // the run-off's outer edge from the centreline
  const far = Math.max(...ENZO.pts.map(([x, z]) => Math.hypot(x, z)));
  assert.ok(far + reach <= T.WORLD.radius - 45, `run-off edge ${(far + reach).toFixed(1)} m from HQ, radius ${T.WORLD.radius}`);
  const pts = ENZO.pts.filter((_, i) => i % 2 === 0);
  const gap = (fn) => Math.min(...pts.map(([x, z]) => fn(x, z))) - reach;
  for (const r of ROADS) {
    if ((r.kind === 'track' && r.track === ENZO.id) || r.to === 'enzo') continue; // its own loop and the road to it
    const half = r.half ?? 3.6, g = gap((x, z) => segDist(r.track ? r.points.concat([r.points[0]]) : r.points, x, z) - half);
    assert.ok(g >= 25, `${r.kind} ${r.from} to ${r.to}: ${g.toFixed(1)} m`);
  }
  for (const d of Object.values(DISTRICTS)) if (d.plaza !== false) {
    const g = gap((x, z) => Math.hypot(x - d.centre[0], z - d.centre[1]) - d.radius);
    assert.ok(g >= 25, `${d.key} plaza: ${g.toFixed(1)} m`);
  }
  for (const w of T.waters) {
    const g = w.pts ? gap((x, z) => segDist(w.pts, x, z) - w.half) : gap((x, z) => Math.hypot(x - w.x, z - w.z) - Math.max(w.rx, w.ry));
    assert.ok(g >= 25, `water: ${g.toFixed(1)} m`);
  }
  assert.ok(gap((x, z) => segDist(RIVER.points, x, z) - RIVER.half) >= 25, 'the river');
  for (const o of TRACKS) if (o.track !== ENZO) {
    const g = gap((x, z) => Math.min(...o.track.pts.map(([a, b]) => Math.hypot(x - a, z - b))) - o.track.half);
    assert.ok(g >= 25, `${o.track.id}: ${g.toFixed(1)} m`);
  }
});

// Every `s` written in the module is the named point's on the resolved track, as lagoon.js's are
test('every written s is the named point\'s s on the resolved track (to 0.5 m)', () => {
  const sAt = (x, y) => t.sOf(t.toWorld(x, y));
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.5 || Math.abs(Math.abs(a - b) - t.len) < 0.5, `${what}: written ${a}, resolved ${b.toFixed(1)}`);
  for (const [what, written, point] of NAMED) near(written, sAt(...point), `${what} at [${point}]`);
  assert.deepEqual(t.gates.slice(1).map((g) => Math.round(g.s * 10) / 10), GATE_S, 'the gates\' comments');
  const c = findCrossing(t);
  near(539.1, c.sOver, 'the over pass'); near(1017.4, c.sUnder, 'the under pass'); near(1181.3, t.len, 'the lap');
});

// No wall but the deck's own parapets stands on a raised arm: within the deck's reach a box that blocks both levels is off
// both arms' roads (an under-arm wall beneath the deck carries level 0, trackBoxes)
test('within the deck\'s reach every wall box carries a level or stands off both arms\' roads', () => {
  const d = deckOf(ENZO), reach = Math.hypot(d.halfLen + d.run, d.halfW + 5) + 10;
  const arm = (s0) => { const out = []; for (let k = -reach - 20; k <= reach + 20; k += 1) { const p = ENZO.at(s0 + k); out.push([p.x, p.z]); } return out; };
  const arms = [arm(d.sUnder), arm(d.sOver)];
  for (const b of trackBoxes(ENZO)) {
    if (b.level !== undefined || Math.hypot(b.cx - d.x, b.cz - d.z) > reach) continue;
    for (const a of arms) {
      const g = segDist(a, b.cx, b.cz) - Math.hypot(b.hx, b.hz);
      assert.ok(g >= ENZO.half, `a wall box at (${b.cx.toFixed(1)}, ${b.cz.toFixed(1)}) ${g.toFixed(1)} m from an arm's centreline`);
    }
  }
});

test('no tree on the track, its run-off, its embankments or the under arm beneath the deck', () => {
  const d = T.decks.find((dk) => dk.track === 'enzo-v1');
  for (let s = 0; s < ENZO.len; s += 4) {
    const p = ENZO.at(s);
    for (let v = -(ENZO.half + 20); v <= ENZO.half + 20; v += 2) assert.equal(worldClear(p.x + p.rx * v, p.z + p.rz * v), false, `s ${s} offset ${v}`);
  }
  const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  for (let u = -(d.halfLen + d.run); u <= d.halfLen + d.run; u += 2) for (let v = -(d.halfW + 5); v <= d.halfW + 5; v += 1) {
    assert.equal(worldClear(d.x + fx * u - fz * v, d.z + fz * u + fx * v), false, `deck or embankment at u ${u} v ${v}`);
  }
});

// Hidden (design 7.7): in the world (terrain, roads, colliders, ?track=enzo) but left out of the Map's Tracks tab, the site's
// listings and any count of tracks shown to visitors, unless on localhost or with ?enzo=1
test('isHidden: a hidden track is hidden unless on localhost or with ?enzo=1; a track without the flag never is', () => {
  assert.equal(isHidden(closed, { local: false, search: '' }), true);
  assert.equal(isHidden(closed, { local: true, search: '' }), false);
  assert.equal(isHidden(closed, { local: false, search: '?enzo=1' }), false);
  assert.equal(isHidden(closed, { local: false, search: '?mp=0&enzo=1' }), false);
  assert.equal(isHidden(closed, { local: false, search: '?enzo=0' }), true);
  assert.equal(isHidden(closed, { local: false, search: '?track=enzo' }), true, 'the deep link alone does not list it');
  for (const f of [{ local: false, search: '' }, { local: false, search: '?enzo=0' }, { local: false, search: '?track=enzo' }]) assert.equal(isHidden(enzo, f), HIDDEN, `the committed flag, ${f.search || 'a plain visitor'}`);
  for (const o of TRACKS) if (o.track !== ENZO) assert.equal(isHidden(o.track, { local: false, search: '' }), false, o.track.id);
});

test('the Map\'s tracks and the site listings leave a hidden track out; ?enzo=1 brings it back to the Map', () => {
  const all = TRACKS.map((o) => o.track), shut = all.map((x) => (x === ENZO ? { ...x, hidden: true } : x));
  const three = ['realfi-v1', 'lagoon-v3', 'enzo-v1'];
  assert.deepEqual(mapTracks(shut, { local: false, search: '' }).map((x) => x.id), ['realfi-v1', 'lagoon-v3']);
  assert.deepEqual(mapTracks(shut, { local: false, search: '?enzo=1' }).map((x) => x.id), three);
  assert.deepEqual(mapTracks(shut, { local: true, search: '' }).map((x) => x.id), three);
  assert.deepEqual(mapTracks(all, { local: false, search: '' }).map((x) => x.id), HIDDEN ? ['realfi-v1', 'lagoon-v3'] : three, 'the committed flag');
  // the site's Tracks listings, as tools/site-pages.mjs buildAll makes them: a track with a shown stop is listed as that stop only
  // (Circuito Enzo once open, as the Raceway), a hidden one not at all
  const plain = { local: false, search: '' }, listed = (list) => trackListings(list, shownStops(STOPS, list, plain)).map((l) => l.key);
  assert.deepEqual(listed(TRACKS), ['lagoon'], 'the stops page and llms.txt list the Lagoon alone');
  assert.deepEqual(listed(TRACKS.map((o) => (o.track === ENZO ? { ...o, track: { ...o.track, hidden: true } } : o))), ['lagoon'], 'hidden');
  assert.deepEqual(listed(TRACKS.map((o) => (o.track === ENZO ? { ...o, track: { ...o.track, hidden: false } } : o))), ['lagoon'], 'open: listed as its stop');
});

test('no signpost names it while hidden: not on its road, not as an arm on Token\'s post (build.js namesHidden)', () => {
  const world = { districts: T.districts(), roads: T.roads, tracks: T.tracks() }, live = { local: false, search: '' };
  const shut = { ...world, tracks: world.tracks.map((x) => (x.id === ENZO.id ? { ...x, hidden: true } : x)) };
  assert.equal(hiddenDistrict('enzo', shut, live), true);
  assert.equal(hiddenDistrict('enzo', shut, { local: false, search: '?enzo=1' }), false);
  assert.equal(hiddenDistrict('enzo', world, live), HIDDEN, 'the committed flag: named on its signs once open');
  for (const k of ['lagoon', 'raceway', 'token', 'community', 'chains']) assert.equal(hiddenDistrict(k, world, live), false, k);
  const src = readFileSync('ecosystem/js/build.js', 'utf8');
  assert.match(readFileSync('ecosystem/js/sign-math.js', 'utf8'), /if \(hidden\(e\.to\)\) continue;/, 'Token\'s post: no arm to a hidden track (the arms moved to sign-math.js, 14 Nov 2026)');
  assert.match(src, /hidden: namesHidden/, 'and build.js hands it namesHidden');
  assert.match(src, /if \(r\.kind !== "track-road" \|\| namesHidden\(r\.to\)\) return;/, 'no signpost on its road');
});

test('the registry: enzo-v1 with its checkpoints and length, minMs 0.97 of its floor, maxSpeed from results/enzo.json, segMaxSpeed pinned for the corner cut', async () => {
  const reg = await generate(), e = reg['enzo-v1'], res = JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8'));
  assert.deepEqual(Object.keys(e).sort(), ['checkpoints', 'length', 'maxSpeed', 'minMs', 'name', 'segMaxSpeed']);
  assert.equal(e.name, 'Circuito Enzo'); assert.deepEqual(e.checkpoints, t.checkpoints); assert.equal(e.length, Math.floor(t.len));
  assert.equal(e.minMs, Math.round(0.97 * res.floorMs)); assert.equal(e.maxSpeed, res.limits.maxSpeed); assert.equal(e.segMaxSpeed, 68); // tools/tracks-json.mjs PINS since 4 Dec 2026 (the optimiser's was res.limits.segMaxSpeed, 43.9): qa/enzo-cut-unit.mjs
  assert.deepEqual(JSON.parse(readFileSync('ecosystem/tracks/tracks.json', 'utf8'))['enzo-v1'], e, 'tracks.json regenerated');
});

// Drivable (design 7.3): a centreline lap with the lifts at the corners that need one completes, every gate in order, on the
// hub's height field with the deck; full throttle on the centreline is allowed to fail (lifting is meant to be a decision)
test('a centreline lap with lifts completes with every gate in order', async () => {
  const { trackForCli, makeSim } = await import('../tools/lapsim/sim.mjs');
  try {
    const track = await trackForCli('enzo');
    const sim = await makeSim({ track });
    const r = sim.runLap(() => 0, { look: 9, thrFn: (s) => (LIFTS.some(([a, b]) => s >= a && s <= b) ? 0 : 1), maxT: 80, slowAfter: 70, log: true });
    assert.equal(r.valid, true, `${r.reason}, missed ${r.missed}`);
    const order = r.crossings.filter((c) => c.fwd).map((c) => c.i);
    assert.deepEqual(order.slice(order.indexOf(0), order.indexOf(0) + t.gates.length + 1), [...t.gates.map((g) => g.i), 0]);
    assert.ok(r.ms > 38000 && r.ms < 60000, `${r.ms} ms`);
  } finally { T.configureTerrain(T.hubConfig()); }
});
