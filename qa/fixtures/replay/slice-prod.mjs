// Cuts a slice of the 13 Nov 2026 production capture (copilot-watch .superpowers/load/prod-rec.ndjson and prod-truth.ndjson,
// the 250-driver step on Cloudflare) into prod-slice.ndjson and prod-slice-truth.ndjson for qa/smooth-replay-unit.mjs.
//   node qa/fixtures/replay/slice-prod.mjs <prod-rec.ndjson> <prod-truth.ndjson> <fromS> <toS>
// The slice keeps the header, every frame from 3 s before `from` (so the page has its cars and clocks) to `to`, the room's
// ok/join/leave before it rewritten as one ok listing the cars present, and the truth of the cars it sees over the same span.
import { readFileSync, writeFileSync } from "node:fs";
const [rec, truthFile, from, to] = process.argv.slice(2);
const A = Number(from) * 1000 - 3000, B = Number(to) * 1000;
const lines = readFileSync(rec, "utf8").trim().split("\n").map(JSON.parse);
const head = lines.find((o) => o.rec), frames = lines.filter((o) => o.m);
const present = new Map(); let me = null;
for (const f of frames) { if (f.pn >= A) break; const m = f.m; if (m.t === "ok") { me = m.id; for (const p of m.peers) present.set(p.id, p); } if (m.t === "join") present.set(m.id, m); if (m.t === "leave") present.delete(m.id); }
const first = frames.find((f) => f.pn >= A);
const ok = { pn: first.pn - 1, ep: first.ep - 1, dn: Math.round(first.ep - 1), len: 0, m: { t: "ok", id: me, name: "Recorder", now: first.m.now ?? 0, peers: [...present.values()].map((p) => ({ id: p.id, name: p.name ?? p.id, colour: p.colour ?? "#fff", zone: p.zone ?? "hub" })), zones: {}, race: null } };
const kept = frames.filter((f) => f.pn >= A && f.pn < B && f.m.t !== "ok" && f.m.t !== "n");
// only the cars that come within 250 m of the recorder (the page draws its 24 nearest within 250 m), to keep the truth small
const ids = new Set(kept.flatMap((f) => (f.m.t === "s" ? f.m.p.filter((r) => Math.hypot(r[1] - head.pose.x, r[2] - head.pose.z) <= 250).map((r) => r[0]) : [])));
const out = [JSON.stringify({ ...head, slice: [Number(from), Number(to)] }), JSON.stringify(ok), ...kept.map((f) => JSON.stringify({ pn: f.pn, ep: f.ep, m: f.m }))];
writeFileSync(new URL("./prod-slice.ndjson", import.meta.url), out.join("\n") + "\n");
const e0 = head.timeOrigin + A - 2000, e1 = head.timeOrigin + B + 1000;
const r2 = (v) => Math.round(v * 100) / 100;
const truth = readFileSync(truthFile, "utf8").trim().split("\n").map(JSON.parse).filter((r) => ids.has(r[0]) && r[1] >= e0 && r[1] <= e1 && Math.hypot(r[2] - head.pose.x, r[3] - head.pose.z) <= 120).map((r) => JSON.stringify([r[0], r[1], r2(r[2]), r2(r[3]), r2(r[4]), r[5], r[6]]));
writeFileSync(new URL("./prod-slice-truth.ndjson", import.meta.url), truth.join("\n") + "\n");
console.log(`${kept.length} frames, ${ids.size} cars, ${truth.length} truth lines`);
