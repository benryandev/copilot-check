// qa/ghost-level-unit.mjs: the ghost keeps its level at a bridge deck (Circuito Enzo Task 7). Its lap distance at each trace
// sample is worked out once, walking the trace forward along the track (ghost-math.js traceLapDistances), and interpolated
// between samples (tracePose), so the level (overpass-math.js armLevel) never comes from re-projecting x and z on the footprint,
// where both arms are under the car. Drawn as race.js ghostTick draws it, on the figure 8 fixture (qa/fixtures/figure8-world.mjs).
import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../ecosystem/js/terrain.js';
import { onFootprint } from '../ecosystem/js/overpass-math.js';
import { traceLapDistances, tracePose, ghostLevel } from '../ecosystem/js/ghost-math.js';
import { flyY } from '../ecosystem/js/peers-math.js';
import { figure8World, restoreHub } from './fixtures/figure8-world.mjs';

test.afterEach(restoreHub);

const SPEED = 24; // m/s along the centreline
const round1 = (v) => Math.round(v * 10) / 10, round2 = (v) => Math.round(v * 100) / 100;
// A lap along the centreline, a sample every 100 ms ([t, x, z, heading] in the world, rounded as traceSample rounds), then
// thinned like an old stored ghost to every `k`-th sample (the last kept)
function lapTrace(track, k = 1) {
  const ms = Math.round((track.len / SPEED) * 1000), out = [];
  const at = (t) => { const p = track.at((SPEED * t) / 1000); return [t, round1(p.x), round1(p.z), round2(Math.atan2(-p.fx, -p.fz))]; };
  for (let t = 0; t < ms; t += 100) out.push(at(t));
  out.push(at(ms));
  return k > 1 ? out.filter((_, i) => i % k === 0 || i === out.length - 1) : out;
}
// Every frame of the ghost's lap at 60 Hz as race.js ghostTick draws it: { e, x, z, s, level, y }
function drive(track, deck, trace) {
  const lapS = traceLapDistances(track, trace), ms = trace.at(-1)[0], dt = 1 / 60, frames = [];
  let st = null;
  for (let e = 0; e <= ms; e += 1000 / 60) {
    const p = tracePose(trace, lapS, e);
    const level = ghostLevel({ deck, len: track.len }, p.s);
    const g = T.groundHeight(p.x, p.z, level);
    st ||= { y: g, vy: 0, air: false };
    frames.push({ e, x: p.x, z: p.z, s: p.s, level, g, y: flyY(st, g, dt) });
  }
  return frames;
}
// The samples either side of a pass over the footprint: the last before it and the first after it
function straddle(trace, deck, near) {
  const on = trace.map(([, x, z]) => onFootprint(deck, x, z));
  let first = -1;
  for (let i = 0; i < trace.length; i++) if (on[i] && near(i)) { first = i; break; }
  let last = first;
  while (last + 1 < trace.length && on[last + 1]) last++;
  return [trace[first - 1][0], trace[last + 1][0]];
}

test('lap distances: one per sample, increasing, within 1 m of where the sample was taken (both passes of the crossing)', async () => {
  const { track } = await figure8World();
  const trace = lapTrace(track, 2), lapS = traceLapDistances(track, trace);
  assert.equal(lapS.length, trace.length);
  for (let i = 0; i < trace.length; i++) {
    const want = (SPEED * trace[i][0]) / 1000;
    assert.ok(Math.abs(lapS[i] - want) < 1, `sample ${i} at ${trace[i][0]} ms: ${lapS[i].toFixed(2)} for ${want.toFixed(2)}`);
    if (i) assert.ok(lapS[i] >= lapS[i - 1], `sample ${i} goes back`);
  }
});

test('an old ghost thinned to 200 ms draws on the deck for every frame of the over pass, and under it on the under pass', async () => {
  const { track, deck } = await figure8World();
  const trace = lapTrace(track, 2);
  assert.equal(trace[1][0] - trace[0][0], 200, 'samples 200 ms apart');
  const frames = drive(track, deck, trace);
  const sOf = (i) => (SPEED * trace[i][0]) / 1000, near = (s) => (i) => Math.abs(sOf(i) - s) < 40;
  // The over pass: from the last sample before the footprint to the first after it, every frame on level 1, at the top
  // surface; on the footprint that is the deck's top
  const [o0, o1] = straddle(trace, deck, near(deck.sOver));
  const over = frames.filter((f) => f.e >= o0 && f.e <= o1);
  assert.ok(over.length >= 10, `${over.length} frames over`);
  let onDeck = 0;
  for (const f of over) {
    assert.equal(f.level, 1, `level at ${f.e.toFixed(0)} ms (s ${f.s.toFixed(1)})`);
    assert.ok(Math.abs(f.y - T.groundHeight(f.x, f.z, 1)) <= 0.1, `top surface at ${f.e.toFixed(0)} ms: y ${f.y.toFixed(2)}`);
    if (onFootprint(deck, f.x, f.z)) { onDeck++; assert.ok(Math.abs(f.y - deck.deckY) <= 0.1, `on the deck at ${f.e.toFixed(0)} ms: y ${f.y.toFixed(2)}, deck ${deck.deckY.toFixed(2)}`); }
  }
  assert.ok(onDeck >= 10, `${onDeck} frames on the deck`);
  // The under pass: every frame on level 0, and on the footprint at the ground beneath, well under the deck
  const [u0, u1] = straddle(trace, deck, near(deck.sUnder));
  const under = frames.filter((f) => f.e >= u0 && f.e <= u1);
  let beneath = 0;
  for (const f of under) {
    assert.equal(f.level, 0, `level at ${f.e.toFixed(0)} ms (s ${f.s.toFixed(1)})`);
    if (onFootprint(deck, f.x, f.z)) {
      beneath++;
      assert.ok(Math.abs(f.y - T.groundHeight(f.x, f.z, 0)) <= 0.1 && f.y < deck.deckY - 3, `under the deck at ${f.e.toFixed(0)} ms: y ${f.y.toFixed(2)}`);
    }
  }
  assert.ok(beneath >= 10, `${beneath} frames beneath`);
});

test('a ghost recorded at 100 ms keeps the same levels, and the whole lap only climbs to the deck at the over pass', async () => {
  const { track, deck } = await figure8World();
  const frames = drive(track, deck, lapTrace(track)), edge = deck.halfLen + deck.run;
  let ones = 0;
  for (const f of frames) {
    const s = (SPEED * f.e) / 1000, d = Math.abs(((s - deck.sOver + track.len * 1.5) % track.len) - track.len / 2);
    if (Math.abs(d - edge) < 1) continue; // the level changes off the footprint, at the embankment's foot: a sample's rounding either side is fine
    assert.equal(f.level, d <= edge ? 1 : 0, `level at ${f.e.toFixed(0)} ms (s ${s.toFixed(1)})`);
    ones += f.level;
  }
  assert.ok(ones > 0 && ones < frames.length / 2, `${ones} of ${frames.length} frames on level 1`);
});

test('tracePose: positions and heading as before, the lap distance blended between samples', () => {
  const tr = [[0, 0, 0, 3.1], [100, 10, 0, -3.1], [200, 10, 10, 0]], s = [0, 10, 20];
  assert.deepEqual(tracePose(tr, s, -50), { x: 0, z: 0, h: 3.1, s: 0 });
  const m = tracePose(tr, s, 50);
  assert.equal(m.x, 5); assert.equal(m.z, 0); assert.equal(m.s, 5); assert.ok(Math.abs(m.h) > 3.1, 'the short way round');
  assert.deepEqual(tracePose(tr, s, 250), { x: 10, z: 10, h: 0, s: 20 });
  // with no lap distances (a world with no deck) the pose is the same and s is undefined
  const n = tracePose(tr, null, 150);
  assert.equal(n.x, 10); assert.equal(n.z, 5); assert.ok(Math.abs(n.h + 1.55) < 1e-9); assert.equal(n.s, undefined);
});

test('a ghost of a track with no deck, passing over the fixture\'s footprint, draws at the ground there (level 0), not on the deck', async () => {
  const { deck } = await figure8World();
  const other = { deck: null, len: 900 }; // another track's ghost: readGhost finds no deck for its track
  for (const [u, v] of [[0, 0], [deck.halfLen * 0.6, 0], [0, deck.halfW * 0.6]]) {
    const fx = Math.sin(deck.yaw), fz = Math.cos(deck.yaw), x = deck.x + fx * u - fz * v, z = deck.z + fz * u + fx * v;
    assert.ok(onFootprint(deck, x, z));
    const level = ghostLevel(other, 123);
    assert.equal(level, 0);
    const y = T.groundHeight(x, z, level);
    assert.ok(Math.abs(y - T.groundHeight(x, z, 0)) < 1e-9 && y < deck.deckY - 3, `at (${u}, ${v}) in the deck's frame: y ${y.toFixed(2)}`);
  }
});
