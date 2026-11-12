// The gate teaser (Ben, 13 Nov 2026): a short night clip for the first tease post. The car comes up the road out of Token &
// Governance and stops at the closed gate, the sign holds, then the camera lifts over the hoarding for a look at what is behind
// it and the picture fades. On tools/cine.mjs as tools/enzo-shots.mjs is.
//   node tools/gate-teaser.mjs http://127.0.0.1:8766 [--day] [--shots a,b] [--no-audio] [--size=WxH]
//     → tools/out/showcase/gate-teaser.mp4, copied to the clips folder
// Serve the site as 127.0.0.1, NOT localhost (PORT=8766 node qa/serve.mjs): on localhost the hidden track shows open and there
// is no hoarding to film.
import { createKit } from './cine.mjs';
import { copyFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
if (!args.some((a) => a.startsWith('http'))) args.unshift('http://127.0.0.1:8766');
const sized = args.some((a) => a.startsWith('--size='));
const DAY = args.includes('--day'), NAME = DAY ? 'gate-teaser-day' : 'gate-teaser'; // --day: the same three shots in daylight
const kit = await createKit({ name: NAME, args, size: [1920, 1080], query: '&car=2' });
const { OUT, rec, skip, nightPage, dayPage, render, finish } = kit;
const CLIPS = process.env.CLIPS || new URL('../../Strike/data/x-clips/', import.meta.url).pathname;

// Page-side: where the gate stands (as build.js buildHoarding works it out), the road to it, and the track's middle
async function GATE() {
  const H = await import('/ecosystem/js/hoarding-math.js'), K = await import('/ecosystem/js/content.js');
  const C = window.__cine, T = C.T, e = C.e;
  const raw = T.roads.find((r) => r.kind === 'track-road' && r.to === 'enzo');
  const track = T.tracks().find((t) => T.roads.some((r) => r.kind === 'track' && r.track === t.id && r.from === raw.to));
  const line = H.offsetHull(H.hullOf(track.worldPoints), K.TRACK_GATE.offset);
  const pts = Array.from({ length: 101 }, (_, k) => { const p = raw.curve.getPointAt(k / 100); return [p.x, p.z]; });
  const spot = H.gateSpot(line, pts);
  const road = C.roadBy('track-road', raw.to);
  let gs = 0, best = 1e9;
  for (let s = 0; s < road.len; s += 0.25) { const p = road.at(s), d = Math.hypot(p.x - spot.x, p.z - spot.z); if (d < best) { best = d; gs = s; } }
  const start = (track.at ? track.at(0) : null), mid0 = track.worldPoints.reduce((a, p) => [a[0] + p[0] / track.worldPoints.length, a[1] + p[1] / track.worldPoints.length], [0, 0]);
  // The eye's target behind the hoarding: the start line (the arch, the stand, the tower), a little of the way back towards the track's middle
  const mid = start ? [start.x + (mid0[0] - start.x) * 0.12, start.z + (mid0[1] - start.z) * 0.12] : mid0;
  const fov = (v) => { if (e.camera.fov !== v) { e.camera.fov = v; e.camera.updateProjectionMatrix(); } };
  window.__gate = { spot, road, gs, mid, fov, y: C.ground(spot.x, spot.z), H: K.TRACK_GATE.height };
  return { gs: +gs.toFixed(1), len: +road.len.toFixed(1), spot: [+spot.x.toFixed(1), +spot.z.toFixed(1)], mid: mid.map((v) => +v.toFixed(1)) };
}

let ready = false;
async function page0() {
  const page = DAY ? await dayPage() : await nightPage();
  if (!ready) { console.log(JSON.stringify(await page.evaluate(GATE))); ready = true; }
  return page;
}
// Set up twice, so the models near the camera are in before the first frame (enzo-shots.mjs setUp)
async function setUp(page, fn, arg) {
  await page.evaluate(fn, arg);
  await skip(page, 1.0);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
  await skip(page, 0.2);
  await page.evaluate(fn, arg);
}
// The car eases to a stop `gap` m short of the gate
const brake = (page, gap) => page.evaluate((gap) => {
  const G = window.__gate, C = window.__cine, e = C.e, c = e.car.s, left = G.gs - gap - Number(C.s() ?? 0);
  if (left < 30) { e.keys.up = false; c.speed = Math.min(c.speed, Math.max(0, left) < 0.3 ? 0 : Math.sqrt(2 * 6.5 * Math.max(0, left)) + 0.4); }
}, gap);
const O = JSON.parse(process.env.GT || '{}'); // framing overrides while drafting

const SHOTS = [
  // The approach: a low camera beside the road, short of the gate. The car comes up out of the dark, passes the lens and the
  // camera turns with it onto the gate as it stops.
  ['01-approach', async () => {
    const page = await page0();
    await setUp(page, (o) => {
      const G = window.__gate, C = window.__cine;
      const A = { from: 78, speed: 19, camBack: 26, side: 5.5, up: 0.9, ...o.a };
      C.place(G.road, G.gs - A.from, 0, A.speed);
      C.follow(G.road, G.gs - A.from, 0);
      const p = C.lanePt(G.road, G.gs - A.camBack, A.side);
      G.fov(42);
      C.cam((c) => { G.fov(42); return { px: p.x, py: C.ground(p.x, p.z) + A.up, pz: p.z, lx: c.x, ly: c.y + 0.9, lz: c.z, k: 60, lk: 7 }; });
    }, O);
    await rec(page, O.aSecs ?? 5.2, async () => { await brake(page, O.gap ?? 9); });
  }],
  // The sign: from behind the stopped car, low, creeping in, the lens on the sign's two lines
  ['02-sign', async () => {
    const page = await page0();
    await page.evaluate((o) => {
      const G = window.__gate, C = window.__cine, e = C.e;
      const S = { back: 9, up: 1.5, side: -2.2, creep: 1.6, ...o.s };
      e.car.s.speed = 0; e.keys.up = false;
      C.cam((c, t) => {
        G.fov(38);
        const p = C.rel(c, S.back - S.creep * Math.min(1, t / 3), S.up, S.side);
        return { px: p.x, py: p.y, pz: p.z, lx: G.spot.x, ly: G.y + G.H * 0.62, lz: G.spot.z, k: 5, lk: 5 };
      });
    }, O);
    await rec(page, O.sSecs ?? 2.6, async () => { await brake(page, O.gap ?? 9); });
  }],
  // The look over: from behind the car the camera lifts until it clears the hoarding's top, and the eye rises from the sign to
  // what stands behind it
  ['03-over', async () => {
    const page = await page0();
    await page.evaluate((o) => {
      const G = window.__gate, C = window.__cine, e = C.e;
      const V = { y0: 2.3, y1: 10.5, in: -4.5, back: 15, side: -2.2, secs: 5.4, look: 1, lift: 5, fov: 50, ...o.v };
      e.car.s.speed = 0; e.keys.up = false;
      const sm = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
      C.cam((c, t) => {
        G.fov(V.fov);
        const u = sm(t / V.secs), d = -V.back + (V.in + V.back) * u; // metres past the gate along the road
        const px = G.spot.x + G.spot.tx * d - G.spot.tz * V.side * (1 - u), pz = G.spot.z + G.spot.tz * d + G.spot.tx * V.side * (1 - u);
        // the eye starts on the sign and lifts to the middle of the track as the camera clears the hoarding's top
        const w = sm((u - 0.25) / 0.75) * V.look;
        const lx = G.spot.x + (G.mid[0] - G.spot.x) * w, lz = G.spot.z + (G.mid[1] - G.spot.z) * w;
        return { px, py: G.y + V.y0 + (V.y1 - V.y0) * u, pz, lx, ly: G.y + G.H * 0.62 + (V.lift - G.H * 0.62) * w, lz, k: 8, lk: 6 };
      });
    }, O);
    await rec(page, O.vSecs ?? 5.2);
    await page.evaluate(() => { window.__cine.stop(); window.__gate.fov(55); });
  }],
];

await render(SHOTS);
const { out } = await finish(SHOTS, {});
if (!sized) { mkdirSync(CLIPS, { recursive: true }); copyFileSync(out, `${CLIPS}${NAME}.mp4`); console.log(`copied to ${CLIPS}${NAME}.mp4`);
  // The look over the hoarding alone (the last shot, with the cut's sound), for the day-before post
  const peek = `${CLIPS}${NAME}-peek.mp4`;
  execSync(`ffmpeg -y -loglevel error -ss 7.8 -i ${out} -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart ${peek}`);
  console.log(`copied to ${peek}`);
}
process.exit(0);
