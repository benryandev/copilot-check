// Pure parts of the race client (no three.js, no DOM): node --test qa/race-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offerBest, retryAfterMs, recordBest, markPosted } from '../ecosystem/js/race-post.js';

test('offerBest: the device best is offered when it beats this lap and has not been posted', () => {
  assert.equal(offerBest(null, 25000), null);
  assert.equal(offerBest({ ms: 24892, splits: [1, 2] }, 24892), null, 'this lap is the best: the form posts it');
  assert.equal(offerBest({ ms: 24892, splits: [1, 2] }, 24000), null, 'this lap is faster');
  assert.deepEqual(offerBest({ ms: 24892, splits: [1, 2] }, 33645), { ms: 24892, splits: [1, 2] }, 'a slower lap: offer the best');
  assert.equal(offerBest({ ms: 24892, splits: [1, 2], posted: true }, 33645), null, 'already on the board');
  assert.equal(offerBest({ ms: 24892 }, 33645), null, 'no splits saved (an old record): nothing the worker would take');
});

test('recordBest keeps ms, splits and the trace, and only a faster lap replaces it', () => {
  const a = recordBest(null, { ms: 25000, splits: [1], trace: [[0, 0, 0, 0]] });
  assert.deepEqual(a, { ms: 25000, splits: [1], trace: [[0, 0, 0, 0]], posted: false });
  assert.equal(recordBest(a, { ms: 25100, splits: [2], trace: [] }), a, 'slower: unchanged');
  const b = recordBest(a, { ms: 24892, splits: [3], trace: [[1, 1, 1, 1]] });
  assert.equal(b.ms, 24892); assert.equal(b.posted, false);
});

test('markPosted flags the best only when the posted lap is the best', () => {
  const b = { ms: 24892, splits: [1], posted: false };
  assert.equal(markPosted(b, 25000).posted, false);
  assert.equal(markPosted(b, 24892).posted, true);
  assert.equal(markPosted(null, 24892), null);
});

test('retryAfterMs: the worker\'s wait plus a little, capped, and a floor when it says nothing', () => {
  assert.equal(retryAfterMs({ retryAfter: 7 }, null), 7500);
  assert.equal(retryAfterMs({}, '3'), 3500);
  assert.equal(retryAfterMs({}, null), 10500);
  assert.equal(retryAfterMs({ retryAfter: 900 }, null), 30500);
});

test('celebrateOnce: one set of fireworks per record, however many ways the news arrives', async () => {
  const { celebrateOnce } = await import('../ecosystem/js/race-post.js');
  let r = celebrateOnce(null, { name: 'Aveli', ms: 24700 }, 1000);
  assert.equal(r.fire, true);
  r = celebrateOnce(r.seen, { name: 'Aveli', ms: 24700 }, 3000); // the room echoes the setter's own post
  assert.equal(r.fire, false);
  r = celebrateOnce(r.seen, { name: 'Aveli', ms: 24650 }, 4000); // a better one straight after: fire again
  assert.equal(r.fire, true);
  r = celebrateOnce(r.seen, { name: 'Aveli', ms: 24650 }, 4000 + 21_000); // the same news much later (a reconnect replay): fire
  assert.equal(r.fire, true);
});

// ---- the device token: people who share one public address each get their own row on the board (4 Nov 2026) ----

const fakeStore = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const bytes = (n) => Uint8Array.from({ length: n }, (_, i) => (i * 17) % 256);
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');

test('deviceToken: 16 random bytes as 32 hex characters, made once, kept in storage, the same on the next call', async () => {
  const { deviceToken, DEVICE_KEY } = await import('../ecosystem/js/race-post.js');
  const store = fakeStore();
  const t = deviceToken(store, bytes);
  assert.equal(t, hex(bytes(16)));
  assert.match(t, /^[0-9a-f]{32}$/);
  assert.equal(DEVICE_KEY, 'eco-device'); assert.equal(store.getItem(DEVICE_KEY), t);
  assert.equal(deviceToken(store, () => bytes(16).map((b) => b ^ 255)), t, 'a second call returns the stored token, not a new one');
});

test('deviceToken: a malformed stored value is replaced; a store that cannot keep it gives null (the worker then keys by address)', async () => {
  const { deviceToken, DEVICE_KEY } = await import('../ecosystem/js/race-post.js');
  for (const bad of ['', 'abc', 'G'.repeat(32), 'f'.repeat(31), 'f'.repeat(33), 'F'.repeat(32)]) {
    const store = fakeStore({ [DEVICE_KEY]: bad });
    assert.equal(deviceToken(store, bytes), hex(bytes(16)), JSON.stringify(bad));
  }
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(deviceToken(throwing, bytes), null);
  const forgetful = { getItem: () => null, setItem() {} }; // writes vanish (private mode): no token rather than a new one per post
  assert.equal(deviceToken(forgetful, bytes), null);
  assert.match(deviceToken(fakeStore()), /^[0-9a-f]{32}$/, 'the real random source');
});

test('race.js posts the device token with a lap and words address_full for the finish sheet', () => {
  const src = readFileSync(new URL('../ecosystem/js/race.js', import.meta.url), 'utf8');
  assert.match(src, /import \{[^}]*\bdeviceToken\b[^}]*\} from "\.\/race-post\.js"/, 'imported from race-post.js');
  assert.match(src, /lapPayload\(\{ track: entry\.track, name, entry, device \}\)/, 'the post body carries the token when the browser has one (lapPayload)');
  const reason = src.match(/address_full:\s*"([^"]+)"/);
  assert.ok(reason, 'REASONS has address_full');
  assert.equal(reason[1], 'This network already has five names on the board.');
  assert.doesNotMatch(reason[1], /[:;–—]| - /, 'a plain sentence: no colon, semicolon or dash inside it');
});

test('bestKey and loadBest are per track and take a null track without throwing', async () => {
  const { bestKey, loadBest } = await import('../ecosystem/js/race-post.js');
  assert.equal(bestKey('realfi-v1'), 'eco-race-best:realfi-v1'); assert.equal(bestKey(null), null);
  const store = { 'eco-race-best:a': { ms: 1000, len: 500, open: true }, 'eco-race-best:b': { ms: -1, len: 500, open: true } }; // set on open boards (I3)
  const read = (k) => store[k] ?? null;
  assert.equal(loadBest(read, 'a', 500).ms, 1000, 'one record per track id');
  assert.equal(loadBest(read, 'b', 500), null, 'a bad record is ignored');
  assert.equal(loadBest(read, 'c', 500), null);
  assert.equal(loadBest(() => { throw new Error('must not read'); }, null, 500), null, 'no track, no read');
});

test('a local best carries its layout\'s length: dropped after a relayout, kept on the same layout, legacy records kept only on the Raceway', async () => {
  const { loadBest, layoutLen, LEGACY_BEST_IDS } = await import('../ecosystem/js/race-post.js');
  const T = await import('../ecosystem/js/terrain.js');
  const { venueEntry } = await import('../ecosystem/js/entries.js');
  const lagoon = (await import('../ecosystem/tracks/lagoon.js')).default;
  assert.equal(layoutLen({ len: 844.5045 }), 845, 'whole metres'); assert.equal(layoutLen(null), null);
  const hubLen = layoutLen(T.trackDef()), lagLen = layoutLen(venueEntry(lagoon, { slug: 'lagoon' }).track);
  assert.equal(T.trackDef().id, 'realfi-v1'); assert.equal(hubLen, 642, 'the Raceway, never relaid');
  assert.equal(lagLen, 655, 'the Lagoon after the lagoon-v3 relay (17 Dec 2026, its Corkscrew sharpened 18 Dec)');
  assert.deepEqual(LEGACY_BEST_IDS, ['realfi-v1']);
  // recordBest writes the signature, and a slower lap keeps the record it beat (signature and all)
  const b = recordBest(null, { ms: 30100, splits: [1], trace: [], len: lagLen });
  assert.equal(b.len, 655);
  assert.equal(recordBest(b, { ms: 31000, splits: [2], trace: [], len: lagLen }), b);
  assert.equal(markPosted(b, 30100).len, 655, 'posting keeps the signature');
  assert.equal('len' in recordBest(null, { ms: 1, splits: [], trace: [] }), false, 'no length given, none written');
  const store = {
    'eco-race-best:lagoon-v2': { ms: 27922, splits: [], len: 655 }, // under the old id, even with the new layout's length
    'eco-race-best:realfi-v1': { ms: 24892, splits: [] }, // a hub best from before signatures
  };
  const read = (k) => store[k] ?? null;
  assert.equal(loadBest(read, 'lagoon-v3', lagLen), null, 'the v3 page never reads a lagoon-v2 record');
  store['eco-race-best:lagoon-v3'] = { ms: 27922, splits: [], len: 848, open: true }; // set on lagoon-v2's 847.8 m layout (v3 opens after the open mark, so its records carry it)
  assert.equal(loadBest(read, 'lagoon-v3', lagLen), null, 'a different len is dropped');
  store['eco-race-best:lagoon-v3'] = { ms: 30100, splits: [], len: 655, open: true };
  assert.equal(loadBest(read, 'lagoon-v3', lagLen).ms, 30100, 'the same len is kept');
  store['eco-race-best:lagoon-v3'] = { ms: 27922, splits: [], open: true };
  assert.equal(loadBest(read, 'lagoon-v3', lagLen), null, 'a legacy record without len is dropped on the Lagoon');
  assert.equal(loadBest(read, 'realfi-v1', hubLen).ms, 24892, 'a legacy record without len is kept on the Raceway');
  store['eco-race-best:realfi-v1'] = { ms: 24892, splits: [], len: 642 };
  assert.equal(loadBest(read, 'realfi-v1', hubLen).ms, 24892, 'a signed Raceway record is kept');
  store['eco-race-best:realfi-v1'] = { ms: 24892, splits: [], len: 600 };
  assert.equal(loadBest(read, 'realfi-v1', hubLen), null, 'and dropped if the Raceway is ever relaid');
});

// Final review I3 (12 Nov 2026): a lap driven while its track's board is closed (a hidden track: track-math.js boardOpen) is
// the driver's time and the HUD's best, but never a best the device may post: when the board opens, it is dropped. A record
// carries `open`, whether its board was open when it was set; records from before the mark are kept only on the tracks whose
// boards were open before it (the Raceway and the Lagoon), so a Circuito Enzo best saved while it was closed is never offered.
test('a best set on a closed board is shown while closed and never offered once the board opens', async () => {
  const { loadBest, OPEN_BEFORE_MARK } = await import('../ecosystem/js/race-post.js');
  assert.deepEqual(OPEN_BEFORE_MARK, ['realfi-v1', 'lagoon-v2']);
  const shut = recordBest(null, { ms: 39500, splits: [1], trace: [], len: 1181, open: false });
  assert.equal(shut.open, false, 'marked as set on a closed board');
  assert.equal(recordBest(null, { ms: 39500, splits: [1], trace: [], len: 1181, open: true }).open, true);
  assert.equal('open' in recordBest(null, { ms: 1, splits: [], trace: [] }), false, 'no board state given, none written');
  assert.equal(offerBest({ ...shut, splits: [1, 2] }, 45000), null, 'never offered for posting');
  const store = { 'eco-race-best:enzo-v1': shut };
  const read = (k) => store[k] ?? null;
  assert.equal(loadBest(read, 'enzo-v1', 1181, { open: false }).ms, 39500, 'the HUD shows it while the board is closed');
  assert.equal(loadBest(read, 'enzo-v1', 1181, { open: true }), null, 'dropped when the board opens');
  assert.equal(loadBest(read, 'enzo-v1', 1181), null, 'an open board by default');
  store['eco-race-best:enzo-v1'] = { ms: 39500, splits: [1], len: 1181 }; // saved while closed, before the mark
  assert.equal(loadBest(read, 'enzo-v1', 1181, { open: false }).ms, 39500);
  assert.equal(loadBest(read, 'enzo-v1', 1181, { open: true }), null, 'an unmarked record on a track opened after the mark is dropped');
  store['eco-race-best:enzo-v1'] = { ms: 39800, splits: [1], len: 1181, open: true };
  assert.equal(loadBest(read, 'enzo-v1', 1181, { open: true }).ms, 39800, 'a best set on the open board is kept');
  // the Raceway and the Lagoon: unmarked records (every one saved before the mark) kept as now, marked ones too
  for (const [id, len] of [['realfi-v1', 642], ['lagoon-v2', 848]]) {
    store[`eco-race-best:${id}`] = { ms: 25000, splits: [1], len };
    assert.equal(loadBest(read, id, len, { open: true }).ms, 25000, `${id}: an unmarked record is kept`);
    store[`eco-race-best:${id}`] = { ms: 25000, splits: [1], len, open: true };
    assert.equal(loadBest(read, id, len, { open: true }).ms, 25000, `${id}: a marked record is kept`);
    assert.deepEqual(offerBest(store[`eco-race-best:${id}`], 26000), store[`eco-race-best:${id}`], `${id}: offered as before`);
  }
});

test('race.js loads the best with the layout\'s length, deletes a dropped record, and records the length with a new best', () => {
  const src = readFileSync('ecosystem/js/race.js', 'utf8');
  assert.match(src, /const len = layoutLen\(t\), slot = `\$\{id\}\|\$\{len\}`;/, 'each track\'s best is loaded with its own layout length');
  assert.match(src, /const v = loadBest\(load, id, len, \{ open: boardOpen\(t, keyOn\(t\)\), hidden: !!t\.hidden \}\);/, 'loaded with its board\'s state (I3; a key opens it, Task 6) and whether the track is hidden (M2)');
  assert.match(src, /if \(!v && k && load\(k\) !== null\) drop\(k\)/);
  assert.match(src, /recordBest\(prevBest, \{ ms, splits, trace: path, len: layoutLen\(trackDef\(\)\), open: boardOpen\(trackDef\(\), keyOn\(trackDef\(\)\)\), hidden: !!trackDef\(\)\.hidden \}\)/, 'marked with its board\'s state (I3) and the hidden flag (M2)');
});

// ── Traces in each track's own frame (tracks in one world, 7 Nov 2026) ──
import { lapPayload, loadBest as loadBestT, layoutLen as layoutLenT } from '../ecosystem/js/race-post.js';
import { LAGOON, TRACK as REALFI } from '../ecosystem/js/content.js';
import { venueEntry } from '../ecosystem/js/entries.js';
import lagoonMod from '../ecosystem/tracks/lagoon.js';
import { traceToWorld, traceSample, ghostTrace } from '../ecosystem/js/track-math.js';

const venueLagoon = venueEntry(lagoonMod, { slug: 'lagoon' }).track; // the old Lagoon page's track: its world is the venue frame
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
// A drive round the venue track: the centreline with a wobble, heading along it (the venue page's own coordinates)
function venueDrive(n = 400) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = (i / n) * venueLagoon.len, p = venueLagoon.at(s), w = Math.sin(i * 0.37) * 2.3;
    out.push([i * 100, p.x + p.rx * w, p.z + p.rz * w, Math.atan2(-p.fx, -p.fz) + Math.sin(i * 0.11) * 0.05]);
  }
  return out;
}

test('a venue-frame best saved on the old Lagoon page loads on the placed Lagoon and its ghost starts on the placed grid', () => {
  assert.equal(LAGOON.id, 'lagoon-v3');
  assert.equal(layoutLenT(LAGOON), layoutLenT(venueLagoon), 'same layout signature');
  const trace = venueDrive().map(([t, x, z, h]) => traceSample(venueLagoon, t, x, z, h)); // recorded on the venue page
  const stored = { ms: 31234, splits: venueLagoon.checkpoints.map((_, i) => 1000 * (i + 1)), trace, posted: false, len: layoutLenT(venueLagoon), open: true };
  const best = loadBestT((k) => (k === 'eco-race-best:lagoon-v3' ? stored : null), 'lagoon-v3', layoutLenT(LAGOON));
  assert.equal(best, stored);
  const g = ghostTrace(LAGOON, best.trace);
  const start = LAGOON.at(0);
  assert.ok(Math.hypot(g[0][1] - start.x, g[0][2] - start.z) < 1, `first ghost sample ${g[0][1]}, ${g[0][2]} vs grid ${start.x}, ${start.z}`);
  // and the whole ghost lies on the placed track
  for (const s of g) assert.ok(Math.min(...LAGOON.pts.map((p) => Math.hypot(p[0] - s[1], p[1] - s[2]))) < 4);
  // Post my best posts the stored trace unchanged
  const body = lapPayload({ track: 'lagoon-v3', name: 'Ben', entry: best, device: null });
  assert.equal(body.trace, best.trace);
  assert.deepEqual(body, { track: 'lagoon-v3', name: 'Ben', ms: 31234, splits: stored.splits, trace });
  assert.equal(lapPayload({ track: 'realfi-v1', name: 'A', entry: best, device: 'ab'.repeat(16) }).device, 'ab'.repeat(16));
});

test('a lap recorded on the placed Lagoon has the venue-frame trace of the same drive on the venue page', () => {
  const drive = venueDrive();
  const onVenue = drive.map(([t, x, z, h]) => traceSample(venueLagoon, t, x, z, h));
  const inWorld = drive.map((s) => traceToWorld(LAGOON, s)).map(([t, x, z, h]) => traceSample(LAGOON, t, x, z, h));
  assert.notDeepEqual(drive.map((s) => traceToWorld(LAGOON, s)[1]), drive.map((s) => s[1]), 'the placed track is moved');
  assert.deepEqual(inWorld, onVenue);
});

test('RealFi trace samples are unchanged byte for byte (world frame, rounded as before)', () => {
  assert.equal(REALFI.place, undefined);
  for (let i = 0; i < 200; i++) {
    const p = REALFI.at(i * 3.21), t = i * 100 + (i % 7), h = Math.atan2(-p.fx, -p.fz) * 1.0000001;
    const x = p.x + Math.sin(i) * 1.7, z = p.z - Math.cos(i) * 0.9;
    assert.equal(JSON.stringify(traceSample(REALFI, t, x, z, h)), JSON.stringify([t, r1(x), r1(z), r2(h)]));
  }
  const tr = [[0, 1.5, -2.5, 0.25], [100, 3, 4, 1]];
  assert.deepEqual(ghostTrace(REALFI, tr), tr);
});

test('a best set while the track is hidden (a preview under a key) is kept apart: never loaded or offered once the track opens; open tracks unchanged (final review M2)', async () => {
  const { loadBest, bestKey, recordBest: rec } = await import('../ecosystem/js/race-post.js');
  const store = new Map(), read = (k) => store.get(k) ?? null;
  const pre = rec(null, { ms: 40000, splits: [1], trace: null, len: 900, open: true, hidden: true });
  assert.equal(pre.hidden, true, 'marked when set on a hidden track');
  store.set(bestKey('enzo-v1'), pre);
  assert.equal(loadBest(read, 'enzo-v1', 900, { open: true, hidden: true })?.ms, 40000, 'still the organiser\'s while the track is hidden');
  assert.equal(loadBest(read, 'enzo-v1', 900, { open: true, hidden: false }), null, 'dropped once the track opens');
  const after = rec(null, { ms: 41000, splits: [1], trace: null, len: 900, open: true, hidden: false });
  assert.ok(!('hidden' in after), 'a best set on an open track carries no mark');
  store.set(bestKey('enzo-v1'), after);
  assert.equal(loadBest(read, 'enzo-v1', 900, { open: true, hidden: false })?.ms, 41000);
  // the Raceway and the Lagoon: a saved best with no mark loads exactly as before
  for (const id of ['realfi-v1', 'lagoon-v2']) { store.set(bestKey(id), { ms: 23000, splits: [1], trace: null, posted: false, len: 500, open: true }); assert.equal(loadBest(read, id, 500, { open: true, hidden: false })?.ms, 23000, id); }
  assert.match(readFileSync(new URL('../ecosystem/js/race.js', import.meta.url), 'utf8'), /hidden: !!trackDef\(\)\.hidden/, 'finish records the mark from the track');
});
