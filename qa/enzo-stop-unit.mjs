// Circuito Enzo's stop, sheet and listings (Task 14; design 2026-11-11 sections 4 and 7): node --test qa/enzo-stop-unit.mjs
// The content is written now and gated: while the track carries `hidden: true` nothing public names it (the world's stop list
// for an ordinary visitor, the stops page, llms.txt, the review markdown, the JSON-LD); where the track is shown (localhost,
// ?enzo=1, or the flag removed) the stop and its listings appear with no further content work.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STOPS, TRACKS, DISTRICTS, ENZO } from '../ecosystem/js/content.js';
import { shownStops } from '../ecosystem/js/track-math.js';
import { dressSpots } from '../ecosystem/js/enzo-dress-math.js';
import * as T from '../ecosystem/js/terrain.js';
import { buildAll } from '../tools/site-pages.mjs';

const stop = STOPS.find((s) => s.key === 'circuito-enzo');
const fields = () => [stop.name, stop.summary, ...stop.points, stop.docsLabel].join('\n');
const PUBLIC = { local: false, search: '' };
// Each test holds in both states of the track's flag (final review I5), so opening it is removing `hidden: true` from enzo.js
// and regenerating the pages. The hidden and shown builds are made from copies of TRACKS with the flag set either way.
const HIDDEN = ENZO.hidden === true;
const flagged = (hidden) => TRACKS.map((t) => (t.key === 'enzo' ? { ...t, track: { ...t.track, hidden } } : t));
const openTracks = flagged(false), closedTracks = flagged(true);
const find = (files, path) => files.find((f) => f.path === path).content;
const ldOf = (page) => page.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1];
const PUBLIC_FILES = ['ecosystem/stops/index.html', 'ecosystem/llms.txt', 'llms.txt', 'docs/stops-review.md', 'ecosystem/sitemap.xml', 'sitemap.xml'];

test('the stop exists in the track\'s district, on the track\'s own key, with the sheet schema', () => {
  assert.ok(stop, 'circuito-enzo is in STOPS');
  assert.equal(stop.district, 'enzo');
  assert.equal(stop.track, 'enzo', 'tied to its TRACKS key, which is how the listings gate it');
  assert.ok(TRACKS.some((t) => t.key === stop.track));
  assert.equal(stop.name, 'Circuito Enzo');
  assert.ok(stop.points.length >= 2 && stop.points.length <= 4);
  assert.equal(stop.live, null);
  assert.equal(stop.docs, '/?track=enzo', 'the link into the world that lands on its grid');
});

test('the sheet words enzoBTC as the existing stop does, and says the track is independent and not affiliated', () => {
  const enzobtc = STOPS.find((s) => s.key === 'enzobtc');
  assert.ok(enzobtc);
  assert.match(fields(), /a bitcoin-backed token from Lorenzo Protocol that Strike accepts as Borrow & Earn collateral/);
  assert.match(enzobtc.summary, /a bitcoin-backed token from Lorenzo Protocol\. Strike accepts it as Borrow & Earn collateral/, 'the source wording is unchanged');
  assert.match(fields(), /independent/i);
  assert.match(fields(), /not affiliated with Strike or Lorenzo/);
});

test('the sheet states only the verified facts of the track', () => {
  const t = fields();
  assert.match(t, /figure 8/);
  assert.match(t, /1,181 m/);
  assert.equal(Math.round(ENZO.len), 1181, 'the length is the track\'s');
  assert.match(t, /ten checkpoints/);
  assert.equal(ENZO.checkpoints.length, 10);
  assert.match(t, /bridge/);
  assert.match(t, /tarmac and dirt/);
  assert.match(t, /walled hairpin/);
  assert.match(t, /boost ramp/);
  assert.match(t, /west of the river/);
});

test('the sheet claims nothing about a sponsor, a record, a prize, a date, a competition or a yield', () => {
  const bad = /sponsor|official|partner|endors|ferrari|scuderia|\bAPR\b|\bAPY\b|yield|record|prize|\bwin\b|reward|compet|tournament|\b20\d\d\b|launch|opens? on/i;
  assert.doesNotMatch(fields(), bad);
  assert.doesNotMatch(fields(), /[;–—:]| - /, 'Ben\'s copy rule (stops-unit.mjs checks it for every sheet too)');
});

test('the pad stands in the north lobe\'s infield, in the district, clear of the road and the dressing', () => {
  assert.ok(stop.pos && stop.face, 'placed by hand like race control');
  const d = DISTRICTS.enzo, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(dist(stop.pos, d.centre) < d.radius - 12, 'inside the district with room for its pad');
  assert.ok(Math.min(...ENZO.pts.map((p) => dist(stop.pos, p))) >= 18, 'well off every piece of road');
  const sp = dressSpots(ENZO);
  for (const [name, p] of [['tower', [sp.tower.x, sp.tower.z]], ...sp.cypress.map((c, i) => [`cypress ${i}`, [c.x, c.z]]), ['board', ENZO.toWorld(...ENZO.board.at)]]) assert.ok(dist(stop.pos, p) >= 15, `${name}`);
  assert.ok(dist(stop.pos, ENZO.toWorld(0, 140)) < 100, 'in the north lobe');
});

test('the gate: the world\'s stop list names it only where the track is shown (everywhere once it opens)', () => {
  const keys = (flags, list = closedTracks) => shownStops(STOPS, list, flags).map((s) => s.key);
  assert.ok(!keys(PUBLIC).includes('circuito-enzo'), 'hidden: an ordinary visitor');
  assert.ok(!keys({ local: false, search: '?track=enzo' }).includes('circuito-enzo'), 'hidden: the deep link alone does not list it');
  assert.ok(!keys({ local: false, search: '?enzo=0' }).includes('circuito-enzo'));
  assert.ok(keys({ local: false, search: '?enzo=1' }).includes('circuito-enzo'), 'hidden: ?enzo=1');
  assert.ok(keys({ local: true, search: '' }).includes('circuito-enzo'), 'hidden: localhost');
  assert.deepEqual(keys(PUBLIC), STOPS.filter((s) => s.key !== 'circuito-enzo').map((s) => s.key), 'every other stop stays, in order');
  for (const flags of [PUBLIC, { local: false, search: '?track=enzo' }, { local: false, search: '?enzo=0' }]) assert.deepEqual(keys(flags, openTracks), STOPS.map((s) => s.key), 'the flag removed: listed for everyone');
  // and the committed flag is one of the two
  assert.deepEqual(shownStops(STOPS, TRACKS, PUBLIC), shownStops(STOPS, HIDDEN ? closedTracks : openTracks, PUBLIC));
});

test('terrain configures the hub with the gated list: a plain visitor\'s stops() lacks it while hidden (this test runs with no location)', () => {
  assert.equal(T.stops().some((s) => s.key === 'circuito-enzo'), !HIDDEN);
  assert.equal(T.stops().length, STOPS.length - (HIDDEN ? 1 : 0));
  assert.match(readFileSync('ecosystem/js/terrain.js', 'utf8'), /shownStops\(STOPS, TRACKS, /, 'built by the rule the signs and the Map use');
});

test('hidden: no generated output names the track\'s stop', () => {
  const files = buildAll({ trackList: closedTracks });
  for (const p of PUBLIC_FILES.filter((x) => x !== 'ecosystem/llms.txt')) {
    const c = find(files, p);
    assert.doesNotMatch(c, /circuito-enzo|Circuito Enzo|\?track=enzo|district-enzo/i, p);
  }
  assert.doesNotMatch(find(files, 'ecosystem/llms.txt'), /Enzo|track=enzo/i, 'the world\'s llms.txt either');
  assert.ok(!ldOf(find(files, 'ecosystem/stops/index.html')).includes('Enzo'));
});

test('the committed outputs are the build for the committed flag (so while hidden, they name nothing)', () => {
  // The state file is the one output that moves with code: it hashes the world's own scripts (ecosystem/js). The stops page's
  // own hash, and so every public page, moves only with the stops.
  const files = buildAll();
  for (const { path, content } of files) assert.equal(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), content, `${path} is stale`);
  const same = buildAll({ trackList: HIDDEN ? closedTracks : openTracks });
  for (const p of PUBLIC_FILES) assert.equal(find(files, p), find(same, p), p);
});

test('shown (the flag off in a copy): the stop, its page entry, its review entry, the JSON-LD and the listings appear', () => {
  const hiddenFiles = buildAll({ trackList: closedTracks }), files = buildAll({ trackList: openTracks });
  const page = find(files, 'ecosystem/stops/index.html'), hid = find(hiddenFiles, 'ecosystem/stops/index.html');
  assert.match(page, /id="stop-circuito-enzo"/);
  assert.match(page, /<h3>Circuito Enzo<\/h3>/);
  assert.match(page, /href="\/\?stop=circuito-enzo"/, 'Drive there');
  assert.match(page, /href="#district-enzo">Circuito Enzo<\/a>/, 'the district nav');
  assert.match(page, /id="district-enzo"/);
  const n = (c) => Number(/"numberOfItems":(\d+)/.exec(ldOf(c))[1]);
  assert.equal(n(page), n(hid) + 1, 'the ItemList grows by the one stop');
  assert.match(ldOf(page), /"name":"Circuito Enzo"/);
  assert.doesNotMatch(ldOf(page), /Circuito Enzo \(Circuito Enzo\)/, 'the name is not repeated in brackets');
  assert.match(find(files, 'docs/stops-review.md'), /### Circuito Enzo/);
  // It follows the Raceway: listed as its district's stop only, not again under Tracks (llms.txt and the stops page's Tracks section)
  assert.doesNotMatch(find(files, 'ecosystem/llms.txt'), /Circuito Enzo/, 'no Tracks line once it has a stop');
  assert.doesNotMatch(page, /id="track-enzo"/);
  assert.match(page, /id="track-lagoon"/, 'the Lagoon, which has no stop, keeps its line');
  assert.match(find(files, 'ecosystem/llms.txt'), /\[The Lagoon\]|Lagoon/);
  assert.ok(page.length > hid.length);
});

test('shown: every other stop is listed exactly as before', () => {
  const page = find(buildAll({ trackList: openTracks }), 'ecosystem/stops/index.html'), hid = find(buildAll({ trackList: closedTracks }), 'ecosystem/stops/index.html');
  for (const key of STOPS.map((s) => s.key).filter((k) => k !== 'circuito-enzo')) assert.equal(page.includes(`id="stop-${key}"`), hid.includes(`id="stop-${key}"`), key);
  assert.match(page, /id="track-lagoon"/);
});

// Ben, 12 Nov 2026 (a screenshot of the stop on the live hidden build): Circuito Enzo's race control wore RealFi's logo and coin,
// because the pit box shape drew them for every stop that uses it.
test('the pit box wears the brand of its own stop: Lorenzo\'s wordmark on Circuito Enzo, RealFi\'s on the Raceway', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(STOPS.find((s) => s.key === 'circuito-enzo').brand, 'lorenzo');
  assert.equal(STOPS.find((s) => s.key === 'raceway').brand, undefined, 'the Raceway is unchanged');
  const src = readFileSync('ecosystem/js/build.js', 'utf8');
  const fn = /\n  pitbox\(g, A, stop\) \{[\s\S]*?\n  \},\n/.exec(src)?.[0];
  assert.ok(fn, 'pitbox takes its stop');
  assert.match(fn, /stop\?\.brand === "lorenzo"/);
  assert.match(fn, /lorenzoPanel\(\)/);
  assert.match(fn, /stop\?\.brand === "lorenzo" \? lorenzoPanel\(\) : realfiPanel\(\)/, 'the panel is one or the other');
  // Ben, 12 Nov: a teal disc turns on the pole where RealFi's coin is on the Raceway's box, wearing Lorenzo's graphic mark in white
  // (as on Lorenzo's own X profile; "A, everything Teal")
  assert.match(fn, /stop\?\.brand === "lorenzo" \? lorenzoCoin\(\) : realfiCoin\(\)/);
  const coin = /function lorenzoCoin\(\) \{[\s\S]*?\n\}\n/.exec(src)[0];
  assert.match(coin, /lorenzo-mark\.svg/, 'the kit\'s own mark');
  assert.match(coin, /#0095ab/i, 'Lorenzo\'s primary on the faces');
  assert.match(coin, /CylinderGeometry\(1\.9, 1\.9, 0\.36, 48\)/, 'the same size as RealFi\'s coin');
  assert.doesNotMatch(coin, /realfi-(logo|mark)\.svg|REALFI\./, 'none of RealFi\'s assets or colours');
  const svg = readFileSync('ecosystem/img/lorenzo-mark.svg', 'utf8');
  assert.equal((svg.match(/<path /g) || []).length, 3, 'the mark\'s three paths');
  assert.doesNotMatch(svg, /<script|href=|on\w+=/i);
  assert.match(svg, /lorenzo-protocol\.xyz\/brand-kit/, 'its source is written in the file');
  assert.match(src, /function lorenzoPanel\(\)[\s\S]{0,900}lorenzo-logo\.svg/);
});

// Ben, 12 Nov 2026: the pad's ring was under the infield's hills and the box cut into the slope. The stop and its pad stand on
// level ground (content.js FLATS, terrain.js flatMask), and the tarmac beside them is where it was.
test('the stop and its pad stand on level ground, and the start straight is untouched', () => {
  const [sx, sz] = stop.pos, [fx, fz] = stop.face, l = Math.hypot(fx - sx, fz - sz), dx = (fx - sx) / l, dz = (fz - sz) / l;
  for (let along = -5; along <= 13; along += 1) for (let across = -5; across <= 5; across += 2.5) {
    const x = sx + dx * along - dz * across, z = sz + dz * along + dx * across;
    assert.ok(Math.abs(T.terrainHeight(x, z)) < 0.02, `level at ${along} m along, ${across} m across: ${T.terrainHeight(x, z).toFixed(3)}`);
  }
  assert.ok(Math.abs(T.terrainHeight(fx, fz)) < 0.02, 'the straight it faces is level, as a road is');
});

// Ben, 12 Nov 2026: a grander race control with a cobbled forecourt and a path to the start straight. The paving lies on level
// ground all the way to the tarmac, and no tree stands on it.
test('race control: its forecourt and the path to the straight are level, clear of trees, and reach the tarmac', async () => {
  const { ENZO_FORECOURT: F } = await import('../ecosystem/js/content.js');
  assert.equal(stop.shape, 'racecontrol');
  const [sx, sz] = stop.pos, [fx, fz] = stop.face, l = Math.hypot(fx - sx, fz - sz), dx = (fx - sx) / l, dz = (fz - sz) / l;
  const at = (along, across) => [sx + dx * along - dz * across, sz + dz * along + dx * across];
  for (let along = F.centre; along <= F.pathTo; along += 1) for (const across of [-F.pathHalf, 0, F.pathHalf]) {
    const [x, z] = at(along, across);
    assert.ok(Math.abs(T.terrainHeight(x, z)) < 0.02, `the path is level ${along} m along, ${across} m across`);
    assert.ok(T.onFlat(x, z), 'and counted as levelled ground, which trees keep off');
  }
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
    const [x, z] = at(F.centre + Math.cos(a) * F.radius, Math.sin(a) * F.radius);
    assert.ok(Math.abs(T.terrainHeight(x, z)) < 0.02, 'the forecourt is level to its rim');
  }
  assert.ok(Math.abs(l - ENZO.half - F.pathTo) < 1, `the path ends at the tarmac's edge (${(l - ENZO.half).toFixed(1)} m from the stop)`);
});

// Ben, 12 Nov 2026: a hoarding round the track, with a closed gate, teases it before launch. Its signs name nothing.
test('the gate and hoarding signs name no track, sponsor or prize, and are built only where the track is hidden', async () => {
  const { TRACK_GATE, trackGateLines } = await import('../ecosystem/js/content.js');
  assert.deepEqual(trackGateLines({ title: 'NEW TRACK', opens: null }), ['NEW TRACK', 'OPENING SOON']);
  assert.deepEqual(trackGateLines({ title: 'NEW TRACK', opens: '1 DECEMBER' }), ['NEW TRACK', 'OPENS 1 DECEMBER']);
  for (const line of trackGateLines()) assert.doesNotMatch(line, /enzo|lorenzo|circuito|strike|prize|competition|wallet/i, line);
  assert.ok(TRACK_GATE.offset < 30, 'inside the trees\' 30 m margin from the track, so no trunk stands in the fence line\'s way near it');
  const src = readFileSync(new URL('../ecosystem/js/build.js', import.meta.url), 'utf8');
  assert.match(src, /if \(r\.kind === "track-road" && namesHidden\(r\.to\)\) buildHoarding\(scene, r, TRACK_GATE\.up\);/, 'only where the track is hidden from the visitor, drawn only once it is switched on');
  assert.match(src, /if \(!shown\) \{[^}]*for \(const p of panels\) colliders\.push\(orientedBox\([^}]*colliders\.push\(orientedBox\(spot\.x, spot\.z/s, 'switched off, the line and the gate are still solid');
  assert.equal(typeof TRACK_GATE.up, 'boolean');
  const run = readFileSync(new URL('../ecosystem/js/runner.js', import.meta.url), 'utf8');
  assert.match(run, /filter\(\(k\) => !hiddenDistrict\(k, world, SHOWN\)\), tracks\(\)\.filter\(\(t\) => !isHidden\(t, SHOWN\)\)/, 'and its ?track= and ?district= links go nowhere');
});

test('the hoarding: a closed line round the whole track whose only opening is the gate, clear of everything else', async () => {
  const { TRACK_GATE } = await import('../ecosystem/js/content.js');
  const { hullOf, offsetHull, gateSpot, hoardingPanels } = await import('../ecosystem/js/hoarding-math.js');
  const line = offsetHull(hullOf(ENZO.worldPoints), TRACK_GATE.offset);
  const road = T.roads.find((r) => r.kind === 'track-road' && r.to === 'enzo');
  const pts = Array.from({ length: 101 }, (_, k) => { const p = road.curve.getPointAt(k / 100); return [p.x, p.z]; });
  const spot = gateSpot(line, pts), half = road.half + 1.4;
  assert.ok(spot, 'the road to the track crosses the line');
  const panels = hoardingPanels(line, { step: TRACK_GATE.panel, gate: { ...spot, half } });
  const ends = (p) => { const c = Math.cos(p.yaw), s = Math.sin(p.yaw), h = p.len / 2; return [[p.x - c * h, p.z + s * h], [p.x + c * h, p.z - s * h]]; };
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Every panel's end meets the next panel's start, but for one opening, which is the gate's width and at the gate
  let gaps = 0;
  panels.forEach((p, i) => {
    const gap = d(ends(p)[1], ends(panels[(i + 1) % panels.length])[0]);
    if (gap < 0.05) return;
    gaps++;
    assert.ok(Math.abs(gap - half * 2) < 0.01, `the one opening is the gate's width (${gap.toFixed(2)} m)`);
    assert.ok(d(ends(p)[1], [spot.x, spot.z]) < half + 0.01, 'and it is at the gate');
  });
  assert.equal(gaps, 1);
  // The track, its run-off and its grandstand are inside: every point of the track is at least the offset from every panel
  for (const q of ENZO.worldPoints) for (const p of panels) assert.ok(d(q, [p.x, p.z]) > TRACK_GATE.offset - 3.1, 'the track is inside the fence');
  for (const p of panels) {
    assert.ok(p.len > 5 && p.len < 7, 'panels of about the set length');
    assert.ok(Math.hypot(p.x - T.WORLD.cx, p.z - T.WORLD.cz) < T.WORLD.radius - 25, 'inside the world\'s edge rise');
    assert.ok(!T.onWater(p.x, p.z), 'never in water');
    const info = T.roadInfo(p.x, p.z, 30), r = T.roads[info.road];
    if (r && r !== road && !(r.kind === 'track' && r.track === ENZO.id)) assert.ok(info.d - info.half > 10, 'clear of every other road');
    for (const dd of Object.values(T.districts())) if (dd.plaza !== false) assert.ok(Math.hypot(p.x - dd.centre[0], p.z - dd.centre[1]) > dd.radius + 30, 'and of every plaza');
  }
});
