// How smoothly another visitor's car is drawn (13 Nov 2026, after the Cloudflare run): a simulation of one car at 30 m/s on a
// straight line, sent by its page, batched by the room, carried over a jittery network and drawn by another page with the real
// peers-math.js code (takeSnapshot, poseAt, renderDelay). It measures the drawn position error against the car's true path,
// with the constant lag taken out (a steady delay is invisible; a varying one is the jitter the eye sees).
//   node qa/jitter-sim.mjs          prints the table (tested in qa/peers-jitter-unit.mjs)
// The network figures are calibrated to the Cloudflare load run (.superpowers/load/prod.log in copilot-watch): relay p50 about
// 90 to 130 ms and p95 150 to 210 ms (pose sent to the same pose back in a snapshot).
import { takeSnapshot, poseAt, renderDelay, SEND_MS } from "../ecosystem/js/peers-math.js";

const SPEED = 30 / 1000; // m per ms
const FRAME = 1000 / 60;
const SERVER_AHEAD = 5000; // the room's clock runs this far ahead of the pages' (any value: the offset takes it out)

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/**
 * One run. `stamping`: "arrival" (every page before 13 Nov) or "pose" (the room's age through the ping offset).
 * `delay`: a fixed render delay in ms, or "rule" (renderDelay's 1.3 × the median gap, at least 150). `others`: how many other
 * cars move in the zone (they drive the room's flush timing: 3 for a small race, 60 for a crowd).
 */
export function simulate({ stamping, delay, others = 3, seconds = 60, seed = 1, latency = 22, jitterMean = 14, offsetErr = 4 }) {
  const rnd = rng(seed);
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
  const offset = SERVER_AHEAD + (rnd() * 2 - 1) * offsetErr;
  const arrivals = [];
  const relay = [];
  for (const f of flushes) {
    const row = f.rows.find((r) => r.car === 0);
    if (!row) continue;
    const at = f.at + oneWay();
    arrivals.push({ at, now: f.at + SERVER_AHEAD, x: Math.round(row.t * SPEED * 10) / 10, age: Math.round(f.at - row.arr) });
    relay.push(at - row.t); // what world-load measures: our pose sent, our pose back
  }
  arrivals.sort((a, b) => a.at - b.at);
  const peers = new Map([["c", { id: "c", zone: "hub", samples: [], lastSeen: 0 }]]);
  const lags = [];
  let k = 0;
  for (let t = 2000; t < seconds * 1000; t += FRAME) {
    while (k < arrivals.length && arrivals[k].at <= t) {
      const a = arrivals[k++];
      const row = stamping === "pose" ? ["c", a.x, 0, 0, 30, 0, 0, a.age] : ["c", a.x, 0, 0, 30, 0];
      takeSnapshot(peers, { t: "s", now: a.now, p: [row] }, "hub", a.at, stamping === "pose" ? offset : null);
    }
    const s = peers.get("c").samples;
    const d = delay === "rule" ? renderDelay(s) : delay;
    const p = poseAt(s, t - d);
    if (p) lags.push(t - p.x / SPEED);
  }
  const mid = pct(lags, 0.5);
  const err = lags.map((l) => Math.abs(l - mid) * SPEED);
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
