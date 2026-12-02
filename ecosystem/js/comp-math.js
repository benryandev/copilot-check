// The Circuito Enzo lap-time competition, the pure half (no DOM): its fixed values, the entry checks, the visitor's state and the
// rules copy. The values and the parsing rules copy the worker's src/comp.js (qa/comp-math-unit.mjs compares them when the
// worker checkout is beside this one). Reader-facing strings follow the sheet copy style: no colon, semicolon or dash inside a sentence.
import { isHidden } from "./track-math.js";

export const COMP = Object.freeze({
  id: "enzo-2026",
  track: "enzo-v1",
  closesAt: Date.parse("2026-12-16T00:00:00Z"), // new entries stop
  payAt: Date.parse("2026-12-17T00:00:00Z"), // corrections stop
  expiresAt: Date.parse("2027-01-31T00:00:00Z"), // entries and the frozen board expire
  top: 5,
  prize: "500 STRIKE",
  prizeFrom: "with 250 from the organiser and 250 matched by Strike", // wording approved by Shan (Strike), 13 Nov 2026
});

// ---- bech32 (the original checksum, constant 1; Cardano addresses run past the 90-character cap) ----
const ALPHABET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk >>> 0;
}

/** A mainnet Cardano address: lower case, human part `addr`, valid bech32 checksum, 58 to 108 characters. */
export function bech32Ok(addr) {
  if (typeof addr !== "string" || addr.length < 58 || addr.length > 108) return false;
  if (addr !== addr.toLowerCase() || !addr.startsWith("addr1")) return false;
  const data = [];
  for (const ch of addr.slice(5)) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return false;
    data.push(v);
  }
  const hrp = [..."addr"].map((c) => c.charCodeAt(0));
  const expanded = [...hrp.map((c) => c >> 5), 0, ...hrp.map((c) => c & 31)];
  return polymod([...expanded, ...data]) === 1;
}

/** `$handle` to the bare lower-case handle, or null. */
export function parseHandle(v) {
  if (typeof v !== "string") return null;
  const m = /^\$([A-Za-z0-9_.-]{1,15})$/.exec(v);
  return m && /[A-Za-z0-9]/.test(m[1]) ? m[1].toLowerCase() : null;
}

/** `@name` or `name` to the bare X name, or null. */
export function parseX(v) {
  if (typeof v !== "string") return null;
  const m = /^@?([A-Za-z0-9_]{1,15})$/.exec(v);
  return m ? m[1] : null;
}

// ---- the entry form ----

/** One message per field, in the sheet copy style. */
export const ERRORS = Object.freeze({
  name: "Choose a board name of 1 to 20 characters.",
  x: "Enter your X handle, with or without the at sign.",
  wallet: "Enter a Cardano address that starts with addr1, or an ADA handle such as $name.",
  follows: "Tick this box to enter.", // a tick's error sits under its label, which says what ticking it means
  adult: "Tick this box to enter.",
});

/** The form's field labels, verbatim. */
export const LABELS = Object.freeze({
  name: "Board name",
  x: "X handle",
  wallet: "Cardano wallet address or ADA handle",
  follows: "I follow @StrikeDriveX and @strikeperps on X",
  adult: "I am 18 or over and agree to the rules",
});

export const NAME_MAX = 20; // the worker's RACE_NAME_MAX (qa/comp-math-unit.mjs ties them)

/** Check an entry as typed. Surrounding whitespace is ignored. `errors` maps each failing field to its message. */
export function checkEntry(entry) {
  const e = entry && typeof entry === "object" ? entry : {};
  const trim = (v) => (typeof v === "string" ? v.trim() : v);
  const errors = {};
  const name = typeof e.name === "string" ? e.name.replace(/\s+/gu, " ").trim() : "";
  if (!name || [...name].length > NAME_MAX) errors.name = ERRORS.name;
  if (!parseX(trim(e.x))) errors.x = ERRORS.x;
  const w = trim(e.wallet);
  if (!(typeof w === "string" && w.startsWith("$") ? parseHandle(w) : bech32Ok(w))) errors.wallet = ERRORS.wallet;
  if (e.follows !== true) errors.follows = ERRORS.follows;
  if (e.adult !== true) errors.adult = ERRORS.adult;
  return { ok: Object.keys(errors).length === 0, errors };
}

/** An address shown short: the first 12 characters, an ellipsis and the last 6. */
export function elide(address) {
  const a = String(address ?? "");
  return a.length <= 19 ? a : a.slice(0, 12) + "…" + a.slice(-6);
}

// ---- the visitor's state ----

/** 'hidden' when the visitor may not see the competition, 'open' before the close, 'entered' once this device has an entry,
 *  'corrections' after the close for an entered device until payAt, otherwise 'closed'.
 *  Hidden means the track is hidden from this visitor, or the track's own `hidden` flag stands and there is no preview key.
 *  A preview key never shows the form to a visitor the track is hidden from. */
export function compState(track, flags, now, entered, preview = false) {
  if (isHidden(track, flags)) return "hidden";
  if (track?.hidden && !preview) return "hidden";
  if (now < COMP.closesAt) return entered ? "entered" : "open";
  return entered && now < COMP.payAt ? "corrections" : "closed";
}

// ---- copy ----

const BRISBANE = "Australia/Brisbane";
function parts(ms, timeZone) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const o = {};
  for (const p of f.formatToParts(ms)) o[p.type] = p.value;
  return { date: `${o.day} ${o.month} ${o.year}`, clock: `${o.hour}:${o.minute}` };
}
const brisbaneDate = (ms) => parts(ms, BRISBANE).date;

/** The close in the visitor's own timezone (or `timeZone`) and in UTC (Ben, 12 Nov 2026). Past tense once it has closed. */
export function closeText(now, timeZone) {
  const own = parts(COMP.closesAt, timeZone), utc = parts(COMP.closesAt, "UTC");
  const verb = now >= COMP.closesAt ? "closed" : "close";
  const inUtc = `${utc.clock} UTC on ${utc.date}`;
  if (own.clock === utc.clock && own.date === utc.date) return `Entries ${verb} at ${inUtc}.`;
  return `Entries ${verb} at ${own.clock} on ${own.date} in your time, which is ${inUtc}.`;
}

const utc = parts(COMP.closesAt, "UTC");

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const countWord = (n) => WORDS[n] ?? String(n);

/** The rules, one sentence each, in order. Dates and the count come from COMP so they cannot drift. */
export const RULES = Object.freeze([
  `The prize is ${COMP.prize}, ${COMP.prizeFrom}.`,
  `The competition closes at ${utc.clock} UTC on ${utc.date}.`,
  "The board stays open after that, and a snapshot of the board is taken at the close to decide the prize.",
  "To win, you must enter before the competition closes, on the device you post your lap from.",
  "You can enter after driving on the same device, and a second device needs its own entry and its own board name.",
  "Entries and laps are tied to the browser and device you enter on, so clearing its site data or changing browser starts again.",
  "An entry needs a board name, an X handle, a Cardano wallet address or ADA handle, a tick to say you follow @StrikeDriveX and @strikeperps on X, and a tick to say you are 18 or over and agree to these rules.",
  `The ${countWord(COMP.top)} fastest eligible laps are checked against their recorded paths and what the car can do, and the fastest one that passes wins.`,
  "A lap copied from another driver's recorded path does not count.",
  "If two laps tie, the earlier lap wins.",
  "The organiser and the Strike team cannot win.",
  "The winner is named by @StrikeDriveX on X after the laps are checked.",
  `The prize is sent to the wallet on the winning entry, and the organiser aims to send it on ${brisbaneDate(COMP.payAt)}.`,
  "Nobody will ask you to connect a wallet, sign anything or pay anything to claim the prize.",
  "This is a competition of skill.",
  "The organiser's decision is final.",
]);
/** The two rules the entered views repeat: how the winner hears, and what nobody will ask. */
const ANNOUNCE = RULES[11], NO_ASK = RULES[13];

/** What is kept, why, who sees it and when it goes. */
export const KEPT_NOTE = `Each entry keeps a board name, an X handle and a wallet address, and the address an ADA handle points to if you gave one. The entry is tied to this device by a code made from a random number kept in this browser. Laps on the board keep their recorded paths, as they do on every track. Only the organiser sees entries, and they are deleted on ${brisbaneDate(COMP.expiresAt)}.`;
/** The same for the standalone rules page, read where there is no device or browser of the reader's to point at. */
export const KEPT_NOTE_PAGE = `Each entry keeps a board name, an X handle and a wallet address, and the address an ADA handle points to if one was given. The entry is tied to the device it was made on by a code made from a random number kept in that browser. Laps on the board keep their recorded paths, as they do on every track. Only the organiser sees entries, and they are deleted on ${brisbaneDate(COMP.expiresAt)}.`;

// ---- the entry sheet (comp.js) ----

/** The sheet's own lines, beyond the labels, errors, rules and kept note above. Same copy style. */
export const COPY = Object.freeze({
  eyebrow: "Circuito Enzo",
  title: "Enter the competition",
  titleEntered: "Your entry",
  titleClosed: "The competition has closed",
  how: "Enter once on this device. Every lap it posts to this board counts, including laps from before you entered.",
  organiser: "Organised by Ben Ryan, who built this map.",
  winner: "The fastest lap on the board at the close wins, after a check of the top five.",
  walletHint: "A public receiving address is all this needs. Nobody here will ever ask for a seed phrase or a private key.",
  noStorage: "This browser blocks site storage, so it cannot enter the competition. Your laps still post to the board.",
  noStorageHelp: "To enter, allow site data for this site or use another browser.",
  editNote: "Fill in every field again. Saving replaces your entry.",
  enteredLaps: "Every lap this device posts to the board counts.",
  saved: "Entry saved.",
  button: "Enter the competition",
  buttonEntered: "Your entry",
  save: "Save entry",
  saving: "Saving your entry",
  close: "Keep driving",
  edit: "Edit entry",
  rules: "The rules", // the rules page's heading
  rulesSummary: `The rules (${RULES.length} short points)`, // the sheet's closed disclosure
  confirmQ: "Is this your wallet?",
  yes: "Yes, save my entry",
  change: "No, change it",
  confirmLeave: "Keep driving leaves without saving.",
  copy: "Copy address",
  copied: "Copied",
  entered: "You're entered on this device.",
  closed: "Entries are no longer taken.",
  lapOn: "A lap from this device is on the board.",
  lapOff: "No lap from this device is on the board yet.",
  lapOffClosed: "No lap from this device is on the board.", // after the close, when "yet" no longer holds
  // the worker's refusals, in words (nextStep)
  rudeName: "Choose a different board name.",
  nameHeld: "That board name is held on the board by another device. Choose a different name.",
  handleUnknown: "No wallet was found for that ADA handle. Check the spelling, or enter the address that starts with addr1.",
  handleUnavailable: "The ADA handle could not be looked up just now. Try again soon, or enter the address that starts with addr1.",
  rate: "Too many entries or ADA handle checks came from this network today, so this one was not saved. Try again tomorrow.",
  full: "The competition has all the entries it can take.",
  closedNow: "Entries have closed, so this entry was not saved.",
  notOpen: "Entries are not open yet.",
  origin: "Entries are taken only on this site.",
  busy: "The board is busy. Try again in a moment.",
  badDevice: "This browser could not be identified, so the entry was not saved. Reload the page and try again.",
  network: "The entry could not be sent. Check your connection and try again.",
  failed: "The entry was not saved. Try again in a moment.",
});

/** The confirm step's line for the ADA handle `handle` (bare, as the worker returns it). */
export const confirmLine = (handle) => `The ADA handle $${handle} points to this address.`;
/** The confirm step's quiet line for the two fields it locks. */
export const confirmFor = (name, x) => `Board name ${name} and X handle @${String(x).replace(/^@/, "")}.`;
/** The entered view's line naming the board name this device is entered as (from GET /comp/entered after a reload). */
export const enteredAs = (name) => `This device is entered as ${name}.`;
/** The entered view's line for the prize wallet, shown short (an address the worker sent already elided passes through). */
export const enteredLine = (address) => `If a lap from this device wins, the prize goes to ${elide(address)}.`;
/** After the close, for an entered device: until when it can still be corrected. */
export function correctionsLine() {
  const p = parts(COMP.payAt, "UTC");
  return `You can still correct your entry until ${p.clock} UTC on ${p.date}.`;
}

/** The entered, corrections and closed views' lines, in order: { text, mono? } (`mono` is the part of `text` set in the mono face).
 *  `view` is sheetState's 'entered', 'corrections' or 'closed'; `entered` says whether this device has an entry (the closed view
 *  serves both); `name` and `wallet` (already elided) come from GET /comp/entered, or null before it answers. */
export function doneLines({ view, entered = false, name = null, wallet = null, lap = null, now }) {
  const lines = [];
  const pay = brisbaneDate(COMP.payAt);
  const prize = () => { if (wallet) lines.push({ text: enteredLine(wallet), mono: elide(wallet) }); };
  const onBoard = () => { if (lap === true || lap === false) lines.push({ text: lap ? COPY.lapOn : view === "entered" ? COPY.lapOff : COPY.lapOffClosed }); }; // from GET /comp/entered
  const hear = () => lines.push({ text: ANNOUNCE, muted: true }, { text: NO_ASK, muted: true });
  if (view === "entered") {
    lines.push({ text: name ? enteredAs(name) : COPY.entered });
    prize();
    onBoard();
    lines.push({ text: COPY.enteredLaps, muted: true });
    hear();
    return lines;
  }
  if (view === "closed" && !entered) return [{ text: COPY.closed }]; // the title says it has closed
  lines.push({ text: `The competition has closed. ${name ? enteredAs(name) : "This device is entered."}` });
  prize();
  onBoard();
  lines.push({ text: now >= COMP.payAt ? `The prize was due to be sent on ${pay}.` : `The organiser aims to send the prize on ${pay}.` });
  if (view === "corrections") lines.push({ text: correctionsLine() });
  hear();
  return lines;
}

/** Whether one answer of entered: false from the worker clears this device's entered flag. Entries live in KV, which can serve a
 *  stale read for a while: cleared only on two false answers at least two minutes apart (`noAt`: when the first came, or null),
 *  and never within ten minutes of a save on this device (`savedAt`). Returns { clear, noAt } (noAt to keep). */
export function afterNotEntered({ now, savedAt = null, noAt = null }) {
  if (savedAt !== null && now - savedAt < 10 * 60_000) return { clear: false, noAt: null };
  if (noAt === null) return { clear: false, noAt: now };
  return now - noAt >= 2 * 60_000 ? { clear: true, noAt: null } : { clear: false, noAt };
}

/** The lap sheet's line beside the entry button, for sheetState `s`: whether posting this lap enters (it does not), or null. */
export function lapNote(s) {
  if (s === "form") return `The fastest lap at ${utc.clock} UTC on ${utc.date} wins ${COMP.prize}. Posting a lap does not enter you. Enter once on this device and every lap it posts counts.`;
  if (s === "entered" || s === "corrections") return "This device is entered, so this lap counts once it is posted.";
  return null;
}

/** The card that reminds a driver who has just finished a lap here and has not entered (comp.js nudge, Ben 2 Dec 2026):
 *  same look as the live race invite. Its line, its two chips, and how long it stays. */
export const NUDGE = Object.freeze({
  text: `Nice lap. Enter the competition to race for ${COMP.prize}`,
  go: "Enter",
  no: "Not now",
  afterMs: 1500, // after the lap sheet closes, so it never covers the sheet's own buttons
  forMs: 20_000,
});
/** Whether the nudge may show: the device can enter but has not (sheetState 'form'), Not now was not tapped in this page
 *  load, and nothing else holds the screen (a sheet, a lap under way, another card). */
export const nudgeOk = ({ state, dismissed, busy }) => state === "form" && !dismissed && !busy;

/** Whether the ways in (the stop sheet's, the lap sheet's and the Map card's buttons) show for view `s` (sheetState). */
export const entryShown = (s) => s === "form" || s === "entered" || s === "corrections" || s === "nostore";

/** The body of POST /comp/enter for what was typed (`values`), trimmed; `confirm` the address the entrant said yes to. */
export function entryBody({ device, values, confirm }) {
  const t = (v) => (typeof v === "string" ? v.trim() : v);
  const body = { comp: COMP.id, device, name: t(values.name), x: t(values.x), wallet: t(values.wallet), follows: values.follows === true, adult: values.adult === true };
  if (confirm) body.confirm = confirm;
  return body;
}

// The worker's refusals: the field each belongs to and its line, or a line for the whole form
const FIELD_OF = Object.freeze({
  bad_name: ["name", ERRORS.name], rude_name: ["name", COPY.rudeName], bad_x: ["x", ERRORS.x], bad_wallet: ["wallet", ERRORS.wallet],
  handle_unknown: ["wallet", COPY.handleUnknown], handle_unavailable: ["wallet", COPY.handleUnavailable],
  no_follow: ["follows", ERRORS.follows], no_adult: ["adult", ERRORS.adult], name_held: ["name", COPY.nameHeld],
});
const GENERAL = Object.freeze({
  rate: COPY.rate, full: COPY.full, closed: COPY.closedNow, origin: COPY.origin, closed_track: COPY.notOpen, unknown_comp: COPY.notOpen, not_found: COPY.notOpen,
  board_busy: COPY.busy, bad_device: COPY.badDevice,
});

/** Every worker code the sheet has its own line for (the parity test checks the worker's against it). */
export const refusalCodes = () => [...Object.keys(FIELD_OF), ...Object.keys(GENERAL)];

/** The sheet's next state after a reply to POST /comp/enter. `state` is { step: 'form' | 'confirm' | 'entered', wallet (as typed),
 *  confirm ({ handle, address } or null), errors ({ field: line }), general (a line or ''), address (the saved one or null) };
 *  `reply` is { status, body } or { network: true }. Pure: comp.js renders what comes back. A failure keeps what was typed,
 *  since the form is never cleared. */
export function nextStep(state, reply) {
  const base = { ...state, errors: {}, general: "" };
  if (!reply || reply.network) return { ...base, general: COPY.network };
  const body = reply.body && typeof reply.body === "object" ? reply.body : {};
  if (body.ok === true && body.entered === true) {
    const typed = typeof state.wallet === "string" ? state.wallet.trim() : "";
    const address = state.confirm ? state.confirm.address : typed && !typed.startsWith("$") ? typed : null; // a handle is never shown as the address
    return { ...base, step: "entered", confirm: null, address };
  }
  if (body.ok === false && body.confirm && typeof body.confirm.address === "string") {
    return { ...base, step: "confirm", confirm: { handle: String(body.confirm.handle ?? ""), address: body.confirm.address } };
  }
  const code = typeof body.error === "string" ? body.error : "";
  const back = { ...base, step: "form", confirm: null };
  if (Object.hasOwn(FIELD_OF, code)) return { ...back, errors: { [FIELD_OF[code][0]]: FIELD_OF[code][1] } };
  return { ...back, general: Object.hasOwn(GENERAL, code) ? GENERAL[code] : COPY.failed };
}

// ---- the organiser's key (Task 4b): the page takes it from #key= (race-post.js takeKey); its header is named only here ----

/** The header that carries the key; the worker treats the closed track as open for a request with the right one. */
export const PREVIEW_HEADER = "x-race-preview";
/** Whether a request for `track` carries the key: a key, a track still flagged hidden (an open one needs none), and a visitor
 *  who may see it (isHidden `flags`). A key never opens anything to a visitor the track is hidden from. */
export const previewOn = (track, key, flags) => !!key && !!track?.hidden && !isHidden(track, flags);
/** fetch's init with the key's header added, or `init` itself (the very object) when there is no key. */
export function previewInit(init, key) {
  if (!key) return init;
  return { ...init, headers: { ...(init?.headers ?? {}), [PREVIEW_HEADER]: key } };
}

/** What the sheet shows: 'hidden' (nothing at all), 'form', 'entered', 'corrections', 'closed', or 'nostore' (the browser keeps
 *  no device token, so it cannot enter). compState with the key checked by previewOn, then storage. */
export function sheetState({ track, flags, now, entered, key, storage }) {
  if (!track) return "hidden";
  const s = compState(track, flags, now, entered, previewOn(track, key, flags));
  if (s === "hidden" || s === "closed") return s;
  if (!storage) return "nostore";
  return s === "open" ? "form" : s;
}
