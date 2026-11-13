// Writes the small synthetic recording qa/smooth-replay-unit.mjs replays (mini.ndjson, mini-truth.ndjson): four cars at 30 m/s
// on straight lines past the recorder, posting every 100 to 116 ms, a room flushing every 100 ms, and a downlink with jitter and
// a few late spikes. Deterministic. node qa/fixtures/replay/make-mini.mjs
import { writeFileSync } from "node:fs";
let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const ORIGIN = 1763000000000, ROOM = 5000, SECONDS = 12;
const cars = ["c1", "c2", "c3", "c4"].map((id, i) => ({ id, z: -15 + i * 10, x0: -150 + i * 20, next: rnd() * 100, last: null }));
const lines = [JSON.stringify({ rec: 1, url: "synthetic", timeOrigin: ORIGIN, pose: { x: 0, z: 0, h: 0 }, zone: "hub" })], truth = [];
const frame = (pn, m) => lines.push(JSON.stringify({ pn: Math.round(pn * 1000) / 1000, ep: ORIGIN + pn, dn: Math.round(ORIGIN + pn), len: JSON.stringify(m).length, m }));
const evts = [];
evts.push([5, { t: "ok", id: "rec", name: "Recorder", colour: "#fff", now: ROOM + 5, peers: cars.map((c) => ({ id: c.id, name: c.id, colour: "#fff", zone: "hub" })), zones: { hub: 5 }, race: null }]);
const pos = (c, t) => ({ x: c.x0 + 0.03 * t, z: c.z, h: -Math.PI / 2 }); // heading -pi/2: forward (-sin h, -cos h) = (+1, 0)
for (let flush = 100; flush < SECONDS * 1000; flush += 100) {
  const rows = [];
  for (const c of cars) {
    while (c.next <= flush - 25) { // a pose sent at c.next, handled 22 to 30 ms later
      const p = pos(c, c.next), handled = c.next + 22 + rnd() * 8;
      truth.push(JSON.stringify([c.id, Math.round((ORIGIN + c.next) * 100) / 100, p.x, p.z, p.h, 30, 0]));
      c.last = { ...p, handled };
      c.next += 100 + Math.floor(rnd() * 3) * 8.33;
    }
    if (c.last && c.last.handled <= flush) { rows.push([c.id, Math.round(c.last.x * 10) / 10, c.last.z, -1.57, 30, 0, 0, Math.round(flush - c.last.handled)]); c.last = null; }
  }
  if (rows.length) evts.push([flush + 24 + rnd() * 6 + (rnd() < 0.04 ? 60 + rnd() * 80 : 0), { t: "s", now: ROOM + flush, p: rows }]);
}
for (let t = 1000; t < SECONDS * 1000; t += 1000) evts.push([t + 50, { t: "pong", now: ROOM + t + 25, echo: t }]);
// one socket never reorders: a frame arrives no earlier than the one sent before it (sent in room order, `now` or the pong time)
evts.sort((a, b) => (a[1].now ?? 0) - (b[1].now ?? 0));
for (let i = 1; i < evts.length; i++) evts[i][0] = Math.max(evts[i][0], evts[i - 1][0] + 0.1);
for (const [pn, m] of evts) frame(pn, m);
lines.push(JSON.stringify({ end: 1, frames: evts.length }));
writeFileSync(new URL("./mini.ndjson", import.meta.url), lines.join("\n") + "\n");
writeFileSync(new URL("./mini-truth.ndjson", import.meta.url), truth.join("\n") + "\n");
console.log(`${evts.length} frames, ${truth.length} truth lines`);
