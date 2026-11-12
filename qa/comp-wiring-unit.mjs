// The competition's entry sheet and its wiring (Task 6): node --test qa/comp-wiring-unit.mjs
// The sheet is made in JavaScript on first use, so nothing in the page names it; every way in asks compState first; the
// organiser's preview key changes nothing for a visitor without one; the submit step's replies, each in plain words.
// Each test holds in both states of Circuito Enzo's flag (ENZO.hidden), as qa/enzo-where-unit.mjs does.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENZO, LAGOON, TRACK as REALFI } from '../ecosystem/js/content.js';
import { boardOpen } from '../ecosystem/js/track-math.js';
import { API, PREVIEW_HEADER, PREVIEW_STORE, takePreview, previewInit, previewOn } from '../ecosystem/js/race-post.js';
import { COMP, ERRORS, COPY, compState, elide, enteredLine } from '../ecosystem/js/comp-math.js';
import { nextStep, entryBody, entryShown, COMP_FLAG } from '../ecosystem/js/comp.js';

const src = (p) => readFileSync(p, 'utf8');
const HIDDEN = ENZO.hidden === true;
const PLAIN = { local: false, search: '' }, FLAG = { local: false, search: '?enzo=1' }, LOCAL = { local: true, search: '' };
const KEY = '0123456789abcdef';

// ---- nothing in the page names it ----
test('the page itself never names the competition: no comp id, no word "competition"', () => {
  const html = src('ecosystem/index.html');
  assert.doesNotMatch(html, /id="comp(?:[-"])/);
  assert.doesNotMatch(html, /competition/i);
});
test('comp.js makes its dialog with createElement and appends it to the body on first use', () => {
  const s = src('ecosystem/js/comp.js');
  assert.match(s, /document\.createElement\("dialog"\)/);
  assert.match(s, /\.id = "comp"/);
  assert.match(s, /document\.body\.append\(/);
  // and no DOM at its top level: this file imports it in node (the import above would throw)
});

// ---- every way in asks compState ----
test('the sheet, its buttons and ?enter=1 all go through compState, and a hidden or closed state makes no button', () => {
  const s = src('ecosystem/js/comp.js'), r = src('ecosystem/js/runner.js'), race = src('ecosystem/js/race.js');
  assert.match(s, /compState\(/, 'comp.js reads the state from compState');
  assert.match(s, /function button\([^)]*\) \{\s*const s = state\(\);\s*if \(!entryShown\(s\)\) return null;/, 'button() asks the state first');
  assert.match(s, /function open\(\) \{\s*const s = state\(\);\s*if \(s === "hidden"\) return false;/, 'open() asks the state first');
  // the three entry points and ?enter=1, each through the comp object (whose button and open ask compState)
  assert.match(r, /function openStop\(stop\) \{[\s\S]*?comp\.button\(\)[\s\S]*?show\(\$\("stop"\)\);/, 'the stop sheet');
  assert.match(r, /function fillTrackGroup\(g, t\) \{[\s\S]*?comp\.button\(\)/, "the Map's Tracks card");
  assert.match(r, /compButton: \(id\) => \(id === COMP\.track \? comp\.button\(\) : null\)/, 'the lap sheet, through race.js hooks');
  assert.match(race, /hooks\.compButton\?\.\(f\.track\)/, 'race.js asks for the button on the lap sheet');
  assert.match(r, /get\("enter"\) === "1"/); assert.match(r, /comp\.open\(\)/, '?enter=1 opens through comp.open');
  assert.match(r, /stop\.track && trackAtDistrict\(stop\.district\)\?\.id === COMP\.track/, "only the Enzo stop's sheet");
  for (const st of ['hidden', 'closed']) assert.equal(entryShown(st), false, st);
  for (const st of ['open', 'entered', 'corrections']) assert.equal(entryShown(st), true, st);
});
test('a plain visitor gets the hidden state, with or without a preview key, while the flag stands', () => {
  const now = COMP.closesAt - 1;
  for (const preview of [false, true]) assert.equal(compState(ENZO, PLAIN, now, false, preview), HIDDEN ? 'hidden' : 'open');
  assert.equal(compState(ENZO, FLAG, now, false, false), HIDDEN ? 'hidden' : 'open', 'the track shown, the board still closed');
  assert.equal(compState(ENZO, LOCAL, now, false, true), 'open', 'the key and a visitor who sees the track');
});

// ---- the lap sheet's name_taken ----
test('race.js says a taken name in plain words, from comp-math.js', () => {
  const race = src('ecosystem/js/race.js');
  assert.match(race, /name_taken: COPY\.nameTaken/);
  assert.equal(COPY.nameTaken, 'That name is taken on this track. Use a different name on this device.');
});

// ---- the organiser's preview ----
test('takePreview takes a 16 hex key out of the query and keeps every other parameter', () => {
  assert.deepEqual(takePreview(`?track=enzo&enter=1&preview=${KEY}`), { key: KEY, search: '?track=enzo&enter=1' });
  assert.deepEqual(takePreview(`?preview=${KEY}`), { key: KEY, search: '' });
  assert.deepEqual(takePreview(`?preview=${KEY}&enzo=1`), { key: KEY, search: '?enzo=1' });
  for (const s of ['', '?track=enzo', '?preview=', '?preview=0123', `?preview=${KEY}0`, '?preview=0123456789ABCDEG', '?preview=zzzzzzzzzzzzzzzz']) assert.equal(takePreview(s), null, s);
  assert.equal(PREVIEW_STORE, 'eco-preview'); assert.equal(PREVIEW_HEADER, 'x-race-preview');
});
test('with no key every request is built exactly as before: the same init object, no header', () => {
  for (const init of [undefined, { cache: 'no-store' }, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }]) {
    assert.equal(previewInit(init, null), init, 'the very same object');
    assert.equal(previewInit(init, ''), init);
  }
  assert.equal(API, 'https://copilot-watch.benryan.workers.dev');
});
test('with a key the header is added and nothing else changes', () => {
  assert.deepEqual(previewInit({ cache: 'no-store' }, KEY), { cache: 'no-store', headers: { [PREVIEW_HEADER]: KEY } });
  const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
  const out = previewInit(post, KEY);
  assert.deepEqual(out, { method: 'POST', headers: { 'Content-Type': 'application/json', [PREVIEW_HEADER]: KEY }, body: '{}' });
  assert.deepEqual(post.headers, { 'Content-Type': 'application/json' }, 'the caller\'s headers untouched');
});
test('previewOn: only with a key, on a hidden track, for a visitor who may see it', () => {
  const HID = { ...ENZO, hidden: true };
  assert.equal(previewOn(HID, null, LOCAL), false, 'no key: never');
  assert.equal(previewOn(HID, KEY, PLAIN), false, 'a visitor the track is hidden from: never');
  assert.equal(previewOn(HID, KEY, FLAG), true); assert.equal(previewOn(HID, KEY, LOCAL), true);
  assert.equal(previewOn({ ...ENZO, hidden: false }, KEY, LOCAL), false, 'an open track needs no preview');
  for (const t of [LAGOON, REALFI, null]) assert.equal(previewOn(t, KEY, LOCAL), false, 'the other tracks are never touched');
});
test('boardOpen takes the preview as a second argument and keeps its old meaning without it', () => {
  assert.equal(boardOpen({ hidden: true }), false); assert.equal(boardOpen({ hidden: true }, false), false);
  assert.equal(boardOpen({ hidden: true }, true), true);
  assert.equal(boardOpen({}), true); assert.equal(boardOpen(null), true);
  assert.equal(boardOpen(ENZO), !HIDDEN);
});
test('race.js: every boardOpen call passes the preview, every worker fetch goes through previewInit, and beacons skip a preview', () => {
  const race = src('ecosystem/js/race.js');
  const calls = race.match(/boardOpen\([^)]*\)?\)/g) || [];
  assert.ok(calls.length >= 3, 'closed, bestOf, finish');
  for (const c of race.match(/boardOpen\((?!track\b)[^\n]*/g)) assert.match(c, /boardOpen\([^,()]+(?:\([^)]*\))?, previewed\(/, c);
  const fetches = race.match(/fetch\(`\$\{API\}[^\n]*/g);
  assert.equal(fetches.length, 4, 'event, time, top, ghost');
  for (const f of fetches.filter((x) => !x.includes('/race/event'))) assert.match(f, /previewInit\(/, f);
  assert.match(race, /fetch\(`\$\{API\}\/race\/event`, \{ method: "POST", body, keepalive: true \}\)/, 'the funnel event as before (never sent while previewing)');
  assert.match(race, /function countStage\(kind\) \{\s*const track = trackId\(\);\s*if \(closed\(track\) \|\| previewed\(trackOf\(track\)\)\) return;/, 'no beacon while previewing');
  assert.match(race, /import \{[^}]*\bAPI\b[^}]*\} from "\.\/race-post\.js"/, 'one API constant');
  assert.doesNotMatch(race, /copilot-watch\.benryan/, 'the host typed once');
  const comp = src('ecosystem/js/comp.js');
  for (const f of comp.match(/fetch\(`\$\{API\}[^\n]*/g)) assert.match(f, /previewInit\(/, f);
  assert.doesNotMatch(comp, /sendBeacon/);
});
test('the preview key is read once, stored for the tab and taken out of the address bar', () => {
  const p = src('ecosystem/js/preview.js');
  assert.match(p, /takePreview\(loc\.search\)/); assert.match(p, /const loc = globalThis\.location;/);
  assert.match(p, /sessionStorage\.setItem\(PREVIEW_STORE/);
  assert.match(p, /history\.replaceState\(/);
  assert.match(src('ecosystem/js/race.js'), /from "\.\/preview\.js"/, 'race.js loads it before any request');
});

// ---- the submit step ----
const ADDR = 'addr1' + 'q'.repeat(98);
const S0 = { step: 'form', wallet: ADDR, confirm: null, errors: {}, general: '', address: null };
const res = (status, body) => ({ status, body });
test('entryBody: the worker\'s fields, trimmed, the confirm only when given', () => {
  const v = { name: '  Ben ', x: ' @ben ', wallet: ` ${ADDR} `, follows: true, adult: true };
  assert.deepEqual(entryBody({ device: 'd'.repeat(32), values: v }), { comp: COMP.id, device: 'd'.repeat(32), name: 'Ben', x: '@ben', wallet: ADDR, follows: true, adult: true });
  assert.equal(entryBody({ device: 'd', values: { ...v, wallet: '$ben' }, confirm: ADDR }).confirm, ADDR);
});
test('nextStep: a handle comes back to be confirmed, then saves with the address it named', () => {
  const s1 = nextStep({ ...S0, wallet: '$ben' }, res(200, { ok: false, confirm: { handle: 'ben', address: ADDR } }));
  assert.equal(s1.step, 'confirm'); assert.deepEqual(s1.confirm, { handle: 'ben', address: ADDR }); assert.deepEqual(s1.errors, {});
  const s2 = nextStep(s1, res(200, { ok: true, entered: true }));
  assert.equal(s2.step, 'entered'); assert.equal(s2.address, ADDR, 'the confirmed address, not the handle'); assert.equal(s2.confirm, null);
});
test('nextStep: an address saves straight away', () => {
  const s = nextStep(S0, res(200, { ok: true, entered: true }));
  assert.equal(s.step, 'entered'); assert.equal(s.address, ADDR); assert.equal(s.general, '');
});
test('nextStep: each worker error lands on its field or as one plain line, and the step goes back to the form', () => {
  const field = { bad_name: ['name', ERRORS.name], rude_name: ['name', COPY.rudeName], bad_x: ['x', ERRORS.x], bad_wallet: ['wallet', ERRORS.wallet],
    handle_unknown: ['wallet', COPY.handleUnknown], handle_unavailable: ['wallet', COPY.handleUnavailable], no_follow: ['follows', ERRORS.follows], no_adult: ['adult', ERRORS.adult] };
  const status = { bad_name: 400, rude_name: 400, bad_x: 400, bad_wallet: 400, handle_unknown: 404, handle_unavailable: 503, no_follow: 400, no_adult: 400 };
  for (const [code, [f, msg]] of Object.entries(field)) {
    const s = nextStep({ ...S0, step: 'confirm', confirm: { handle: 'b', address: ADDR } }, res(status[code], { error: code }));
    assert.equal(s.step, 'form', code); assert.deepEqual(s.errors, { [f]: msg }, code); assert.equal(s.general, '', code); assert.equal(s.confirm, null, code);
  }
  const general = { rate: [429, COPY.rate], full: [403, COPY.full], closed: [403, COPY.closedNow], origin: [403, COPY.origin], closed_track: [404, COPY.notOpen], unknown_comp: [404, COPY.notOpen], board_busy: [503, COPY.busy], bad_device: [400, COPY.badDevice], what: [500, COPY.failed] };
  for (const [code, [st, msg]] of Object.entries(general)) {
    const s = nextStep(S0, res(st, { error: code }));
    assert.equal(s.step, 'form', code); assert.deepEqual(s.errors, {}, code); assert.equal(s.general, msg, code);
  }
  assert.equal(nextStep(S0, res(200, {})).general, COPY.failed, 'a reply that says nothing');
  assert.equal(nextStep(S0, res(502, null)).general, COPY.failed, 'a reply that is not JSON');
});
test('nextStep: a network failure keeps the step (the form keeps what was typed) and says so', () => {
  const c = { ...S0, step: 'confirm', confirm: { handle: 'b', address: ADDR } };
  const s = nextStep(c, { network: true });
  assert.equal(s.step, 'confirm'); assert.deepEqual(s.confirm, c.confirm); assert.equal(s.general, COPY.network);
  assert.equal(nextStep(S0, { network: true }).step, 'form');
});
test('the entered flag is stored under the competition id', () => assert.equal(COMP_FLAG, 'eco-comp:enzo-2026'));
test('the entered line shows the address elided', () => { assert.ok(enteredLine(ADDR).includes(elide(ADDR))); assert.doesNotMatch(enteredLine(ADDR), new RegExp(ADDR)); });
