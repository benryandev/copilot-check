// The arithmetic of the multiplayer client, kept free of three.js and the DOM so it can be tested in Node.
import { parseCar } from "./car-design.js";
import { nextLevel } from "./car-math.js";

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
const TURN_MAX = 4; // rad/s, the most dead reckoning turns (a car at full lock turns about 2) (review M-3)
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
    // Carry on as it was going: its velocity, turning at its heading rate along an arc (13 Nov 2026: position alone with the
    // heading held still, then a snap when the late sample landed, was the jitter the owner saw)
    const tau = Math.min(EXTRAP_MS, t - last.at) / 1000, g = gap / 1000;
    let vx = (last.x - prev.x) / g, vz = (last.z - prev.z) / g;
    if (Number.isFinite(last.s)) { // its own speed along its heading, the way it was going: steadier than a chord between two stamps
      const fx = -Math.sin(last.h), fz = -Math.cos(last.h), sg = fx * vx + fz * vz < 0 ? -1 : 1;
      vx = sg * last.s * fx; vz = sg * last.s * fz;
    }
    let dh = last.h - prev.h; if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI;
    const w = Math.max(-TURN_MAX, Math.min(TURN_MAX, dh / g)), th = w * tau; // capped: two close samples across a spin or a reset are not a rate
    // the velocity rotated with the heading (forward = (-sin h, -cos h), so a turn of a rotates (a, b) to (a cos + b sin, b cos - a sin)), integrated
    const S = Math.abs(th) < 1e-6 ? tau : Math.sin(th) / w, C = Math.abs(th) < 1e-6 ? 0 : (1 - Math.cos(th)) / w;
    return { x: last.x + vx * S + vz * C, z: last.z + vz * S - vx * C, h: last.h + th };
  }
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    if (t >= a.at && t < b.at) return Number.isFinite(a.s) && Number.isFinite(b.s) ? hermite(samples, i, t) : interp(a, b, (t - a.at) / (b.at - a.at));
  }
  return pick(last);
}

const wrapPi = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
/** Between samples i and i+1 when both carry their speed (the drawPose path, 13 Nov 2026): a cubic through both positions whose
 * velocity at each end is the same on both sides of it, so the drawn velocity never jumps where one segment meets the next. The heading turns evenly between the two samples (a curve
 * there measured worse: its rate changed a little on every frame). */
function hermite(samples, i, t) {
  const a = samples[i], b = samples[i + 1], T = b.at - a.at, u = (t - a.at) / T;
  const cx = b.x - a.x, cz = b.z - a.z;
  // Each end's velocity from its neighbours' positions (Catmull-Rom), else the chord: the sent speed and heading are rounded to
  // 0.1 m/s and 0.01 rad and made the curve wiggle a little on every frame (local replays, 13 Nov 2026); positions also follow a
  // car sliding sideways, which a tangent along the heading did not (review M-4)
  const vel = (k) => { const p = samples[k - 1], n = samples[k + 1]; if (!p || !n || !(n.at > p.at)) return [cx, cz]; const d = n.at - p.at; return [(n.x - p.x) * T / d, (n.z - p.z) * T / d]; };
  const [ax, az] = vel(i), [bx, bz] = vel(i + 1);
  const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  return { x: h00 * a.x + h10 * ax + h01 * b.x + h11 * bx, z: h00 * a.z + h10 * az + h01 * b.z + h11 * bz, h: a.h + wrapPi(b.h - a.h) * u };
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
export function takeSnapshot(peers, m, zone, now, offset = null, clock = null) {
  const timed = Number.isFinite(offset) && Number.isFinite(m.now);
  for (const [id, x, z, h, sp, j, l, age] of m.p || []) {
    const p = peers.get(id);
    if (!p || p.zone !== zone) continue; // the room sends only my zone; an old room sends everyone, all in the hub
    let at = timed && Number.isFinite(age) ? Math.min(now, Math.max(now - STAMP_BACK_MS, m.now - age - offset)) : now;
    const last = p.samples[p.samples.length - 1];
    const sample = { at, x, z, h };
    if (Number.isFinite(sp) && clock) sample.s = sp; // its speed, for the smooth curve between samples (drawPose's path only)
    if (l === 1) sample.l = 1; // on a bridge deck (a seventh field, only from a page that knows decks)
    if (j || p.away) { p.samples = [sample]; p.fly = null; p.lv = null; p.away = false; p.awayAt = null; p.pre = null; p.corr = null; } // a teleport, or back in range: snap, don't slide across the map
    else {
      if (!p.pre) p.pre = p.samples.map((q) => ({ ...q })); // what this car was drawn from before, so drawPose can ease the change in
      if (clock && last && at > last.at && Number.isFinite(sp) && sp > 0.5) clock.gap(at - last.at); // moving samples only: a parked car's 1 Hz heartbeat must not set everyone's delay
      // In time order: a pose that cannot land after the last sample (stamps clamped together after a stalled page, a moved
      // offset, queued snapshots handled in one millisecond) replaces the last, the newer position at the last's time. Never a
      // sample 1 ms after it (poseAt's dead reckoning would run off), and never its arrival time (after a stall that is late)
      if (last && sample.at <= last.at) { sample.at = last.at; p.samples[p.samples.length - 1] = sample; }
      else { p.samples.push(sample); if (p.samples.length > 12) p.samples.shift(); }
    }
    p.lastSeen = now;
    if (clock && timed && Number.isFinite(age)) clock.lateness(now - at, now); // how far behind this page the newest pose is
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

// ── Smooth drawing (13 Nov 2026, second attempt; qa/smooth-sim.mjs measures it) ─────────────────────────────────────────────
// Stamping a pose at its own time puts the newest sample in the past by its lateness (the wait in the room, the trip down and
// jitter), so a fixed 150 ms delay drew past the newest sample on a third of frames. The render delay now follows measured
// lateness, the room's clock comes from the snapshots themselves, and a late sample is eased in rather than snapped.
export const SLEW_MS_PER_S = 5; // the render delay falls at most this many ms per second
export const DELAY_START_MS = 250; // the render delay before any lateness is measured (the Cloudflare run at 250 needs about this)
export const LATE_WINDOW_MS = 4000; // lateness and gaps over this long
export const LATE_PCT = 0.99; // the share of samples the delay covers
export const GAP_PCT = 0.5; // and the gap to the next sample it allows for
// It rises faster than it falls (13 Nov 2026, the Cloudflare capture): at 5 ms/s it could not follow a crowd arriving
export const SLEW_UP_MS_PER_S = 40;
const slew = (cur, target, dtMs, up = SLEW_MS_PER_S) => { const dt = Math.max(0, dtMs) / 1000; return cur + Math.max(-SLEW_MS_PER_S * dt, Math.min(up * dt, target - cur)); };

/** The room's clock in this page's, per snapshot: offset = the snapshot's room `now` minus its arrival, so a sample is stamped at
 * its snapshot's arrival less its age. The room's own clock is not trusted as a clock: on the Cloudflare capture of 13 Nov 2026
 * it ran up to 600 ms behind real time at 250 drivers while pings still took 50 ms (Date.now() in a busy Durable Object), and
 * a map kept from the luckiest snapshot over 10 s, slewed at 5 ms/s, put every stamp 500 ms early: the page dead-reckoned on a
 * third of frames. Only `age`, a short interval in that clock, is used; the trip down stays in the stamp, as it did on arrival. */
export class RoomClock {
  constructor() { this.value = null; }
  observe(roomNow, arrival) { if (Number.isFinite(roomNow) && Number.isFinite(arrival)) this.value = roomNow - arrival; }
  offset() { return this.value; }
}

export const LATE_CAP = 2048; // lateness values kept: a ring, so a hidden tab's snapshots cost nothing on return (review C-1)
export const RESUME_MS = 2000; // frames this far apart: the tab was hidden or asleep, and what was measured is not trusted
/** Whether a frame at `now` follows the last one (`last`) after a gap long enough that the clocks must settle again. */
export const resumed = (last, now) => last != null && now - last > RESUME_MS;
const MOVING_GAP_MS = 500; // a gap longer than this is a parked car's heartbeat or a pause: it does not set the delay (review I-1)

/** One render delay for every car, so they stay consistent with each other: the larger of the old rule (1.3 × the median gap
 * between moving samples, at least DELAY_MS) and the LATE_PCT share of recent lateness plus the median gap, capped at 600 ms. It
 * starts at DELAY_START_MS and moves at most SLEW_MS_PER_S, so the render clock never jumps. Lateness is a ring of LATE_CAP
 * values pruned by age as it is written; gaps are a ring of 200; neither grows while the tab is hidden. */
export class RenderClock {
  constructor() { this.cur = DELAY_START_MS; this.target = DELAY_START_MS; this.at = null; this.targetAt = -Infinity; this.clear(); }
  clear() { this.lt = new Float64Array(LATE_CAP); this.lv = new Float64Array(LATE_CAP); this.ln = 0; this.lh = 0; this.gv = new Float64Array(200); this.gn = 0; this.gh = 0; }
  /** Forget what was measured (a tab back from hidden, a sleep): the delay itself stays where it is and settles again. */
  reset(now) { this.clear(); this.at = now; this.targetAt = -Infinity; }
  lateCount() { return this.ln; }
  lateness(ms, now) {
    while (this.ln && this.lt[(this.lh - this.ln + LATE_CAP) % LATE_CAP] < now - LATE_WINDOW_MS) this.ln--; // the oldest, by age
    this.lt[this.lh] = now; this.lv[this.lh] = ms; this.lh = (this.lh + 1) % LATE_CAP; if (this.ln < LATE_CAP) this.ln++;
  }
  gap(ms) { if (!(ms > 0 && ms <= MOVING_GAP_MS)) return; this.gv[this.gh] = ms; this.gh = (this.gh + 1) % 200; if (this.gn < 200) this.gn++; }
  delay(now) {
    if (now - this.targetAt >= 250) { // the target is worked out four times a second
      this.targetAt = now;
      const late = [];
      for (let k = 0; k < this.ln; k++) { const i = (this.lh - 1 - k + LATE_CAP) % LATE_CAP; if (this.lt[i] < now - LATE_WINDOW_MS) break; late.push(this.lv[i]); }
      if (this.gn >= 3) { // an older room sends no ages: no lateness, and the old rule alone
        const q = (xs, f) => { const v = Float64Array.from(xs).sort(); return v[Math.min(v.length - 1, Math.floor(f * v.length))]; };
        const gaps = this.gv.subarray(0, this.gn), gap = q(gaps, 0.5), lateNeed = late.length >= 10 ? q(late, LATE_PCT) + q(gaps, GAP_PCT) : 0;
        this.target = Math.min(600, Math.max(DELAY_MS, Math.round(gap * 1.3), lateNeed));
      }
    }
    this.cur = this.at === null ? this.cur : slew(this.cur, this.target, now - this.at, SLEW_UP_MS_PER_S);
    this.at = now;
    return this.cur;
  }
}

/** When to draw peer `p` at `now`: the shared delay, or the car's own old rule (1.3 × its median gap, at least 150 ms) if that is
 * longer, so a car whose samples come sparsely (a bad link, a stalled sender) is not dead-reckoned through every gap. */
export const peerRenderTime = (p, now, clock) => now - Math.max(clock.delay(now), renderDelay(p.samples));

export const EASE_MS = 300; // a correction when a late sample lands dies away over a few times this
const EASE_MAX_M = 8; // a bigger change than this is a real jump: drawn at once
const VEL_DT = 5; // ms, for a velocity by finite difference
const angle = (d) => (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d);
/** A peer's drawn pose at render time `rt`, `dt` ms after the last frame: poseAt, plus a correction that dies away. When the
 * samples changed since the last frame (takeSnapshot kept the old ones in `p.pre`), where the car was being drawn and how it
 * was moving are both kept: the difference in position and in velocity becomes a critically damped offset, (a + b·e)·exp(-e/τ),
 * so neither the position nor the velocity jumps when a late sample lands. Heading likewise. */
export function drawPose(p, rt, dt) {
  const raw = poseAt(p.samples, rt);
  if (!raw) return null;
  const c = p.corr;
  if (c) c.e += Math.max(0, dt);
  if (p.pre) {
    const pre = p.pre;
    p.pre = null;
    const old = pre.length ? poseAt(pre, rt) : null, old0 = pre.length ? poseAt(pre, rt - VEL_DT) : null, raw0 = poseAt(p.samples, rt - VEL_DT);
    if (old && old0 && raw0) {
      const k = c ? Math.exp(-c.e / EASE_MS) : 0;
      const val = (a, b) => (c ? (a + b * c.e) * k : 0), der = (a, b) => (c ? (b - (a + b * c.e) / EASE_MS) * k : 0);
      const V = { x: val(c?.x0, c?.x1) + old.x - raw.x, z: val(c?.z0, c?.z1) + old.z - raw.z, h: val(c?.h0, c?.h1) + angle(old.h - raw.h) };
      const D = { x: der(c?.x0, c?.x1) + ((old.x - old0.x) - (raw.x - raw0.x)) / VEL_DT, z: der(c?.z0, c?.z1) + ((old.z - old0.z) - (raw.z - raw0.z)) / VEL_DT,
        h: der(c?.h0, c?.h1) };
      p.corr = Math.hypot(V.x, V.z) < EASE_MAX_M ? { e: 0, x0: V.x, x1: D.x + V.x / EASE_MS, z0: V.z, z1: D.z + V.z / EASE_MS, h0: V.h, h1: D.h + V.h / EASE_MS } : null;
    }
  }
  const q = p.corr;
  if (!q) return raw;
  if (q.e > 8 * EASE_MS) { p.corr = null; return raw; }
  const k = Math.exp(-q.e / EASE_MS);
  return { x: raw.x + (q.x0 + q.x1 * q.e) * k, z: raw.z + (q.z0 + q.z1 * q.e) * k, h: raw.h + (q.h0 + q.h1 * q.e) * k };
}

/** The joins and leaves in a roster frame (the room gathers them once per flush for a page that says batch): { join: [views
 * with an id], leave: [ids] }, anything malformed left out. */
export function rosterLists(m, meId = null) {
  // this page's own id is left out (review RF-I2: a room that named the joiner made the page say it had just arrived)
  const join = Array.isArray(m?.join) ? m.join.filter((p) => p && typeof p === "object" && typeof p.id === "string" && p.id !== meId) : [];
  const leave = Array.isArray(m?.leave) ? m.leave.filter((id) => typeof id === "string") : [];
  return { join, leave };
}

// ── Other drivers: Show or Hide, kept per device (13 Nov 2026) ──
export const OTHERS_KEY = "eco-others";
/** The saved choice: "hide" only when saved so, else "show" (the default, and with storage blocked). */
export function othersPref(getStore) {
  try { return getStore()?.getItem(OTHERS_KEY) === "hide" ? "hide" : "show"; } catch { return "show"; }
}
/** Whether other cars are drawn: unless hidden, and always while this visitor is in a live race (it needs them). */
export const othersShown = (pref, inRace) => pref !== "hide" || !!inRace;
/** Sends a state at most once per `gapMs` and always the latest one (review H-1: three quick toggles must leave the page and the
 * room agreeing). `reset(v)` records what the room already has (the hi). `now` and `later` are test seams. */
export function latestSender(send, { gapMs = 500, now = () => performance.now(), later = (f, ms) => setTimeout(f, ms) } = {}) {
  let lastAt = -Infinity, sent, want, timer = false;
  const go = () => { timer = false; if (want === sent) return; lastAt = now(); sent = want; send(want); };
  return {
    set(v) { want = v; if (timer) return; const wait = lastAt + gapMs - now(); if (wait <= 0) go(); else { timer = true; later(go, wait); } },
    reset(v) { sent = want = v; },
  };
}
/** A ping: `echo` for the page's own clock estimate, and once a pong has come, that pong's room time (`back`) and how long the
 * page held it (`held`, ms), so the room can time the round trip on its own clock (a race's allowance, round two). */
export function pingMessage(echo, lastPong, nowMs) {
  return lastPong ? { t: "ping", echo, back: lastPong.now, held: Math.max(0, Math.round(nowMs - lastPong.at)) } : { t: "ping", echo };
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
export function hiMessage({ name, zone, owner, device, car, others = true }) {
  const c = parseCar(car); // the design we drive (car-design.js); none is no field
  // raceTracks: this page sends race.open with its track and can drive to a race on any track (the room sends a race off
  // RealFi only to pages that say so)
  // near: this page puts away the cars a crowded room names in a snapshot's o, so the room may send it only its nearest (13 Nov 2026)
  // batch: this page reads the room's roster frame, so joins and leaves come gathered once per flush (13 Nov 2026)
  // others: false when this visitor hides other drivers: the room then sends no pose snapshots (13 Nov 2026)
  return { t: 'hi', v: 1, name: name || undefined, zone, ...(device ? { device } : {}), ...(owner ? { owner } : {}), ...(c !== null ? { car: c } : {}), raceTracks: true, near: true, batch: true, ...(others === false ? { others: false } : {}) };
}
