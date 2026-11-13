// Frozen copy of ecosystem/js/peers-math.js at 4fee4e9 (the page live after the pose-time stamping deploy, 13 Nov 2026), for qa/smooth-sim.mjs's comparison. Do not edit.
// The arithmetic of the multiplayer client, kept free of three.js and the DOM so it can be tested in Node.
import { parseCar } from "../../ecosystem/js/car-design.js";
import { nextLevel } from "../../ecosystem/js/car-math.js";

export const SEND_MS = 100; // pose interval while moving (10 Hz)
export const IDLE_MS = 1000; // heartbeat while stopped
export const DELAY_MS = 150; // render other cars this far behind their latest pose, so 10 Hz looks smooth
export const QUIET_MS = 3000; // no pose for this long: the car fades and sits still
export const GONE_MS = 15000; // no pose for this long: the car is put away (the player stays listed until the room says they left)
export const AWAY_MS = 300; // a car the crowded room stops sending (named in o) fades this long, then is put away
export const PARK_MS = 10000; // a car out of the drawn set this long is disposed; it's rebuilt when needed
export const DRAW_CAP = { high: 24, medium: 24, phone: 12, low: 8 }; // nearest cars drawn, by quality tier
export const DRAW_RANGE = 250; // m from the camera, like the district culling
const MOVING = 0.05; // m/s

/** How long after the last pose the next one is due. */
export const nextSendDelay = (speed) => (Math.abs(speed) >= MOVING ? SEND_MS : IDLE_MS);

/** Blend two poses; the heading takes the short way round. */
export function interp(a, b, t) {
  let dh = b.h - a.h;
  if (dh > Math.PI) dh -= 2 * Math.PI;
  else if (dh < -Math.PI) dh += 2 * Math.PI;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + dh * t };
}

/** The pose at time `t` from samples sorted by `at`: held before the first and after the last, blended between. */
export const EXTRAP_MS = 250; // past the latest sample a car carries on along its last velocity this long, then holds
const EXTRAP_GAP_MAX = 500; // only from two samples this close in time (not a heartbeat after a stop)
const EXTRAP_GAP_MIN = 20; // and never from two this close: a velocity over a few ms runs off (13 Nov 2026, a stalled page's burst)
export function poseAt(samples, t) {
  if (!samples.length) return null;
  const pick = ({ x, z, h }) => ({ x, z, h });
  if (t <= samples[0].at) return pick(samples[0]);
  const last = samples[samples.length - 1];
  if (t >= last.at) {
    // Dead reckoning: a late sample (slow sender, lossy link) stalls the car otherwise, and the jump when it lands reads as lag
    const prev = samples.length > 1 ? samples[samples.length - 2] : null;
    const gap = prev ? last.at - prev.at : 0;
    if (!prev || gap < EXTRAP_GAP_MIN || gap > EXTRAP_GAP_MAX) return pick(last);
    const ahead = Math.min(EXTRAP_MS, t - last.at) / gap;
    return { x: last.x + (last.x - prev.x) * ahead, z: last.z + (last.z - prev.z) * ahead, h: last.h };
  }
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    if (t >= a.at && t < b.at) return interp(a, b, (t - a.at) / (b.at - a.at));
  }
  return pick(last);
}

// ── At a bridge deck ──────────────────────────────────────────────────────────────────────────────────────────────────────
// A pose carries `l: 1` while its car is on a deck (a page from before decks never sends it, and no page sends 0), and a sample
// keeps it as `l: 1`. The level to draw at the moment `t` the car is drawn: 1 when either sample about it carries it (onto
// the deck the later one does, off it the earlier), else 0.
export function sentLevel(samples, t) {
  const n = samples.length;
  if (!n) return 0;
  if (t <= samples[0].at) return samples[0].l === 1 ? 1 : 0;
  for (let i = 0; i < n - 1; i++) if (t < samples[i + 1].at) return samples[i].l === 1 || samples[i + 1].l === 1 ? 1 : 0;
  return samples[n - 1].l === 1 || (n > 1 && samples[n - 2].l === 1) ? 1 : 0; // held or carried on past the last
}

/** The level to draw another visitor's car on at (x, z), the way the player's own car latches it (car-math.js nextLevel): 0
 * off every footprint; on one, 1 when its poses say so (`sent`, sentLevel), else the level it came on with, kept while it
 * stays on: 1 when the frame before it was drawn on the upper half of an embankment (bankLevel) or level with the deck,
 * otherwise 0, and 0 when it is first drawn there. `lv` is the peer's latch { level, on, x, z, seen } (its drawn position
 * last frame), updated in place; `fly` its flyY state from the frame before (null before its first); `T` terrain.js's
 * { deckAt, bankLevel }. Only called in a world with decks. */
export function peerLevel(lv, x, z, sent, fly, T) {
  const dk = T.deckAt(x, z), wasOn = lv.seen && lv.on;
  let level = 0;
  if (dk) level = sent === 1 ? 1 : !lv.seen ? 0 : nextLevel({ level: lv.level, wasOn, on: true, y: fly ? fly.y : -Infinity, deckY: dk.deckY, air: fly ? fly.air : false, fromBank: !wasOn && T.bankLevel(lv.x, lv.z) === 1 });
  lv.level = level; lv.on = dk !== null; lv.x = x; lv.z = z; lv.seen = true;
  return level;
}

/** How far behind the latest sample to draw a car: 1.3 × the median gap between its recent samples, so a sender
 * at 10 Hz is drawn 150 ms behind and a sparse one further back where there is always a pose to blend to. */
export function renderDelay(samples, base = DELAY_MS, cap = 600) {
  if (samples.length < 3) return base;
  const gaps = [];
  for (let i = 1; i < samples.length; i++) gaps.push(samples[i].at - samples[i - 1].at);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return Math.max(base, Math.min(cap, Math.round(median * 1.3)));
}

/** The `cap` peers nearest the camera (each needs x, z), nearest first, ties in input order. */
export function pickDrawn(peers, cam, cap) {
  return peers
    .map((p, i) => ({ p, i, d: Math.hypot(p.x - cam.x, p.z - cam.z) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, cap)
    .map((e) => e.p);
}

/** How far back from its arrival a sample may be stamped, whatever the clock offset says. */
export const STAMP_BACK_MS = 500;
/** A snapshot `m` from the room into the peer records (`peers`: id → record), received at `now` (the page clock). Rows of my
 * zone add a sample (a teleport snaps). A sample is timed when its pose reached the room: the snapshot's `now` minus the row's
 * age (its eighth field, 13 Nov 2026), turned into the page clock with `offset` (server = page + offset, from the pings); until
 * there is an offset, or for a row from an older room, it is the arrival time. It is never later than arrival, never earlier
 * than arrival minus STAMP_BACK_MS, and always after the sample before it (else it replaces that sample). In a crowd the room sends each visitor only its
 * nearest movers and names in `m.o` the ones it stops sending: those are put away (`away`) rather than left frozen where they
 * were last heard, and a row for one starts it afresh, with no slide from the old place. */
export function takeSnapshot(peers, m, zone, now, offset = null) {
  const timed = Number.isFinite(offset) && Number.isFinite(m.now);
  for (const [id, x, z, h, , j, l, age] of m.p || []) {
    const p = peers.get(id);
    if (!p || p.zone !== zone) continue; // the room sends only my zone; an old room sends everyone, all in the hub
    let at = timed && Number.isFinite(age) ? Math.min(now, Math.max(now - STAMP_BACK_MS, m.now - age - offset)) : now;
    const last = p.samples[p.samples.length - 1];
    const sample = { at, x, z, h };
    if (l === 1) sample.l = 1; // on a bridge deck (a seventh field, only from a page that knows decks)
    if (j || p.away) { p.samples = [sample]; p.fly = null; p.lv = null; p.away = false; p.awayAt = null; } // a teleport, or back in range: snap, don't slide across the map
    else {
      // In time order: a pose that cannot land after the last sample (stamps clamped together after a stalled page, a moved
      // offset, queued snapshots handled in one millisecond) replaces the last, the newer position at the last's time. Never a
      // sample 1 ms after it (poseAt's dead reckoning would run off), and never its arrival time (after a stall that is late)
      if (last && sample.at <= last.at) { sample.at = last.at; p.samples[p.samples.length - 1] = sample; }
      else { p.samples.push(sample); if (p.samples.length > 12) p.samples.shift(); }
    }
    p.lastSeen = now;
  }
  for (const id of Array.isArray(m.o) ? m.o : []) { const p = peers.get(id); if (p && !p.away) { p.away = true; p.awayAt = now; } }
}
/** Whether a peer's car is put away at `now`: named in o over AWAY_MS ago, or no pose for GONE_MS (a pinned stand-in never). */
export const peerGone = (p, now) => (p.away && now - p.awayAt > AWAY_MS) || (!p.pinned && now - p.lastSeen > GONE_MS);
/** Whether a peer's car is drawn faded: named in o (on its way out), or no pose for QUIET_MS. */
export const peerQuiet = (p, now) => !!p.away || (!p.pinned && now - p.lastSeen > QUIET_MS);

// ── The load room (13 Nov 2026): a separate room in copilot-world for a crowd of test drivers, which no visitor sees. The owner watches it
// with ?room=load in the address and its key in the fragment (#lk=<16 hex>), kept for the tab like the organiser's key
// (race-post.js takeKey). Without both the page connects exactly as before. ──
export const LOAD_KEY_STORE = "eco-load-key";
const LOAD_KEY_RE = /^[0-9a-f]{16}$/;
/** The load room's key when the address asks for the room: { key, hash } with `hash` the fragment without `lk` (null when the
 * key came from the tab's storage, so there is nothing to take out of the address), or null. */
export function loadKey(search, hash, stored) {
  if (new URLSearchParams(String(search ?? "")).get("room") !== "load") return null;
  const parts = String(hash ?? "").replace(/^#/, "").split("&").filter(Boolean);
  const i = parts.findIndex((p) => p.startsWith("lk="));
  if (i >= 0 && LOAD_KEY_RE.test(parts[i].slice(3))) {
    const key = parts[i].slice(3);
    parts.splice(i, 1);
    return { key, hash: parts.length ? "#" + parts.join("&") : "" };
  }
  return typeof stored === "string" && LOAD_KEY_RE.test(stored) ? { key: stored, hash: null } : null;
}
export const WS_DEFAULT = "wss://copilot-world.benryan.workers.dev/ws";
/** Where the page's socket goes: { url, load }. `loc` is the page's location ({ hostname, search, hash }), `stored` the load key
 * this tab holds, `wsUrl` an address from the caller. ?ws= counts only on a local host. A plain address gives WS_DEFAULT and
 * no load room. */
export function socketPlan(loc, stored, wsUrl) {
  const local = ["localhost", "127.0.0.1"].includes(loc.hostname);
  const load = loadKey(loc.search, loc.hash, stored);
  const base = wsUrl || (local && new URLSearchParams(loc.search).get("ws")) || WS_DEFAULT;
  return { url: roomUrl(base, load?.key ?? null), load };
}
/** After the load room's socket closes: { fails, refused }. Closes with no ok in between count; at two the key is taken as
 * refused (the page stops, drops the key and says so; it never falls back to the main room). An ok resets the count. */
export function loadRoomClose({ load, gotOk, fails }) {
  if (!load) return { fails, refused: false };
  if (gotOk) return { fails: 0, refused: false };
  return { fails: fails + 1, refused: fails + 1 >= 2 };
}
/** The socket address: `base` as it is, or with the load room and its key added. */
export function roomUrl(base, key) {
  if (!key) return base;
  return `${base}${base.includes("?") ? "&" : "?"}room=load&key=${key}`;
}

/** Reconnect delay for the n-th attempt: the first anywhere from 0.5 to 3 s (`rnd` is a test seam), so a room restart does not
 * bring every page back in the same second; then 2 s doubling, capped at 30 s. */
export const backoff = (n, rnd = Math.random) => (n <= 0 ? Math.floor(500 + 2500 * rnd()) : Math.min(30000, 1000 * 2 ** n));

export const FLY_G = 30; // m/s², the car's gravity
export const GROUND_JUMP = 1.5; // a rise of more than this in one frame is the ground moving, not the car climbing
export const MAX_GROUND_VY = 15; // the steepest ramp at top speed gives about 7 m/s; nothing real is faster
/** Vertical motion for a car whose ground height is known each frame but not its height (other visitors, the
 * ghost): it rides the ground, and when the ground drops away faster than it can fall (a ramp's end) it flies on
 * under gravity until it meets the ground again. `st` is { y, vy, air }, updated in place; returns the y to draw. */
export function flyY(st, g, dt) {
  if (!(dt > 0)) { st.y = g; return g; }
  if (st.air) {
    st.vy -= FLY_G * dt;
    st.y += st.vy * dt;
    if (st.y <= g) { st.y = g; st.vy = 0; st.air = false; }
    return st.y;
  }
  // The ground rising under a car faster than any slope could carry it is the ground itself moving (a new Chart Ridge
  // series, a teleport): ride it with no momentum, or the next dip would launch the car with hundreds of m/s of vy
  if (g - st.y > GROUND_JUMP) { st.y = g; st.vy = 0; st.air = false; return g; }
  const vyGround = Math.max(-MAX_GROUND_VY, Math.min(MAX_GROUND_VY, (g - st.y) / dt));
  if (st.y - g > FLY_G * dt * dt * 2 && st.vy > 2) { st.air = true; st.y += st.vy * dt; } // the same rule as the car
  else { st.y = g; st.vy = vyGround; }
  return st.y;
}

/** Opacity of another car: quiet (no pose for a while) 0.4, a racer on the track 0.7, otherwise solid. */
export const opacityFor = (quiet, racer) => (quiet ? 0.4 : racer ? 0.7 : 1);
/** Keep the last `max` ping samples, newest last. */
export const pingSample = (samples, s, max = 5) => [...samples, s].slice(-max);

/** A remote car in the river throws spray from its viewer's side: at most every 60 ms, and only while it moves (metres since
 * the last look). Keeps the time on the peer record. */
export const SPRAY_MS = 60;
export function sprayDue(p, now, moved) {
  if (moved < 0.05) return false;
  if (p.sprayAt != null && now - p.sprayAt < SPRAY_MS) return false;
  p.sprayAt = now;
  return true;
}

/** The device token for `hi`, or null when storage is blocked: reading the storage global itself can throw, and a join must not depend on it. */
export function safeDevice(tokenFor, getStore) {
  try { return tokenFor(getStore()) || null; } catch { return null; }
}
/** The `hi` frame: no token means no `device` field, never no `hi`. */
export function hiMessage({ name, zone, owner, device, car }) {
  const c = parseCar(car); // the design we drive (car-design.js); none is no field
  // raceTracks: this page sends race.open with its track and can drive to a race on any track (the room sends a race off
  // RealFi only to pages that say so)
  // near: this page puts away the cars a crowded room names in a snapshot's o, so the room may send it only its nearest (13 Nov 2026)
  return { t: 'hi', v: 1, name: name || undefined, zone, ...(device ? { device } : {}), ...(owner ? { owner } : {}), ...(c !== null ? { car: c } : {}), raceTracks: true, near: true };
}
