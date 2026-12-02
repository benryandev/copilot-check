// The competition's entry sheet and its wiring (Task 6): node --test qa/comp-wiring-unit.mjs
// The sheet is made in JavaScript on first use and its modules load only behind a gate (qa/comp-graph-unit.mjs), so nothing in
// the page names it; every way in asks sheetState first; the organiser's key changes nothing for a visitor without one; the
// submit step's replies, each in plain words. Each test holds in both states of Circuito Enzo's flag (ENZO.hidden).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENZO, LAGOON, TRACK as REALFI } from '../ecosystem/js/content.js';
import { boardOpen, gateOpen } from '../ecosystem/js/track-math.js';
import { API, KEY_STORE, NAME_TAKEN, heldKey, takeKey, keyed } from '../ecosystem/js/race-post.js';
import { COMP, ERRORS, COPY, compState, elide, enteredLine, sheetState, PREVIEW_HEADER, previewInit, previewOn } from '../ecosystem/js/comp-math.js';
import { nextStep, entryBody, entryShown, COMP_FLAG } from '../ecosystem/js/comp.js';

const src = (p) => readFileSync(p, 'utf8');
const HIDDEN = ENZO.hidden === true;
const PLAIN = { local: false, search: '' }, FLAG = { local: false, search: '?enzo=1' }, LOCAL = { local: true, search: '' };
const KEY = '0123456789abcdef';
const HID = { ...ENZO, hidden: true }, OPEN = { ...ENZO, hidden: false };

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

// ---- the gate: whether this visitor's page may load the sheet's code at all ----
test('gateOpen: a visitor the track is hidden from never passes; one who sees it passes once the flag is off or with a key', () => {
  for (const held of [null, KEY]) {
    assert.equal(gateOpen(HID, PLAIN, held), false, 'plain visitor, flag on');
    assert.equal(gateOpen(OPEN, PLAIN, held), true, 'after launch everyone passes');
  }
  for (const f of [FLAG, LOCAL]) { assert.equal(gateOpen(HID, f, null), false, 'sees the track, no key'); assert.equal(gateOpen(HID, f, KEY), true); }
  assert.equal(gateOpen(null, LOCAL, KEY), false, 'no such track');
  assert.equal(gateOpen(ENZO, PLAIN, KEY), !HIDDEN, 'the real track in whichever state its flag stands');
});
test('takeKey takes #key=<16 hex> out of the fragment, exactly that name, and keeps the rest of it', () => {
  assert.deepEqual(takeKey(`#key=${KEY}`), { key: KEY, hash: '' });
  assert.deepEqual(takeKey(`#owner&key=${KEY}`), { key: KEY, hash: '#owner' });
  assert.deepEqual(takeKey(`#key=${KEY}&a=1`), { key: KEY, hash: '#a=1' });
  for (const h of ['', '#owner', '#key=', '#key=0123', `#key=${KEY}0`, '#key=0123456789ABCDEF', `?key=${KEY}`, `#preview=${KEY}`, `#akey=${KEY}`, `#k=${KEY}`]) assert.equal(takeKey(h), null, h);
});
test('heldKey: the fragment\'s key, else the one kept for the tab, else none', () => {
  assert.equal(heldKey(`#key=${KEY}`, null), KEY);
  assert.equal(heldKey(`#owner&key=${KEY}`, 'ffffffffffffffff'), KEY, 'the fragment wins');
  assert.equal(heldKey('', KEY), KEY); assert.equal(heldKey('#owner', KEY), KEY);
  for (const [h, st] of [['', null], ['#owner', null], [`#preview=${KEY}`, null], [`#other=${KEY}`, null], ['', 'nope'], ['', KEY.toUpperCase()]]) assert.equal(heldKey(h, st), null, `${h} ${st}`);
  assert.equal(KEY_STORE, 'eco-key');
});
test('the runner takes the key out of the fragment, keeps it for the tab, cleans the address bar, and loads comp.js only behind the gate', () => {
  const r = src('ecosystem/js/runner.js');
  assert.match(r, /const key = heldKey\(location\.hash, stored\);/, 'the tested function, not a copy of it');
  assert.match(r, /takeKey\(location\.hash\)/);
  assert.match(r, /sessionStorage\.setItem\(KEY_STORE, taken\.key\)/);
  assert.match(r, /history\.replaceState\(history\.state, "", location\.pathname \+ location\.search \+ taken\.hash\)/);
  assert.match(r, /stored = sessionStorage\.getItem\(KEY_STORE\)/);
  assert.doesNotMatch(r, /KEY_RE/, 'no second copy of the form check');
  assert.match(r, /gateOpen\(extraTrack\(\), visitorFlags\(\), held\) \? import\("\.\/comp\.js"\)/);
  assert.match(r, /initComp\(\{[\s\S]*?\bkey: held\b/, 'the key handed to the sheet');
  assert.doesNotMatch(r, /^import[^\n]*comp(-math)?\.js/m, 'no static import');
  const c = src('ecosystem/js/comp.js');
  assert.doesNotMatch(c, /location\.(hash|search)|sessionStorage/, 'the sheet reads no key of its own');
});

// ---- the sheet's state, the whole matrix (M6) ----
const VISITORS = { plain: PLAIN, flag: FLAG, local: LOCAL };
const T = { before: COMP.closesAt - 1, atClose: COMP.closesAt, beforePay: COMP.payAt - 1, atPay: COMP.payAt };
// The rule, written out independently of the code: who may see it, then the clock, then storage
function expected(v, hiddenFlag, key, entered, at, storage) {
  if (v === 'plain' && hiddenFlag) return 'hidden';
  if (hiddenFlag && !key) return 'hidden';
  const now = T[at];
  if (now >= COMP.closesAt && !(entered && now < COMP.payAt)) return 'closed';
  if (!storage) return 'nostore';
  if (now < COMP.closesAt) return entered ? 'entered' : 'form';
  return 'corrections';
}
test('sheetState over every visitor, flag, key, entered state, clock boundary and storage', () => {
  let n = 0;
  for (const [v, flags] of Object.entries(VISITORS)) for (const hiddenFlag of [true, false]) for (const key of [null, KEY]) for (const entered of [false, true]) for (const at of Object.keys(T)) for (const storage of [true, false]) {
    const got = sheetState({ track: hiddenFlag ? HID : OPEN, flags, now: T[at], entered, key, storage });
    assert.equal(got, expected(v, hiddenFlag, key, entered, at, storage), JSON.stringify({ v, hiddenFlag, key: !!key, entered, at, storage }));
    n++;
  }
  assert.equal(n, 192);
  assert.equal(sheetState({ track: null, flags: LOCAL, now: T.before, entered: false, key: KEY, storage: true }), 'hidden');
});
test('the ways in follow the view: none while hidden or closed', () => {
  for (const st of ['hidden', 'closed']) assert.equal(entryShown(st), false, st);
  for (const st of ['form', 'entered', 'corrections', 'nostore']) assert.equal(entryShown(st), true, st);
});
test('comp.js draws from sheetState, and every way in asks it first', () => {
  const s = src('ecosystem/js/comp.js'), r = src('ecosystem/js/runner.js'), race = src('ecosystem/js/race.js');
  assert.match(s, /sheetState\(\{/);
  assert.match(s, /function button\([^)]*\) \{[^}]*const s = state\(\);\s*if \(!entryShown\(s\)\) return null;/);
  assert.match(s, /function open\([^)]*\) \{\s*const s = state\(\);\s*if \(s === "hidden"\) return false;/);
  assert.match(r, /function openStop\(stop\) \{[\s\S]*?comp\?\.button\(/, 'the stop sheet');
  assert.match(r, /function fillTrackGroup\(g, t\) \{[\s\S]*?comp\?\.button\(t\.id/, "the Map's Tracks card");
  assert.match(r, /compButton: \(id\) => comp\?\.button\(id\) \?\? null/, 'the lap sheet, through race.js hooks');
  assert.match(race, /hooks\.compButton\?\.\(f\.track\)/);
  assert.match(r, /get\("enter"\) === "1"/); assert.match(r, /\.open\(\)/);
});

// ---- the lap sheet's name_taken, with no static import of comp-math.js ----
test('race.js says a taken name in plain words, from race-post.js', () => {
  const race = src('ecosystem/js/race.js');
  assert.match(race, /name_taken: NAME_TAKEN/);
  assert.doesNotMatch(race, /comp-math|comp\.js/);
  assert.equal(NAME_TAKEN, 'That name is taken on this track. Use a different name on this device.');
});
test('race.js says a copied lap in plain words, from race-post.js, naming no competition (C1)', async () => {
  const race = src('ecosystem/js/race.js');
  assert.match(race, /copied_path: COPIED_PATH/);
  const { COPIED_PATH } = await import('../ecosystem/js/race-post.js');
  assert.equal(COPIED_PATH, 'That lap matches one already on the board, so it was not posted.');
  assert.doesNotMatch(COPIED_PATH, /compet|prize|entr/i);
});

// ---- requests ----
test('with no key every request is built exactly as before: the same init object', () => {
  const add = previewInit;
  for (const init of [undefined, { cache: 'no-store' }, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }]) {
    assert.equal(keyed(init, null, add), init, 'the very same object');
    assert.equal(keyed(init, KEY, null), init, 'no key function installed');
    assert.equal(previewInit(init, null), init);
  }
  assert.equal(API, 'https://copilot-watch.benryan.workers.dev');
});
test('with a key the header is added and nothing else changes', () => {
  assert.equal(PREVIEW_HEADER, 'x-race-preview');
  assert.deepEqual(keyed({ cache: 'no-store' }, KEY, previewInit), { cache: 'no-store', headers: { [PREVIEW_HEADER]: KEY } });
  const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
  assert.deepEqual(previewInit(post, KEY), { method: 'POST', headers: { 'Content-Type': 'application/json', [PREVIEW_HEADER]: KEY }, body: '{}' });
  assert.deepEqual(post.headers, { 'Content-Type': 'application/json' }, "the caller's headers untouched");
});
test('previewOn: only with a key, on a hidden track, for a visitor who may see it', () => {
  assert.equal(previewOn(HID, null, LOCAL), false);
  assert.equal(previewOn(HID, KEY, PLAIN), false);
  assert.equal(previewOn(HID, KEY, FLAG), true); assert.equal(previewOn(HID, KEY, LOCAL), true);
  assert.equal(previewOn(OPEN, KEY, LOCAL), false, 'an open track needs no key');
  for (const t of [LAGOON, REALFI, null]) assert.equal(previewOn(t, KEY, LOCAL), false);
});
test('boardOpen takes the key as a second argument and keeps its old meaning without it', () => {
  assert.equal(boardOpen({ hidden: true }), false); assert.equal(boardOpen({ hidden: true }, false), false);
  assert.equal(boardOpen({ hidden: true }, true), true);
  assert.equal(boardOpen({}), true); assert.equal(boardOpen(null), true);
  assert.equal(boardOpen(ENZO), !HIDDEN);
});
test('race.js: boardOpen gets the key state, worker fetches go through keyed(), beacons skip a keyed track, the key function is installed later', () => {
  const race = src('ecosystem/js/race.js');
  for (const c of race.match(/boardOpen\((?!track\b)[^\n]*/g)) assert.match(c, /boardOpen\([^,()]+(?:\([^)]*\))?, (?:keyFor|keyOn)\(/, c);
  const fetches = race.match(/fetch\(`\$\{API\}[^\n]*/g);
  assert.equal(fetches.length, 4, 'event, time, top, ghost');
  for (const f of fetches.filter((x) => !x.includes('/race/event'))) assert.match(f, /withKey\(/, f);
  assert.match(race, /fetch\(`\$\{API\}\/race\/event`, \{ method: "POST", body, keepalive: true \}\)/);
  assert.match(race, /function countStage\(kind\) \{\s*const track = trackId\(\);\s*if \(closed\(track\) \|\| keyFor\(track\)\) return;/);
  assert.match(race, /export function setBoardKey\(/);
  const comp = src('ecosystem/js/comp.js');
  for (const f of comp.match(/fetch\(`\$\{API\}[^\n]*/g)) assert.match(f, /previewInit\(/, f);
  assert.doesNotMatch(comp, /sendBeacon/);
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
test('nextStep: a handle never shows as the saved address (M10)', () => {
  const s = nextStep({ ...S0, wallet: '$ben' }, res(200, { ok: true, entered: true }));
  assert.equal(s.step, 'entered'); assert.equal(s.address, null);
});
test('the rate line covers saves and handle lookups and names no limit (M8)', () => {
  assert.match(COPY.rate, /entries or ADA handle checks/); assert.match(COPY.rate, /not saved/); assert.doesNotMatch(COPY.rate, /\d/);
});

// The blind read (Task 9): after a reload the entered and corrections views name the board name and where the prize goes, from
// GET /comp/entered; the page still stores only the flag. The wallet field's hint stays in its describedby beside an error
test('the entered view takes the name and the short address from the worker and stores nothing but the flag and two times', () => {
  const c = src('ecosystem/js/comp.js');
  assert.match(c, /mine = \{ name: typeof body\.name === "string" \? body\.name : null, wallet: typeof body\.wallet === "string" \? body\.wallet : null, lap: /);
  assert.match(c, /s === "form" \|\| s === "entered" \|\| s === "corrections" \|\| \(s === "closed" && readFlag\(\)\)\) syncEntered\(\)/, 'asked in the entered, corrections and entered closed views too');
  const sets = [...c.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1]);
  assert.deepEqual(sets, ['COMP_FLAG', 'k'], 'the flag, and (writeTime) when this device saved and when the worker first said no; never a name or an address');
  assert.match(c, /const SAVED_AT = `\$\{COMP_FLAG\}:saved`, NO_AT = `\$\{COMP_FLAG\}:no`;/);
  assert.match(c, /\[hint, msg \? err\.id : null\]\.filter\(Boolean\)\.join\(" "\)/);
});

// ---- the entry sheet's behaviours the final site review's mutations got past (M6). Source pins: each fails when its line is
// removed. The behaviour itself is shown in a browser only by the smokes (qa/comp-return-smoke.mjs, comp-lap-note-smoke.mjs,
// shoot-comp.mjs), which need a browser and so are not in pnpm test; the opening checklist runs them. ----
const compSrc = () => src('ecosystem/js/comp.js');
const fnBody = (text, head) => { const i = text.indexOf(head); assert.ok(i >= 0, head); let d = 0, j = text.indexOf('{', i); for (let k = j; k < text.length; k++) { if (text[k] === '{') d++; else if (text[k] === '}' && --d === 0) return text.slice(j, k + 1); } return ''; };
test('a second click while saving sends nothing: submit returns at once while busy', () => {
  assert.match(fnBody(compSrc(), 'async function submit(confirmAddress)'), /^\{\s*if \(busy\) return;/);
});
test('Enter in a field while the confirm question shows does not resend', () => {
  assert.match(compSrc(), /form\.addEventListener\("submit", \(e\) => \{ e\.preventDefault\(\); if \(st\.step !== "confirm"\) submit\(\); \}\)/);
});
test('closing the sheet by hand gives back the sheet it was opened from', () => {
  const c = compSrc();
  assert.match(c, /const back = byHand \? opener : null;/);
  assert.match(c, /if \(back && !back\.open && !document\.querySelector\("dialog\[open\]"\)\) show\(back\);/);
  assert.match(fnBody(c, 'function open(from = null)'), /opener = from && from !== d \? from : null;/);
});
test("the entry button is offered only for the competition's track", () => {
  assert.match(fnBody(compSrc(), 'function button(id = COMP.track)'), /if \(id !== COMP\.track\) return null;/);
});
test("the organiser's lap post carries the key: race.js posts through withKey with the lap's track", () => {
  assert.match(src('ecosystem/js/race.js'), /fetch\(`\$\{API\}\/race\/time`, withKey\(\{[\s\S]{0,200}?\}, entry\.track\)\)/);
});
test('the entered flag clears only by the stale-read rule, and a save notes its time (M3)', () => {
  const c = compSrc(), sync = fnBody(c, 'async function syncEntered()');
  assert.match(sync, /afterNotEntered\(\{ now: Date\.now\(\), savedAt: readTime\(SAVED_AT\), noAt: readTime\(NO_AT\) \}\)/);
  assert.match(sync, /if \(decision\.clear\) \{[^}]*writeFlag\(false\)/);
  assert.match(fnBody(c, 'async function submit(confirmAddress)'), /writeTime\(SAVED_AT, Date\.now\(\)\)/);
});
test('the entered view gets lap from the worker (I3)', () => {
  const c = compSrc();
  assert.match(c, /lap: typeof body\.lap === "boolean" \? body\.lap : null/);
  assert.match(c, /doneLines\(\{ view: s, entered: readFlag\(\), name: mine\?\.name \?\? null, wallet: mine\?\.wallet \?\? null, lap: mine\?\.lap \?\? null, now: Date\.now\(\) \}\)/);
});
test('the sheet stays open while it saves, so the end of a save is never silent (M8)', () => {
  const c = compSrc();
  assert.match(c, /d\.addEventListener\("cancel", \(e\) => \{ if \(busy\) \{ e\.preventDefault\(\); return; \} byHand = true; \}\);/);
  assert.match(fnBody(c, 'function setBusy(on)'), /ui\.closeBtn\.disabled = on;/);
});

test("the lap sheet's eyebrow names the lap's track while the entry button is on it, and is put back after (M9)", () => {
  const c = compSrc(), b = fnBody(c, 'function button(id = COMP.track)');
  assert.match(fnBody(c, 'function restoreEyebrow()'), /document\.querySelectorAll\("\[data-eyebrow-was\]"\)\.forEach\(\(e\) => \{ if \(e\.textContent === COPY\.eyebrow\) e\.textContent = e\.dataset\.eyebrowWas; delete e\.dataset\.eyebrowWas; \}\);/);
  assert.match(b, /eb\.dataset\.eyebrowWas = eb\.textContent; eb\.textContent = COPY\.eyebrow;/);
  assert.ok(b.indexOf('clearLapExtras();') >= 0 && b.indexOf('clearLapExtras();') < b.indexOf('if (!entryShown(s)) return null;'), 'put back on every lap sheet, whatever its track or state');
  const x = fnBody(c, 'function clearLapExtras()'); // 2 Dec 2026: the Map card's redraw after a post leaves the open lap sheet's note and eyebrow alone
  assert.match(x, /if \(document\.getElementById\("race"\)\?\.open\) return;/);
  assert.ok(x.indexOf('return;') < x.indexOf('.entry-lap-note') && x.indexOf('.entry-lap-note') < x.indexOf('restoreEyebrow();'));
});
test('a click on the backdrop cannot close the entry sheet while it saves; the runner\'s backdrop rule is unchanged for every sheet (site re-review N1)', () => {
  assert.match(compSrc(), /d\.addEventListener\("click", \(e\) => \{ if \(busy && e\.target === d\) e\.stopImmediatePropagation\(\); \}, \{ capture: true \}\);/);
  const r = src('ecosystem/js/runner.js');
  assert.match(r, /if \(e\.clientX < r\.left \|\| e\.clientX > r\.right \|\| e\.clientY < r\.top \|\| e\.clientY > r\.bottom\) d\.close\(\);/);
  const wire = r.slice(r.indexOf('const wireSheet = (d) => {'), r.indexOf('dialogs.forEach(wireSheet);'));
  assert.ok(wire.length > 100); assert.doesNotMatch(wire, /busy|stopImmediatePropagation/, 'every sheet\'s backdrop rule is as on main');
});
