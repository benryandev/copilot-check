// The competition's pure half (Task 5): node --test qa/comp-math-unit.mjs
// Constants, parsing, entry checks, the visitor's state, and the rules copy. No DOM.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync as readSrc } from 'node:fs';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { COMP, bech32Ok, parseHandle, parseX, checkEntry, compState, elide, RULES, KEPT_NOTE, closeText, ERRORS, LABELS } from '../ecosystem/js/comp-math.js';
import { ENZO } from '../ecosystem/js/content.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The same punctuation rule qa/stops-unit.mjs applies to every sheet (Ben's copy rule, 3 Nov 2026).
const COPY_PUNCT = /[;–—]| - |(?<!\d\d):|:(?!\d\d)/;
const FORBIDDEN = /sponsor|partner|official|Lorenzo|Strike runs|endorse/i;

// A real mainnet-shaped address with a valid checksum, built here so the test needs no fixture file.
const ALPHABET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l', GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function polymod(v) { let chk = 1; for (const x of v) { const top = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i]; } return chk >>> 0; }
function makeAddr(seed) {
  const data = Array.from({ length: 52 }, (_, i) => (seed * 7 + i * 13) % 32);
  const hrp = [...'addr'].map((c) => c.charCodeAt(0));
  const exp = [...hrp.map((c) => c >> 5), 0, ...hrp.map((c) => c & 31)];
  const mod = polymod([...exp, ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const cs = Array.from({ length: 6 }, (_, i) => (mod >> (5 * (5 - i))) & 31);
  return 'addr1' + [...data, ...cs].map((v) => ALPHABET[v]).join('');
}
const GOOD = makeAddr(3);

test('the constants are the competition values', () => {
  assert.equal(COMP.id, 'enzo-2026'); assert.equal(COMP.track, 'enzo-v1'); assert.equal(COMP.top, 5); assert.equal(COMP.prize, '500 STRIKE');
  assert.equal(COMP.closesAt, Date.parse('2026-12-16T00:00:00Z')); assert.equal(COMP.payAt, Date.parse('2026-12-17T00:00:00Z')); assert.equal(COMP.expiresAt, Date.parse('2027-01-31T00:00:00Z'));
});

const TABLE = [
  ['bech32', [GOOD, GOOD.toUpperCase(), GOOD.slice(0, -1) + (GOOD.endsWith('q') ? 'p' : 'q'), 'addr1' + 'q'.repeat(20), '', null, 42, 'stake1' + GOOD.slice(5), GOOD + 'q']],
  ['handle', ['$ben', '$Ben', '$a_b.c-d', '$', '$___', '$---', '$...', '$a', '$0123456789abcde', '$0123456789abcdef', 'ben', ' $ben', '$be n', '$bé', null, 7]],
  ['x', ['@ben', 'ben', '@', '', '@a_b9', '@0123456789abcde', '@0123456789abcdef', '@be n', '@@ben', ' ben', null, 3]],
];

test('the parsers behave as stated', () => {
  assert.equal(bech32Ok(GOOD), true); assert.equal(bech32Ok(GOOD.toUpperCase()), false);
  assert.equal(parseHandle('$Ben'), 'ben'); assert.equal(parseHandle('$___'), null, 'a handle needs a letter or digit'); assert.equal(parseHandle('ben'), null);
  assert.equal(parseX('@ben'), 'ben'); assert.equal(parseX('ben'), 'ben'); assert.equal(parseX('@'), null);
});

test("the worker's COMP and parsers agree with these (skipped when the worker checkout is absent)", async (t) => {
  const dir = resolve(root, process.env.WATCH_DIR || '../copilot-watch');
  const file = resolve(dir, 'src/comp.js');
  if (!existsSync(file)) return t.skip('no worker checkout beside this one');
  const W = await import(pathToFileURL(file).href);
  for (const k of ['id', 'track', 'closesAt', 'payAt', 'expiresAt', 'top']) assert.equal(COMP[k], W.COMP[k], k);
  const fns = { bech32: [bech32Ok, W.bech32Ok], handle: [parseHandle, W.parseHandle], x: [parseX, W.parseX] };
  for (const [name, cases] of TABLE) for (const c of cases) assert.equal(fns[name][0](c), fns[name][1](c), `${name}(${JSON.stringify(c)})`);
  // every refusal the worker's entry routes can give has a line here (M7), and the board name's length agrees
  const codes = new Set([...readSrc(file, 'utf8').matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]));
  for (const c of ['admin', 'not_closed']) codes.delete(c); // the organiser's routes only
  const mapped = new Set(refusalCodes());
  for (const c of codes) assert.ok(mapped.has(c), `the worker's ${c} has a line on the sheet`);
  const R = await import(pathToFileURL(resolve(dir, 'src/race.js')).href);
  assert.equal(NAME_MAX, R.RACE_NAME_MAX);
});

const OK = { name: 'Ben', x: '@ben', wallet: GOOD, follows: true, adult: true };
test('checkEntry accepts a full entry, trims whitespace and takes a handle', () => {
  assert.deepEqual(checkEntry(OK), { ok: true, errors: {} });
  assert.equal(checkEntry({ ...OK, name: '  Ben  ', x: ' ben ', wallet: ' ' + GOOD + ' ' }).ok, true);
  assert.equal(checkEntry({ ...OK, wallet: '$Ben' }).ok, true);
});
test('checkEntry names each failing field with its message', () => {
  const r = checkEntry({ name: ' ', x: '@', wallet: 'nope', follows: false, adult: false });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors).sort(), ['adult', 'follows', 'name', 'wallet', 'x']);
  for (const [f, m] of Object.entries(r.errors)) assert.equal(m, ERRORS[f], f);
  assert.deepEqual(Object.keys(checkEntry({ ...OK, wallet: '$___' }).errors), ['wallet']);
  assert.deepEqual(Object.keys(checkEntry({ ...OK, name: 'x'.repeat(21) }).errors), ['name']);
  assert.deepEqual(Object.keys(checkEntry({ ...OK, wallet: GOOD.toUpperCase() }).errors), ['wallet']);
  assert.equal(checkEntry(null).ok, false);
});

test('elide keeps the first 12 and last 6', () => {
  assert.equal(elide(GOOD), GOOD.slice(0, 12) + '…' + GOOD.slice(-6));
  assert.equal(elide('short'), 'short');
});

// ---- compState: the five instants of the close, over each flag state ----
const C = COMP;
const INSTANTS = { before: C.closesAt - 1, atClose: C.closesAt, beforePay: C.payAt - 1, atPay: C.payAt, longAfter: C.expiresAt };
const SHOWN = { ...ENZO, hidden: false }, HID = { ...ENZO, hidden: true };
const PLAIN = { local: false, search: '' }, FLAG = { local: false, search: '?enzo=1' }, LOCAL = { local: true, search: '' };
test('compState: a track that is open follows the clock, entered or not', () => {
  for (const f of [PLAIN, FLAG, LOCAL]) for (const preview of [false, true]) {
    const s = (now, e) => compState(SHOWN, f, now, e, preview);
    assert.equal(s(INSTANTS.before, false), 'open'); assert.equal(s(INSTANTS.before, true), 'entered');
    assert.equal(s(INSTANTS.atClose, false), 'closed'); assert.equal(s(INSTANTS.atClose, true), 'corrections');
    assert.equal(s(INSTANTS.beforePay, false), 'closed'); assert.equal(s(INSTANTS.beforePay, true), 'corrections');
    assert.equal(s(INSTANTS.atPay, true), 'closed'); assert.equal(s(INSTANTS.atPay, false), 'closed'); assert.equal(s(INSTANTS.longAfter, true), 'closed');
  }
});
test('compState: while the track is hidden only a preview key opens it, and only for a visitor who may see the track', () => {
  const s = (f, preview, now = INSTANTS.before) => compState(HID, f, now, false, preview);
  assert.equal(s(PLAIN, false), 'hidden'); assert.equal(s(FLAG, false), 'hidden'); assert.equal(s(LOCAL, false), 'hidden');
  assert.equal(s(PLAIN, true), 'hidden', 'a key never shows the form to a visitor the track is hidden from');
  assert.equal(s(FLAG, true), 'open'); assert.equal(s(LOCAL, true), 'open');
  assert.equal(compState(HID, FLAG, INSTANTS.before, true, true), 'entered');
  assert.equal(compState(HID, FLAG, INSTANTS.atClose, true, true), 'corrections');
  assert.equal(compState(HID, PLAIN, INSTANTS.atClose, true, true), 'hidden');
});
test("compState holds for the real track in whichever state its flag stands", () => {
  assert.equal(compState(ENZO, PLAIN, INSTANTS.before, false), ENZO.hidden ? 'hidden' : 'open');
  assert.equal(compState(ENZO, FLAG, INSTANTS.before, false), ENZO.hidden ? 'hidden' : 'open');
});

// ---- copy ----
test('closeText gives the visitor\'s time and UTC', () => {
  const t = closeText(C.closesAt - 86400000, 'Australia/Brisbane');
  assert.equal(t, 'Entries close at 10:00 on 16 December 2026 in your time, which is 00:00 UTC on 16 December 2026.');
  assert.equal(closeText(C.closesAt - 1, 'Europe/London'), 'Entries close at 00:00 UTC on 16 December 2026.', 'said once when the zones read the same');
  assert.equal(closeText(C.closesAt + 1, 'UTC'), 'Entries closed at 00:00 UTC on 16 December 2026.');
  assert.doesNotMatch(closeText(C.closesAt - 1, 'America/New_York'), /Brisbane/);
  assert.match(closeText(C.closesAt + 1, 'Europe/London'), /closed/i);
  assert.doesNotMatch(closeText(C.closesAt - 1, 'America/New_York'), COPY_PUNCT);
  assert.match(closeText(C.closesAt - 1, 'America/New_York'), /15 December 2026/); // 19:00 the day before, New York
});
test('RULES: sixteen sentences in order, dates built from COMP', () => {
  assert.equal(RULES.length, 16);
  const bneDate = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' }).format(ms);
  assert.ok(KEPT_NOTE.includes(`deleted on ${bneDate(COMP.expiresAt)}.`), 'the expiry comes from COMP');
  assert.equal(RULES[1], 'The competition closes at 00:00 UTC on 16 December 2026.', 'pins the actual close, in UTC (Ben, 12 Nov 2026)');
  assert.ok(RULES[12].endsWith(`on ${bneDate(COMP.payAt)}.`), 'the pay date comes from COMP');
  assert.equal(RULES[0], 'The prize is 500 STRIKE, with 250 from the organiser and 250 matched by Strike.', 'the matching wording Shan approved (13 Nov 2026)');
  assert.match(RULES[2], /board stays open after that/); assert.match(RULES[2], /snapshot of the board is taken at the close/);
  assert.equal(RULES[3], 'To win, you must enter before the competition closes, on the device you post your lap from.'); assert.match(RULES[4], /second device/i);
  assert.equal(RULES[5], 'Entries and laps are tied to the browser and device you enter on, so clearing its site data or changing browser starts again.');
  assert.match(RULES[6], /@StrikeDriveX and @strikeperps/); assert.match(RULES[6], /X handle/); assert.match(RULES[6], /wallet/i); assert.match(RULES[6], /agree to these rules/);
  assert.match(RULES[7], /^The five fastest eligible laps are checked against their recorded paths and what the car can do/);
  assert.equal(RULES[8], "A lap copied from another driver's recorded path does not count.");
  assert.match(RULES[9], /earlier lap/i); assert.match(RULES[10], /Strike team/);
  assert.equal(RULES[11], 'The winner is named by @StrikeDriveX on X after the laps are checked.');
  assert.match(RULES[12], /^The prize is sent to the wallet on the winning entry/);
  assert.equal(RULES[13], 'Nobody will ask you to connect a wallet, sign anything or pay anything to claim the prize.');
  assert.match(RULES[14], /skill/); assert.match(RULES[15], /final/i);
  assert.equal(COPY.rulesSummary, `The rules (${RULES.length} short points)`);
  for (const r of RULES) assert.match(r, /^[A-Z].*\.$/s);
});

test('the labels are verbatim and the copy says X handle, never X name', () => {
  assert.deepEqual({ ...LABELS }, { name: 'Board name', x: 'X handle', wallet: 'Cardano wallet address or ADA handle', follows: 'I follow @StrikeDriveX and @strikeperps on X', adult: 'I am 18 or over and agree to the rules' });
  for (const l of [...RULES, KEPT_NOTE, ...Object.values(ERRORS)]) assert.doesNotMatch(l, /X name/);
});
test('the kept note says what is kept, how the device is tied, and the deletion date', () => {
  assert.match(KEPT_NOTE, /31 January 2027/); assert.match(KEPT_NOTE, /address an ADA handle points to/); assert.match(KEPT_NOTE, /random number kept in this browser/); assert.match(KEPT_NOTE, /recorded paths/);
});
// A tick's error sits under its own label, which already says what ticking it means (Task 9 design loop: the long lines doubled
// the form's length at 375), so the error is one short line, the same for both
test('the tick errors are one short line under the label that says what the tick means', () => {
  assert.equal(ERRORS.follows, 'Tick this box to enter.');
  assert.equal(ERRORS.adult, 'Tick this box to enter.');
  assert.match(LABELS.adult, /agree to the rules/);
});
test('every line of copy obeys the copy rule and says nothing about who runs it', () => {
  const lines = [...RULES, KEPT_NOTE, ...Object.values(ERRORS), ...Object.values(LABELS)];
  for (const l of lines) { assert.doesNotMatch(l, COPY_PUNCT, l); assert.doesNotMatch(l, FORBIDDEN, l); }
});

// ---- the entry sheet's own copy (Task 6) ----
import { COPY, confirmLine, confirmFor, enteredLine, correctionsLine, enteredAs } from '../ecosystem/js/comp-math.js';
test('the sheet\'s new lines obey the copy rule, use they/them and say nothing about who runs it', () => {
  const lines = [...Object.values(COPY), confirmLine('ben'), confirmFor('Aveli', '@aveli'), enteredLine(GOOD), correctionsLine(), enteredAs('Aveli')];
  for (const l of lines) {
    assert.equal(typeof l, 'string');
    assert.doesNotMatch(l, COPY_PUNCT, l); assert.doesNotMatch(l, FORBIDDEN, l);
    assert.doesNotMatch(l, /\b(he|she|him|her|his|hers)\b/i, l);
  }
  assert.equal(COPY.title, 'Enter the competition');
  assert.match(COPY.noStorage, /blocks site storage/); assert.match(COPY.noStorage, /laps still post/i);
  assert.equal(COPY.confirmQ, 'Is this your wallet?');
  assert.equal(COPY.entered, "You're entered on this device.");
  assert.equal(COPY.saving, 'Saving your entry');
  assert.match(correctionsLine(), /17 December 2026/, 'the corrections end comes from COMP');
  assert.ok(enteredLine(GOOD).includes(elide(GOOD)));
  assert.match(confirmLine('ben'), /\$ben/);
});

// Ben, 12 Nov 2026: the sheet's way out reads as every other sheet's does.
test('the entry sheet closes with "Keep driving", as the other sheets do', async () => {
  const { COPY } = await import('../ecosystem/js/comp-math.js');
  const { readFileSync } = await import('node:fs');
  assert.equal(COPY.close, 'Keep driving');
  assert.match(readFileSync('ecosystem/index.html', 'utf8'), /data-close><span class="br-button-label">Keep driving<\/span>/, 'the label the lap sheet uses');
});

// The blind read (Task 9): a wallet field with no named organiser reads like phishing; Yes did not say it saves; after a reload
// the sheet did not say who was entered or where the prize goes. The lead's wording, verbatim
test('the sheet names its organiser, says a public address is enough, and says what each confirm button does', () => {
  assert.equal(COPY.organiser, 'Organised by Ben Ryan, who built this map.');
  assert.equal(COPY.walletHint, 'A public receiving address is all this needs. Nobody here will ever ask for a seed phrase or a private key.');
  assert.equal(COPY.yes, 'Yes, save my entry');
  assert.equal(COPY.change, 'No, change it');
  assert.equal(COPY.confirmLeave, 'Keep driving leaves without saving.');
  assert.equal(COPY.rulesSummary, 'The rules (16 short points)');
  assert.equal(COPY.rules, 'The rules', 'the rules page heading is unchanged');
  assert.equal(enteredAs('Aveli'), 'This device is entered as Aveli.');
  const short = elide(GOOD);
  assert.equal(enteredLine(short), enteredLine(GOOD), 'the worker sends the address already elided; elide leaves it as it is');
});

// Blind read 2 (Task 9): how the winner is chosen shows without opening the rules; the closed views say whether this device
// is entered, where the prize goes and when it is sent; the lap sheet says posting does not enter. The lead's wording, verbatim
import { doneLines, lapNote, nextStep, afterNotEntered, NAME_MAX, refusalCodes } from '../ecosystem/js/comp-math.js';
test('the winner line and the lap notes read as given', () => {
  assert.equal(COPY.winner, 'The fastest lap on the board at the close wins, after a check of the top five.');
  assert.equal(lapNote('form'), 'The fastest lap at 00:00 UTC on 16 December 2026 wins 500 STRIKE. Posting a lap does not enter you. Enter once on this device and every lap it posts counts.');
  assert.equal(lapNote('entered'), 'This device is entered, so this lap counts once it is posted.');
  assert.equal(lapNote('corrections'), lapNote('entered'));
  for (const s of ['hidden', 'closed', 'nostore']) assert.equal(lapNote(s), null, s);
});
test('the done view, state by state', () => {
  const W = 'addr1qqa0ksa…hvyyxj', open = Date.UTC(2026, 11, 1), mid = COMP.closesAt + 3_600_000, after = COMP.payAt + 3_600_000;
  const text = (o) => doneLines(o).map((l) => l.text);
  const hear = [RULES[11], RULES[13]];
  assert.deepEqual(text({ view: 'entered', name: 'Aveli', wallet: W, now: open }), ['This device is entered as Aveli.', `If a lap from this device wins, the prize goes to ${W}.`, COPY.enteredLaps, ...hear]);
  assert.deepEqual(text({ view: 'entered', name: null, wallet: null, now: open }), [COPY.entered, COPY.enteredLaps, ...hear], 'before the worker answers');
  assert.deepEqual(text({ view: 'corrections', name: 'Aveli', wallet: W, now: mid }), ['The competition has closed. This device is entered as Aveli.', `If a lap from this device wins, the prize goes to ${W}.`, 'The organiser aims to send the prize on 17 December 2026.', correctionsLine(), ...hear]);
  assert.deepEqual(text({ view: 'closed', entered: true, name: 'Aveli', wallet: W, now: after }), ['The competition has closed. This device is entered as Aveli.', `If a lap from this device wins, the prize goes to ${W}.`, 'The prize was due to be sent on 17 December 2026.', ...hear]);
  assert.deepEqual(text({ view: 'closed', entered: false, now: mid }), ['Entries are no longer taken.'], 'the title already says it has closed');
  assert.deepEqual(text({ view: 'closed', entered: false, now: after }), ['Entries are no longer taken.']);
  assert.equal(doneLines({ view: 'entered', name: 'Aveli', wallet: W, now: open })[1].mono, W, 'the address in the mono face');
  for (const o of [{ view: 'corrections', name: 'A', wallet: W, now: mid }, { view: 'closed', entered: true, name: 'A', wallet: W, now: after }, { view: 'closed', now: mid }]) for (const t of text(o)) assert.doesNotMatch(t, COPY_PUNCT, t);
});
test('the entered view says whether a lap from this device is on the board, how the winner hears and what nobody will ask (I3, S-I3)', () => {
  const W = 'addr1qqa0ksa…hvyyxj', open = Date.UTC(2026, 11, 1), mid = COMP.closesAt + 3_600_000;
  const text = (o) => doneLines(o).map((l) => l.text);
  assert.deepEqual(text({ view: 'entered', name: 'Aveli', wallet: W, lap: false, now: open }), ['This device is entered as Aveli.', `If a lap from this device wins, the prize goes to ${W}.`, 'No lap from this device is on the board yet.', COPY.enteredLaps, RULES[11], RULES[13]]);
  assert.deepEqual(text({ view: 'entered', name: 'Aveli', wallet: W, lap: true, now: open })[2], 'A lap from this device is on the board.');
  assert.equal(text({ view: 'entered', name: 'Aveli', wallet: W, now: open }).length, 5, 'no lap line before the worker answers');
  const c = text({ view: 'corrections', name: 'Aveli', wallet: W, lap: true, now: mid });
  assert.ok(c.includes('A lap from this device is on the board.') && c.includes(RULES[11]) && c.includes(RULES[13]), c.join(' | '));
  for (const v of [{ view: 'corrections', now: mid }, { view: 'closed', entered: true, now: COMP.payAt + 1 }]) assert.ok(text({ ...v, name: 'A', wallet: W, lap: false }).includes('No lap from this device is on the board.'), 'no "yet" once it has closed (site re-review N4)');
  for (const t of text({ view: 'entered', name: 'A', wallet: W, lap: false, now: open })) assert.doesNotMatch(t, COPY_PUNCT, t);
});
test('the worker\'s refusals: name_held on the name field, not_found as not open; the dead lines are gone (M7)', () => {
  const st = { step: 'form', wallet: '', confirm: null, errors: {}, general: '', address: null };
  assert.deepEqual(nextStep(st, { status: 409, body: { error: 'name_held' } }).errors, { name: COPY.nameHeld });
  assert.equal(COPY.nameHeld, 'That board name is held on the board by another device. Choose a different name.');
  assert.equal(nextStep(st, { status: 404, body: { error: 'not_found' } }).general, COPY.notOpen);
  assert.ok(!('nameTaken' in COPY) && !('fullAddress' in COPY));
});
test('the stale not-entered rule: cleared only on two false answers two minutes apart, never within ten minutes of a save (M3)', () => {
  const T = Date.UTC(2026, 11, 1), m = 60_000;
  assert.deepEqual(afterNotEntered({ now: T, savedAt: null, noAt: null }), { clear: false, noAt: T }, 'the first false answer is noted');
  assert.deepEqual(afterNotEntered({ now: T + m, savedAt: null, noAt: T }), { clear: false, noAt: T }, 'a minute later: kept');
  assert.deepEqual(afterNotEntered({ now: T + 2 * m, savedAt: null, noAt: T }), { clear: true, noAt: null }, 'two minutes later: cleared');
  assert.deepEqual(afterNotEntered({ now: T + 9 * m, savedAt: T, noAt: T - 60 * m }), { clear: false, noAt: null }, 'within ten minutes of a save: never');
  assert.deepEqual(afterNotEntered({ now: T + 11 * m, savedAt: T, noAt: null }), { clear: false, noAt: T + 11 * m });
});
test('the rate line says plainly that nothing was saved', () => {
  assert.equal(COPY.rate, 'Too many entries or ADA handle checks came from this network today, so this one was not saved. Try again tomorrow.');
});

import { NUDGE, nudgeOk } from '../ecosystem/js/comp-math.js';
test('the nudge after a lap (2 Dec 2026): only for a device that can enter and has not, until Not now, never over something else', () => {
  assert.equal(NUDGE.text, 'Nice lap. Enter the competition to race for 500 STRIKE');
  assert.deepEqual([NUDGE.go, NUDGE.no], ['Enter', 'Not now']);
  assert.equal(nudgeOk({ state: 'form', dismissed: false, busy: false }), true);
  for (const s of ['hidden', 'entered', 'corrections', 'closed', 'nostore']) assert.equal(nudgeOk({ state: s, dismissed: false, busy: false }), false, s);
  assert.equal(nudgeOk({ state: 'form', dismissed: true, busy: false }), false, 'Not now ends it for the page load');
  assert.equal(nudgeOk({ state: 'form', dismissed: false, busy: true }), false, 'a sheet, a lap or another card holds the screen');
  assert.ok(NUDGE.afterMs > 0 && NUDGE.forMs >= 10_000);
});
