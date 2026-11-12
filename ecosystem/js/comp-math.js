// The Circuito Enzo lap-time competition, the pure half (no DOM): its fixed values, the entry checks, the visitor's state and the
// rules copy. The values and the parsing rules copy the worker's src/comp.js (qa/comp-math-unit.mjs compares them when the
// worker checkout is beside this one). Reader-facing strings follow the sheet copy style: no colon, semicolon or dash inside a sentence.
import { isHidden } from "./track-math.js";

export const COMP = Object.freeze({
  id: "enzo-2026",
  track: "enzo-v1",
  closesAt: Date.parse("2026-12-24T00:00:00Z"), // new entries stop
  payAt: Date.parse("2026-12-25T00:00:00Z"), // corrections stop
  expiresAt: Date.parse("2027-01-31T00:00:00Z"), // entries and the frozen board expire
  top: 5,
  prize: "500 STRIKE",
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
  follows: "Tick the box to say you follow @StrikeDriveX and @strikeperps on X.",
  adult: "Tick the box to say you are 18 or over and agree to the rules.",
});

/** The form's field labels, verbatim. */
export const LABELS = Object.freeze({
  name: "Board name",
  x: "X handle",
  wallet: "Cardano wallet address or ADA handle",
  follows: "I follow @StrikeDriveX and @strikeperps on X",
  adult: "I am 18 or over and agree to the rules",
});

const NAME_MAX = 20; // the worker's RACE_NAME_MAX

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

/** The close in the visitor's own timezone (or `timeZone`) and in Brisbane time. Past tense once it has closed. */
export function closeText(now, timeZone) {
  const own = parts(COMP.closesAt, timeZone), bne = parts(COMP.closesAt, BRISBANE);
  const verb = now >= COMP.closesAt ? "closed" : "close";
  const brisbane = `${bne.clock} Brisbane time on ${bne.date}`;
  if (own.clock === bne.clock && own.date === bne.date) return `Entries ${verb} at ${brisbane}.`;
  return `Entries ${verb} at ${own.clock} on ${own.date} in your time, which is ${brisbane}.`;
}

const bne = parts(COMP.closesAt, BRISBANE);

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const countWord = (n) => WORDS[n] ?? String(n);

/** The rules, one sentence each, in order. Dates and the count come from COMP so they cannot drift. */
export const RULES = Object.freeze([
  `The prize is ${COMP.prize}.`,
  `The competition closes at ${bne.clock} Brisbane time on ${bne.date}.`,
  "The board stays open after that, and the prize is decided on the board as it stood at the close.",
  "A lap counts if it was posted from a device that has an entry when the competition closes.",
  "You can enter after driving on the same device, and a second device needs its own entry and its own board name.",
  "An entry needs a board name, an X handle, a Cardano wallet address or ADA handle, a tick to say you follow @StrikeDriveX and @strikeperps on X, and a tick to say you are 18 or over and agree to these rules.",
  `The ${countWord(COMP.top)} fastest eligible laps are checked against their recorded paths and what the car can do, and the fastest one that passes wins.`,
  "If two laps tie, the earlier lap wins.",
  "The organiser and the Strike team cannot win.",
  `The prize is sent to the wallet on the winning entry, and the organiser aims to send it on ${brisbaneDate(COMP.payAt)}.`,
  "This is a competition of skill.",
  "The organiser's decision is final.",
]);

/** What is kept, why, who sees it and when it goes. */
export const KEPT_NOTE = `Each entry keeps a board name, an X handle and a wallet address, and the address an ADA handle points to if you gave one. The entry is tied to this device by a code made from a random number kept in this browser. Laps on the board keep their recorded paths, as they do on every track. Only the organiser sees entries, and they are deleted on ${brisbaneDate(COMP.expiresAt)}.`;
