// Time trials on the active track (the one whose raceway the car is on, runner.js): gates crossed in order, the lap
// clock, the visitor's best lap (kept in this browser), the shared top 10 from the copilot-watch worker, and the ghost:
// the fastest lap on the board driven beside you. Bests, boards and ghosts are kept per track id, and lap traces are in
// each track's own frame (track-math.js traceSample). The game works the same when the worker can't be reached; the
// board just says so and there's no ghost.

import { GHOST_KEY, ghostLabel, ghostOn, ghostVisible, traceLapDistances, tracePose, ghostLevel } from "./ghost-math.js";
import * as THREE from "../vendor/three.module.min.js";
import { offerBest, retryAfterMs, recordBest, markPosted, deviceToken, bestKey, loadBest, layoutLen, lapPayload, API, keyed, NAME_TAKEN, COPIED_PATH, closeTrace } from "./race-post.js";
import { raceGates, trackAt, trackLen, trackDef, tracks, groundHeight, decks } from "./terrain.js";
import { traceSample, ghostTrace, boardOpen, BOARD_CLOSED_NOTE, trackLabel, visitorFlags } from "./track-math.js";
import { setBoard, formatTime } from "./raceway.js";
import { nameTag } from "./tags.js";
import { markLive } from "./freeze.js";
import { designBody } from "./car.js";
import { flyY } from "./peers-math.js";

const trackId = () => trackDef()?.id ?? null; // the active track, read per use (null in a world with none)
const trackOf = (id) => tracks().find((t) => t.id === id) ?? null;
// Set by setBoardKey: `keyOf(track)` gives a track's key or null, `addKey(init, key)` adds it to a request. Until it is set every
// request is built as before.
let keyOf = null, addKey = null;
const keyFor = (id) => keyOf?.(trackOf(id)) ?? null;
const keyOn = (t) => (keyOf?.(t) ?? null) !== null;
const withKey = (init, id) => keyed(init, keyFor(id), addKey);
const closed = (id) => !boardOpen(trackOf(id), keyFor(id) !== null); // a hidden track has no board: no race request for it (track-math.js boardOpen)
const cpCount = () => raceGates.length - 1; // the checkpoints, read live from the configured track
const NAME_KEY = "eco-race-name";
const $ = (id) => document.getElementById(id);

const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const drop = (k) => { try { localStorage.removeItem(k); } catch {} };
// Anonymous funnel counts (opened the world, reached the raceway, started a lap, finished one): each
// stage is sent at most once per page load for each track, and the worker counts a visitor once per stage per day.
const sent = new Set();
function countStage(kind) {
  const track = trackId();
  if (closed(track) || keyFor(track)) return; // no beacon for a keyed track
  if (sent.has(`${track}|${kind}`)) return;
  sent.add(`${track}|${kind}`);
  // An open also says which site linked here (the host alone, nothing when typed in or from this site), for the worker's log
  let ref;
  if (kind === "open") try { const h = new URL(document.referrer).hostname; if (h && h !== location.hostname) ref = h; } catch {}
  const body = JSON.stringify({ track, kind, ref });
  try {
    if (!navigator.sendBeacon?.(`${API}/race/event`, body)) fetch(`${API}/race/event`, { method: "POST", body, keepalive: true }).catch(() => {});
  } catch {}
}

// Each configured track's best lap, loaded once per layout (id and length). A record from another layout of the same id
// (race-post.js loadBest) is dropped, and its key with it, so the HUD and the "New best" sheet start afresh. An id this
// world does not hold reads as none and its record is left alone (a venue page must not delete the hub's bests).
const bests = new Map();
function bestOf(id) {
  const t = trackOf(id);
  if (!t) return null;
  const len = layoutLen(t), slot = `${id}|${len}`;
  if (!bests.has(slot)) {
    const v = loadBest(load, id, len, { open: boardOpen(t, keyOn(t)), hidden: !!t.hidden }); // a best set while the board was closed, or the track hidden, is dropped once it opens
    const k = bestKey(id);
    if (!v && k && load(k) !== null) drop(k);
    bests.set(slot, v);
  }
  return bests.get(slot);
}
const curBest = () => bestOf(trackId());
/** The device's best lap on track `id` (the active one by default) ({ ms, … }) or null: the Map reads it (map-math.js). */
export const deviceBest = (id = trackId()) => bestOf(id);
function setBest(id, v) {
  const t = trackOf(id);
  if (!t) return;
  bests.set(`${id}|${layoutLen(t)}`, v);
  save(bestKey(id), v);
}

// ── The lap ────────────────────────────────────────────────────────────
// Time is the game's own clock (it stops while a sheet is open), so a lap can't run faster than
// the car can: 24 m/s at most, under the worker's 30 m/s check.
let clock = 0;
const lap = { running: false, start: 0, next: 1, splits: [] };
export const lapRunning = () => lap.running;
let finished = null; // { track, ms, splits, trace, prevBest } for the finish sheet
let hooks = {};
// The lap's path, for the ghost: [t ms, x, z, heading] in the track's frame ten times a second, thinned to the worker's cap
// (600 since 11 Nov 2026, so a lap up to 60 s keeps every sample; 400 before, and older ghosts may be thinned to 200 ms)
const TRACE_MS = 100, TRACE_MAX = 600;
let trace = [];
let here = { x: 0, z: 0, h: 0 };

function note(text, ms = 3000) {
  const el = $("race-note");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(note.t);
  note.t = setTimeout(() => (el.hidden = true), ms);
}

function startLap(t) {
  countStage("start");
  Object.assign(lap, { running: true, start: t, next: 1, splits: [] });
  trace = [traceSample(trackDef(), 0, here.x, here.z, here.h)];
  hooks.sound?.("lapStart");
  if (ghostData) note(`Ghost: ${ghostData.name}, ${formatTime(ghostData.ms)}`, 2600);
}
export function raceCancel(why) {
  if (!lap.running) return;
  lap.running = false;
  note(why || "Lap cancelled");
}

function crossed(g, forward, t) {
  if (g.i === 0) {
    if (!forward) return raceCancel("Lap cancelled: you crossed the start line backwards");
    if (lap.running && lap.next > cpCount()) return finish(t);
    if (lap.running) note(`Lap not counted: you missed checkpoint ${lap.next}`, 4000);
    startLap(t);
    return;
  }
  if (!lap.running) return;
  if (forward && g.i === lap.next) {
    const ms = Math.round((t - lap.start) * 1000);
    lap.splits.push(ms);
    lap.next++;
    hooks.sound?.("blip");
    hooks.live?.("cp", g.i);
    const ref = curBest()?.splits?.[g.i - 1];
    note(ref ? `Checkpoint ${g.i} of ${cpCount()}  ${gap(ms - ref)}` : `Checkpoint ${g.i} of ${cpCount()}`, 2200);
  } else if (!forward && g.i === lap.next - 1) {
    // Backed over the checkpoint just taken: take it again on the way back through
    lap.next--;
    lap.splits.pop();
  }
}

const gap = (d) => `${d <= 0 ? "−" : "+"}${(Math.abs(d) / 1000).toFixed(3)} s`;

// Called every frame the game runs, with where the car was and is. A crossing is the car's path
// this frame against each gate's segment, so a fast car can't skip one between frames, and the
// moment is placed within the frame.
export function raceTick(px, pz, x, z, heading, dt) {
  const t0 = clock;
  clock += dt;
  here = { x, z, h: heading };
  if (px !== x || pz !== z) {
    for (const g of raceGates) {
      const a = (px - g.x) * g.fx + (pz - g.z) * g.fz, b = (x - g.x) * g.fx + (z - g.z) * g.fz;
      if (a < 0 === b < 0) continue;
      const u = a / (a - b);
      const mx = px + (x - px) * u, mz = pz + (z - pz) * u;
      if (Math.abs((mx - g.x) * g.rx + (mz - g.z) * g.rz) > g.w) continue;
      crossed(g, b > a, t0 + dt * u);
    }
  }
  if (lap.running) {
    const e = (clock - lap.start) * 1000;
    if (e - trace[trace.length - 1][0] >= TRACE_MS) trace.push(traceSample(trackDef(), Math.round(e), x, z, heading));
  }
  ghostTick(dt);
  drawHud();
}

function finish(t) {
  const ms = Math.round((t - lap.start) * 1000);
  const splits = lap.splits.slice();
  lap.running = false;
  // Close the trace on the line, then thin it to the worker's cap (every k-th sample, the last one kept)
  trace = closeTrace(trace, traceSample(trackDef(), ms, here.x, here.z, here.h)); // never a repeated time (race-post.js closeTrace)
  const k = Math.ceil(trace.length / TRACE_MAX);
  const path = k > 1 ? trace.filter((_, i) => i % k === 0 || i === trace.length - 1) : trace;
  const id = trackId(), prevBest = curBest();
  const nb = recordBest(prevBest, { ms, splits, trace: path, len: layoutLen(trackDef()), open: boardOpen(trackDef(), keyOn(trackDef())), hidden: !!trackDef().hidden });
  if (nb !== prevBest) setBest(id, nb);
  finished = { track: id, ms, splits, trace: path, prevBest, posted: false };
  hooks.sound?.("lapFinish");
  hooks.live?.("fin", ms);
  countStage("finish");
  openFinish();
}

// ── Live races (race-live.js) borrow the HUD's second line and hide the ghost while a race is on ──
let liveLine = null, ghostHidden = false;
// The Ghost setting in Map view (runner.js wires the chips): saved in this browser, on unless turned off
let ghostPref = (() => { try { return ghostOn(localStorage.getItem(GHOST_KEY)); } catch { return true; } })();
export const ghostShown = () => ghostPref;
export function setGhostPref(on) {
  ghostPref = !!on;
  try { localStorage.setItem(GHOST_KEY, ghostPref ? "on" : "off"); } catch { /* private mode: this visit only */ }
  if (!ghostPref && ghost) ghost.group.visible = false;
}
export function setLiveLine(text) { liveLine = text || null; lastSub = ""; }
export function setGhostHidden(on) { ghostHidden = !!on; if (ghostHidden && ghost) ghost.group.visible = false; }

// ── HUD ────────────────────────────────────────────────────────────────
let shown = false, lastTime = "", lastSub = "";
const narrow = matchMedia("(max-width: 600px)");
export function raceHud(visible) {
  visible = visible || lap.running;
  if (visible !== shown) { shown = visible; $("race-hud").hidden = !visible; }
}
function drawHud() {
  if (!shown) return;
  const time = lap.running ? formatTime(Math.max(0, (clock - lap.start) * 1000), 2) : finished ? formatTime(finished.ms, 2) : "0:00.00";
  // Phones get the short form: the panel sits where the title was, beside the chips, and must not cover the track ahead
  const cp = Math.min(lap.next, cpCount() + 1) - 1;
  const sub = liveLine
    ? `${liveLine}${lap.running ? `  ·  CP ${cp}/${cpCount()}` : ""}`
    : narrow.matches
    ? (lap.running ? `CP ${cp}/${cpCount()}${curBest() ? `  ·  best ${formatTime(curBest().ms, 2)}` : ""}` : curBest() ? `Best ${formatTime(curBest().ms)}` : "Cross the line to start")
    : `Best ${curBest() ? formatTime(curBest().ms) : "none yet"}${lap.running ? `  ·  Checkpoint ${cp} of ${cpCount()}` : "  ·  Cross the start line"}`;
  if (time !== lastTime) { lastTime = time; $("race-time").textContent = time; }
  if (sub !== lastSub) { lastSub = sub; $("race-sub").textContent = sub; }
}

// ── Finish sheet ───────────────────────────────────────────────────────
// The device's saved best on track `id` (the active one by default), opened from the Map's Lap record row: the finish
// sheet with that lap in it, so posting it is the same form, the same retries and the same messages as after a lap
export function openBest(id = trackId()) {
  if (closed(id)) return; // nothing to post to
  const b = offerBest(bestOf(id), Infinity);
  if (!b) return;
  finished = { track: id, ms: b.ms, splits: b.splits, trace: b.trace, prevBest: null, posted: false, saved: true };
  openFinish();
}

function openFinish() {
  const f = finished;
  const ghostData = ghostFor(f.track); // the leader of the lap's own track
  if (f.saved) $("race-title").textContent = "Your best lap";
  else $("race-title").textContent = "Lap complete";
  $("race-result").textContent = formatTime(f.ms);
  let text =
    f.saved ? "Saved on this device and not on the board yet. Add your name and post it."
    : !f.prevBest ? "Your first full lap. It's your best so far."
    : f.ms < f.prevBest.ms ? `New best, ${gap(f.ms - f.prevBest.ms).slice(1)} faster than your last best (${formatTime(f.prevBest.ms)}).`
    : f.ms === f.prevBest.ms ? "Exactly your best lap."
    : `${gap(f.ms - f.prevBest.ms).slice(1)} slower than your best (${formatTime(f.prevBest.ms)}).`;
  if (ghostData) {
    const d = f.ms - ghostData.ms;
    text += d < 0 ? ` You beat ${ghostData.name}'s ${formatTime(ghostData.ms)} by ${gap(d).slice(1)}. Post it to take the top spot.`
      : d === 0 ? ` Dead level with ${ghostData.name}'s ${formatTime(ghostData.ms)}.`
      : ` ${gap(d).slice(1)} behind ${ghostData.name}'s ${formatTime(ghostData.ms)}.`;
  }
  $("race-gap").textContent = text;
  // The name field is right there, like an arcade high-score screen (a visitor couldn't find it
  // behind a "Post" button, 31 Oct), filled in with the last name used on this device
  const form = $("race-form"), name = $("race-name");
  form.hidden = closed(f.track); // a hidden track takes no times
  form.querySelector("button").disabled = false;
  if (!name.value) name.value = load(NAME_KEY) || "";
  $("race-status").textContent = "";
  showOffer();
  // An extra button the runner may offer for this lap's track (hooks.compButton: null for most tracks)
  $("race").querySelector(".entry-open")?.remove();
  const enter = hooks.compButton?.(f.track);
  // In the sheet's body, just above the action row: there it never makes the row taller and cover the post button on a short phone
  if (enter) { enter.classList.add("entry-open"); $("race").querySelector(".sheet-actions").before(enter); }
  hooks.show($("race"));
  // Put the cursor in the field on a keyboard device; on a phone that would throw the keyboard over the sheet
  if (!matchMedia("(pointer: coarse)").matches) name.focus();
}

$("race-again").addEventListener("click", () => toStart());
$("race-board").addEventListener("click", () => { $("race").close(); hooks.focus?.(); }); // See it on the board: the sheet closes, then the camera zooms (main.js focusBoard)

// Error codes from the worker, in words
const REASONS = {
  unknown_track: "The leaderboard doesn't know this track yet.",
  bad_name: "That name can't be used. Try another, up to 20 characters.",
  rude_name: "Please pick a different name.",
  bad_splits: "Time rejected: the checkpoint times didn't add up.",
  bad_ms: "Time rejected: the lap time didn't add up.",
  bad_trace: "Time rejected: the lap's path didn't add up.",
  lap_too_fast: "Time rejected: faster than the car can go over a whole lap.",
  segment_too_fast: "Time rejected: one stretch between checkpoints was faster than the car can go.",
  too_large: "Time rejected: too much data.",
  origin: "The leaderboard only takes times posted from this site.",
  address_full: "This network already has five names on the board.",
  name_taken: NAME_TAKEN, // another device holds this name on this track's board
  copied_path: COPIED_PATH, // the lap's path matches a lap another device has on the board
};
// The device's best, when it beats this lap and never made the board (a 429 between two quick laps, a missed
// tap): one button posts it from here
function showOffer() {
  const offer = finished && !closed(finished.track) ? offerBest(bestOf(finished.track), finished.ms) : null;
  $("race-best-note").hidden = !offer;
  if (offer) $("race-best-time").textContent = formatTime(offer.ms);
}
const postButtons = () => [$("race-form").querySelector("button"), $("race-best-post")];
let retryTimer = 0;
$("race-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = finished;
  if (!f || f.posted) return;
  postLap({ track: f.track, ms: f.ms, splits: f.splits, trace: f.trace });
});
$("race-best-post").addEventListener("click", () => {
  const id = finished ? finished.track : trackId();
  const b = offerBest(bestOf(id), finished ? finished.ms : Infinity);
  if (b) postLap({ track: id, ms: b.ms, splits: b.splits, trace: b.trace });
});
async function postLap(entry, retried = false) {
  const status = $("race-status");
  if (closed(entry.track)) { status.textContent = BOARD_CLOSED_NOTE + "."; return; }
  const name = $("race-name").value.trim().slice(0, 20);
  if (!name) { status.textContent = "Type a name to post your time."; return; }
  save(NAME_KEY, name);
  postButtons().forEach((b) => (b.disabled = true));
  status.textContent = `Posting ${formatTime(entry.ms)}…`;
  let waiting = false;
  try {
    // The device token goes with the lap, so a colleague on the same wifi gets their own row rather than
    // "already on the board" (4 Nov 2026); a browser that can't keep one posts as before
    let device = null;
    try { device = deviceToken(localStorage); } catch {}
    const payload = lapPayload({ track: entry.track, name, entry, device });
    const res = await fetch(`${API}/race/time`, withKey({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }, entry.track));
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) {
      if (finished && finished.track === entry.track && entry.ms === finished.ms) {
        finished.posted = true;
        $("race-form").hidden = true;
        // The lap is on the board: an extra button that asks to be the next step (the extra sheet's, data-promote) takes the
        // main button's look, so the sheet is not five grey buttons
        const next = $("race").querySelector(".entry-open[data-promote]");
        if (next) next.classList.remove("br-button--secondary");
      }
      const was = bestOf(entry.track), nb = markPosted(was, entry.ms);
      if (nb !== was) setBest(entry.track, nb);
      showOffer();
      const where = body.rank ? `number ${body.rank} on the board` : "not in the top 10 this time";
      status.textContent = body.best === false && body.rank ? `${formatTime(entry.ms)} was already on the board: you're ${where}.` : `Posted ${formatTime(entry.ms)}. You're ${where}.`;
      const top = readTop(body);
      if (top) setTop(entry.track, { status: "ok", top, at: Date.now() });
      else fetchTop(entry.track);
      if (body.rank === 1) { fetchGhost(entry.track); if (body.best !== false) hooks.record?.({ name, ms: entry.ms, track: entry.track }); } // the ghost is now this lap; fireworks
    } else if (res.status === 429) {
      // Two quick laps can land inside the board's window: wait it out and post once more, by itself
      const wait = retryAfterMs(body, res.headers.get("Retry-After"));
      if (!retried) {
        waiting = true;
        status.textContent = `The board takes one post every few seconds. Posting again in ${Math.ceil(wait / 1000)} s…`;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { if ($("race").open) postLap(entry, true); else postButtons().forEach((b) => (b.disabled = false)); }, wait);
      } else status.textContent = "The board is busy. Press Post again in a moment.";
    } else {
      const code = typeof body.error === "string" ? body.error : "";
      status.textContent = (REASONS[code] || `The leaderboard turned that down${code ? ` (${code.slice(0, 40)})` : ""}.`)
        + (code === "segment_too_fast" && Number.isInteger(body?.segment) ? ` (stretch ${body.segment + 1})` : "");
    }
  } catch {
    status.textContent = "Leaderboard offline. Your best lap is still saved on this device.";
  } finally {
    if (!waiting) postButtons().forEach((b) => (b.disabled = false));
  }
}

// ── Top 10 ─────────────────────────────────────────────────────────────
// One board per track id; each track's in-world sign (raceway.js setBoard) shows its own
const boards = new Map();
const fetching = new Set();
const listeners = new Set();
function readTop(body) {
  const list = Array.isArray(body) ? body : Array.isArray(body?.top) ? body.top : null;
  if (!list) return null;
  return list
    .map((r) => ({ name: String(r?.name ?? "").slice(0, 20), ms: Number(r?.ms) }))
    .filter((r) => r.name && Number.isFinite(r.ms) && r.ms > 0)
    .slice(0, 10);
}
function setTop(id, b) {
  boards.set(id, b);
  setBoard(b, id);
  listeners.forEach((f) => f(b, id));
}
export async function fetchTop(id = trackId()) {
  // raceBoard seeds a closed track's entry (at: 0) without telling its sign, so the first ask here is what shows the note
  if (closed(id)) { if (!boards.get(id)?.at) setTop(id, { status: "closed", top: [], at: Date.now() }); return; }
  if (fetching.has(id)) return;
  fetching.add(id);
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(`${API}/race/top?track=${encodeURIComponent(id)}`, withKey({ cache: "no-store", signal: ctl.signal }, id));
    clearTimeout(timer);
    if (!res.ok) throw new Error(`race/top: ${res.status}`);
    const top = readTop(await res.json());
    if (!top) throw new Error("race/top: unexpected reply");
    setTop(id, { status: "ok", top, at: Date.now() });
  } catch (err) {
    console.info("[eco] leaderboard offline:", err.message);
    setTop(id, { status: "offline", top: [], at: Date.now() });
  } finally {
    fetching.delete(id);
  }
}
/** Track `id`'s top 10 ({ status, top, at }), the active track's by default; "loading" until its first reply. */
export function raceBoard(id = trackId()) {
  if (!boards.has(id)) boards.set(id, { status: closed(id) ? "closed" : "loading", top: [], at: 0 });
  return boards.get(id);
}
/** f(board, id) on every board reply, for any track. */
export const onBoard = (f) => listeners.add(f);
// While on the raceway: fetch on arrival, then every 60 s
export function raceRefresh(onRaceway) {
  if (onRaceway) countStage("found");
  if (onRaceway && Date.now() - raceBoard().at > 60_000) { fetchTop(); fetchGhost(); }
}

// The top 10 as a list (names as text only)
export function topList(b = raceBoard()) {
  if (b.status !== "ok" || !b.top.length) {
    const p = document.createElement("p");
    p.className = "muted race-top-empty";
    p.textContent = b.status === "closed" ? BOARD_CLOSED_NOTE : b.status === "offline" ? "Leaderboard offline" : b.status === "loading" ? "Loading the top 10…" : "No times yet. Set the first.";
    return p;
  }
  const ol = document.createElement("ol");
  ol.className = "race-top";
  for (const r of b.top) {
    const li = document.createElement("li");
    li.append(Object.assign(document.createElement("span"), { textContent: r.name }), Object.assign(document.createElement("span"), { className: "race-top-ms", textContent: formatTime(r.ms) }));
    ol.append(li);
  }
  return ol;
}

// ── The ghost ──────────────────────────────────────────────────────────
// The fastest lap on the board, driven beside you from the moment you cross the line, with the
// leader's name over it. A lap posted with a trace replays exactly. A lap from before traces (or
// one that failed to record) has only its checkpoint times, so its ghost follows the track's
// centreline and reaches each checkpoint when they did: their pace, not their line.
let ghostData = null; // the active track's: { name, ms, splits, trace|null (world coordinates), synth, deck, len, lapS }
const ghosts = new Map(); // each track's last ghost reply, by id
const ghostFor = (id) => (id === trackId() ? ghostData : ghosts.get(id) ?? null);
let ghost = null; // { group, draw }
const fetchingGhost = new Set();
let previewMs = null; // test hook: hold the ghost at this point of its lap
const GHOST_COLOUR = 0x26fab0;

// A ghost for track `id`: its trace (in the track's frame, as posted) moved into the world for the ghost to drive
function readGhost(body, id) {
  const g = body?.ghost, t = trackOf(id);
  if (!g || typeof g !== "object" || !t) return null;
  const ms = Number(g.ms), name = String(g.name ?? "").slice(0, 20);
  if (!name || !Number.isFinite(ms) || ms <= 0) return null;
  const splits = Array.isArray(g.splits) && g.splits.length === t.checkpoints.length && g.splits.every((v) => Number.isFinite(v)) ? g.splits.map(Number) : null;
  const tr = Array.isArray(g.trace) && g.trace.length >= 2 && g.trace.every((s) => Array.isArray(s) && s.length === 4 && s.every(Number.isFinite)) ? g.trace : null;
  if (!tr && !splits) return null;
  // A track that crosses itself on a bridge deck: the ghost's level comes from its lap distance (overpass-math.js armLevel),
  // each sample's found once here (ghost-math.js traceLapDistances); with no deck none of this is kept or read
  let deck = null;
  for (let i = 0; i < decks.length; i++) if (decks[i].track === t.id) deck = decks[i];
  const trace = tr && ghostTrace(t, tr);
  return { name, ms, splits, trace, synth: !tr, deck, len: t.len, lapS: deck && trace ? traceLapDistances(t, trace) : null };
}
async function fetchGhost(id = trackId()) {
  if (closed(id) || fetchingGhost.has(id)) return;
  fetchingGhost.add(id);
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(`${API}/race/ghost?track=${encodeURIComponent(id)}`, withKey({ cache: "no-store", signal: ctl.signal }, id));
    clearTimeout(timer);
    if (!res.ok) throw new Error(`race/ghost: ${res.status}`);
    const g = readGhost(await res.json(), id);
    ghosts.set(id, g);
    if (id === trackId()) setGhost(g); // a reply for a track left behind waits in `ghosts`
  } catch (err) {
    console.info("[eco] ghost unavailable:", err.message);
  } finally {
    fetchingGhost.delete(id);
  }
}
function setGhost(g) {
  ghostData = g;
  if (g) buildGhost().then(() => ghost?.draw());
  else if (ghost) ghost.group.visible = false;
}

// Where the ghost is `e` ms into its lap, { x, z, h, s }: a recorded path interpolated (s its lap distance where the track has
// a deck), or the centreline at the splits' pace (s where it is on the centreline)
function ghostPose(e) {
  const g = ghostData;
  if (g.trace) return tracePose(g.trace, g.lapS, e);
  const times = [0, ...g.splits, g.ms], dist = [0, ...(trackDef()?.checkpoints ?? []), trackLen];
  let i = 1;
  while (i < times.length - 1 && e > times[i]) i++;
  const u = Math.max(0, Math.min(1, (e - times[i - 1]) / (times[i] - times[i - 1])));
  const s = dist[i - 1] + (dist[i] - dist[i - 1]) * u;
  const p = trackAt(s);
  return { x: p.x, z: p.z, h: Math.atan2(-p.fx, -p.fz), s };
}

// A see-through original car (design 0, whatever we drive, so it never shows a stale design), with a name tag
let building = null, ghostRetryAt = 0;
const GHOST_RETRY_MS = 5000; // after a failed model load (the loader drops it), the tick tries again this long after
function buildGhost() {
  if (building) return building;
  building = (async () => {
    let body;
    try { body = await designBody(0, GHOST_COLOUR); } catch (err) { console.warn("[eco] ghost model", err); building = null; ghostRetryAt = performance.now() + GHOST_RETRY_MS; return; }
    const group = markLive(new THREE.Group(), true); // laps beside you: the whole ghost stays automatic (freeze.js)
    // Writes depth, so the car's inner parts don't show through each other as a stack of cars
    const mat = new THREE.MeshStandardMaterial({ color: GHOST_COLOUR, emissive: GHOST_COLOUR, emissiveIntensity: 0.35, transparent: true, opacity: 0.55, roughness: 0.5 });
    body.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = false; o.renderOrder = 3; } });
    group.add(body);
    // The name tag: who you're racing (their time is on the board)
    const tag = nameTag(() => ghostLabel(ghostData), { colour: GHOST_COLOUR });
    group.add(tag.sprite);
    group.visible = false;
    hooks.scene?.add(group);
    ghost = { group, draw: tag.redraw, tag };
  })();
  return building;
}

let ghostFly = null;
function ghostTick(dt = 0) {
  if (!ghost && ghostData && !building && performance.now() >= ghostRetryAt) buildGhost().then(() => ghost?.draw());
  if (!ghost || !ghostData) return;
  const e = previewMs ?? (lap.running ? (clock - lap.start) * 1000 : null);
  const on = ghostVisible({ pref: ghostPref, liveHidden: ghostHidden, elapsed: e, ms: ghostData.ms });
  if (!on) ghostFly = null;
  ghost.group.visible = on;
  if (!on) return;
  const p = ghostPose(Math.min(e, ghostData.ms));
  const g = groundHeight(p.x, p.z, ghostLevel(ghostData, p.s)); // at its track's deck the arm it is on, anywhere else the ground
  ghostFly ||= { y: g, vy: 0, air: false };
  ghost.group.position.set(p.x, flyY(ghostFly, g, dt), p.z); // the ghost takes the jumps in the air, as its driver did
  ghost.group.rotation.y = p.h;
}

// Test hook: hold the ghost `sec` seconds into its lap (null to release); `stub` stands in for the
// board's leader when the worker can't be reached ({name, ms, splits})
export function ghostPreview(sec, stub) {
  if (stub) setGhost(readGhost({ ghost: stub }, trackId()));
  previewMs = sec == null ? null : sec * 1000;
  if (previewMs != null) buildGhost().then(ghostTick);
  else if (ghost) ghost.group.visible = false;
}

// ── To the start ───────────────────────────────────────────────────────
// 14 m behind the start line, facing along the track, stopped
export function toStart() {
  lap.running = false;
  const p = trackAt(trackLen - 14);
  hooks.place(p.x, p.z, Math.atan2(-p.fx, -p.fz), trackLen - 14); // its lap distance: the grid's level at a bridge deck
}

export const refreshGhost = (id = trackId()) => fetchGhost(id); // the board's leader changed (a record announced by the room)

/** The active track became `id` (terrain.js setActiveTrack, called first): the race sheets' and prompts' names and that
 * track's ghost, then its board and ghost fetched afresh (its sign shows its own board already). A finish sheet's lap from the old track is dropped (not while
 * its sheet is open: it posts with its own track id), so the HUD never shows it on the new one. */
export function onTrackChange(id) {
  const t = trackOf(id);
  if (t) document.querySelectorAll("[data-track-name]").forEach((el) => { el.textContent = trackLabel(t.id, tracks(), visitorFlags()); });
  if (finished && finished.track !== id && !$("race").open) finished = null;
  ghostFly = null;
  setGhost(ghosts.get(id) ?? null);
  const b = raceBoard(id);
  listeners.forEach((f) => f(b, id));
  lastTime = lastSub = "";
  fetchTop(id);
  fetchGhost(id);
}

/** Set keyOf and addKey (see above): each track that then has a key gets its board and ghost afresh, and its best is read again. */
export function setBoardKey(of, add) {
  keyOf = of; addKey = add;
  for (const t of tracks()) {
    if (keyOf(t) === null) continue;
    boards.delete(t.id);
    for (const slot of [...bests.keys()]) if (slot.startsWith(`${t.id}|`)) bests.delete(slot);
    fetchTop(t.id);
    fetchGhost(t.id);
  }
}

// The two page stages that are not about a track (27 Nov 2026): "loaded" when the loader is done, "drive" at the first
// throttle. Counted against the active track like "open", so one track's row reads as a funnel from the page load on.
export function pageStage(kind) { if (kind === "loaded" || kind === "drive") countStage(kind); }

export function initRace(h) {
  hooks = h;
  countStage("open");
}
