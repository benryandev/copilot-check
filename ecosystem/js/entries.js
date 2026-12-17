// The world's entries: what runWorld (runner.js) builds and where. Pure: no scene, no DOM, node-testable.
// The hub is the one world, every builder on, its tracks in it (tracks-in-world) and its terrain self-configured
// (terrain.js hubConfig); main.js runs it. A venue is one track module resolved at the venue origin in a world sized to it,
// with only the raceway and its stands built. No page runs it since the venue page went (tracks-in-world Task 8): it stays
// as the venue frame's reference, which the tests and the lap optimiser compare a placed track with.

import { SPAWN, MULTIPLAYER, HUB_COLOUR } from "./content.js";
import { resolveTrack, venueFrame, placeTrack } from "./track-math.js";
import { hubConfig, worldRadiusFor } from "./terrain.js";

const BUILDERS = ["districts", "stops", "boards", "monuments", "yard", "ridge", "windsocks", "blimp", "furniture", "signs", "props", "bridges", "raceway", "stands"];
const builders = (on) => Object.fromEntries(BUILDERS.map((k) => [k, on(k)]));
const HOME = "/";
const MAX_RADIUS = 320; // the room's pose bound is 400 m; a venue world stays well inside it

export function hubEntry() {
  return {
    kind: "hub", zone: "hub", url: HOME, title: "Strike ecosystem", terrain: null, builders: builders(() => true),
    spawn: { ...SPAWN }, arrival: "flight", flight: null, track: null, home: HOME, multiplayer: MULTIPLAYER, carColour: HUB_COLOUR,
  };
}

// ── A test track in the hub (dev only; Circuito Enzo Task 6) ──────────────
// ?fixture=<key> on localhost adds a fixture track from qa/fixtures/ (never deployed) to the hub, placed where the node tests
// place it (qa/fixtures/figure8-world.mjs), so a Playwright smoke can drive it (qa/overpass-smoke.mjs). Anywhere but
// localhost the parameter does nothing: main.js asks fixtureWanted first and only then imports anything.
export const FIXTURES = { figure8: { url: "../../qa/fixtures/figure8.js", at: [-385, 0], standsIn: ["enzo-v1"] } };
/** The fixture key to load, or null: only on localhost and only a key FIXTURES has. */
export function fixtureWanted(hostname, search) {
  if (hostname !== "localhost") return null;
  const key = new URLSearchParams(search).get("fixture");
  return key && Object.hasOwn(FIXTURES, key) ? key : null;
}
/** The hub's terrain config with track definition `def` placed at FIXTURES[key].at, added as content.js adds a real track:
 * the track in the list (after the hub's) and one road of kind "track" naming it; the world radius grows to fit if need be.
 * The figure 8 stood in for Circuito Enzo on Enzo's own site, so the hub's tracks that `standsIn` names (Enzo) are left out,
 * with their roads, rather than laid over it: the fixture world is the hub as it was before Enzo, plus the fixture. */
export function fixtureTerrain(def, key) {
  const out = new Set(FIXTURES[key].standsIn ?? []), hub = hubConfig();
  const track = placeTrack(def, { at: FIXTURES[key].at, turn: 0 }), tracks = [...hub.tracks.filter((t) => !out.has(t.id)), track];
  const gone = new Set(hub.roads.filter((r) => r.kind === "track" && out.has(r.track)).map((r) => r.from)); // the districts of the tracks left out
  const roads = hub.roads.filter((r) => !(r.kind === "track" && out.has(r.track)) && !(r.kind === "track-road" && gone.has(r.to)));
  const road = { kind: "track", track: track.id, from: key, to: key, closed: true, half: track.half, points: track.worldPoints };
  return { ...hub, world: { ...hub.world, radius: Math.max(hub.world.radius, worldRadiusFor(tracks)) }, roads: [...roads, road], tracks };
}
/** The hub entry with fixture `key` in its world; the hub entry as it is today when the fixture fails to load or resolve.
 * `load` imports a module (the browser's import; the tests pass their own). */
export async function fixtureEntry(key, load = (url) => import(url)) {
  try { return { ...hubEntry(), terrain: fixtureTerrain((await load(FIXTURES[key].url)).default, key) }; }
  catch (e) { console.warn(`[eco] fixture ${key} not loaded: ${e?.message ?? e}`); return hubEntry(); }
}

// A track's opening flight (arrive.js flightPath): from high over the track, FLIGHT.back m out from its centre on the
// grid's side, looking at the centre so the whole track is in view, down to the chase camera on the grid. The fog is pushed
// out past the far side of the track for the overview and closes back in on the way down, and the clouds (26 to 50 m up,
// under the start) are moved off the track's middle so they do not hide it (`clouds`, sky.js clear). The hub flies it for a
// track link (?track=, runner.js); venueEntry's is the same flight in the venue frame.
const FLIGHT = { back: 60, height: 230, fog: 40, clouds: 150 };
// The centre is where the centroid of the track's own points sits: a placed track's `place.at` (track-math.js placeTrack),
// else the centroid of its world points (RealFi; the venue frame's origin, which venueEntry passes).
export function trackFlight(track, centre = track.place?.at ?? track.worldPoints.reduce((a, [x, z]) => [a[0] + x / track.worldPoints.length, a[1] + z / track.worldPoints.length], [0, 0])) {
  const [cx, cz] = centre, grid = track.at(track.len - 14);
  const gx = grid.x - cx, gz = grid.z - cz, gl = Math.hypot(gx, gz) || 1;
  const at = [cx + (gx / gl) * FLIGHT.back, cz + (gz / gl) * FLIGHT.back];
  const reach = Math.max(...track.pts.map(([x, z]) => Math.hypot(x - at[0], z - at[1])));
  return { at, height: FLIGHT.height, look: [cx, cz], clouds: FLIGHT.clouds, fog: { near: Math.round(Math.hypot(FLIGHT.back, FLIGHT.height)), far: Math.round(Math.hypot(reach, FLIGHT.height) + FLIGHT.fog) } };
}

// A track module is a function of its frame ({ origin, angle }) returning the definition; a plain definition works too.
// The frame's origin is shifted so the centroid of the track's points lands on the venue origin, angle 0, which moves
// every coordinate given in the track's own frame (the start, any gate `at`, the water) with it.
export function venueEntry(mod, { slug }) {
  const { defAt, c: [cx, cz] } = venueFrame(mod);
  const track = resolveTrack(defAt({ origin: [-cx, -cz], angle: 0 }));
  // The venue holds its water as well as its track (lagoon-v3, 17 Dec 2026: its lake lies outside the track)
  const lakeRim = (track.water ?? []).filter((w) => w.kind === "lake").flatMap((w) => Array.from({ length: 72 }, (_, i) => track.toWorld(w.centre[0] + w.rx * Math.cos((i / 72) * Math.PI * 2), w.centre[1] + w.ry * Math.sin((i / 72) * Math.PI * 2))));
  const extent = Math.max(...[...track.pts, ...lakeRim].map(([x, z]) => Math.hypot(x, z)));
  const radius = extent + 80;
  if (!(radius < MAX_RADIUS)) throw new Error(`venueEntry: ${track.id} needs a world radius of ${Math.round(radius)} m; venues must stay under ${MAX_RADIUS} m`);
  const grid = track.at(track.len - 14);
  // The road home, to an arch named for Strike HQ (Task 5b): where the track says (its `home`: the Lagoon's leaves the start
  // straight's outside at s 65, past the start-line stand, since its infield is the lake; plan 5 R13) it runs out to the tree
  // belt and ends 5 m into it, so the arch (5 m back from the end) stands at the tree line, radius − 60; otherwise 40 m off the
  // start straight beside the grid, clear of the track. `from: "raceway"` puts the arch in the raceway's group, which the frame
  // culls by distance to the track.
  const homePts = track.home ? venueArchRoad(track, { s: track.home.s, side: track.home.side, to: radius - 60 + 5 }) : venueArchRoad(track);
  // R22: the arch is signed "Back to the World"; the venue keeps the name Strike HQ, so the where-label reads "Road to Strike HQ"
  const home = { kind: "venue", from: "raceway", to: "home", venue: { key: "home", name: "Strike HQ", sign: "Back to the World", colour: HUB_COLOUR, url: HOME }, points: homePts };
  const flight = trackFlight(track, [0, 0]);
  return {
    kind: "venue", zone: track.id, url: `/?track=${slug}`, title: track.name, // where the track lands now (deeplink-math.js)
    terrain: {
      world: { cx: 0, cz: 0, radius },
      roads: [{ kind: "track", track: track.id, from: "track", to: "track", closed: true, half: track.half, points: track.worldPoints }, home],
      jumps: [], waters: [], districts: {}, stops: [], track, // the track's ramps, inlets and lakes are derived in configureTerrain
      // A shallow bowl: flat to 20 m past the track's outermost point (the start of the tree belt, radius − 60), then 6 m up over
      // the belt's inner 30 m, so the belt stands on a rim and no point of the track or its run-off changes height (R2)
      bowl: { from: extent + 20, to: extent + 50, height: 6 },
    },
    builders: builders((k) => k === "raceway" || k === "stands"),
    spawn: { x: grid.x, z: grid.z, heading: Math.atan2(-grid.fx, -grid.fz) }, // the car faces (-sin h, -cos h)
    arrival: "flight", flight, track, home: HOME, multiplayer: MULTIPLAYER,
    carColour: track.sponsor?.colour ?? HUB_COLOUR,
  };
}

/** The venue world's road home (it shapes the venue's ground, which the tests compare the hub's with; nothing builds its
 * arch any more): `length` m straight out sideways from the track beside the grid (the start straight at
 * track.at(len - grid)), on the side clearer of the rest of the track. Its centreline starts `clear` m plus its own half width
 * outside the track's edge and every point stays at least track.half + clear from the track's centreline. Points, 5 of them.
 * Options for a track that says where its road leaves (its `home`, entries.js): `s` the track's s to leave square from (the
 * grid's when omitted), `side` +1 the track's right or -1 its left (the clearer side when 0), and `to` a radius from the
 * venue's origin to run out to instead of `length` (the road then ends where it crosses that circle). */
export function venueArchRoad(track, { length = 40, clear = 4, half = 3.6, grid = 14, s = null, side = 0, to = null } = {}) {
  const g = track.at(s ?? track.len - grid);
  const rx = -g.fz, rz = g.fx; // the straight's right
  const d0 = track.half + clear + half;
  // out to the circle of radius `to`: the larger root of |g + sgn r d|² = to² (r is a unit vector)
  const reach = (sgn) => { if (to == null) return length; const b = sgn * (g.x * rx + g.z * rz), c = g.x * g.x + g.z * g.z - to * to; return -b + Math.sqrt(b * b - c) - d0; };
  const line = (sgn) => { const L = reach(sgn); return [0, 0.25, 0.5, 0.75, 1].map((k) => { const d = d0 + L * k; return [g.x + sgn * rx * d, g.z + sgn * rz * d]; }); };
  if (side) return line(Math.sign(side));
  const gap = (pts) => Math.min(...pts.map(([x, z]) => Math.min(...track.pts.map(([tx, tz]) => Math.hypot(x - tx, z - tz)))));
  const [a, b] = [line(1), line(-1)];
  return gap(a) >= gap(b) ? a : b;
}
