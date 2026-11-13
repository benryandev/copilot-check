// Replays a real recording of what one page in the load room received (copilot-watch tools/load/world-record.mjs) through the
// page's drawing code, at the recorded arrival times, for three versions (13 Nov 2026):
//   morning  qa/fixtures/peers-math-morning.mjs (0975d21): samples stamped on arrival, render delay 1.3 × median gap (>= 150)
//   live     qa/fixtures/peers-math-live.mjs (4fee4e9): pose-time stamping through the ping offset (from the recorded pongs)
//   fix      ecosystem/js/peers-math.js: room clock from the stream, one slewed render delay, curve, turning dead reckoning, eased corrections
// with a 60 and a 120 fps frame clock, drawing the 24 nearest cars to the recorder (re-ranked every 60 frames, as the page does).
// It prints the smoothness table of qa/smooth-sim.mjs from real timing. Deterministic: same files, same table.
//   node qa/smooth-replay.mjs <recording.ndjson> [--truth <truth.ndjson>]
// The truth log (world-load --truth) is [room id, epoch ms, x, z, h, s, l] per pose sent; the recording's `ep` is the same epoch
// clock, so the drawn lag is measured against where each car truly was.
import { readFileSync } from "node:fs";
import * as morning from "./fixtures/peers-math-morning.mjs";
import * as live from "./fixtures/peers-math-live.mjs";
import * as fix from "../ecosystem/js/peers-math.js";
import { clockOffset } from "../ecosystem/js/race-live-math.js";

const VERSIONS = { morning, live, fix };
const pct = (xs, q) => { if (!xs.length) return NaN; const s = Float64Array.from(xs).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The largest value, NaN for none: a loop, since Math.max(...xs) overflows the stack on a long recording. */
export const maxOf = (xs) => { let m = -Infinity; for (const x of xs) if (x > m) m = x; return xs.length ? m : NaN; };
const DRAW = 24, RANK_EVERY = 60, RANGE = 250;

/** Parse a recording's NDJSON text: { head, frames: [{ pn, ep, m }], pings: [{ pn }] }. */
export function parseRecording(text) {
  const head = {}, frames = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    if (o.rec) Object.assign(head, o);
    else if (o.m && Number.isFinite(o.pn)) frames.push(o);
  }
  frames.sort((a, b) => a.pn - b.pn);
  return { head, frames };
}
/** Parse a truth log: id → { ep: [], x: [], z: [] } sorted by ep. */
export function parseTruth(text) {
  const by = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [id, ep, x, z] = JSON.parse(line);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push([ep, x, z]);
  }
  const out = new Map();
  for (const [id, rows] of by) { rows.sort((a, b) => a[0] - b[0]); out.set(id, { ep: rows.map((r) => r[0]), x: rows.map((r) => r[1]), z: rows.map((r) => r[2]) }); }
  return out;
}
/** When car `id` was truly nearest (x, z), searching its track over the 1.5 s before epoch `ep`: that time, or null. */
function trueTime(tr, ep, x, z) {
  if (!tr) return null;
  let lo = 0, hi = tr.ep.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (tr.ep[mid] < ep - 1500) lo = mid + 1; else hi = mid; }
  let best = Infinity, bt = null;
  for (let i = Math.max(0, lo); i < tr.ep.length - 1 && tr.ep[i] <= ep; i++) {
    const ax = tr.x[i], az = tr.z[i], bx = tr.x[i + 1], bz = tr.z[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const u = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const d = (ax + dx * u - x) ** 2 + (az + dz * u - z) ** 2;
    if (d < best) { best = d; bt = tr.ep[i] + (tr.ep[i + 1] - tr.ep[i]) * u; }
  }
  return bt;
}

/** One version at one frame rate over a parsed recording: the smoothness numbers. */
export function replay(rec, { version, fps, truth = null }) {
  const M = VERSIONS[version];
  const cam = rec.head.pose ?? { x: 0, z: 0 };
  const origin = rec.head.timeOrigin ?? 0;
  const peers = new Map(), speed = new Map();
  let me = null, pings = [], offset = 0;
  const roomClock = version === "fix" ? new fix.RoomClock() : null, renderClock = version === "fix" ? new fix.RenderClock() : null;
  const add = (p, now) => {
    if (!p || p.id === me || peers.has(p.id)) return;
    peers.set(p.id, { id: p.id, zone: typeof p.zone === "string" ? p.zone : "hub", samples: Number.isFinite(p.x) ? [{ at: now, x: p.x, z: p.z, h: p.h || 0 }] : [], lastSeen: now });
  };
  const handle = (m, now) => {
    if (m.t === "ok") { me = m.id; peers.clear(); (m.peers || []).forEach((p) => add(p, now)); }
    else if (m.t === "join") add(m, now);
    else if (m.t === "leave") peers.delete(m.id);
    else if (m.t === "pong") { pings = M.pingSample ? M.pingSample(pings, { sentAt: Number(m.echo), receivedAt: now, serverNow: Number(m.now) }) : pings; offset = clockOffset(pings); }
    else if (m.t === "s") {
      for (const row of m.p || []) speed.set(row[0], row[4]);
      if (version === "morning") M.takeSnapshot(peers, m, "hub", now);
      else if (version === "live") M.takeSnapshot(peers, m, "hub", now, pings.length ? offset : null);
      else { roomClock.observe(m.now, now); M.takeSnapshot(peers, m, "hub", now, roomClock.offset(), renderClock); }
    }
  };
  const frames = rec.frames;
  const firstSnap = frames.find((f) => f.m.t === "s");
  if (!firstSnap) return null;
  const start = firstSnap.pn + 2000, end = frames[frames.length - 1].pn, dt = 1000 / fps;
  let k = 0, n = 0, drawn = new Set();
  const state = new Map(); // id → { x, z, h, v: [vx, vz] | null, r: number | null }
  const out = { frames: 0, extrap: 0, dv: [], dr: [], over: 0, under: 0, steps: 0, lag: [] };
  for (let t = firstSnap.pn; t <= end; t += dt, n++) {
    while (k < frames.length && frames[k].pn <= t) handle(frames[k].m, frames[k++].pn);
    const rtFix = version === "fix" ? t - renderClock.delay(t) : null;
    const poses = new Map();
    for (const p of peers.values()) {
      if (M.peerGone(p, t)) continue;
      const rt = rtFix ?? t - M.renderDelay(p.samples);
      const pose = version === "fix" ? M.drawPose(p, rt, dt) : M.poseAt(p.samples, rt);
      if (pose && Math.hypot(pose.x - cam.x, pose.z - cam.z) <= RANGE) poses.set(p.id, { pose, rt, newest: p.samples[p.samples.length - 1]?.at ?? -Infinity });
    }
    if (n % RANK_EVERY === 0) drawn = new Set([...poses.entries()].map(([id, q]) => ({ id, d: Math.hypot(q.pose.x - cam.x, q.pose.z - cam.z) })).sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1)).slice(0, DRAW).map((e) => e.id));
    if (t < start) { state.clear(); continue; }
    for (const id of drawn) {
      const q = poses.get(id);
      if (!q) { state.delete(id); continue; }
      const { pose } = q;
      out.frames++;
      if (q.rt > q.newest) out.extrap++;
      const s = state.get(id);
      if (s) {
        const vx = (pose.x - s.x) / (dt / 1000), vz = (pose.z - s.z) / (dt / 1000), r = wrap(pose.h - s.h) / (dt / 1000);
        if (s.v) out.dv.push(Math.hypot(vx - s.v[0], vz - s.v[1]));
        if (s.r !== null) out.dr.push(Math.abs(r - s.r));
        const expected = (speed.get(id) ?? 0) * dt / 1000, step = Math.hypot(pose.x - s.x, pose.z - s.z);
        if (expected >= 0.05) { out.steps++; if (step > 1.5 * expected) out.over++; else if (step < 0.5 * expected) out.under++; }
        state.set(id, { x: pose.x, z: pose.z, h: pose.h, v: [vx, vz], r });
      } else state.set(id, { x: pose.x, z: pose.z, h: pose.h, v: null, r: null });
      if (truth && out.frames % 4 === 0) { const ep = origin + t, tt = trueTime(truth.get(id), ep, pose.x, pose.z); if (tt !== null) out.lag.push(ep - tt); }
    }
    for (const id of [...state.keys()]) if (!drawn.has(id)) state.delete(id);
  }
  return { version, fps, frames: out.frames, extrap: out.extrap / Math.max(1, out.frames), dv50: pct(out.dv, 0.5), dv95: pct(out.dv, 0.95), dvMax: maxOf(out.dv),
    dr95: pct(out.dr, 0.95), over: out.over, under: out.under, steps: out.steps, lag50: truth ? pct(out.lag, 0.5) : null };
}

/** Every version at 60 and 120 fps. */
export function replayAll(recText, truthText = null) {
  const rec = parseRecording(recText), truth = truthText ? parseTruth(truthText) : null;
  const rows = [];
  for (const fps of [60, 120]) for (const version of ["morning", "live", "fix"]) rows.push(replay(rec, { version, fps, truth }));
  return { rows, cars: new Set(rec.frames.flatMap((f) => (f.m.t === "s" ? (f.m.p || []).map((r) => r[0]) : []))).size, seconds: rec.frames.length ? (rec.frames[rec.frames.length - 1].pn - rec.frames[0].pn) / 1000 : 0 };
}

export function formatTable({ rows }) {
  const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? "-" : v.toFixed(d));
  const lines = ["| fps | version | frames | extrapolating | dv p50/p95/max m/s | heading-rate change p95 rad/s | steps over 1.5× / under 0.5× expected | drawn lag p50 ms |", "|---|---|---|---|---|---|---|---|"];
  for (const r of rows) lines.push(`| ${r.fps} | ${r.version} | ${r.frames} | ${f(r.extrap * 100, 1)} % | ${f(r.dv50)} / ${f(r.dv95)} / ${f(r.dvMax, 1)} | ${f(r.dr95, 3)} | ${r.over} / ${r.under} of ${r.steps} | ${f(r.lag50, 0)} |`);
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--")), ti = args.indexOf("--truth");
  if (!file) { console.error("usage: node qa/smooth-replay.mjs <recording.ndjson> [--truth <truth.ndjson>]"); process.exit(2); }
  const res = replayAll(readFileSync(file, "utf8"), ti >= 0 ? readFileSync(args[ti + 1], "utf8") : null);
  console.log(`${file}: ${res.cars} cars seen over ${res.seconds.toFixed(1)} s`);
  console.log(formatTable(res));
}
