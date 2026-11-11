// The Circuito Enzo launch shots (design 2026-11-11-circuito-enzo-design.md section 9, plan Task 15): the over and under
// crossing by day and by night, a slow high pass over the whole 8, Turn 1 from trackside at the main stand, the ramp and its
// boost; a 15 to 20 s cut of them for the launch post; two stills of the crossing and a 1200 x 630 card. On tools/cine.mjs as
// tools/showcase-trailer.mjs is (virtual clock, page-side cameras, one segment per shot).
//   node tools/enzo-shots.mjs [base] [--shots a,b] [--no-audio] [--size=WxH]
//     → tools/out/showcase/enzo-launch.mp4 (the cut), enzo-<shot>.mp4 (each shot alone), enzo-over-under-day.png,
//       enzo-over-under-night.png, enzo-card.png (1200 x 630)
// The track ships hidden, so the site must be served as localhost (PORT=8766 node qa/serve.mjs), where hidden tracks show.
// Nothing here names a path into one checkout: the line and the outputs resolve from this file, so the same command re-renders
// from any worktree (a later grandstand, say).
//
// The cars. Ours is the world's own car on its own physics, steered round the lap optimiser's floor line
// (qa/fixtures/lapsim/line-enzo-39359.json) by the lap simulator's pure-pursuit controller (tools/lapsim/sim.mjs runLap) with
// the line's throttle, so it takes the bridge's levels as a player's car does (car.js latches the deck from the embankment and
// the ground from beneath). The second car, "Juno", is a stood-in visitor (peersInject) moved along the same line a fixed lap
// distance ahead of ours, with its deck level sent as a pose on the deck sends it (l: 1, peers.js movePeer), so the world's own
// peer code draws it on the level it is on. Its offset is chosen so it is on the deck as our car passes beneath.
import { createKit } from './cine.mjs';
import { readFileSync, copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const LINE = JSON.parse(readFileSync(new URL('../qa/fixtures/lapsim/line-enzo-39359.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const sizeArg = args.find((a) => a.startsWith('--size=')), sized = !!sizeArg;
const SIZE = sized ? sizeArg.slice(7).split('x').map(Number) : [1920, 1080];
const kit = await createKit({ name: 'enzo-launch', size: SIZE, query: '&car=2' }); // our car: design 2, the winged one, in the hub green
const { only, OUT, FR, rec, skip, dayPage, nightPage, render, finish } = kit;
const CLIPS = process.env.CLIPS || new URL('../../Strike/data/x-clips/', import.meta.url).pathname; // beside this checkout's parent; CLIPS= overrides

// Page-side: Circuito Enzo made the active track, the floor line as a lateral offset and a throttle by lap distance, a driver
// that steers our car round it, and Juno moved along it ahead of us. Runs once per page (day, night).
async function ENZO(line) {
  const T = await import('/ecosystem/js/terrain.js'), R = await import('/ecosystem/js/race.js');
  const C = window.__cine, e = C.e;
  const id = T.tracks().find((t) => t.id.startsWith('enzo-')).id;
  if (T.trackDef()?.id !== id && T.setActiveTrack(id)) R.onTrackChange(id);
  R.setGhostPref(false); // no board ghost: Juno is the second car
  // The bloom's bright pass clamped at 4 (a glow source is 1.15, post.js GLOW): under SwiftShader a tree at the frame's edge
  // can write a lone half-float spike (8188) that the bloom spreads into a white disc for one frame (01-over-under, frame 48,
  // 12 Nov 2026; see the task report). Clip-side only; the world's own bloom is untouched.
  const b = e.post?.bloom, m = b?.materialHighPassFilter, from = 'vec4 texel = texture2D( tDiffuse, vUv );';
  if (m && m.fragmentShader.includes(from)) { m.fragmentShader = m.fragmentShader.replace(from, 'vec4 texel = min( texture2D( tDiffuse, vUv ), vec4( 4.0 ) );'); m.needsUpdate = true; }
  const tr = T.trackDef(), L = tr.len, dk = T.decks.find((d) => d.track === id);
  const wrap = (s) => ((s % L) + L) % L;
  const n = line.ctrl.length, DS = line.DS;
  const lat = (s) => { // sim.mjs pathFrom (Catmull-Rom through the control offsets)
    const u = (((s / DS) % n) + n) % n, i = Math.floor(u), f = u - i, c = line.ctrl;
    const p0 = c[(i - 1 + n) % n], p1 = c[i % n], p2 = c[(i + 1) % n], p3 = c[(i + 2) % n];
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  };
  const thr = (s) => line.thr[((Math.round(s / DS) % n) + n) % n]; // sim.mjs throttleFrom
  const on = (s, bend = null) => { const p = tr.at(wrap(s)), v = bent(bend, s, lat(wrap(s))); return { x: p.x + p.rx * v, z: p.z + p.rz * v, fx: p.fx, fz: p.fz }; };
  // A shot may bend our car's line for a stretch ({ from, to, v }: lap distances and the offset held between them, eased in and
  // out over 15 m): 04-ramp puts it over the middle of the ramp, which the floor line only clips at its edge
  const sm = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
  const bent = (b, s, v) => { if (!b) return v; const w = sm((s - b.from + 15) / 15) * (1 - sm((s - b.to) / 15)); return v + (b.v - v) * w; };
  // Lap distance of (x, z) near `hint` (searched a little behind and ahead, so the crossing never swaps arms)
  const project = (x, z, hint) => { let best = 1e9, bs = hint; for (let s = hint - 6; s <= hint + 30; s += 0.25) { const p = tr.at(wrap(s)), d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bs = s; } } return bs; };
  const levelAt = (x, z, s) => T.placeLevel(x, z, wrap(s));
  const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let st = null; // { s: our lap distance (unwrapped), friend: { id, ds, lead } }
  const place = (s, speed, friend = null, bend = null) => {
    const p = on(s, bend), level = levelAt(p.x, p.z, s), q = on(s + 2, bend);
    Object.assign(e.car.s, { x: p.x, z: p.z, level, y: e.groundHeight(p.x, p.z, level), heading: Math.atan2(-(q.x - p.x), -(q.z - p.z)), speed, steer: 0, vy: 0, air: false, boost: 0, airTime: 0 });
    e.placeCamera(0, true);
    st = { s, friend, bend };
    if (friend) { e.peersInject([{ id: friend.id, name: friend.name, colour: friend.colour, car: friend.car }]); moveFriend(true); }
  };
  // Juno: `ds` metres of lap ahead of us, drawn `lead` metres further on to make up the peers' render delay (150 ms behind
  // the newest pose), its heading along the line, l: 1 while its lap distance is on the deck's arm and it is on the footprint
  const moveFriend = (first = false) => {
    const f = st.friend, s = st.s + f.ds + (first ? 0 : f.lead), p = on(s), q = on(s + 2);
    const l = levelAt(p.x, p.z, s);
    f.log = `${f.id} s${wrap(s).toFixed(1)} l${l}`;
    e.peersMove(f.id, p.x, p.z, Math.atan2(-(q.x - p.x), -(q.z - p.z)), l);
  };
  window.__auto = () => {
    if (!st) return;
    const c = e.car.s;
    st.s = project(c.x, c.z, st.s);
    // sim.mjs runLap's pure pursuit: aim `look` m ahead (scaled by speed) on the line, steer by the heading error
    const ahead = st.s + Math.max(5, line.look * Math.max(0.6, c.speed / 24)), t = on(ahead, st.bend);
    const dx = t.x - c.x, dz = t.z - c.z, Ld = Math.hypot(dx, dz), err = ang(Math.atan2(-dx, -dz) - c.heading);
    const omega = (2 * Math.max(c.speed, 1) * Math.sin(err)) / Math.max(Ld, 1);
    e.keys.steer = Math.max(-1, Math.min(1, omega / 2.2));
    e.keys.up = thr(wrap(st.s)) >= 0.5;
    if (st.friend) moveFriend();
  };
  // A longer lens for a shot: set every frame from the shot's camera (the world eases the fov back towards its own each frame,
  // before the clip's camera runs), and put back at the shot's end
  const fov = (v) => { if (e.camera.fov !== v) { e.camera.fov = v; e.camera.updateProjectionMatrix(); } };
  const stop = () => { st = null; e.keys.steer = null; e.keys.up = false; C.stop(); e.peersInject(null); fov(55); };
  const sOf = (x, z, near) => wrap(project(x, z, near));
  const ramp = tr.ramps?.[0] ?? null; // { s, side, length, width }: its middle lane is side * (half - width / 2)
  window.__enzo = { T, tr, L, dk, on, lat, place, stop, fov, ramp, wrap, levelAt, sOf, s: () => st && wrap(st.s), friend: () => st?.friend?.log, sOver: dk.sOver, sUnder: dk.sUnder };
  return { id, L: +L.toFixed(1), deck: { x: +dk.x.toFixed(1), z: +dk.z.toFixed(1), y: +dk.deckY.toFixed(2), sOver: +dk.sOver.toFixed(1), sUnder: +dk.sUnder.toFixed(1), yaw: +dk.yaw.toFixed(3), yawUnder: +dk.yawUnder.toFixed(3) } };
}

const ready = new WeakSet();
async function enzoPage(theme) {
  const page = theme === 'dark' ? await nightPage() : await dayPage();
  if (!ready.has(page)) {
    console.log(theme, JSON.stringify(await page.evaluate(ENZO, LINE)));
    ready.add(page);
  }
  return page;
}
// Set a shot up twice: once to bring the car and camera there (the models near the camera build and load over the next second
// or so: the banner arch, the stand and the cypresses popped in a quarter second into the first cut of 03-turn1), then again
// from the start once they are in, so nothing pops in on camera
async function setUp(page, fn, arg) {
  await page.evaluate(fn, arg);
  await skip(page, 1.0);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
  await skip(page, 0.2);
  await page.evaluate(fn, arg);
}
const where = (page) => page.evaluate(() => { const c = window.__cine.e.car.s, E = window.__enzo; return `s${E.s()?.toFixed(1)} v${c.speed.toFixed(1)} y${c.y.toFixed(2)} l${c.level} air${c.air ? 1 : 0} b${c.boost.toFixed(2)} | ${E.friend() ?? ''}`; });
const TRACE = process.env.TRACE === '1';
const logEvery = (page, tag) => async (t, i) => { if (TRACE && i % 6 === 0) console.log(`  ${tag} f${i}`, await where(page)); };

// The crossing: our car under the deck while Juno crosses it. The camera stands beside the under arm on its outside (+, the last
// corner's outside), 36 m past the deck, 7 m up on a 36° lens, looking back along the arm at the bridge. It is not low: from
// 1.3 m the deck's parapets hid Juno entirely (only its name tag showed), and from the deck's own height up Juno's car reads
// above the parapet while the road under the deck stays in view beneath the slab. The shot opens on the crossing itself (our car
// under the deck's far half, Juno over it: the poster frame and the still), held in slow motion while our car is under or near
// the deck, then our car comes out at the lens.
const FRIEND = { id: 'juno', name: 'Juno', colour: '#f472b6', car: 1, lead: 12 }; // pink: clear of the teal, and of any red or yellow
async function overUnder(theme, secs, { card = false } = {}) {
  const page = await enzoPage(theme);
  if (process.env.OU) await page.evaluate((o) => { window.__ou = o; }, JSON.parse(process.env.OU));
  await setUp(page, (F) => {
    const E = window.__enzo, C = window.__cine;
    const O = { ahead: 36, side: 1, off: 4, up: 7, ly: 3.4, back: 16, lead: 12, fov: 36, ...window.__ou };
    E.place(E.sUnder - O.back, 30, { ...F, lead: O.lead, ds: E.sOver - E.sUnder });
    const p = E.tr.at(E.wrap(E.sUnder + O.ahead)), k = { x: p.x + p.rx * O.side * O.off, z: p.z + p.rz * O.side * O.off };
    const look = { x: E.dk.x, z: E.dk.z };
    C.cam((c) => { E.fov(O.fov); return { px: k.x, py: C.ground(k.x, k.z) + O.up, pz: k.z, lx: look.x * 0.6 + c.x * 0.4, ly: O.ly, lz: look.z * 0.6 + c.z * 0.4, k: 60, lk: 5 }; });
  }, FRIEND);
  await skip(page, 0.4); // Juno's car built and its first poses in
  if (card) { await rec(page, 1 / 30); await page.evaluate(() => window.__enzo.stop()); return; } // the one frame
  // Slow motion while our car is within a few metres of the deck's centre: the crossing held for the eye
  const slow = Number(process.env.SLOW || 0.3);
  await rec(page, secs, async (t, i) => {
    await logEvery(page, theme)(t, i);
    const d = await page.evaluate(() => { const E = window.__enzo; return E.s() - E.sUnder; });
    return d < 8 ? slow : d < 16 ? (1 + slow) / 2 : 1;
  });
  await page.evaluate(() => window.__enzo.stop());
}

const SHOTS = [
  ['01-over-under-day', () => overUnder('light', 2.8)],
  // The whole 8 from above: a page of its own, since the world's overview hook (which keeps every district drawn however far,
  // so the plazas round the track are not bare) holds the camera for good. The camera is over the world's west rim looking east
  // and down, so the rim stays behind it and the 8 lies across the frame with the world beyond; it slides along the 8's long
  // axis and sinks a little. Both cars race below, Juno a lap's half ahead, and the world's own clearClouds (as the opening
  // flight uses it) keeps the sightline free of cloud.
  ['02-high-pass', async () => {
    const page = await kit.open({ theme: 'light' });
    await page.evaluate(ENZO, LINE);
    await page.evaluate((F) => {
      const E = window.__enzo, e = window.__cine.e;
      E.place(E.sUnder - 120, 28, { ...F, ds: E.sOver - E.sUnder });
      const pts = E.tr.pts, cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      const fog = e.scene.fog;
      e.overview(cx, 400, cz, cx, cz);
      e.scene.fog = fog; fog.near = 420; fog.far = 1400;
      // The cloud layer (26 to 50 m) lies under the camera here, and clouds wrap round the camera within 250 m (sky.js), so at
      // this height they would wrap into view mid-shot: hidden for this page alone
      const sky = e.scene.children.find((c) => c.userData?.clearClouds);
      sky?.children.forEach((c) => { if (c.isInstancedMesh) c.visible = false; });
      const H = { back: 210, up: 250, slide: 70, sink: 14, secs: 4.5, ...window.__hpOpts };
      window.__hp = (t) => {
        const u = t / H.secs, z = cz + H.slide * (1 - 2 * u), x = cx - H.back, y = H.up - H.sink * u;
        e.camera.position.set(x, y, z);
        e.camera.lookAt(cx + 20, 0, cz + (z - cz) * 0.4);
      };
      window.__hp(0);
    }, FRIEND);
    await skip(page, 0.6, () => page.evaluate(() => window.__hp(0)));
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1500))); // every district's models in (a fresh page)
    await skip(page, 0.2, () => page.evaluate(() => window.__hp(0)));
    await rec(page, 4.5, async (t, i) => { await page.evaluate((t) => window.__hp(t), t); await logEvery(page, 'hp')(t, i); });
    await page.evaluate(() => window.__enzo.stop());
    await page.context().close();
  }],
  ['03-turn1', async () => {
    const page = await enzoPage('light');
    await setUp(page, () => {
      const E = window.__enzo, C = window.__cine;
      E.place(38, 28);
      // Low on the stand's side of the straight just past the banner arch, looking back down it: the car comes up the straight
      // with the main stand behind it, under the arch at the lens, and turns in to Turn 1 past it. The stand is background,
      // not the subject, so the shot works with whichever stand the straight has.
      const T1 = { s: 92, off: 10, up: 1.3, ...window.__t1 };
      const p = E.tr.at(T1.s), k = { x: p.x + p.rx * T1.off, z: p.z + p.rz * T1.off };
      C.cam(C.fixed(k.x, C.ground(k.x, k.z) + T1.up, k.z, { lk: 6, lift: 0.9 }));
    });
    await skip(page, 1 / 30); // one frame unrecorded: the sky dome follows the camera a frame late after a jump across the world
    await rec(page, 2.8, logEvery(page, 't1'));
    await page.evaluate(() => window.__enzo.stop());
  }],
  ['04-ramp', async () => {
    const page = await enzoPage('light');
    await setUp(page, () => {
      const E = window.__enzo, C = window.__cine;
      const r = E.ramp, v = r.side * (E.tr.half - r.width / 2);
      E.place(r.s - 24, 24, null, { from: r.s - 12, to: r.s + r.length + 4, v });
      // Low beside the landing on the far side from the ramp: the car comes off the lip at the lens, lands, and the boost
      // takes it away past
      const R = { at: r.length + 5, off: -10, up: 1.1, ...window.__ramp };
      const p = E.tr.at(r.s + R.at), o = r.side * R.off, k = { x: p.x + p.rx * o, z: p.z + p.rz * o };
      C.cam(C.fixed(k.x, C.ground(k.x, k.z) + R.up, k.z, { lk: 9, lift: 0.9 }));
    });
    await skip(page, 1 / 30);
    await rec(page, 2.8, logEvery(page, 'ramp'));
    await page.evaluate(() => window.__enzo.stop());
  }],
  ['05-over-under-night', () => overUnder('dark', 2.8)],
  // The 1200 x 630 card: the day crossing's opening frame, framed at the card's size. Not part of the cut.
  ['06-card', async () => {
    const page = await enzoPage('light');
    await page.setViewportSize({ width: 1200, height: 630 });
    await overUnder('light', 0, { card: true });
    await page.setViewportSize({ width: SIZE[0], height: SIZE[1] });
  }, { extra: true }],
];
// The cut opens on its strongest frame, the crossing at night, and closes on the crossing by day
const CUT = ['05-over-under-night', '02-high-pass', '03-turn1', '04-ramp', '01-over-under-day'].map((n) => SHOTS.find(([m]) => m === n));

await render(SHOTS);
await finish(CUT, {}); // segments not rendered this run are taken from the last run
// Each shot alone, as posted (faststart for X), the two stills and the card. A run at another --size is a draft: its segments
// stay under its own frames folder and nothing is copied out.
if (!sized) {
  mkdirSync(CLIPS, { recursive: true });
  const outs = [`${OUT}enzo-launch.mp4`];
  for (const [n, , o] of SHOTS) {
    if (o?.extra || !existsSync(`${FR}${n}.mp4`)) continue;
    const out = `${OUT}enzo-${n.replace(/^\d+-/, '')}.mp4`;
    execSync(`ffmpeg -y -loglevel error -i ${FR}${n}.mp4 -c copy -movflags +faststart ${out}`);
    outs.push(out);
  }
  for (const [n, still] of [['01-over-under-day', 'enzo-over-under-day.png'], ['05-over-under-night', 'enzo-over-under-night.png'], ['06-card', 'enzo-card.png']]) {
    if (existsSync(`${FR}${n}/f0000.png`)) { copyFileSync(`${FR}${n}/f0000.png`, `${OUT}${still}`); outs.push(`${OUT}${still}`); }
  }
  for (const f of outs) if (existsSync(f)) copyFileSync(f, `${CLIPS}${f.split('/').pop()}`);
  console.log(`copied to ${CLIPS}: ${outs.map((f) => f.split('/').pop()).join(', ')}`);
}
process.exit(0);
