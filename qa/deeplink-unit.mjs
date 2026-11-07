// Deep links into the world (?stop=, ?district=, ?track=) and the old track pages' redirects, no DOM:
// node --test qa/deeplink-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDeepLink, stopUrl } from '../ecosystem/js/deeplink-math.js';

const stops = ['strike', 'slp', 'raceway', 'arcade-flappy-coin'], districts = ['hub', 'perps', 'raceway'];

test('parseDeepLink: a known stop or district, the raceway as the start line, anything else ignored', () => {
  assert.deepEqual(parseDeepLink('?stop=slp', stops, districts), { kind: 'stop', key: 'slp' });
  assert.deepEqual(parseDeepLink('?district=perps', stops, districts), { kind: 'district', key: 'perps' });
  assert.deepEqual(parseDeepLink('?stop=raceway', stops, districts), { kind: 'start', key: 'raceway' });
  assert.deepEqual(parseDeepLink('?district=raceway', stops, districts), { kind: 'start', key: 'raceway' });
  assert.deepEqual(parseDeepLink('?stop=linktree', stops, districts), { kind: null, key: null }, 'removed key: ignored');
  for (const k of ['aiken', 'dexhunter', 'migration']) assert.deepEqual(parseDeepLink(`?stop=${k}`, stops, districts), { kind: null, key: null }, `removed key ${k}: ignored`);
  assert.deepEqual(parseDeepLink('?stop=SLP', stops, districts), { kind: null, key: null }, 'case-sensitive, no match');
  assert.deepEqual(parseDeepLink('?stop=<img>', stops, districts), { kind: null, key: null }, 'junk never reaches a lookup');
  assert.deepEqual(parseDeepLink('?stop=slp&district=perps', stops, districts), { kind: 'stop', key: 'slp' }, 'stop wins');
  assert.deepEqual(parseDeepLink('?district=nowhere&stop=slp', stops, districts), { kind: 'stop', key: 'slp' });
  assert.deepEqual(parseDeepLink('?arrive=0&mp=0', stops, districts), { kind: null, key: null }, 'other flags are not links');
  assert.deepEqual(parseDeepLink('', stops, districts), { kind: null, key: null });
});

test('stopUrl builds the shareable link', () => {
  assert.equal(stopUrl('https://strike.benryan.com.au', 'slp'), 'https://strike.benryan.com.au/ecosystem/?stop=slp');
  assert.equal(stopUrl('http://localhost:8080', 'project-tamtam'), 'http://localhost:8080/ecosystem/?stop=project-tamtam');
});

test('?start=1 alone is the RealFi Raceway\'s grid', () => {
  assert.deepEqual(parseDeepLink('?start=1', [], []), { kind: 'start', key: 'start' });
  assert.deepEqual(parseDeepLink('?start=0', [], []), { kind: null, key: null });
  assert.deepEqual(parseDeepLink('?start=yes', [], []), { kind: null, key: null });
});

// tracks-in-world Task 8: ?track=<slug> lands on that track's grid; the slug is its tracks.json id without the version
const trackIds = Object.keys(JSON.parse(readFileSync('ecosystem/tracks/tracks.json', 'utf8')));
test('?track=<slug>: a known track by its tracks.json id; junk, unknown slugs and uppercase are a normal visit', () => {
  assert.deepEqual(parseDeepLink('?track=lagoon', stops, districts, trackIds), { kind: 'track', key: 'lagoon-v2' });
  assert.deepEqual(parseDeepLink('?track=realfi', stops, districts, trackIds), { kind: 'track', key: 'realfi-v1' });
  for (const q of ['?track=nowhere', '?track=Lagoon', '?track=LAGOON', '?track=lagoon-v2', '?track=<img>', '?track=lag%20oon', '?track=', '?track=lagoon/']) {
    assert.deepEqual(parseDeepLink(q, stops, districts, trackIds), { kind: null, key: null }, q);
  }
  assert.deepEqual(parseDeepLink('?track=lagoon', stops, districts), { kind: null, key: null }, 'no track list: nothing to match');
});
test('?track= wins over ?start=1 (an old track page\'s own query rides along on its redirect), ?stop= and ?district=', () => {
  assert.deepEqual(parseDeepLink('?track=lagoon&start=1', stops, districts, trackIds), { kind: 'track', key: 'lagoon-v2' });
  assert.deepEqual(parseDeepLink('?start=1&track=lagoon', stops, districts, trackIds), { kind: 'track', key: 'lagoon-v2' });
  assert.deepEqual(parseDeepLink('?track=lagoon&stop=slp&district=perps', stops, districts, trackIds), { kind: 'track', key: 'lagoon-v2' });
  assert.deepEqual(parseDeepLink('?track=nope&start=1', stops, districts, trackIds), { kind: 'start', key: 'start' }, 'an unknown track leaves ?start=1 to mean RealFi');
  assert.deepEqual(parseDeepLink('?start=1', stops, districts, trackIds), { kind: 'start', key: 'start' }, '?start=1 alone is still RealFi');
  assert.deepEqual(parseDeepLink('?track=nope&stop=slp', stops, districts, trackIds), { kind: 'stop', key: 'slp' });
});

// Review Focus 5: the old track pages 301 to ?track=, in all three path shapes, and nothing else under /ecosystem/tracks/
// (the track modules and tracks.json live there and must still be served)
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
function redirectFor(path) {
  for (const r of vercel.redirects || []) {
    // path-to-regexp's ":name(pattern)" as the route matcher reads it
    const names = [];
    const re = new RegExp('^' + r.source.replace(/:([a-z]+)\(([^)]+)\)/g, (_, n, p) => { names.push(n); return `(${p})`; }) + '$');
    const m = re.exec(path);
    if (m) return { to: r.destination.replace(/:([a-z]+)/g, (_, n) => m[names.indexOf(n) + 1]), permanent: r.permanent, statusCode: r.statusCode };
  }
  return null;
}
test('vercel.json: /ecosystem/tracks/<slug>, its trailing slash and its index.html 301 to /ecosystem/?track=<slug>', () => {
  for (const p of ['/ecosystem/tracks/lagoon', '/ecosystem/tracks/lagoon/', '/ecosystem/tracks/lagoon/index.html']) {
    const r = redirectFor(p);
    assert.ok(r, `${p} redirects`);
    assert.equal(r.to, '/ecosystem/?track=lagoon', p);
    assert.ok(r.permanent === true || r.statusCode === 301, `${p} is permanent`);
    assert.equal(r.statusCode ?? 308, 301, `${p}: 301, as the plan says`);
  }
  assert.equal(redirectFor('/ecosystem/tracks/realfi/').to, '/ecosystem/?track=realfi');
  for (const p of ['/ecosystem/tracks/tracks.json', '/ecosystem/tracks/lagoon.js', '/ecosystem/tracks/realfi.js', '/ecosystem/', '/ecosystem/tracks/', '/ecosystem/tracks/lagoon/og.png', '/ecosystem/tracks/Lagoon/']) {
    assert.equal(redirectFor(p), null, `${p} is not redirected`);
  }
});

// The runner matches ?track= against the configured tracks' ids; those are tracks.json's keys, so a slug resolves the same
// in the page as here
test('the hub\'s tracks are tracks.json\'s, so a slug resolves the same in the page', async () => {
  const { TRACKS } = await import('../ecosystem/js/content.js');
  assert.deepEqual(TRACKS.map((t) => t.track.id).sort(), [...trackIds].sort());
});

// runner.js needs a browser (qa/deeplink-smoke.mjs drives it); the order that matters is read from the source: the track
// is made active (its board and ghost fetched) before the car is put on the active track's grid, and the cull asks for a
// track's board the first time it is in view, the first cull included (Task 6's deferred finding)
test('runner.js: a track link activates the track before toStart; a track\'s board is asked when in view and not loaded, a failure retried', () => {
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  assert.match(src, /parseDeepLink\(location\.search, stops\(\)\.map\(\(s\) => s\.key\), Object\.keys\(districts\(\)\), tracks\(\)\.map\(\(t\) => t\.id\)\)/);
  assert.match(src, /if \(deepLink\.kind === "track"\) \{\n\s*if \(deepLink\.key !== trackDef\(\)\?\.id && setActiveTrack\(deepLink\.key\)\) onTrackChange\(deepLink\.key\);[^\n]*\n\s*toStart\(\);/);
  assert.match(src, /if \(g\.visible && id\) \{ const b = raceBoard\(id\); if \(b\.status !== \"ok\" && Date\.now\(\) - b\.at > 60_000\) fetchTop\(id\); \}/);
  assert.doesNotMatch(src, /g\.visible && !was/, 'no hidden-to-visible test left');
});

// Final review I3: ?district=lagoon threw in teleportDistrict (the Lagoon's roads are a track's, with no arch road to land
// on) and left the page on the loader. A track's district goes to that track's start; any district with no arch road falls
// back rather than throwing
test('?district=<key>: every hub district lands somewhere; a track\'s district goes to its start, so ?district=lagoon never freezes the loader', async () => {
  const T = await import('../ecosystem/js/terrain.js');
  const keys = Object.keys(T.districts());
  assert.ok(keys.includes('lagoon') && keys.includes('raceway'));
  // runner.js trackAtDistrict, the same rule: the district a track's own road starts from (the Raceway's has none: "raceway")
  const trackAt = (k) => T.tracks().find((t) => (T.roads.find((r) => r.kind === 'track' && r.track === t.id)?.from ?? 'raceway') === k);
  assert.equal(trackAt('lagoon')?.id, 'lagoon-v2');
  assert.equal(trackAt('raceway')?.id, 'realfi-v1');
  for (const k of keys) {
    if (k === 'hub' || trackAt(k)) continue;
    assert.ok(T.roads.some((x) => (x.kind === 'spoke' || x.kind === 'drive') && x.to === k), `district ${k}: an arch road to land on`);
  }
  assert.deepEqual(parseDeepLink('?district=lagoon', stops, [...districts, 'lagoon'], ['realfi-v1', 'lagoon-v2']), { kind: 'district', key: 'lagoon' });
  const src = readFileSync('ecosystem/js/runner.js', 'utf8');
  const fn = src.slice(src.indexOf('function teleportDistrict(key) {'), src.indexOf('function placeCar('));
  assert.match(fn, /const tr = trackAtDistrict\(key\);\n\s*if \(tr\) return goToTrackStart\(tr\.id\);/, 'a track\'s district goes to its start');
  assert.match(fn, /if \(!r\) return placeCar\(entry\.spawn\.x, entry\.spawn\.z, entry\.spawn\.heading\);/, 'no arch road: HQ\'s spawn, never a throw');
  assert.ok(fn.indexOf('if (!r)') < fn.indexOf('r.len'), 'the guard before the road is read');
});
