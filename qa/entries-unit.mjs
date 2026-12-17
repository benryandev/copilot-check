// qa/entries-unit.mjs: the world's entries (entries.js) and the shared runner (runner.js)
// The venue test uses a tiny fixture track (controller ruling R1); the Lagoon's own test comes with its module (Task 3).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hubEntry, venueEntry, trackFlight, FIXTURES, fixtureWanted, fixtureEntry } from '../ecosystem/js/entries.js';
import * as T from '../ecosystem/js/terrain.js';
import fig8 from './fixtures/figure8.js';

const BUILDERS = ['districts', 'stops', 'boards', 'monuments', 'yard', 'ridge', 'windsocks', 'blimp', 'furniture', 'signs', 'props', 'bridges', 'raceway', 'stands'];
// A rectangle 80 by 40 whose centre sits at (100, 50), so centring has work to do
const tiny = ({ origin, angle }) => ({
  id: 'tiny-v1', name: 'Tiny', sponsor: null, half: 6, frame: { origin, angle },
  points: [[60, 30], [140, 30], [140, 70], [60, 70]], start: [100, 30],
  gates: [{ s: 40 }, { s: 120 }], ramps: [], walls: [], lifts: [], water: [], surface: [], stands: [],
});

test('hubEntry is the hub, every builder on (its tracks are in its world; the portal builder went with the venue page)', () => {
  const e = hubEntry();
  assert.equal(e.kind, 'hub'); assert.equal(e.zone, 'hub');
  assert.deepEqual(Object.keys(e.builders).sort(), [...BUILDERS].sort());
  for (const k of BUILDERS) assert.equal(e.builders[k], true, `builder ${k}`);
  assert.equal(e.terrain, null); assert.equal(e.track, null); assert.equal('portal' in e, false);
  assert.deepEqual(e.spawn, { x: 0, z: 14, heading: 0 });
  assert.equal(e.arrival, 'flight'); assert.equal(e.home, '/'); assert.equal(e.multiplayer, true);
});

test('venueEntry centres the track, sizes the world and turns the hub builders off (tiny fixture)', () => {
  for (const mod of [tiny, tiny({ origin: [0, 0], angle: 0 })]) { // a track module is a function of its frame; a plain definition works too
    const e = venueEntry(mod, { slug: 'tiny' });
    assert.equal(e.kind, 'venue'); assert.equal(e.zone, 'tiny-v1'); assert.equal(e.title, 'Tiny');
    const pts = e.terrain.track.worldPoints;
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    assert.ok(Math.abs(cx) < 1 && Math.abs(cz) < 1, `centred (${cx}, ${cz})`);
    const extent = Math.max(...e.track.pts.map(([x, z]) => Math.hypot(x, z)));
    assert.ok(extent >= Math.hypot(40, 20) - 1 && extent < Math.hypot(40, 20) + 6, `extent ${extent}`);
    assert.equal(e.terrain.world.radius, extent + 80); assert.equal(e.terrain.world.cx, 0); assert.equal(e.terrain.world.cz, 0);
    assert.equal(e.terrain.track, e.track);
    assert.equal(e.terrain.roads.length, 2); // the track, then the road home (Task 5b)
    assert.equal(e.terrain.roads[1].kind, 'venue'); assert.equal(e.terrain.roads[1].venue.url, '/'); assert.equal(e.terrain.roads[1].venue.name, 'Strike HQ');
    assert.equal(e.url, '/?track=tiny', 'where the track lands now');
    const r = e.terrain.roads[0];
    assert.equal(r.kind, 'track'); assert.equal(r.closed, true); assert.equal(r.half, 6); assert.deepEqual(r.points, pts);
    assert.deepEqual(e.terrain.jumps, []); assert.deepEqual(e.terrain.waters, []); assert.deepEqual(e.terrain.districts, {}); assert.deepEqual(e.terrain.stops, []);
    assert.deepEqual(Object.keys(e.builders).sort(), [...BUILDERS].sort());
    for (const k of BUILDERS) assert.equal(e.builders[k], k === 'raceway' || k === 'stands', `builder ${k}`);
    const g = e.track.at(e.track.len - 14);
    assert.ok(Math.abs(e.spawn.x - g.x) < 1e-9 && Math.abs(e.spawn.z - g.z) < 1e-9, 'spawn on the grid');
    assert.ok(Math.abs(-Math.sin(e.spawn.heading) - g.fx) < 1e-9 && Math.abs(-Math.cos(e.spawn.heading) - g.fz) < 1e-9, 'facing along the track');
    assert.equal(e.arrival, 'flight'); assert.equal(e.home, '/');
    assert.equal('portal' in e, false);
    assert.equal(e.multiplayer, true);
  }
});

test('the source track module is not mutated and two venue entries do not share state', () => {
  const def = tiny({ origin: [0, 0], angle: 0 });
  const before = JSON.stringify(def);
  const a = venueEntry(def, { slug: 'a' }), b = venueEntry(def, { slug: 'b' });
  assert.equal(JSON.stringify(def), before);
  assert.notEqual(a.terrain, b.terrain); assert.notEqual(a.builders, b.builders);
  assert.notEqual(hubEntry().builders, hubEntry().builders);
});

// The top-level keys of the window.__eco literal (comments stripped)
function ecoKeys(src) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const i = src.indexOf('window.__eco = {'); if (i < 0) return null;
  let d = 0, k = [], tok = '', str = null;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    const c = src[j];
    if (str) { if (c === '\\') { j++; continue; } if (c === str) str = null; continue; }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if ('{[('.includes(c)) { d++; if (d === 1) { tok = ''; } continue; }
    if ('}])'.includes(c)) { if (d === 1 && tok.trim()) k.push(tok.trim()); d--; if (d === 0) break; continue; }
    if (d === 1) { if (c === ',') { if (tok.trim()) k.push(tok.trim()); tok = ''; } else if (c === ':') { k.push(tok.trim()); tok = '\u0000'; } else if (tok !== '\u0000') tok += c; }
  }
  return k.filter((x) => x && x !== '\u0000').map((x) => x.replace(/^\.\.\./, '...'));
}
// Every key the hub's __eco had in main.js before the move (5 Nov 2026, at 41fc3d6); the smokes under qa/ read them
const ECO_KEYS = ["monuments","car","teleport","keys","stick","focusBoard","focusEnd","focus","boardPose","boardMarker","camera","project","jumps","groundHeight","placeCamera","placeCar","colliders","pads","deepLink","paused","blimp","stunt","stuntState","splash","sprayCount","overview","info","arrival","post","raceGates","toStart","inRaceway","renderer","scene","yardInject","ghostPreview","peersInject","peersMove","peersState","peersClose","peersConnects","ridge","windsocks","cine","celebrate","fireworks","sound","raceLive","raceLap","raceLiveInject","boost","arcade","arcadeBoard","emote","peerGroup","fps","tiers","quality"];

test('main.js is the hub entry and runner.js holds the body: every __eco key survives the move', () => {
  const main = readFileSync('ecosystem/js/main.js', 'utf8').replace(/^\/\/[^\n]*\n/gm, '').trim();
  assert.equal(main, 'import { runWorld } from "./runner.js";\nimport { hubEntry, fixtureWanted, fixtureEntry } from "./entries.js";\nconst fixture = fixtureWanted(location.hostname, location.search);\nif (fixture) fixtureEntry(fixture).then(runWorld);\nelse runWorld(hubEntry());');
  const runner = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(runner, /export async function runWorld\(entry\)/);
  assert.doesNotMatch(runner, /from "\.\/content\.js"/, 'the runner reads the world through the entry and the terrain accessors');
  assert.doesNotMatch(runner, /\b(DISTRICTS|STOPS|SPAWN|MULTIPLAYER)\b/);
  const keys = ecoKeys(runner);
  assert.ok(keys, 'runner.js assigns window.__eco');
  assert.deepEqual(ECO_KEYS.filter((k) => !keys.includes(k)), [], 'no __eco key lost');
});

test('venueEntry on the Lagoon: centred, sized under the 320 m ceiling, hub builders off', async () => {
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;
  const e = venueEntry(lagoon, { slug: 'lagoon' });
  assert.equal(e.kind, 'venue'); assert.equal(e.zone, 'lagoon-v3'); assert.equal(e.title, 'The Lagoon');
  assert.ok(e.terrain.world.radius > 150 && e.terrain.world.radius < 320, `radius ${e.terrain.world.radius}`); // lagoon-v3 is smaller: about 180
  const pts = e.terrain.track.worldPoints;
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  assert.ok(Math.abs(cx) < 1 && Math.abs(cz) < 1, 'centred');
  assert.deepEqual(e.terrain.districts, {}); assert.equal(e.builders.districts, false); assert.equal(e.builders.raceway, true); assert.equal(e.builders.stands, true);
  assert.equal(e.arrival, 'flight'); assert.equal(e.home, '/');
  assert.equal(e.track.gates.length, 11); assert.equal(e.track.water.length, 4, 'the inlet, the lake, the pond and the reed pool');
  assert.equal(e.carColour, 0x22c55e, 'no sponsor: the hub green');
});

test('the car colour: the hub green on the hub, a sponsor\'s colour on its venue', () => {
  assert.equal(hubEntry().carColour, 0x22c55e);
  const sponsored = tiny({ origin: [0, 0], angle: 0 }); sponsored.sponsor = { name: 'X', logo: null, colour: 0x123456 };
  assert.equal(venueEntry(sponsored, { slug: 'x' }).carColour, 0x123456);
  assert.equal(venueEntry(tiny, { slug: 'tiny' }).carColour, 0x22c55e);
});

test('venueEntry refuses a track too big for the room\'s pose bound', () => {
  const huge = tiny({ origin: [0, 0], angle: 0 }); huge.points = [[0, 0], [500, 0], [500, 300], [0, 300]]; huge.start = [250, 0];
  assert.throws(() => venueEntry(huge, { slug: 'huge' }), /320/);
});

// Ruling R22 (plan 5 Task 5): the home arch on a venue reads "Back to the World"; the venue it leads to is still named Strike HQ,
// so the where-label reads "Road to Strike HQ" and the Map row names the destination
test('the road home on a venue: named Strike HQ, its arch signed Back to the World', async () => {
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;
  for (const e of [venueEntry(tiny, { slug: 'tiny' }), venueEntry(lagoon, { slug: 'lagoon' })]) {
    const home = e.terrain.roads.find((r) => r.kind === 'venue').venue;
    assert.equal(home.name, 'Strike HQ'); assert.equal(home.sign, 'Back to the World'); assert.equal(home.key, 'home');
  }
  // Nothing builds the arch any more (tracks-in-world Task 8): the venue page and its portal are gone
  assert.doesNotMatch(readFileSync(new URL('../ecosystem/js/build.js', import.meta.url), 'utf8'), /buildVenueArch/);
  assert.doesNotMatch(readFileSync(new URL('../ecosystem/js/runner.js', import.meta.url), 'utf8'), /buildVenueArch|portal|readPortal|is-holding/i);
});

test('the hub keeps its own opening start over the grass east of HQ (arrive.js START)', () => {
  assert.equal(hubEntry().flight, null);
  assert.equal(hubEntry().arrival, 'flight');
});

test('a venue\'s opening flight starts high over its centre, looking at it, with the fog pushed out to show the whole track', async () => {
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;
  const e = venueEntry(lagoon, { slug: 'lagoon' }), f = e.flight;
  assert.deepEqual(f.look, [0, 0], 'it looks at the venue centre (the track is centred on it)');
  assert.ok(Math.hypot(...f.at) <= 60 + 1e-9, `over the centre (${f.at})`); // FLIGHT.back is 60 exactly; the tolerance is float rounding
  assert.ok(f.height >= 150, `high (${f.height} m)`);
  const far = Math.max(...e.track.pts.map(([x, z]) => Math.hypot(x - f.at[0], z - f.at[1])));
  assert.ok(f.fog.far > Math.hypot(far, f.height) + 20, 'the far side of the track is inside the fog');
});

// tracks-in-world Task 8: a track link (?track=) flies in over that track in the hub. trackFlight is FLIGHT's shape for any
// track; the placed Lagoon's is its venue flight moved by the placement (at + Rot(turn) · venue), with the same fog.
test('trackFlight: the placed Lagoon\'s flight is the venue flight moved and turned by its place; RealFi\'s is over its own centre', async () => {
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;
  const { TRACKS, LAGOON_PLACE } = await import('../ecosystem/js/content.js');
  const v = venueEntry(lagoon, { slug: 'lagoon' }).flight, placed = TRACKS.find((t) => t.key === 'lagoon').track, f = trackFlight(placed);
  const { at: [ax, az], turn } = LAGOON_PLACE, c = Math.cos(turn), s = Math.sin(turn);
  const moved = ([x, z]) => [ax + x * c - z * s, az + x * s + z * c];
  assert.deepEqual(f.look, LAGOON_PLACE.at, 'it looks at the placed centre');
  const [mx, mz] = moved(v.at);
  assert.ok(Math.hypot(f.at[0] - mx, f.at[1] - mz) < 0.01, `start ${f.at} vs the venue start moved ${[mx, mz]}`);
  assert.deepEqual({ height: f.height, clouds: f.clouds, fog: f.fog }, { height: v.height, clouds: v.clouds, fog: v.fog });
  // RealFi (no place): over the centroid of its own points, on the grid's side, the far side inside the fog
  const realfi = TRACKS[0].track, r = trackFlight(realfi), wp = realfi.worldPoints;
  const cx = wp.reduce((a, p) => a + p[0], 0) / wp.length, cz = wp.reduce((a, p) => a + p[1], 0) / wp.length;
  assert.ok(Math.hypot(r.look[0] - cx, r.look[1] - cz) < 1e-9 && Math.abs(Math.hypot(r.at[0] - cx, r.at[1] - cz) - 60) < 1e-9);
  const g = realfi.at(realfi.len - 14);
  assert.ok((r.at[0] - cx) * (g.x - cx) + (r.at[1] - cz) * (g.z - cz) > 0, 'on the grid\'s side');
  const far = Math.max(...realfi.pts.map(([x, z]) => Math.hypot(x - r.at[0], z - r.at[1])));
  assert.ok(r.fog.far > Math.hypot(far, r.height) + 20);
});

// The dev-only fixture switch (Circuito Enzo Task 6): ?fixture=figure8 adds the figure 8 test track to the hub on localhost only
test('fixtureWanted: only localhost and only a known fixture; in production the parameter does nothing', () => {
  assert.equal(fixtureWanted('localhost', '?mp=0&fixture=figure8'), 'figure8');
  for (const host of ['strikedrive.xyz', 'www.strikedrive.xyz', 'strike.benryan.com.au', '127.0.0.1', 'localhost.strikedrive.xyz', '']) {
    assert.equal(fixtureWanted(host, '?fixture=figure8'), null, host);
  }
  for (const q of ['', '?fixture=', '?fixture=nope', '?fixture=toString', '?fixture=__proto__', '?fixtures=figure8']) assert.equal(fixtureWanted('localhost', q), null, q);
});

test('fixtureEntry: the hub with the fixture track added as content.js adds a real one, where the node fixture world puts it', async () => {
  const e = await fixtureEntry('figure8', async () => ({ default: fig8 }));
  const hub = T.hubConfig(), hubE = hubEntry();
  assert.deepEqual({ ...e, terrain: null }, hubE, 'otherwise the hub entry');
  const before = hub.tracks.filter((x) => x.id !== 'enzo-v1'); // the fixture stands in for Circuito Enzo, on its site
  assert.deepEqual(FIXTURES.figure8.standsIn, ['enzo-v1']);
  assert.deepEqual(e.terrain.tracks.slice(0, -1), before, 'the hub\'s tracks but Enzo first, in order');
  const t = e.terrain.tracks.at(-1);
  assert.equal(t.id, 'figure8-test'); assert.deepEqual(t.place.at, FIXTURES.figure8.at); assert.deepEqual(FIXTURES.figure8.at, [-385, 0]);
  assert.deepEqual(e.terrain.roads.slice(0, -1), hub.roads.filter((x) => x.track !== 'enzo-v1' && x.to !== 'enzo'), 'the hub\'s roads but Enzo\'s and the road to it');
  const r = e.terrain.roads.at(-1);
  assert.deepEqual({ kind: r.kind, track: r.track, closed: r.closed, half: r.half }, { kind: 'track', track: t.id, closed: true, half: t.half });
  assert.deepEqual(r.points, t.worldPoints);
  assert.ok(e.terrain.world.radius >= hub.world.radius);
  try {
    T.configureTerrain(e.terrain);
    assert.equal(T.decks.length, 1); assert.equal(T.decks[0].track, t.id);
  } finally { T.configureTerrain(hub); }
});

test('fixtureEntry: a fixture that fails to load leaves the hub as it is today', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    assert.deepEqual(await fixtureEntry('figure8', async () => { throw new TypeError('Failed to fetch dynamically imported module'); }), hubEntry());
    assert.deepEqual(await fixtureEntry('figure8', async () => ({ default: { id: 'broken' } })), hubEntry(), 'a definition that does not resolve');
  } finally { console.warn = warn; }
});
