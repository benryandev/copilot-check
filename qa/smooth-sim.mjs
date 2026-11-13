// How smoothly another visitor's car is drawn (13 Nov 2026, second attempt). The first attempt (qa/jitter-sim.mjs) measured
// position error on a straight line, which hid what the eye sees; the owner saw cars MORE jittery after pose-time stamping.
// This one measures smoothness per drawn frame, against three versions of the page's peer code:
//   morning  qa/fixtures/peers-math-morning.mjs (0975d21): samples stamped on arrival, render delay 1.3 × median gap (>= 150)
//   live     qa/fixtures/peers-math-live.mjs (4fee4e9): samples stamped at the pose's room time through the ping offset
//   fix      ecosystem/js/peers-math.js: the room clock from the snapshot stream, one slewed render delay from measured
//            lateness, dead reckoning that turns, and a correction eased in rather than snapped
// Measures, per drawn frame at 60 or 120 fps (after a 5 s settle):
//   extrap    the share of frames drawn past the newest sample (dead reckoning)
//   dv95      p95 of the frame-to-frame change in drawn velocity, m/s
//   dr95      p95 of the frame-to-frame change in drawn heading rate, rad/s
//   corr95    p95 of the drawn jump when a snapshot lands (drawn with it minus drawn without it), m
//   lag50     p50 of how far behind real time the car is drawn (the nearest true position), ms
// Paths: straight (30 m/s), corner (R 40 m at 28 m/s), hairpin (30 m/s, brake at 8 m/s² to 12, R 15 m hairpin, out at 5 m/s²).
// Network, calibrated to the Cloudflare runs (prod2.log at 50 drivers, prod.log at 250): see LOADS. The ping offset the live page
// stamps with steps by 10 to 20 ms every 10 s.
//   node qa/smooth-sim.mjs     prints the table
import * as morning from "./fixtures/peers-math-morning.mjs";
import * as live from "./fixtures/peers-math-live.mjs";
import * as fix from "../ecosystem/js/peers-math.js";

const SERVER_AHEAD = 5000;
export const LOADS = {
  // one-way base, jitter mean, the room's queue before a message is handled (mean), and rare spikes on the way down
  50: { base: 22, jit: 2, queue: 0, spikeP: 0.01, spike: 80 },
  250: { base: 22, jit: 2, queue: 35, spikeP: 0.02, spike: 120 },
};
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pct = (xs, q) => { if (!xs.length) return NaN; const s = Float64Array.from(xs).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The true path at 1 ms steps: { x, z, h, s } arrays (s the speed, m/s), heading as the car's (forward = (-sin h, -cos h)). */
export function truePath(kind, ms) {
  const x = new Float64Array(ms), z = new Float64Array(ms), h = new Float64Array(ms), sp = new Float64Array(ms);
  let px = 0, pz = 0, ph = 0, v = kind === "corner" ? 28 : 30, t = 0;
  // the hairpin's cycle: straight 3 s, brake to 12 m/s, a half turn of R 15 m, accelerate back to 30 m/s
  const cycle = kind === "hairpin" ? [[3000, 0, 0], [2250, -8, 0], [Math.PI * 15 / 12 * 1000, 0, 1 / 15], [3600, 5, 0]] : null;
  const cycLen = cycle ? cycle.reduce((a, s) => a + s[0], 0) : 0;
  for (let i = 0; i < ms; i++, t++) {
    let acc = 0, k = kind === "corner" ? 1 / 40 : 0;
    if (cycle) { let u = t % cycLen; for (const [d, a, kk] of cycle) { if (u < d) { acc = a; k = kk; break; } u -= d; } }
    x[i] = px; z[i] = pz; h[i] = ph; sp[i] = v;
    const dt = 0.001;
    px += -Math.sin(ph) * v * dt; pz += -Math.cos(ph) * v * dt; ph += k * v * dt; v += acc * dt;
  }
  return { x, z, h, s: sp };
}

/** One run of one version: { extrap, dv95, dr95, corr95, lag50, relay50, relay95, rtt50, rtt95 }. */
export function simulate({ version, path = "corner", load = 250, fps = 60, seconds = 40, seed = 1, others = 60, roomBias = 0 }) {
  const rnd = rng(seed);
  const exp = (m) => (m > 0 ? -Math.log(1 - rnd()) * m : 0);
  const L = LOADS[load];
  const up = () => L.base + exp(L.jit), down = () => L.base + exp(L.jit) + (rnd() < L.spikeP ? exp(L.spike) : 0), queue = () => exp(L.queue);
  const T = (seconds + 2) * 1000;
  const P = truePath(path, T);
  // Senders: our car (0) and the others, each posting on its page's frames once 100 ms have passed (100 to 117 ms apart)
  const sends = [];
  for (let car = 0; car <= others; car++) {
    let f = rnd() * 16.7, last = -Infinity, prevHandled = -Infinity;
    while (f < seconds * 1000) {
      // one socket's messages are handled in the order they arrive (the room's queue is first in, first out)
      if (f - last >= 100) { last = f; const handled = Math.max(f + up() + queue(), prevHandled + 0.5); prevHandled = handled; sends.push({ car, t: f, handled }); }
      f += 16.67 * (0.95 + 0.1 * rnd());
    }
  }
  sends.sort((a, b) => a.handled - b.handled);
  // The room: flush at once 100 ms after the last snapshot, else at lastSnap + 100; the age is flush minus handled
  const flushes = [];
  let lastSnap = -Infinity, pendingAt = null, dirty = new Map();
  const flush = (at) => { flushes.push({ at, rows: [...dirty.values()] }); dirty = new Map(); lastSnap = at; pendingAt = null; };
  for (const s of sends) { if (pendingAt !== null && s.handled >= pendingAt) flush(pendingAt); dirty.set(s.car, s); if (s.handled - lastSnap >= 100) flush(s.handled); else pendingAt ??= lastSnap + 100; }
  const arrivals = [], relay = [], rtt = [];
  for (const f of flushes) {
    const row = f.rows.find((r) => r.car === 0);
    if (!row) continue;
    const i = Math.min(T - 1, Math.max(0, Math.round(row.t)));
    const arr = f.at + down();
    arrivals.push({ at: arr, now: f.at + SERVER_AHEAD, x: Math.round(P.x[i] * 10) / 10, z: Math.round(P.z[i] * 10) / 10, h: Math.round(wrap(P.h[i]) * 100) / 100, s: Math.round(P.s[i] * 10) / 10, age: Math.round(f.at - row.handled) });
    relay.push(arr - row.t);
  }
  for (let k = 0; k < 400; k++) rtt.push(up() + queue() + down());
  arrivals.sort((a, b) => a.at - b.at);
  // The live page's ping offset: right, plus an error that steps by 10 to 20 ms every 10 s
  const err0 = (rnd() * 2 - 1) * 5;
  const steps = [];
  for (let s = 10_000, e = err0; s < T; s += 10_000) { e += (rnd() < 0.5 ? -1 : 1) * (10 + 10 * rnd()); steps.push([s, e]); }
  const pingOffset = (t) => { let e = err0; for (const [s, x] of steps) if (t >= s) e = x; return SERVER_AHEAD + e; };

  const M = version === "morning" ? morning : version === "live" ? live : fix;
  const peers = new Map([["c", { id: "c", zone: "hub", samples: [], lastSeen: 0 }]]);
  const roomClock = version === "fix" ? new fix.RoomClock() : null, renderClock = version === "fix" ? new fix.RenderClock() : null;
  const apply = (map, a) => {
    const m = { t: "s", now: a.now, p: [["c", a.x, a.z, a.h, a.s, 0, 0, a.age]] };
    if (version === "morning") M.takeSnapshot(map, m, "hub", a.at);
    else if (version === "live") M.takeSnapshot(map, m, "hub", a.at, pingOffset(a.at));
    else { roomClock.observe(a.now, a.at); M.takeSnapshot(map, m, "hub", a.at, roomClock.offset(a.at) + roomBias, renderClock); } // roomBias: a constant error in the room clock (it should cancel)
  };
  const draw = (p, t, dt) => {
    if (version === "fix") { const rt = t - renderClock.delay(t); return { rt, pose: M.drawPose(p, rt, dt) }; }
    const rt = t - M.renderDelay(p.samples);
    return { rt, pose: M.poseAt(p.samples, rt) };
  };
  const clone = (p) => ({ ...p, samples: p.samples.map((s) => ({ ...s })), pre: p.pre ? p.pre.map((s) => ({ ...s })) : p.pre, corr: p.corr ? { ...p.corr } : p.corr });
  const frame = 1000 / fps;
  const out = { extrap: 0, n: 0, dv: [], dr: [], corr: [], lag: [] };
  let k = 0, prev = null, prevV = null, prevR = null;
  for (let t = 1000; t < seconds * 1000; t += frame) {
    const p = peers.get("c");
    let landed = false, without = null;
    if (k < arrivals.length && arrivals[k].at <= t && p.samples.length) without = draw(clone(p), t, frame).pose;
    while (k < arrivals.length && arrivals[k].at <= t) { apply(peers, arrivals[k++]); landed = true; }
    const { rt, pose } = draw(peers.get("c"), t, frame);
    if (!pose) continue;
    if (t < 5000) { prev = { t, ...pose }; prevV = prevR = null; continue; }
    const s = peers.get("c").samples;
    out.n++;
    if (rt > s[s.length - 1].at) out.extrap++;
    if (landed && without) out.corr.push(Math.hypot(pose.x - without.x, pose.z - without.z));
    if (prev) {
      const vx = (pose.x - prev.x) / (frame / 1000), vz = (pose.z - prev.z) / (frame / 1000), r = wrap(pose.h - prev.h) / (frame / 1000);
      if (prevV) out.dv.push(Math.hypot(vx - prevV[0], vz - prevV[1]));
      if (prevR !== null) out.dr.push(Math.abs(r - prevR));
      prevV = [vx, vz]; prevR = r;
    }
    prev = { t, ...pose };
    // how far behind real time: the true moment whose position is nearest the drawn one
    if (out.n % 4 === 0) {
      let best = Infinity, bt = 0;
      for (let u = Math.max(0, Math.round(t - 900)); u <= t; u += 4) { const d = (P.x[u] - pose.x) ** 2 + (P.z[u] - pose.z) ** 2; if (d < best) { best = d; bt = u; } }
      for (let u = Math.max(0, bt - 4); u <= Math.min(t, bt + 4); u++) { const d = (P.x[u] - pose.x) ** 2 + (P.z[u] - pose.z) ** 2; if (d < best) { best = d; bt = u; } }
      out.lag.push(t - bt);
    }
  }
  return { extrap: out.extrap / out.n, dv95: pct(out.dv, 0.95), dr95: pct(out.dr, 0.95), corr95: pct(out.corr, 0.95), lag50: pct(out.lag, 0.5),
    relay50: pct(relay, 0.5), relay95: pct(relay, 0.95), rtt50: pct(rtt, 0.5), rtt95: pct(rtt, 0.95) };
}

/** Means over seeds for each version, path, load and frame rate. */
export function table({ seeds = [1, 2, 3, 4, 5, 6, 7, 8], paths = ["straight", "corner", "hairpin"], loads = [50, 250], fpss = [60, 120], versions = ["morning", "live", "fix"], seconds = 40 } = {}) {
  const rows = [];
  for (const path of paths) for (const load of loads) for (const fps of fpss) for (const version of versions) {
    const runs = seeds.map((seed) => simulate({ version, path, load, fps, seed, seconds }));
    const avg = (key) => runs.reduce((a, r) => a + r[key], 0) / runs.length;
    rows.push({ path, load, fps, version, extrap: avg("extrap"), dv95: avg("dv95"), dr95: avg("dr95"), corr95: avg("corr95"), lag50: avg("lag50"), relay50: avg("relay50"), relay95: avg("relay95"), rtt50: avg("rtt50"), rtt95: avg("rtt95") });
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : "-");
  console.log("| path | drivers | fps | version | extrapolating | dv p95 m/s | heading-rate change p95 rad/s | correction p95 m | drawn lag p50 ms | sim relay p50/p95 | sim rtt p50/p95 |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of table()) console.log(`| ${r.path} | ${r.load} | ${r.fps} | ${r.version} | ${f(r.extrap * 100, 1)} % | ${f(r.dv95)} | ${f(r.dr95)} | ${f(r.corr95)} | ${f(r.lag50, 0)} | ${f(r.relay50, 0)}/${f(r.relay95, 0)} | ${f(r.rtt50, 0)}/${f(r.rtt95, 0)} |`);
}
