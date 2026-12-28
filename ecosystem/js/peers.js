// Other visitors, live: a websocket to the copilot-world room sends where everyone is, and each of
// them drives around you as a car in their own colour with their name above it. Nothing here touches
// the game when the room can't be reached: the world is single-player exactly as before.

import * as THREE from "../vendor/three.module.min.js";
import { groundHeight, racewayOf, tracks, onWater, districts, decks, deckAt, bankLevel } from "./terrain.js";
import { shownTrackName, visitorFlags } from "./track-math.js";
import { paint as carPaint } from "./build.js";
import { designBody, preloadDesign } from "./car.js";
import { peerDesign, bodyWithFallback } from "./car-design.js";
import { nameTag } from "./tags.js";
import { markLive } from "./freeze.js";
import { clockOffset } from "./race-live-math.js";
import { deviceToken } from "./race-post.js";
import { nextSendDelay, pickDrawn, backoff, flyY, opacityFor, pingSample, DELAY_MS, PARK_MS, IDLE_MS, DRAW_CAP, DRAW_RANGE, sprayDue, safeDevice, hiMessage, peerLevel, sentLevel, takeSnapshot, drawPose, RoomClock, RenderClock, resumed, peerRenderTime, rosterLists, othersPref, othersShown, latestSender, pingMessage, OTHERS_KEY, LOAD_KEY_STORE, WS_DEFAULT, socketPlan, loadRoomClose, peerGone, peerQuiet } from "./peers-math.js";

const NAME_KEY = "eco-race-name", OWNER_KEY = "eco-owner";
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const round1 = (v) => Math.round(v * 10) / 10, round2 = (v) => Math.round(v * 100) / 100;

let hooks = {}; // { scene, car, tierName(), socket?() }
let url = WS_DEFAULT;
let ws = null, status = "off", me = null, attempt = 0, retry = null, everOn = false, injected = false, enabled = false;
let loadRoom = false, loadOk = false, loadFails = 0; // in the load room: whether this socket got its ok, and opens that failed in a row
let zone = "hub", roomZones = null, dupSeen = false, connects = 0; // my zone (a track id or hub); the room's per-zone counts; the room said this device is in another tab
// A zone the room may send: a track id or hub; anything else (an old room sends none) is the hub
const zoneOf = (z) => (typeof z === "string" && /^[a-z0-9-]{1,40}$/.test(z) ? z : "hub");
const peers = new Map(); // id → { id, name, colour, samples, lastSeen, car, building, pinned, fly, lv }
const listeners = new Set();
let lastSent = -Infinity;
// Other drivers, Show or Hide (13 Nov 2026): hidden, none are drawn and the room sends no pose snapshots; a live race shows them
let othersChoice = othersPref(() => localStorage), othersInRace = false;
const showingOthers = () => othersShown(othersChoice, othersInRace);
// at most two a second, the room's limit, and always the latest (review H-1)
const othersOut = latestSender((show) => { if (status === "on" && ws?.readyState === 1) ws.send(JSON.stringify({ t: "others", show })); });
function tellOthers(was) {
  const now = showingOthers();
  if (now === was) return;
  othersOut.set(now);
  emit({ type: "others" });
}
/** The visitor's choice from the Settings tab: "show" or "hide", kept on this device. */
export function setOthersPref(pref) {
  const was = showingOthers();
  othersChoice = pref === "hide" ? "hide" : "show";
  try { localStorage.setItem(OTHERS_KEY, othersChoice); } catch {}
  tellOthers(was);
}
/** Whether this visitor is in a live race (race-live.js): the other cars are shown for it whatever the choice. */
export function setOthersInRace(on) { const was = showingOthers(); othersInRace = !!on; tellOthers(was); }
export const othersChoiceNow = () => othersChoice;
let roomClock = new RoomClock(), renderClock = new RenderClock(); // the room's clock from the snapshots, and the one render delay

// ── Where someone is, in words ─────────────────────────────────────────
export function districtAt(x, z) {
  for (const d of Object.values(districts())) {
    if (d.plaza === false) continue;
    if (Math.hypot(x - d.centre[0], z - d.centre[1]) < d.radius + 3) return d.name;
  }
  // The track whose raceway it is (RealFi Raceway, The Lagoon); a hidden track is not named to a visitor it is hidden from
  const flags = visitorFlags();
  return shownTrackName(racewayOf(x, z), tracks(), flags) ?? "On the road";
}

// ── State for the HUD ──────────────────────────────────────────────────
export function peersState() {
  return {
    status, me, zone,
    online: me ? peers.size + 1 : 0, // everyone, in any zone (the room lists them all)
    zones: zoneCounts(),
    peers: [...peers.values()].map((p) => {
      const last = p.samples[p.samples.length - 1];
      return { id: p.id, name: p.name, colour: p.colour, zone: p.zone, design: p.design, district: last ? districtAt(last.x, last.z) : "Just arrived" };
    }),
  };
}
// The room's counts when it sent them (ok and n), else counted from the list (an old room, or stand-ins)
function zoneCounts() {
  if (roomZones) return { ...roomZones };
  const z = {};
  if (me) z[zone] = 1;
  for (const p of peers.values()) z[p.zone] = (z[p.zone] || 0) + 1;
  return z;
}
function keepZones(zs) {
  if (!zs || typeof zs !== "object") return;
  const z = {};
  for (const [k, v] of Object.entries(zs)) if (Number.isFinite(v) && v >= 0) z[zoneOf(k)] = (z[zoneOf(k)] || 0) + v;
  roomZones = z;
}
export const onPeers = (f) => listeners.add(f);
const emit = (event = null) => { const s = peersState(); listeners.forEach((f) => f(s, event)); };

// ── The room ───────────────────────────────────────────────────────────
function add(p) {
  if (!me || p.id === me.id || peers.has(p.id)) return;
  const now = performance.now();
  const samples = Number.isFinite(p.x) ? [{ at: now, x: p.x, z: p.z, h: p.h || 0, ...(p.l === 1 ? { l: 1 } : {}) }] : [];
  const design = peerDesign(p);
  preloadDesign(design); // fetched and parsed now, while the player is still far off, not in the frame it comes into view
  peers.set(p.id, { id: p.id, name: p.name, colour: p.colour, zone: zoneOf(p.zone), design, samples, lastSeen: now, car: null, building: null, pinned: false, parkedAt: null });
}
function disposeCar(p) {
  p.lv = null; // its level is decided afresh when it is next drawn (peerLevel: a first appearance)
  if (p.car) {
    hooks.scene?.remove(p.car.group);
    p.car.tag.dispose();
    p.car.mats.forEach((m) => m.dispose());
  }
  p.car = null;
  p.building = null;
  p.parkedAt = null;
}
// Only the room decides who has left (leave, a fresh ok, or our socket closing); a quiet spell parks the car, nothing more
function remove(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  disposeCar(p);
}
function clearAll() { for (const id of [...peers.keys()]) remove(id); }

function handle(m) {
  switch (m.t) {
    case "ok":
      me = { id: m.id, name: m.name, colour: m.colour };
      roomClock = new RoomClock(); renderClock = new RenderClock(); // a new socket: measured afresh
      status = "on"; everOn = true; attempt = 0;
      if (loadRoom) { loadOk = true; loadFails = 0; import("./load-room.js").then((x) => x.showLoadRoom()).catch(() => {}); } // only once the load room let us in
      clearAll();
      roomZones = null; keepZones(m.zones);
      (Array.isArray(m.peers) ? m.peers : []).forEach(add);
      emit({ type: "on" });
      ping(); // the server clock, for race countdowns
      if (m.race) emit({ type: "race", m: { t: "race.sync", ...m.race } }); // a race already on when we arrived
      break;
    case "join": add(m); emit({ type: "join", name: m.name, zone: zoneOf(m.zone) }); break;
    case "n": keepZones(m.zones); emit({ type: "n" }); break;
    case "leave": remove(m.id); emit({ type: "leave" }); break;
    case "roster": { // joins and leaves gathered by the room, once per flush (peers-math.js rosterLists)
      const { join, leave } = rosterLists(m, me?.id ?? null);
      join.forEach(add); leave.forEach(remove);
      if (join.length === 1) emit({ type: "join", name: join[0].name, zone: zoneOf(join[0].zone) }); // one arrival: its note, as before
      else if (join.length || leave.length) emit({ type: join.length ? "joins" : "leave" });
      break;
    }
    case "rename": { const p = peers.get(m.id); if (p) { p.name = m.name; p.car?.tag.redraw(); emit({ type: "rename" }); } break; }
    case "named": if (me) { me.name = m.name; emit({ type: "named", name: m.name, reason: m.reason, asked: m.asked }); } break; // the typed name stays in storage; the room's rendering ("Aveli (2)") is shown, not kept
    case "s": { const t = performance.now(); roomClock.observe(m.now, t); takeSnapshot(peers, m, zone, t, roomClock.offset(), renderClock); break; } // each pose timed by the room clock, read from the snapshots themselves (peers-math.js RoomClock)
    case "record": emit({ type: "record", name: String(m.name ?? "").slice(0, 20), ms: Number(m.ms), track: m.track, trackName: typeof m.trackName === "string" ? m.trackName.slice(0, 40) : null }); break; // a new #1 on a track
    case "emote": emit({ type: "emote", id: String(m.id), e: Number(m.e) }); break; // someone waved (emote.js draws it)
    case "err": if (m.error === "dup") dupSeen = true; emit({ type: "err", error: m.error, why: typeof m.why === "string" ? m.why : undefined }); break;
    case "pong": { pings = pingSample(pings, { sentAt: Number(m.echo), receivedAt: performance.now(), serverNow: Number(m.now) }); offset = clockOffset(pings); lastPong = { now: Number(m.now), at: performance.now() }; break; }
    default: if (typeof m.t === "string" && m.t.startsWith("race.")) emit({ type: "race", m }); break;
  }
}

function connect() {
  if (ws || injected || !enabled) return;
  status = everOn ? "offline" : "connecting";
  connects++;
  loadOk = false;
  emit({ type: "connecting" });
  let sock;
  try { sock = hooks.socket ? hooks.socket(url) : new WebSocket(url); } catch (err) { console.warn("[eco] peers", err); return scheduleRetry(); }
  ws = sock;
  sock.addEventListener("open", () => {
    const device = safeDevice(deviceToken, () => localStorage); // blocked storage: no device field, hi still goes out
    othersOut.reset(showingOthers()); lastPong = null; // a new socket is a new player to the room: its state is in this hi, its loop untimed
    sock.send(JSON.stringify(hiMessage({ name: read(NAME_KEY), zone, owner: read(OWNER_KEY), device, car: hooks.car?.design, others: showingOthers() })));
  });
  sock.addEventListener("message", (e) => {
    for (const line of String(e.data).split("\n")) {
      if (!line) continue;
      try { handle(JSON.parse(line)); } catch (err) { console.warn("[eco] peers frame", err); }
    }
  });
  sock.addEventListener("close", (e) => {
    if (ws !== sock) return;
    ws = null;
    closed(e.code, e.reason);
  });
  sock.addEventListener("error", () => {}); // close follows
}
// The socket is gone. A duplicate close (this device opened the world in another tab, and the room keeps the newer
// one) is final: reconnecting would close the other tab, which would reconnect and close this one, for ever.
function closed(code, reason) {
  clearAll();
  roomZones = null;
  if ((code === 4001 && reason === "dup") || dupSeen) {
    dupSeen = false;
    status = "dup";
    if (retry) { clearTimeout(retry); retry = null; }
    emit({ type: "dup" });
    return;
  }
  const lr = loadRoomClose({ load: loadRoom, gotOk: loadOk, fails: loadFails });
  loadFails = lr.fails;
  if (lr.refused) { // the load room's key was refused (or the room is closed): stop here, never the main room
    try { sessionStorage.removeItem(LOAD_KEY_STORE); } catch {}
    status = "off";
    if (retry) { clearTimeout(retry); retry = null; }
    emit({ type: "off" });
    import("./load-room.js").then((x) => x.showLoadRefused()).catch(() => {});
    return;
  }
  if (status === "on" || everOn) status = "offline";
  emit({ type: "offline" });
  scheduleRetry();
}
function scheduleRetry() {
  if (retry) return;
  retry = setTimeout(() => { retry = null; connect(); }, backoff(attempt++));
}

// ── Live races ride the same socket: race.* messages out and in, and a server clock from the pings ──
let racers = new Set(), pings = [], offset = 0, lastPing = -Infinity, lastPong = null;
const PING_MS = 10_000;
function ping() {
  if (!ws || ws.readyState !== 1) return;
  lastPing = performance.now();
  ws.send(JSON.stringify(pingMessage(lastPing, lastPong, lastPing)));
}
/** Server time now (ms, the room's Date.now()); the wall clock until the first pong has answered. */
export const serverNow = () => (pings.length ? performance.now() + offset : Date.now());
export const clockReady = () => pings.length > 0;
export function sendRace(m) {
  if (status !== "on" || !ws || ws.readyState !== 1) return false;
  ws.send(JSON.stringify(m));
  return true;
}
/** The cars in a live race are drawn at 70 % on the track so the apex shows through the one ahead. */
export function setRacers(ids) {
  racers = new Set(ids);
  const now = performance.now();
  for (const p of peers.values()) if (p.car) fade(p, peerQuiet(p, now));
}

let heartbeat = null;
export function initPeers({ scene, car, renderer, camera, tierName, enabled: on = true, wsUrl, socket, spray, zone: z = "hub" }) {
  hooks = { scene, car, renderer, camera, tierName: tierName || (() => "high"), socket, spray };
  zone = zoneOf(z);
  enabled = on;
  if (!enabled) { status = "off"; emit({ type: "off" }); return; }
  // The load room (peers-math.js socketPlan): ?room=load with #lk=<key>, or the key this tab already holds. The key is kept for the
  // tab and taken out of the address bar; the line saying which room this is shows once the load room's ok arrives
  let held = null;
  try { held = sessionStorage.getItem(LOAD_KEY_STORE); } catch {}
  const plan = socketPlan(location, held, wsUrl);
  if (plan.load) {
    loadRoom = true;
    try { sessionStorage.setItem(LOAD_KEY_STORE, plan.load.key); } catch { /* storage blocked: this page load only */ }
    if (plan.load.hash !== null) { try { history.replaceState(history.state, "", location.pathname + location.search + plan.load.hash); } catch {} }
  }
  // Ben's owner token can arrive as #owner=… (easier than a console on a phone); it's stored and the hash is cleared
  const tok = new URLSearchParams(location.hash.slice(1)).get("owner");
  if (tok) { write(OWNER_KEY, tok); history.replaceState(null, "", location.pathname + location.search); }
  // The frame loop stops while a sheet is open or the tab is hidden; the room must still hear from us once a second or
  // everyone else puts our car away. Browsers slow background timers to about once a second, which is exactly this rate.
  if (!heartbeat) heartbeat = setInterval(() => { if (hooks.car?.s && performance.now() - lastSent >= IDLE_MS) sendPose(hooks.car.s, false, performance.now()); if (performance.now() - lastPing >= PING_MS) ping(); }, IDLE_MS);
  url = plan.url;
  connect();
}

// ── Our pose, out ──────────────────────────────────────────────────────
export function sendPose(s, jumped, now) {
  if (status !== "on" || !ws || ws.readyState !== 1) return;
  if (!jumped && now - lastSent < nextSendDelay(s.speed)) return;
  lastSent = now;
  const m = { t: "p", x: round1(s.x), z: round1(s.z), h: round2(s.heading), s: round1(Math.min(40, Math.abs(s.speed))) };
  if (jumped) m.j = 1;
  if (s.level === 1) m.l = 1; // on a bridge deck; left out on level 0, so almost every pose is the size it always was
  ws.send(JSON.stringify(m));
}

/** An emote (0 to 4) to everyone in the room. */
export function sendEmote(e) {
  if (status === "on" && ws?.readyState === 1) ws.send(JSON.stringify({ t: "emote", e }));
}
/** A peer's car group, when it is built (for a bubble over it). */
export const peerCars = () => peers.values(); // the look's contact shade follows them (look.js)
export const peerGroup = (id) => peers.get(id)?.car?.group ?? null;

export function setPeerName(name) {
  const n = String(name || "").trim();
  if (!n) return;
  write(NAME_KEY, n); // used by the next hi even if the room is away
  const owner = read(OWNER_KEY);
  if (status === "on" && ws?.readyState === 1) ws.send(JSON.stringify({ t: "name", name: n, ...(owner ? { owner } : {}) }));
}

// ── Their cars, in ─────────────────────────────────────────────────────
const colourOf = (hex) => parseInt(String(hex).replace("#", ""), 16);
const CAR_RETRY_MS = 5000; // after a failed model load, wait this long before the next try
function buildCar(p) {
  if (p.building) return p.building;
  if (p.retryAt && performance.now() < p.retryAt) return null;
  const job = (async () => {
    await hooks.car?.ready;
    if (peers.get(p.id) !== p || p.building !== job) return; // left, or put away, while the model loaded
    let body;
    // The design it sent the room, else its id's (an old page); the original car if that model won't load. If even the
    // original fails, no car this time: the job is cleared so a later tick tries again (the loader drops the failure)
    try { body = await bodyWithFallback((i) => designBody(i, colourOf(p.colour)), p.design); } catch (err) { console.warn("[eco] peer car", err); if (p.building === job) { p.building = null; p.retryAt = performance.now() + CAR_RETRY_MS; } return; }
    if (peers.get(p.id) !== p || p.building !== job) return;
    const group = markLive(new THREE.Group(), true); // drives about: the whole car stays automatic (freeze.js)
    const mats = [];
    const paint = carPaint(colourOf(p.colour));
    const low = hooks.tierName() === "low";
    body.traverse((o) => {
      if (!o.isMesh) return;
      const m = (o.material?.userData?.accent || o.material?.name === "Accent" ? paint : o.material).clone(); // own copy, so this car can fade alone
      o.material = m;
      mats.push(m);
      o.castShadow = !low;
      o.receiveShadow = false;
    });
    group.add(body);
    const tag = nameTag(() => p.name, { colour: colourOf(p.colour) });
    group.add(tag.sprite);
    group.visible = false;
    // Compile its programs off the drawn frame (a no-op when they are cached), then add it
    if (hooks.renderer?.compileAsync && hooks.camera && hooks.scene) { try { await hooks.renderer.compileAsync(group, hooks.camera, hooks.scene); } catch {} }
    if (peers.get(p.id) !== p || p.building !== job) return;
    hooks.scene?.add(group);
    p.car = { group, tag, mats, opacity: 1 };
  })();
  p.building = job;
  return job;
}

// Out of the drawn set (too far, over the cap, or quiet too long): hide the car, and after a while let it go. Its deck level
// latch goes too: unseen, it may have driven anywhere, so it comes back as a first appearance (level 0 on a footprint unless
// its pose carries l: 1)
function park(p, now) {
  p.lv = null;
  if (!p.car) { p.building = null; return; }
  p.car.group.visible = false;
  p.parkedAt ??= now;
  if (now - p.parkedAt > PARK_MS) disposeCar(p);
}

function fade(p, quiet) {
  if (!p.car) return;
  const o = opacityFor(quiet, racers.has(p.id));
  if (p.car.opacity === o) return;
  p.car.opacity = o;
  for (const m of p.car.mats) { m.transparent = o < 1; m.opacity = o; m.needsUpdate = true; }
}

let rank = 0, drawn = new Set(), lastTick = null;
const TERRAIN = { deckAt, bankLevel }; // peerLevel's lookups
export function peersTick(dt, camPos) {
  if (!peers.size) return;
  const now = performance.now();
  // Back from a hidden tab or a sleep: what the clocks measured before is stale. They settle again from fresh snapshots; the
  // delay itself does not jump (peers-math.js RenderClock.reset)
  if (resumed(lastTick, now)) { roomClock = new RoomClock(); renderClock.reset(now); }
  lastTick = now;
  // Who could be drawn: a known pose, not gone quiet, within range of the camera. Every car is drawn the same time behind,
  // set by how late samples arrive (peers-math.js RenderClock: slewed, at least the old 150 ms rule, at most 600 ms)
  renderClock.delay(now); // the shared delay moves once a frame; each car is drawn at it or at its own old rule if longer
  if (!showingOthers()) { for (const p of peers.values()) park(p, now); return; } // hidden: no cars, labels, spray or bubbles over them
  const cands = [];
  for (const p of peers.values()) {
    if (p.zone !== zone) { park(p, now); continue; } // listed and counted, but driving somewhere else
    const gone = peerGone(p, now); // also a car the crowded room stopped sending, after a short fade (peers-math.js)
    const rt = peerRenderTime(p, now, renderClock);
    const pose = gone ? null : drawPose(p, rt, dt * 1000); // eases in a late sample's correction (peers-math.js)
    if (!pose || Math.hypot(pose.x - camPos.x, pose.z - camPos.z) > DRAW_RANGE) { park(p, now); continue; }
    cands.push({ p, x: pose.x, z: pose.z, h: pose.h, rt });
  }
  // The nearest few of them, re-ranked once a second or so; cars are built only for these and put away otherwise
  if ((rank++ % 60) === 0) drawn = new Set(pickDrawn(cands, camPos, DRAW_CAP[hooks.tierName()] ?? 24).map((e) => e.p.id));
  for (const { p, x, z, h, rt } of cands) {
    if (!drawn.has(p.id)) { park(p, now); continue; }
    if (!p.car) { buildCar(p); continue; }
    p.parkedAt = null;
    p.car.group.visible = true;
    // At a bridge deck, the level it is on (peers-math.js peerLevel): what its poses say, else the one it came on with. Not
    // handled: a drawn position slipping off the deck's side mid-span (re-entry from beside reads as level 0), which the
    // parapets make unreachable for a real car
    const g = groundHeight(x, z, decks.length ? peerLevel(p.lv ||= { level: 0, on: false, x: 0, z: 0, seen: false }, x, z, sentLevel(p.samples, rt), p.fly, TERRAIN) : undefined);
    p.fly ||= { y: g, vy: 0, air: false };
    p.car.ground = g;
    p.car.group.position.set(x, flyY(p.fly, g, dt), z); // off a ramp the car flies rather than snapping to the ground
    p.car.group.rotation.y = h;
    // In the river: spray from this viewer's own emitter, worked out from the pose we already have (no new messages)
    if (hooks.spray && onWater(x, z)) { const moved = p.sprayPos ? Math.hypot(x - p.sprayPos.x, z - p.sprayPos.z) : 1; if (sprayDue(p, now, moved)) hooks.spray(x, z, h, 0.6); }
    p.sprayPos = { x, z };
    fade(p, peerQuiet(p, now));
  }
}

// ── Test hook ──────────────────────────────────────────────────────────
// Stand a few visitors in the world without a room (null takes them away again)
// Move a stood-in visitor (clips): one more pose sample, as if the room had sent it
export function movePeer(id, x, z, h, l) {
  const p = peers.get(id);
  if (!p) return;
  const now = performance.now();
  p.samples.push({ at: now, x, z, h, ...(l === 1 ? { l: 1 } : {}) }); // l: 1 as a pose on a bridge deck carries it
  if (p.samples.length > 12) p.samples.shift();
  p.lastSeen = now;
}
export function injectPeers(list) {
  if (!list) {
    injected = false;
    clearAll();
    if (!ws) { status = everOn ? "offline" : "off"; connect(); }
    emit({ type: "inject" });
    return;
  }
  injected = true;
  if (ws) { const s = ws; ws = null; s.close(); }
  clearAll();
  roomZones = null;
  me = me || { id: "me", name: read(NAME_KEY) || "You", colour: "#22c55e" };
  status = "on";
  for (const p of list) { add(p); const q = peers.get(p.id); if (q) q.pinned = true; }
  drawn = new Set();
  rank = 0; // re-rank on the next tick so the stand-ins are drawn at once
  emit({ type: "inject" });
}

/** Connect attempts so far (the smoke checks a duplicate close makes none). */
export const peersConnects = () => connects;
/** Simulate the room closing our socket (code, reason), stand-ins or not: the same path a real close takes. */
export function closePeers(code, reason = "") {
  injected = false;
  if (ws) { const s = ws; ws = null; s.close(); }
  closed(code, reason);
}
