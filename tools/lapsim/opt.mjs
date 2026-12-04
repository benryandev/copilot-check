// Hill-climb the lateral path and the throttle (a lift is throttle off over a few control points). Only a clean lap counts:
// valid and no wall hit, so a corner that needs a lift is taken with one rather than by grazing a wall.
//   node tools/lapsim/opt.mjs --track realfi --seed <ghost.json|centreline|ctrl.json> --rng 11 --iters 4000 --out out.json [--amp 0.5] [--clamp 18] [--physics file.json]
import { writeFileSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { makeSim, trackForCli } from "./sim.mjs";
import { ghostTrace } from "../../ecosystem/js/track-math.js";

const HIT_MS = 1000; // each wall hit scores a second, more than any graze saves, so the climb walks a hitting seed clean

/** The climb itself: from `ctrl` (lateral offsets every `DS` m) and `thr` (one throttle value per control point), `iters`
 * random moves at look `look`, keeping each that scores better. `rng` seeds the moves (seeded), `amp` scales the lateral ones,
 * `clamp` (m) bounds a lateral move's offset either side of the centreline: 18 until 12 Nov 2026, the corridor every floor
 * before then was searched in; grass cuts are legal, so a track's floor search may open it to what its clearing allows.
 * `keepOn` (control point indices) holds the throttle on there whatever a throttle move says (lapTargets' repair check).
 * `onSave(state, it)` is called every 250 iterations and at the end. Returns { ms, ctrl, thr, accepted } (ms is the score:
 * the lap's ms plus a second per wall hit, 1e9 when no valid lap). */
/** The climb's random draws in [0, 1), from a seed: mulberry32, the generator trees.js and stands.js use. Until 12 Nov 2026
 * this was an LCG whose product passed 2^53 in a double, so every seed fell into one cycle of 10,466 draws within a few
 * thousand (qa/opt-rng-unit.mjs): the floors searched before then (the Raceway's, the Lagoon's, Circuito Enzo's 39.359) came
 * from climbs that largely replayed one move sequence. Their recorded lines stay valid; a seeded climb now moves differently. */
export function seeded(seed) {
  let rs = (Number(seed) || 1) | 0;
  return () => {
    rs = (rs + 0x6d2b79f5) | 0;
    let t = Math.imul(rs ^ (rs >>> 15), 1 | rs);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function climb(sim, { ctrl, thr, DS, look }, { rng = 1, iters = 2000, amp = 1, clamp = 18, keepOn = [], onSave, log = () => {} } = {}) {
  const NC = ctrl.length;
  const rnd = seeded(rng);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const hold = (t) => { for (const k of keepOn) t[k] = 1; return t; };
  const evalC = (c, t) => { const r = sim.runLap(sim.pathFrom(c, DS), { look, thrFn: sim.throttleFrom(t, DS) }); return r.valid ? r.ms + HIT_MS * r.wallHits : 1e9; };
  let bestC = ctrl.slice(), bestT = hold(thr.slice()), best = evalC(bestC, bestT), accepted = 0;
  log(`seed: ${best} ms`);
  const state = () => ({ ms: best, ctrl: bestC, thr: bestT, accepted });
  for (let it = 0; it < iters; it++) {
    const c = bestC.slice(), t = bestT.slice();
    if (rnd() < 0.25) { // a throttle move: lift over (or restore) a run of 1 to 12 control points (a coast from 30 needs tens of metres)
      const at = Math.floor(rnd() * NC), n = 1 + Math.floor(rnd() * 12), to = rnd() < 0.5 ? 0 : 1;
      for (let k = 0; k < n; k++) t[(at + k) % NC] = to;
      hold(t);
      const v = evalC(c, t);
      if (v < best) { best = v; bestT = t; accepted++; }
      if (it % 250 === 0) { log(`it ${it} best ${best} accepted ${accepted}`); onSave?.(state(), it); }
      continue;
    }
    const centre = Math.floor(rnd() * NC), w = [1, 1, 2, 3, 5, 8][Math.floor(rnd() * 6)];
    const a = gauss() * amp * (it < iters * 0.5 ? 1.5 : 0.6);
    for (let k = -3 * w; k <= 3 * w; k++) { const i = (centre + k + NC) % NC; c[i] = Math.max(-clamp, Math.min(clamp, c[i] + a * Math.exp(-(k * k) / (2 * w * w)))); }
    if (rnd() < 0.15) { const j = Math.floor(rnd() * NC); c[j] = Math.max(-clamp, Math.min(clamp, c[j] + gauss() * 0.8)); } // plus a point tweak, inside the corridor too
    const v = evalC(c, t);
    if (v < best) { best = v; bestC = c; accepted++; }
    if (it % 250 === 0) { log(`it ${it} best ${best} accepted ${accepted}`); onSave?.(state(), it); }
  }
  onSave?.(state(), iters);
  return state();
}

/** A seed file's line: { ctrl, thr } at `DS` m. A line file ({ ctrl, thr? }) is kept as it is; a ghost ({ ghost: { trace } })
 * gives its lateral offset every `DS` m, held inside `clamp` m, at full throttle (a trace carries no throttle). */
export function seedLine(sim, j, DS, clamp = 18) {
  const NC = Math.ceil(sim.LEN / DS);
  if (j?.ctrl) return { ctrl: j.ctrl, thr: j.thr ?? new Array(j.ctrl.length).fill(1) };
  if (!j?.ghost) throw new Error("neither a ctrl line nor a ghost");
  const gp = sim.ghostPath(ghostTrace(sim.track, j.ghost.trace)); // a board's trace is in the track's frame
  return { ctrl: Array.from({ length: NC }, (_, i) => Math.max(-clamp, Math.min(clamp, gp(i * DS)))), thr: new Array(NC).fill(1) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: a } = parseArgs({ options: { track: { type: "string", default: "realfi" }, seed: { type: "string" }, rng: { type: "string", default: "1" }, iters: { type: "string", default: "2000" }, out: { type: "string" }, amp: { type: "string", default: "1" }, clamp: { type: "string", default: "18" }, physics: { type: "string" } } });
  if (!a.seed || !a.out) { console.error("usage: opt.mjs --track realfi --seed <ghost.json|centreline|ctrl.json> --rng N --iters N --out out.json [--amp X] [--physics file.json]"); process.exit(2); }
  const track = await trackForCli(a.track);
  const sim = await makeSim({ track, props: "cleared", physics: a.physics ? JSON.parse(readFileSync(a.physics, "utf8")) : {} }); // bales, crates and cones cleared, as in the record holders' sessions
  const DS = 6, NC = Math.ceil(sim.LEN / DS), LOOK = 9;
  let ctrl, thr = new Array(NC).fill(1); // full throttle unless the seed line carries its own
  if (a.seed === "centreline") ctrl = new Array(NC).fill(0);
  else {
    try { ({ ctrl, thr } = seedLine(sim, JSON.parse(readFileSync(a.seed, "utf8")), DS, Number(a.clamp))); }
    catch (e) { throw new Error(`${a.seed}: ${e.message}`); }
  }
  if (thr.length !== ctrl.length) throw new Error(`${a.seed}: ${thr.length} throttle values for ${ctrl.length} control points`);
  const save = (st, it) => writeFileSync(a.out, JSON.stringify({ ms: st.ms, ctrl: st.ctrl, thr: st.thr, DS, look: LOOK, clamp: Number(a.clamp), seedName: a.seed, rng: a.rng, it, physics: sim.physics }));
  const best = climb(sim, { ctrl, thr, DS, look: LOOK }, { rng: a.rng, iters: Number(a.iters), amp: Number(a.amp), clamp: Number(a.clamp), onSave: save, log: (m) => console.log(m.startsWith("seed") ? `${a.seed} ${m}` : m) });
  const fin = sim.runLap(sim.pathFrom(best.ctrl, DS), { look: LOOK, thrFn: sim.throttleFrom(best.thr, DS) });
  console.log(`DONE ${a.seed}/${a.rng}: ${fin.ms} ms, ${fin.wallHits} wall hits${fin.wallHits ? " (NOT CLEAN: not a floor)" : ""}, lifting at ${best.thr.filter((v) => v < 0.5).length} of ${NC} control points`);
}
