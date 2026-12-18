// The Lagoon v3 launch shots (design 2026-12-17-lagoon-v3-design.md, plan Task 10): the Climb to the brow's airtime from the
// chase, a slow orbit of the summit hairpin with the lighthouse and the lake by day and by night, the Corkscrew from trackside
// low on the descent, and the landing past the water jump at the foot of the hill; a 15 to 20 s cut of them for the launch
// post, three stills (the summit by day and by night, the brow) and the 1200 x 630 card's background. On tools/cine.mjs as
// tools/enzo-shots.mjs is (virtual clock, page-side cameras, one segment per shot).
//   node tools/lagoon-shots.mjs [base] [--shots a,b] [--no-audio] [--size=WxH]
//     → tools/out/showcase/lagoon-launch.mp4 (the cut), lagoon-<shot>.mp4 (each shot alone), lagoon-summit-day.png,
//       lagoon-summit-night.png, lagoon-brow.png, and tools/og-lagoon-world.png (the card's background: node tools/og-eco.mjs
//       lagoon then renders ecosystem/img/og-lagoon.png)
// Serve the site first (PORT=8766 node qa/serve.mjs). Nothing names a path into one checkout: the line and the outputs resolve
// from this file.
//
// The car is the world's own car on its own physics, steered round the lap optimiser's floor line
// (qa/fixtures/lapsim/line-lagoon-21697.json) by the lap simulator's pure-pursuit controller (tools/lapsim/sim.mjs runLap) with
// the line's throttle, so it climbs, crests the brow and takes the jump as a player's car does. No second car.
import { createKit } from './cine.mjs';
import { readFileSync, copyFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const LINE = JSON.parse(readFileSync(new URL('../qa/fixtures/lapsim/line-lagoon-21697.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const sizeArg = args.find((a) => a.startsWith('--size=')), sized = !!sizeArg;
const SIZE = sized ? sizeArg.slice(7).split('x').map(Number) : [1920, 1080];
const kit = await createKit({ name: 'lagoon-launch', size: SIZE, query: '&car=2' }); // design 2, the winged one, in the hub green
const { OUT, FR, rec, skip, dayPage, nightPage, render, finish } = kit;
const CLIPS = process.env.CLIPS || new URL('../../Strike/data/x-clips/', import.meta.url).pathname; // CLIPS= overrides

// Page-side: the Lagoon made the active track, the floor line as a lateral offset and a throttle by lap distance, and a driver
// that steers our car round it. Runs once per page (day, night).
async function LAGOON(line) {
  const T = await import('/ecosystem/js/terrain.js'), R = await import('/ecosystem/js/race.js');
  const C = window.__cine, e = C.e;
  const id = T.tracks().find((t) => t.id.startsWith('lagoon-')).id;
  if (T.trackDef()?.id !== id && T.setActiveTrack(id)) R.onTrackChange(id);
  R.setGhostPref(false);
  // The bloom's bright pass clamped at 4, as enzo-shots.mjs does: under SwiftShader a lone half-float spike can bloom into a
  // white disc for a frame. Clip-side only.
  const b = e.post?.bloom, m = b?.materialHighPassFilter, from = 'vec4 texel = texture2D( tDiffuse, vUv );';
  if (m && m.fragmentShader.includes(from)) { m.fragmentShader = m.fragmentShader.replace(from, 'vec4 texel = min( texture2D( tDiffuse, vUv ), vec4( 4.0 ) );'); m.needsUpdate = true; }
  const tr = T.trackDef(), L = tr.len;
  const wrap = (s) => ((s % L) + L) % L;
  const n = line.ctrl.length, DS = line.DS;
  const lat = (s) => { // sim.mjs pathFrom (Catmull-Rom through the control offsets)
    const u = (((s / DS) % n) + n) % n, i = Math.floor(u), f = u - i, c = line.ctrl;
    const p0 = c[(i - 1 + n) % n], p1 = c[i % n], p2 = c[(i + 1) % n], p3 = c[(i + 2) % n];
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  };
  const thr = (s) => line.thr[((Math.round(s / DS) % n) + n) % n]; // sim.mjs throttleFrom
  const on = (s) => { const p = tr.at(wrap(s)), v = lat(wrap(s)); return { x: p.x + p.rx * v, z: p.z + p.rz * v, fx: p.fx, fz: p.fz }; };
  const project = (x, z, hint) => { let best = 1e9, bs = hint; for (let s = hint - 6; s <= hint + 30; s += 0.25) { const p = tr.at(wrap(s)), d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bs = s; } } return bs; };
  const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let st = null; // { s: our lap distance (unwrapped) }
  const place = (s, speed, flat = false) => {
    const p = on(s), level = T.placeLevel(p.x, p.z, wrap(s)), q = on(s + 2);
    Object.assign(e.car.s, { x: p.x, z: p.z, level, y: e.groundHeight(p.x, p.z, level), heading: Math.atan2(-(q.x - p.x), -(q.z - p.z)), speed, steer: 0, vy: 0, air: false, boost: 0, airTime: 0 });
    e.placeCamera(0, true);
    st = { s, flat };
  };
  window.__auto = () => {
    if (!st) return;
    const c = e.car.s;
    st.s = project(c.x, c.z, st.s);
    const ahead = st.s + Math.max(5, line.look * Math.max(0.6, c.speed / 24)), t = on(ahead);
    const dx = t.x - c.x, dz = t.z - c.z, Ld = Math.hypot(dx, dz), err = ang(Math.atan2(-dx, -dz) - c.heading);
    const omega = (2 * Math.max(c.speed, 1) * Math.sin(err)) / Math.max(Ld, 1);
    e.keys.steer = Math.max(-1, Math.min(1, omega / 2.2));
    e.keys.up = st.flat || thr(wrap(st.s)) >= 0.5;
  };
  const fov = (v) => { if (e.camera.fov !== v) { e.camera.fov = v; e.camera.updateProjectionMatrix(); } };
  const stop = () => { st = null; e.keys.steer = null; e.keys.up = false; C.stop(); fov(55); };
  // The big lake (the track's first lake) in the world, and the lighthouse's spot (lagoon-dress-math.js)
  const lake = (tr.water || []).find((w) => w.kind === 'lake'), [lx, lz] = tr.toWorld(lake.centre[0], lake.centre[1]);
  const { landmarkSpot } = await import('/ecosystem/js/lagoon-dress-math.js');
  const lh = landmarkSpot(tr);
  window.__lagoon = { T, tr, L, on, place, stop, fov, wrap, lake: { x: lx, z: lz }, lh, ramp: tr.ramps?.[0] ?? null, s: () => st && wrap(st.s) };
  return { id, L: +L.toFixed(1), lake: [+lx.toFixed(1), +lz.toFixed(1)], lighthouse: [+lh.x.toFixed(1), +lh.z.toFixed(1)] };
}

const ready = new WeakSet();
async function lagoonPage(theme) {
  const page = theme === 'dark' ? await nightPage() : await dayPage();
  if (!ready.has(page)) { console.log(theme, JSON.stringify(await page.evaluate(LAGOON, LINE))); ready.add(page); }
  return page;
}
// Set a shot up twice (enzo-shots.mjs): once to bring the car and camera there so the models near the camera build, then
// again from the start, so nothing pops in on camera
async function setUp(page, fn, arg) {
  await page.evaluate(fn, arg);
  await skip(page, 1.0);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
  await skip(page, 0.2);
  await page.evaluate(fn, arg);
}
const where = (page) => page.evaluate(() => { const c = window.__cine.e.car.s, E = window.__lagoon, p = window.__cine.e.camera.position; return { s: E.s(), v: c.speed, y: c.y, air: c.air, camAbove: p.y - window.__cine.ground(p.x, p.z) }; });
const TRACE = process.env.TRACE === '1';
// Every frame: the camera must stay over the ground (Step 3: no camera inside the hill); a shot logs its lowest clearance
const watch = (page, tag, low) => async (t, i) => {
  const w = await where(page);
  low.min = Math.min(low.min, w.camAbove);
  if (w.air && low.air == null) low.air = i;
  if (low.crestAt != null && low.crest == null && w.s >= low.crestAt) low.crest = i;
  if (TRACE && i % 6 === 0) console.log(`  ${tag} f${i} s${w.s?.toFixed(1)} v${w.v.toFixed(1)} y${w.y.toFixed(2)} air${w.air ? 1 : 0} cam+${w.camAbove.toFixed(2)}`);
};
const report = (tag, low) => { console.log(`  ${tag}: camera at least ${low.min.toFixed(2)} m over the ground${low.air != null ? `, airborne from frame ${low.air}` : ''}`); if (low.min < 0.5) throw new Error(`${tag}: the camera dips into the ground (${low.min.toFixed(2)} m)`); };
const brow = {}; // the climb's frame on the brow's crest, for the brow still

// 01-climb: from the chase, low and a little to the right, up the Climb's last stretch and over the Lookout brow (s 217) into
// T5. The world's car keeps to the ground over the brow, even flat out at 30 m/s (TRACE=1, 18 Dec), so the shot is the crest
// and the drop beyond it, not airtime. On the line's own throttle from 28 m/s at s 160 the car is on the crest 1.9 s in.
async function climb() {
  const page = await lagoonPage('light');
  await setUp(page, () => {
    const E = window.__lagoon, C = window.__cine;
    E.place(160, 28);
    C.cam(C.chase(7.5, 2.4, 1.2, { ahead: 8, lift: 1.4, k: 7 }));
  });
  const low = { min: Infinity, crestAt: 217 };
  await rec(page, 3.6, watch(page, 'climb', low));
  report('01-climb', low); brow.frame = low.crest;
  await page.evaluate(() => window.__lagoon.stop());
}

// 02-summit: a slow orbit of the summit hairpin. The orbit's centre is the hairpin's apex (s 310) and the camera stands on the
// far side of it from the lake, 38 m out and 13 m over the ground, so the hairpin, the lighthouse beyond it and the lake
// beyond that line up in frame; it swings 24° round over the shot while the car rounds the hairpin below. It swings one way
// only from the line through the lake: on the other side the summit stand fills the frame's right edge (draft, 18 Dec).
async function summit(theme, secs, { card = false } = {}) {
  const page = await lagoonPage(theme);
  await setUp(page, () => {
    const E = window.__lagoon, C = window.__cine;
    const O = { r: 38, up: 13, swing: 24, secs: 3.6, fov: 42, start: 276, speed: 16, ...window.__summit };
    E.place(O.start, O.speed);
    const a = E.tr.at(310), cx = a.x * 0.5 + E.lh.x * 0.5, cz = a.z * 0.5 + E.lh.z * 0.5;
    const away = Math.atan2(cz - E.lake.z, cx - E.lake.x); // from the lake through the centre: the camera's side
    C.cam((c, t) => {
      E.fov(O.fov);
      const th = away + ((O.swing * Math.PI) / 180) * (t / O.secs), px = cx + Math.cos(th) * O.r, pz = cz + Math.sin(th) * O.r;
      const py = Math.max(C.ground(px, pz) + O.up, C.ground(px, pz) + 3);
      return { px, py, pz, lx: cx * 0.75 + c.x * 0.25, ly: C.ground(cx, cz) + 2, lz: cz * 0.75 + c.z * 0.25, k: 60, lk: 6 };
    });
  });
  // The card: 1.2 s in, so the car is whole in the frame (at the shot's opening frame it is cut by the card's right edge)
  if (card) { await skip(page, 1.2); await rec(page, 1 / 30); await page.evaluate(() => window.__lagoon.stop()); return; }
  const low = { min: Infinity };
  await rec(page, secs, watch(page, `summit-${theme}`, low));
  report(`02-summit-${theme}`, low);
  await page.evaluate(() => window.__lagoon.stop());
}

// 03-corkscrew: at trackside on T8's outside (s 462), 4 m up so the lens sees over T8's tyre wall, looking back up the descent:
// the car comes down out of T7 at the lens and turns away through T8. The draft's camera, low on the inside, saw only tyres
async function corkscrew() {
  const page = await lagoonPage('light');
  await setUp(page, () => {
    const E = window.__lagoon, C = window.__cine;
    E.place(405, 26); // s 418 at 27 m/s came into T7 too fast and stuck on its wall (draft, 18 Dec)
    const K = { s: 462, off: -12, up: 4, ...window.__cork };
    const p = E.tr.at(K.s), k = { x: p.x + p.rx * K.off, z: p.z + p.rz * K.off };
    C.cam(C.fixed(k.x, C.ground(k.x, k.z) + K.up, k.z, { lk: 7, lift: 0.9 }));
  });
  await skip(page, 1 / 30); // the sky dome follows the camera a frame late after a jump across the world
  await skip(page, 0.7); // the first 0.7 s is the car small and far up the hill: the shot (and its poster) opens with it in T7
  const low = { min: Infinity };
  await rec(page, 2.4, watch(page, 'corkscrew', low));
  report('03-corkscrew', low);
  await page.evaluate(() => window.__lagoon.stop());
}

// 04-jump: low beside the landing on the far bank (lagoon.js: the ramp's low end at s 532, the water's far bank at s 559.5),
// looking back at the ramp: the car comes off the lip, over the water and lands at the lens
async function jump() {
  const page = await lagoonPage('light');
  await setUp(page, () => {
    const E = window.__lagoon, C = window.__cine;
    E.place(518, 22);
    const J = { s: 566, off: -10, up: 1.2, ...window.__jump };
    const p = E.tr.at(J.s), k = { x: p.x + p.rx * J.off, z: p.z + p.rz * J.off };
    C.cam(C.fixed(k.x, C.ground(k.x, k.z) + J.up, k.z, { lk: 9, lift: 0.9 }));
  });
  await skip(page, 1 / 30);
  const low = { min: Infinity };
  await rec(page, 2.0, watch(page, 'jump', low)); // past 2 s the car runs off behind the checkpoint gate's pole
  report('04-jump', low);
  await page.evaluate(() => window.__lagoon.stop());
}

const SHOTS = [
  ['01-climb', climb],
  ['02-summit-day', () => summit('light', 3.6)],
  ['03-corkscrew', corkscrew],
  ['04-jump', jump],
  ['05-summit-night', () => summit('dark', 3.6)],
  // The card's background: the day summit's opening frame at 1200 x 630. Not part of the cut.
  ['06-card', async () => {
    const page = await lagoonPage('light');
    await page.setViewportSize({ width: 1200, height: 630 });
    await summit('light', 0, { card: true });
    await page.setViewportSize({ width: SIZE[0], height: SIZE[1] });
  }, { extra: true }],
];
// The cut opens on the summit at night (the lighthouse's beam over the lake) and closes on it by day
const CUT = ['05-summit-night', '01-climb', '03-corkscrew', '04-jump', '02-summit-day'].map((n) => SHOTS.find(([m]) => m === n));

await render(SHOTS);
if (brow.frame != null) writeFileSync(`${FR}brow.json`, JSON.stringify(brow));
await finish(CUT, {});
if (!sized) {
  mkdirSync(CLIPS, { recursive: true });
  const outs = [`${OUT}lagoon-launch.mp4`];
  for (const [n, , o] of SHOTS) {
    if (o?.extra || !existsSync(`${FR}${n}.mp4`)) continue;
    const out = `${OUT}lagoon-${n.replace(/^\d+-/, '')}.mp4`;
    execSync(`ffmpeg -y -loglevel error -i ${FR}${n}.mp4 -c copy -movflags +faststart ${out}`);
    outs.push(out);
  }
  // The brow still: the car on the crest
  const b = existsSync(`${FR}brow.json`) ? JSON.parse(readFileSync(`${FR}brow.json`, 'utf8')).frame : null;
  const stills = [['02-summit-day', 'f0000.png', 'lagoon-summit-day.png'], ['05-summit-night', 'f0000.png', 'lagoon-summit-night.png']];
  if (b != null) stills.push(['01-climb', `f${String(b).padStart(4, '0')}.png`, 'lagoon-brow.png']);
  for (const [n, f, still] of stills) if (existsSync(`${FR}${n}/${f}`)) { copyFileSync(`${FR}${n}/${f}`, `${OUT}${still}`); outs.push(`${OUT}${still}`); }
  if (existsSync(`${FR}06-card/f0000.png`)) copyFileSync(`${FR}06-card/f0000.png`, new URL('./og-lagoon-world.png', import.meta.url).pathname);
  for (const f of outs) if (existsSync(f)) copyFileSync(f, `${CLIPS}${f.split('/').pop()}`);
  console.log(`copied to ${CLIPS}: ${outs.map((f) => f.split('/').pop()).join(', ')}`);
}
process.exit(0);
