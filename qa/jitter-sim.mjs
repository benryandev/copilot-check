// How smoothly another visitor's car is drawn (13 Nov 2026, after the Cloudflare run): a simulation of one car at 30 m/s on a
// straight line, sent by its page, batched by the room, carried over a jittery network and drawn by another page with the real
// peers-math.js code (takeSnapshot, poseAt, renderDelay). It measures the drawn position error against the car's true path,
// with the constant lag taken out (a steady delay is invisible; a varying one is the jitter the eye sees).
//   node qa/jitter-sim.mjs          prints the table (tested in qa/peers-jitter-unit.mjs)
// The network figures are calibrated to the Cloudflare load run (.superpowers/load/prod.log in copilot-watch): relay p50 about
// 90 to 130 ms and p95 150 to 210 ms (pose sent to the same pose back in a snapshot).
import { takeSnapshot, poseAt, renderDelay, SEND_MS } from "../ecosystem/js/peers-math.js";

const SPEED = 30 / 1000; // m per ms on the straight (the default path)
const FRAME = 1000 / 60;
const SERVER_AHEAD = 5000; // the room's clock runs this far ahead of the pages' (any value: the offset takes it out)

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/**
 * One run. `stamping`: "arrival" (every page before 13 Nov) or "pose" (the room's age through the ping offset).
 * `delay`: a fixed render delay in ms, or "rule" (renderDelay's 1.3 × the median gap, at least 150). `others`: how many other
 * cars move in the zone (they drive the room's flush timing: 3 for a small race, 60 for a crowd).
 */
// Review variants (after-run review N-1, I-B): `path` "circle" drives a circle of `radius` m at `speed` m/s (the error then has a
// radial part too); `offsetErr` is the ping offset's error in ms; `stallMs` every `stallEvery` ms blocks the receiving page,
// whose queued snapshots are then handled `dispatchGap` ms apart (0: a 1 ms clock that does not move between them).
export function simulate({ stamping, delay, others = 3, seconds = 60, seed = 1, latency = 22, jitterMean = 14, offsetErr = 4,
  path = "line", radius = 40, speed = 30, stallMs = 0, stallEvery = 5000, dispatchGap = 0.05 }) {
  const rnd = rng(seed);
  const v = speed / 1000, w = v / radius;
  const posAt = (t) => (path === "circle" ? [radius * Math.cos(w * t), radius * Math.sin(w * t)] : [t * v, 0]);
  const stalled = (t) => stallMs > 0 && t % stallEvery < stallMs;
  const exp = (mean) => -Math.log(1 - rnd()) * mean;
  const oneWay = () => latency + exp(jitterMean);
  // Senders: our car (index 0) and the others, each sending on its page's frames once SEND_MS has passed (100 to 117 ms apart)
  const sends = []; // { car, t (true send time), arr (room arrival, true time) }
  for (let car = 0; car <= others; car++) {
    let frame = rnd() * FRAME, last = -Infinity;
    const end = seconds * 1000;
    while (frame < end) {
      if (frame - last >= SEND_MS) { last = frame; sends.push({ car, t: frame, arr: frame + oneWay() }); }
      frame += FRAME * (0.95 + 0.1 * rnd()); // a page's frames drift a little
    }
  }
  sends.sort((a, b) => a.arr - b.arr);
  // The room: a pose that arrives 100 ms or more after the last snapshot flushes at once; otherwise it waits for lastSnap + 100,
  // coalesced with any later pose from the same car (world.js onMessage and flush)
  const flushes = []; // { at (true), rows: [{ car, t, arr }] }
  let lastSnap = -Infinity, pendingAt = null, dirty = new Map();
  const flush = (at) => { flushes.push({ at, rows: [...dirty.values()] }); dirty = new Map(); lastSnap = at; pendingAt = null; };
  for (const s of sends) {
    if (pendingAt !== null && s.arr >= pendingAt) flush(pendingAt);
    dirty.set(s.car, s);
    if (s.arr - lastSnap >= 100) flush(s.arr);
    else pendingAt ??= lastSnap + 100;
  }
  // The receiving page: each snapshot arrives after the downlink; its clock offset is the true one plus a small error
  const offset = SERVER_AHEAD + (rnd() < 0.5 ? -1 : 1) * offsetErr * (0.5 + 0.5 * rnd());
  const arrivals = [];
  const relay = [];
  for (const f of flushes) {
    const row = f.rows.find((r) => r.car === 0);
    if (!row) continue;
    const at = f.at + oneWay();
    const [x, z] = posAt(row.t);
    arrivals.push({ at, now: f.at + SERVER_AHEAD, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, age: Math.round(f.at - row.arr) });
    relay.push(at - row.t); // what world-load measures: our pose sent, our pose back
  }
  arrivals.sort((a, b) => a.at - b.at);
  // A stalled page handles what arrived during the stall at its end, one after another
  for (let i = 0, n = 0, end = -1; i < arrivals.length; i++) {
    const a = arrivals[i];
    if (stalled(a.at)) { const e = a.at - (a.at % stallEvery) + stallMs; n = e === end ? n + 1 : 0; end = e; a.at = e + n * dispatchGap; }
  }
  const peers = new Map([["c", { id: "c", zone: "hub", samples: [], lastSeen: 0 }]]);
  const lags = [];
  let k = 0;
  const radial = [];
  for (let t = 2000; t < seconds * 1000; t += FRAME) {
    if (stalled(t)) continue; // no frames while the page is blocked
    while (k < arrivals.length && arrivals[k].at <= t) {
      const a = arrivals[k++];
      const row = stamping === "pose" ? ["c", a.x, a.z, 0, speed, 0, 0, a.age] : ["c", a.x, a.z, 0, speed, 0];
      takeSnapshot(peers, { t: "s", now: a.now, p: [row] }, "hub", a.at, stamping === "pose" ? offset : null);
    }
    const s = peers.get("c").samples;
    const d = delay === "rule" ? renderDelay(s) : delay;
    const p = poseAt(s, t - d);
    if (!p) continue;
    if (path === "circle") {
      // along the circle: the angle, unwrapped next to where the car was 150 ms ago; across it: off the radius
      const guess = w * (t - 150), th = Math.atan2(p.z, p.x);
      const turns = Math.round((guess - th) / (2 * Math.PI));
      lags.push(t - (th + turns * 2 * Math.PI) / w);
      radial.push(Math.abs(Math.hypot(p.x, p.z) - radius));
    } else { lags.push(t - p.x / v); radial.push(Math.abs(p.z)); }
  }
  const mid = pct(lags, 0.5);
  const err = lags.map((l, i) => Math.hypot((l - mid) * v, radial[i]));
  return { errP50: pct(err, 0.5), errP95: pct(err, 0.95), errMax: pct(err, 1), lagP50: mid, relayP50: pct(relay, 0.5), relayP95: pct(relay, 0.95) };
}

/** The table: each stamping and render delay, over several seeds, for a small race and a crowd. */
export function table({ seeds = [1, 2, 3, 4, 5], delays = [100, 150, 200, 250, "rule"], crowds = [3, 60] } = {}) {
  const rows = [];
  for (const others of crowds) for (const stamping of ["arrival", "pose"]) for (const delay of delays) {
    const runs = seeds.map((seed) => simulate({ stamping, delay, others, seed }));
    const avg = (k) => runs.reduce((a, r) => a + r[k], 0) / runs.length;
    rows.push({ others, stamping, delay, errP50: avg("errP50"), errP95: avg("errP95"), errMax: Math.max(...runs.map((r) => r.errMax)), lagP50: avg("lagP50"), relayP50: avg("relayP50"), relayP95: avg("relayP95") });
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = (v, n = 2) => (typeof v === "number" ? v.toFixed(n) : v);
  console.log("| other cars | stamping | render delay ms | error p50 m | error p95 m | error max m | drawn lag p50 ms | relay p50/p95 ms |");
  console.log("|---|---|---|---|---|---|---|---|");
  for (const r of table()) console.log(`| ${r.others} | ${r.stamping} | ${r.delay} | ${f(r.errP50)} | ${f(r.errP95)} | ${f(r.errMax)} | ${f(r.lagP50, 0)} | ${f(r.relayP50, 0)}/${f(r.relayP95, 0)} |`);
}
