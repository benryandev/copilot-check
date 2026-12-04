// A lap from a board as the optimiser's seed (opt.mjs seedLine, sim.mjs ghostPath). A board's trace is in the track's own
// frame (track-math traceSample), and Circuito Enzo crosses itself at the bridge, so a sample projected onto the nearest
// stretch of the whole lap can land on the other lobe. Before 4 Dec 2026 both broke a seed from Enzo's board: offsets of
// hundreds of metres and no lap. The posted lap here is the floor line driven by the sim and posted as race.js posts it.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSim } from '../tools/lapsim/sim.mjs';
import { postedLap } from '../tools/lapsim/post-body.mjs';
import { seedLine } from '../tools/lapsim/opt.mjs';

const enzoRes = JSON.parse(readFileSync('tools/lapsim/results/enzo.json', 'utf8'));
const enzoLine = JSON.parse(readFileSync(`qa/fixtures/lapsim/line-enzo-${enzoRes.floorMs}.json`, 'utf8'));

async function enzoSim() {
  const { trackForCli } = await import('../tools/lapsim/sim.mjs');
  const T = await import('../ecosystem/js/terrain.js');
  const hub = T.terrainConfig(), track = await trackForCli('enzo');
  return { sim: await makeSim({ track, props: 'cleared' }), restore: () => T.configureTerrain(hub) };
}

test('a lap posted on Circuito Enzo seeds the optimiser on the line it drove, and that seed is a lap', async () => {
  const { sim, restore } = await enzoSim();
  try {
    const r = sim.runLap(sim.pathFrom(enzoLine.ctrl, enzoLine.DS), { look: enzoLine.look, thrFn: sim.throttleFrom(enzoLine.thr, enzoLine.DS), log: true });
    const body = postedLap(sim, r, 'fixture');
    const { ctrl, thr } = seedLine(sim, { ghost: body }, enzoLine.DS, 38);
    assert.equal(ctrl.length, enzoLine.ctrl.length); assert.ok(thr.every((v) => v === 1), 'full throttle: a trace carries no throttle');
    const far = Math.max(...ctrl.map(Math.abs)), widest = Math.max(...enzoLine.ctrl.map(Math.abs));
    assert.ok(far <= widest + 3, `the seed runs at most ${far.toFixed(1)} m off the centreline; the line it was driven on ${widest.toFixed(1)}`);
    // The board's copy (every 100 ms, rounded to 0.1 m, in the track's frame) seeds the same line as the car's own path logged
    // every frame in world coordinates. Neither replays at the floor: a path the car drove, chased as a target, is about 1.3 s
    // slower with 2 wall hits (the pursuit cuts inside it), which is why the optimiser climbs from a seed.
    const thrFn = sim.throttleFrom(enzoLine.thr, enzoLine.DS), run = (c) => sim.runLap(sim.pathFrom(c, enzoLine.DS), { look: enzoLine.look, thrFn });
    const own = sim.ghostPath(r.path.map((p) => [p[0], p[7], p[8]])), ownCtrl = ctrl.map((_, i) => own(i * enzoLine.DS));
    const seed = run(ctrl), ref = run(ownCtrl);
    assert.ok(seed.valid, `the seed with the floor's lifts is a lap (${seed.reason})`); assert.ok(ref.valid, ref.reason);
    assert.ok(Math.abs(seed.ms - ref.ms) <= 150, `the board's seed ${seed.ms} against the car's own path ${ref.ms}`);
    // Where the line sweeps across the road at 36 m/s, samples 100 ms apart are 3.6 m apart and the straight between two of them
    // misses the curve by up to about 2.4 m (s 732 to 774); everywhere else the two agree to within a metre
    const gaps = ctrl.map((c, i) => Math.abs(c - ownCtrl[i])), mean = gaps.reduce((a, b) => a + b) / gaps.length;
    assert.ok(Math.max(...gaps) <= 3, `widest gap to the car's own path ${Math.max(...gaps).toFixed(2)} m`);
    assert.ok(mean <= 0.3, `mean gap ${mean.toFixed(2)} m`);
  } finally { restore(); }
});

test('seedLine keeps a line file as it is and refuses a file that is neither', async () => {
  const { sim, restore } = await enzoSim();
  try {
    assert.deepEqual(seedLine(sim, enzoLine, enzoLine.DS, 38), { ctrl: enzoLine.ctrl, thr: enzoLine.thr });
    assert.throws(() => seedLine(sim, { nope: 1 }, enzoLine.DS, 38), /neither a ctrl line nor a ghost/);
  } finally { restore(); }
});
