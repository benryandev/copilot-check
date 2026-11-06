// RealFi Raceway time trials: gates crossed in order, the lap clock, the visitor's best lap (kept in
// this browser), the shared top 10 from the copilot-watch worker, and the ghost: the fastest lap on
// the board driven beside you. The game works the same when the worker can't be reached; the board
// just says so and there's no ghost.

import { GHOST_KEY, ghostLabel, ghostOn, ghostVisible } from "./ghost-math.js";
import * as THREE from "../vendor/three.module.min.js";
import { offerBest, retryAfterMs, recordBest, markPosted, deviceToken, bestKey, loadBest, layoutLen } from "./race-post.js";
import { raceGates, trackAt, trackLen, trackDef, groundHeight } from "./terrain.js";
import { setBoard, formatTime } from "./raceway.js";
import { nameTag } from "./tags.js";
import { markLive } from "./freeze.js";
import { flyY } from "./peers-math.js";

const API = "https://copilot-watch.benryan.workers.dev";
const trackId = () => trackDef()?.id ?? null; // the configured world's track, read per use (null in a world with none)
const cpCount = () => raceGates.length - 1; // the checkpoints, read live from the configured track
const NAME_KEY = "eco-race-name";
const $ = (id) => document.getElementById(id);

const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const drop = (k) => { try { localStorage.removeItem(k); } catch {} };
// Anonymous funnel counts (opened the world, reached the raceway, started a lap, finished one): each
// stage is sent at most once per page load, and the worker counts a visitor once per stage per day.
const sent = new Set();
function countStage(kind) {
  if (sent.has(kind)) return;
  sent.add(kind);
  const body = JSON.stringify({ track: trackId(), kind });
  try {
    if (!navigator.sendBeacon?.(`${API}/race/event`, body)) fetch(`${API}/race/event`, { method: "POST", body, keepalive: true }).catch(() => {});
  } catch {}
}

let bestVal = null, bestId;
// The best lap of the track configured now, reloaded when the track changes. A record from another layout of the same id
// (race-post.js loadBest) is dropped, and its key with it, so the HUD and the "New best" sheet start afresh
function curBest() {
  const id = trackId();
  if (id !== bestId) {
    bestId = id;
    bestVal = loadBest(load, id, layoutLen(trackDef()));
    const k = bestKey(id);
    if (!bestVal && k && load(k) !== null) drop(k);
  }
  return bestVal;
}
/** The device's best lap on the configured track ({ ms, … }) or null: the venue's Map row reads it (map-math.js venueRecord). */
export const deviceBest = () => curBest();
function setBest(v) {
  bestVal = v;
  const k = bestKey(bestId);
  if (k) save(k, v);
}

// ── The lap ────────────────────────────────────────────────────────────
// Time is the game's own clock (it stops while a sheet is open), so a lap can't run faster than
// the car can: 24 m/s at most, under the worker's 30 m/s check.
let clock = 0;
const lap = { running: false, start: 0, next: 1, splits: [] };
export const lapRunning = () => lap.running;
let finished = null; // { ms, splits, trace, prevBest } for the finish sheet
let hooks = {};
// The lap's path, for the ghost: [t ms, x, z, heading] ten times a second, thinned to the worker's cap
const TRACE_MS = 100, TRACE_MAX = 400;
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
  trace = [[0, round1(here.x), round1(here.z), round2(here.h)]];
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
const round1 = (v) => Math.round(v * 10) / 10, round2 = (v) => Math.round(v * 100) / 100;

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
    if (e - trace[trace.length - 1][0] >= TRACE_MS) trace.push([Math.round(e), round1(x), round1(z), round2(heading)]);
  }
  ghostTick(dt);
  drawHud();
}

function finish(t) {
  const ms = Math.round((t - lap.start) * 1000);
  const splits = lap.splits.slice();
  lap.running = false;
  // Close the trace on the line, then thin it to the worker's cap (every k-th sample, the last one kept)
  trace.push([ms, round1(here.x), round1(here.z), round2(here.h)]);
  const k = Math.ceil(trace.length / TRACE_MAX);
  const path = k > 1 ? trace.filter((_, i) => i % k === 0 || i === trace.length - 1) : trace;
  const prevBest = curBest();
  const nb = recordBest(curBest(), { ms, splits, trace: path, len: layoutLen(trackDef()) });
  if (nb !== curBest()) setBest(nb);
  finished = { ms, splits, trace: path, prevBest, posted: false };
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
// The device's saved best, opened from the Map's Lap record row: the finish sheet with that lap in it, so posting it is
// the same form, the same retries and the same messages as after a lap
export function openBest() {
  const b = offerBest(curBest(), Infinity);
  if (!b) return;
  finished = { ms: b.ms, splits: b.splits, trace: b.trace, prevBest: null, posted: false, saved: true };
  openFinish();
}

function openFinish() {
  const f = finished;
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
  form.hidden = false;
  form.querySelector("button").disabled = false;
  if (!name.value) name.value = load(NAME_KEY) || "";
  $("race-status").textContent = "";
  showOffer();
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
};
// The device's best, when it beats this lap and never made the board (a 429 between two quick laps, a missed
// tap): one button posts it from here
function showOffer() {
  const offer = finished ? offerBest(curBest(), finished.ms) : null;
  $("race-best-note").hidden = !offer;
  if (offer) $("race-best-time").textContent = formatTime(offer.ms);
}
const postButtons = () => [$("race-form").querySelector("button"), $("race-best-post")];
let retryTimer = 0;
$("race-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = finished;
  if (!f || f.posted) return;
  postLap({ ms: f.ms, splits: f.splits, trace: f.trace });
});
$("race-best-post").addEventListener("click", () => {
  const b = offerBest(curBest(), finished ? finished.ms : Infinity);
  if (b) postLap({ ms: b.ms, splits: b.splits, trace: b.trace });
});
async function postLap(entry, retried = false) {
  const status = $("race-status");
  const name = $("race-name").value.trim().slice(0, 20);
  if (!name) { status.textContent = "Type a name to post your time."; return; }
  save(NAME_KEY, name);
  postButtons().forEach((b) => (b.disabled = true));
  status.textContent = `Posting ${formatTime(entry.ms)}…`;
  let waiting = false;
  try {
    // The device token goes with the lap, so a colleague on the same wifi gets their own row rather than
    // "already on the board" (4 Nov 2026); a browser that can't keep one posts as before
    const payload = { track: trackId(), name, ms: entry.ms, splits: entry.splits, trace: entry.trace };
    let device = null;
    try { device = deviceToken(localStorage); } catch {}
    if (device) payload.device = device;
    const res = await fetch(`${API}/race/time`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) {
      if (finished && entry.ms === finished.ms) { finished.posted = true; $("race-form").hidden = true; }
      const nb = markPosted(curBest(), entry.ms);
      if (nb !== curBest()) setBest(nb);
      showOffer();
      const where = body.rank ? `number ${body.rank} on the board` : "not in the top 10 this time";
      status.textContent = body.best === false && body.rank ? `${formatTime(entry.ms)} was already on the board: you're ${where}.` : `Posted ${formatTime(entry.ms)}. You're ${where}.`;
      const top = readTop(body);
      if (top) setTop({ status: "ok", top, at: Date.now() });
      else fetchTop();
      if (body.rank === 1) { fetchGhost(); if (body.best !== false) hooks.record?.({ name, ms: entry.ms }); } // the ghost is now this lap; fireworks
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
let board = { status: "loading", top: [], at: 0 };
let fetching = false;
const listeners = new Set();
function readTop(body) {
  const list = Array.isArray(body) ? body : Array.isArray(body?.top) ? body.top : null;
  if (!list) return null;
  return list
    .map((r) => ({ name: String(r?.name ?? "").slice(0, 20), ms: Number(r?.ms) }))
    .filter((r) => r.name && Number.isFinite(r.ms) && r.ms > 0)
    .slice(0, 10);
}
function setTop(b) {
  board = b;
  setBoard(b);
  listeners.forEach((f) => f(b));
}
export async function fetchTop() {
  if (fetching) return;
  fetching = true;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(`${API}/race/top?track=${encodeURIComponent(trackId())}`, { cache: "no-store", signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`race/top: ${res.status}`);
    const top = readTop(await res.json());
    if (!top) throw new Error("race/top: unexpected reply");
    setTop({ status: "ok", top, at: Date.now() });
  } catch (err) {
    console.info("[eco] leaderboard offline:", err.message);
    setTop({ status: "offline", top: [], at: Date.now() });
  } finally {
    fetching = false;
  }
}
export const raceBoard = () => board;
export const onBoard = (f) => listeners.add(f);
// While on the raceway: fetch on arrival, then every 60 s
export function raceRefresh(onRaceway) {
  if (onRaceway) countStage("found");
  if (onRaceway && Date.now() - board.at > 60_000) { fetchTop(); fetchGhost(); }
}

// The top 10 as a list (names as text only)
export function topList(b = board) {
  if (b.status !== "ok" || !b.top.length) {
    const p = document.createElement("p");
    p.className = "muted race-top-empty";
    p.textContent = b.status === "offline" ? "Leaderboard offline" : b.status === "loading" ? "Loading the top 10…" : "No times yet. Set the first.";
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
let ghostData = null; // { name, ms, splits, trace|null, synth }
let ghost = null; // { group, draw }
let ghostAt = 0, fetchingGhost = false;
let previewMs = null; // test hook: hold the ghost at this point of its lap
const GHOST_COLOUR = 0x26fab0;

function readGhost(body) {
  const g = body?.ghost;
  if (!g || typeof g !== "object") return null;
  const ms = Number(g.ms), name = String(g.name ?? "").slice(0, 20);
  if (!name || !Number.isFinite(ms) || ms <= 0) return null;
  const splits = Array.isArray(g.splits) && g.splits.length === cpCount() && g.splits.every((v) => Number.isFinite(v)) ? g.splits.map(Number) : null;
  const tr = Array.isArray(g.trace) && g.trace.length >= 2 && g.trace.every((s) => Array.isArray(s) && s.length === 4 && s.every(Number.isFinite)) ? g.trace : null;
  if (!tr && !splits) return null;
  return { name, ms, splits, trace: tr, synth: !tr };
}
async function fetchGhost() {
  if (fetchingGhost) return;
  fetchingGhost = true;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(`${API}/race/ghost?track=${encodeURIComponent(trackId())}`, { cache: "no-store", signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`race/ghost: ${res.status}`);
    setGhost(readGhost(await res.json()));
  } catch (err) {
    console.info("[eco] ghost unavailable:", err.message);
  } finally {
    ghostAt = Date.now();
    fetchingGhost = false;
  }
}
function setGhost(g) {
  ghostData = g;
  if (g) buildGhost().then(() => ghost?.draw());
  else if (ghost) ghost.group.visible = false;
}

// Where the ghost is `e` ms into its lap: a recorded path interpolated, or the centreline at the
// splits' pace
function ghostPose(e) {
  const g = ghostData;
  if (g.trace) {
    const tr = g.trace;
    if (e <= tr[0][0]) return { x: tr[0][1], z: tr[0][2], h: tr[0][3] };
    let lo = 0, hi = tr.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tr[mid][0] <= e) lo = mid; else hi = mid; }
    const a = tr[lo], b = tr[hi];
    const u = b[0] > a[0] ? Math.min(1, (e - a[0]) / (b[0] - a[0])) : 1;
    let dh = b[3] - a[3];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh)); // the short way round
    return { x: a[1] + (b[1] - a[1]) * u, z: a[2] + (b[2] - a[2]) * u, h: a[3] + dh * u };
  }
  const times = [0, ...g.splits, g.ms], dist = [0, ...(trackDef()?.checkpoints ?? []), trackLen];
  let i = 1;
  while (i < times.length - 1 && e > times[i]) i++;
  const u = Math.max(0, Math.min(1, (e - times[i - 1]) / (times[i] - times[i - 1])));
  const s = dist[i - 1] + (dist[i] - dist[i - 1]) * u;
  const p = trackAt(s);
  return { x: p.x, z: p.z, h: Math.atan2(-p.fx, -p.fz) };
}

// A see-through copy of the car, with a name tag; built once the car model is in
let building = null;
function buildGhost() {
  if (building) return building;
  building = (async () => {
    await hooks.car?.ready;
    const group = markLive(new THREE.Group(), true); // laps beside you: the whole ghost stays automatic (freeze.js)
    // Writes depth, so the car's inner parts don't show through each other as a stack of cars
    const mat = new THREE.MeshStandardMaterial({ color: GHOST_COLOUR, emissive: GHOST_COLOUR, emissiveIntensity: 0.35, transparent: true, opacity: 0.55, roughness: 0.5 });
    const body = hooks.car.tilt.clone(true);
    body.rotation.set(0, 0, 0);
    body.scale.set(1, 1, 1);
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
  if (!ghost || !ghostData) return;
  const e = previewMs ?? (lap.running ? (clock - lap.start) * 1000 : null);
  const on = ghostVisible({ pref: ghostPref, liveHidden: ghostHidden, elapsed: e, ms: ghostData.ms });
  if (!on) ghostFly = null;
  ghost.group.visible = on;
  if (!on) return;
  const p = ghostPose(Math.min(e, ghostData.ms));
  const g = groundHeight(p.x, p.z);
  ghostFly ||= { y: g, vy: 0, air: false };
  ghost.group.position.set(p.x, flyY(ghostFly, g, dt), p.z); // the ghost takes the jumps in the air, as its driver did
  ghost.group.rotation.y = p.h;
}

// Test hook: hold the ghost `sec` seconds into its lap (null to release); `stub` stands in for the
// board's leader when the worker can't be reached ({name, ms, splits})
export function ghostPreview(sec, stub) {
  if (stub) setGhost(readGhost({ ghost: stub }));
  previewMs = sec == null ? null : sec * 1000;
  if (previewMs != null) buildGhost().then(ghostTick);
  else if (ghost) ghost.group.visible = false;
}

// ── To the start ───────────────────────────────────────────────────────
// 14 m behind the start line, facing along the track, stopped
export function toStart() {
  lap.running = false;
  const p = trackAt(trackLen - 14);
  hooks.place(p.x, p.z, Math.atan2(-p.fx, -p.fz));
}

export const refreshGhost = () => fetchGhost(); // the board's leader changed (a record announced by the room)

export function initRace(h) {
  hooks = h;
  countStage("open");
}
