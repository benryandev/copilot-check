// The Builders' Row clip (14 Nov 2026): a daylight drive down the row for an @StrikeDriveX post, from the Developers gate past Copilot
// Check, Copilot Watch, Strike Copilot, Strike tam-tam and Hizz to CrowdTime, ending on a hold at CrowdTime's glass tank while trades
// fall in. On tools/cine.mjs as tools/gate-teaser.mjs is (virtual clock, page-side cameras, one segment per shot, the world's own
// sound under it).
//   node tools/builders-row-clip.mjs [base] [--shots a,b] [--no-audio] [--size=WxH]
//     base defaults to https://strikedrive.xyz: the LIVE site, so the tank is seeded from Strike's real recent trades (the yard's
//     backfill). The balls that fall during the hold are injected through the QA hook (yardInject), about one a second, mostly small
//     with a few medium: the clip renders about thirty real seconds per second of picture, so the real stream would arrive far too
//     fast, and its socket is silenced.
//     Against a local server (PORT=8766 node qa/serve.mjs) Strike's API refuses the origin, so the tank would be empty: use live.
//     → tools/out/showcase/builders-row.mp4 re-encoded under ~14 MB, copied to the clips folder, six stills and a contact strip.
import { createKit } from './cine.mjs';
import { copyFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
if (!args.some((a) => a.startsWith('http'))) args.unshift('https://strikedrive.xyz');
const sized = args.some((a) => a.startsWith('--size='));
const NAME = 'builders-row';
// The trade socket is silenced: the clip renders about thirty real seconds to a second of picture, so Strike's real stream would arrive
// thirty times too fast (the tank would be hammered at its four-a-second ceiling); the balls that fall are injected at a believable pace
// Against a local server (shot 8 was re-rendered there on 14 Nov 2026, with the tank's perch fix that the live site did not have yet) Strike's
// API refuses the origin, so its three backfill calls are answered here with a realistic recent-trades list, mostly small with a few medium,
// the size of what the live site's tank was seeded with (about 170 balls)
const LOCAL = !/strikedrive\.xyz/.test(args.find((a) => a.startsWith('http')));
const MOCK_SYMS = ['BTC-USD', 'ETH-USD', 'SOL-USD', 'ADA-USD', 'XRP-USD', 'HYPE-USD'];
async function mockStrike(ctx) {
  await ctx.route(/workers\.dev/, (r) => r.abort());
  await ctx.route(/api\.strikefinance\.org/, async (route) => {
    const u = route.request().url(), json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/v2/markets')) return json({ markets: Object.fromEntries(MOCK_SYMS.map((s) => [s, { symbol: s, status: 'trading' }])) });
    if (u.includes('ticker/24hr')) return json(MOCK_SYMS.map((s, i) => ({ symbol: s, quoteVolume: String(1e6 - i * 1e4) })));
    if (u.includes('/trades')) {
      const s = new URL(u).searchParams.get('symbol'), k = MOCK_SYMS.indexOf(s), now = Date.now();
      return json(Array.from({ length: 14 }, (_, i) => { const q = Math.round(50 * Math.exp((Math.sin(i * 12.9898 + k * 7.3) * 0.5 + 0.5) ** 3.6 * 4.2)); return { id: `${s}-${i}`, price: '100', qty: String(q / 100), quoteQty: String(q), isBuyerMaker: Math.sin(i * 78.2 + k) > 0, time: now - 60000 - i * 5000 }; }));
    }
    return route.abort();
  });
}
const kit = await createKit({ name: NAME, args, size: [1920, 1080], routes: async (ctx) => { await ctx.routeWebSocket(/ws\/price/, () => {}); if (LOCAL) await mockStrike(ctx); } });
const { OUT, FR, FPS, rec, skip, dayPage, render, finish } = kit;
const CLIPS = process.env.CLIPS || new URL('../../Strike/data/x-clips/', import.meta.url).pathname;
const O = JSON.parse(process.env.BR || '{}'); // framing overrides while drafting

// Page-side: the row's shops (slot, front, road point), the road from the Developers gate to HQ as a path to drive (reversed), and
// the tank's frame
async function ROW() {
  const C = window.__cine, T = C.T, e = C.e;
  const spoke = T.roads.find((r) => r.kind === 'spoke' && r.to === 'developers');
  const fwd = C.road('developers');
  const len = fwd.len;
  // From the gate (the road's end) back towards HQ: s counts metres from the end, the frame points the other way
  const rev = { len, half: fwd.half, at: (s) => { const p = fwd.at(len - s); return { x: p.x, z: p.z, fx: -p.fx, fz: -p.fz, rx: p.fz, rz: -p.fx }; } };
  const shops = {};
  for (const s of T.builderSlots) {
    const dx = s.face[0] - s.x, dz = s.face[1] - s.z, l = Math.hypot(dx, dz);
    // metres from the gate along the road: the slot's nearest road point
    let best = 1e9, at = 0;
    for (let m = 0; m < len; m += 0.25) { const p = rev.at(m), d = Math.hypot(p.x - s.face[0], p.z - s.face[1]); if (d < best) { best = d; at = m; } }
    shops[s.key] = { x: s.x, z: s.z, fx: dx / l, fz: dz / l, lat: l, at, y: C.ground(s.x, s.z) };
  }
  const fov = (v) => { if (Math.abs(e.camera.fov - v) > 0.01) { e.camera.fov = v; e.camera.updateProjectionMatrix(); } };
  // Is a point inside a building's box, a signpost or a gate pillar (with a margin)? A camera must never be
  const inside = (x, y, z, m = 1.2) => e.colliders.some((k) => { if (k.top !== undefined && k.top < y - 0.3) return false; const dx = x - k.cx, dz = z - k.cz, lx = dx * k.c - dz * k.s, lz = dx * k.s + dz * k.c; return Math.abs(lx) < k.hx + m && Math.abs(lz) < k.hz + m; });
  // The world's name labels stay for the row's own shops; the far districts' labels (Lorenzo's tower and the rest) would crowd the
  // background of every shot, so they are hidden for the clip
  const mid = rev.at(len * 0.45), Vec = e.camera.position.constructor, w = new Vec();
  let hidden = 0;
  e.scene.traverse((o) => { if (o.isSprite) { o.getWorldPosition(w); if (Math.hypot(w.x - mid.x, w.z - mid.z) > 75 || Object.entries(shops).some(([k, v]) => k.startsWith('plot') && Math.hypot(w.x - v.x, w.z - v.z) < 5)) { o.visible = false; hidden++; } } }); // far districts' labels, and the two open plots' ("Your project here")
  window.__row = { rev, shops, len, fov, inside };
  return { hiddenLabels: hidden, len: +len.toFixed(1), shops: Object.fromEntries(Object.entries(shops).map(([k, v]) => [k, [+v.at.toFixed(1), +v.lat.toFixed(1)]])) };
}

let ready = false;
async function page0() {
  const page = await dayPage();
  if (!ready) { console.log(JSON.stringify(await page.evaluate(ROW))); ready = true; }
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
// The car cruises at a fixed pace down the row (set each frame; the world's own physics does the rest)
const cruise = (page, v) => page.evaluate((v) => { const c = window.__eco.car.s; if (!c.air) c.speed = v; }, v);
const warn = [];
const checkCam = (page, label) => page.evaluate((label) => (window.__camLog || []).length ? `${label}: camera inside a collider ${window.__camLog.length}x` : null, label).then((m) => m && warn.push(m));

// One shop's moment: the car drives past the shop's front while the camera, across the road, creeps along it looking up at the sign
// and the roof. `o` frames it: back (metres past the road's middle, negative = nearer the shop's own verge), dolly (metres along the
// road over the shot), y0 → y1 (camera height over the ground), look (height the lens aims at), fov.
function shopShot(key, secs, o = {}) {
  return async () => {
    const page = await page0();
    await setUp(page, (arg) => {
      const R = window.__row, C = window.__cine, e = C.e, S = R.shops[arg.key];
      const A = { back: 6, dolly: 5, y0: 2.8, y1: 3.6, look: 4.8, fov: 48, speed: 5.2, carBack: 0, ...arg.o };
      const v = (-S.fz * 0, 0);
      // the road's direction of travel (towards HQ) at the shop, and its right-hand side
      const p = R.rev.at(S.at), tx = p.fx, tz = p.fz;
      // the car starts `speed * secs / 2` metres before the shop along the drive, so it is in front of the shop mid-shot
      const s0 = Math.max(0, S.at - A.speed * arg.secs * 0.3 - A.carBack); // the car passes the shop's front a third of the way in, then leaves the frame clear
      // the car keeps to the shop's half of the road, so it passes a few metres further from the lens and never fills the foreground
      const lane = -(S.fx * p.rx + S.fz * p.rz) * 2.4;
      C.place(R.rev, s0, lane, A.speed);
      C.follow(R.rev, s0, lane);
      const cx = p.x + S.fx * A.back + tx * (A.shift ?? 0), cz = p.z + S.fz * A.back + tz * (A.shift ?? 0); // across the road from the shop (S.f points from the shop to the road)
      window.__camLog = [];
      C.cam((c, t) => {
        R.fov(A.fov);
        const u = Math.min(1, t / arg.secs), k = u * u * (3 - 2 * u), along = -A.dolly / 2 + A.dolly * k;
        const px = cx + tx * along, pz = cz + tz * along, py = C.ground(px, pz) + A.y0 + (A.y1 - A.y0) * k;
        if (R.inside(px, py, pz)) window.__camLog.push([px, py, pz]);
        return { px, py, pz, lx: S.x - tx * along * 0.35, ly: S.y + A.look, lz: S.z - tz * along * 0.35, k: 60, lk: 60 };
      });
    }, { key, secs, o });
    await rec(page, secs, () => cruise(page, o.speed ?? 5.2));
    await checkCam(page, key);
  };
}

const SHOTS = [
  // The way in: the camera stands ahead of the Developers gate looking back; the car comes out through it onto the row
  ['01-gate', async () => {
    const page = await page0();
    await setUp(page, (o) => {
      const R = window.__row, C = window.__cine, e = C.e, A = { speed: 5.4, ahead: 15, y: 2.4, fov: 46, ...o.g };
      C.place(R.rev, 0.5, 0, A.speed); C.follow(R.rev, 0.5, 0);
      const q = R.rev.at(A.ahead), side = 3.2;
      window.__camLog = [];
      C.cam((c, t) => { R.fov(A.fov); const px = q.x + q.rx * side, pz = q.z + q.rz * side, py = C.ground(px, pz) + A.y + 0.25 * t; if (R.inside(px, py, pz)) window.__camLog.push([px, py, pz]); return { px, py, pz, lx: R.rev.at(2).x, ly: C.ground(R.rev.at(2).x, R.rev.at(2).z) + 3.4, lz: R.rev.at(2).z, k: 60, lk: 60 }; });
    }, O);
    await rec(page, O.gSecs ?? 2.2, () => cruise(page, O.gSpeed ?? 5.4));
    await checkCam(page, 'gate');
  }],
  ['02-check', shopShot('copilot-check', O.s1 ?? 2.8, { back: 3, shift: O.checkShift ?? 10, dolly: 5, y0: 2.6, y1: 3.4, look: 4.6, fov: 48, ...O.check })],
  ['03-watch', shopShot('copilot-watch', O.s2 ?? 2.8, { back: 6, dolly: 5, y0: 2.8, y1: 3.8, look: 5.2, fov: 48, ...O.watch })],
  ['04-copilot', shopShot('strike-copilot', O.s3 ?? 2.8, { back: 6, dolly: 5, y0: 2.8, y1: 3.6, look: 5.0, fov: 48, ...O.copilot })],
  ['05-tamtam', shopShot('project-tamtam', O.s4 ?? 2.8, { back: 6, dolly: 5, y0: 2.8, y1: 3.6, look: 5.0, fov: 48, ...O.tamtam })],
  ['06-hizz', shopShot('project-hizz', O.s5 ?? 3.0, { back: 6, dolly: 5, y0: 2.8, y1: 3.8, look: 5.4, fov: 48, ...O.hizz })],
  ['07-crowdtime', shopShot('project-crowdtime', O.s6 ?? 2.2, { back: 6, dolly: 4, y0: 2.8, y1: 3.4, look: 5.0, fov: 48, ...O.crowd })],
  // The tank: a three-quarter hold through the glass from the road side while trades fall in
  ['08-tank', async () => {
    const page = await page0();
    await setUp(page, (o) => {
      const R = window.__row, C = window.__cine, e = C.e, S = R.shops['project-crowdtime'];
      const A = { r: 8.6, y: 6.6, a0: 0.62, a1: 0.38, fov: 36, ...o.t };
      C.stop(); e.keys.up = false; e.car.s.speed = 0;
      // the shop's frame: local +z is its front (towards the road), local +x to the right as seen from the front
      const fx = S.fx, fz = S.fz, rx = fz, rz = -fx;
      const w = (lx, ly, lz) => [S.x + lx * rx + lz * fx, ly, S.z + lx * rz + lz * fz];
      const aim = w(0, 6.2, -0.87);
      window.__camLog = [];
      C.cam((c, t) => {
        R.fov(A.fov);
        const u = Math.min(1, t / 6), k = u * u * (3 - 2 * u), a = A.a0 + (A.a1 - A.a0) * k; // angle off the front, radians, easing round towards it
        const p = w(Math.sin(a) * A.r, S.y + A.y, -0.87 + Math.cos(a) * A.r);
        if (R.inside(p[0], p[1], p[2])) window.__camLog.push(p);
        return { px: p[0], py: p[1], pz: p[2], lx: aim[0], ly: S.y + aim[1] - 0.6, lz: aim[2], k: 60, lk: 60 };
      });
    }, O);
    // Trades: the stream is real; a few more are injected on a believable schedule (mostly small, a few medium)
    const sched = O.inject ?? [[0.5, 180, 1], [1.4, 420, 0], [2.3, 90, 1], [3.1, 2600, 1], [3.9, 260, 0], [4.7, 150, 1], [5.3, 1800, 0]];
    let nextI = 0;
    const before = await page.evaluate(() => window.__eco.crowd().balls.length);
    await rec(page, O.tSecs ?? 6, async (t) => {
      while (nextI < sched.length && t >= sched[nextI][0]) { const [, usd, buy] = sched[nextI++]; await page.evaluate(([usd, buy]) => window.__eco.yardInject([{ sym: ['BTC', 'ETH', 'SOL', 'HYPE'][Math.floor(usd) % 4], usd, buy: !!buy }]), [usd, buy]); }
    });
    console.log(`tank hold: ${sched.length} trades injected (the socket is silenced); balls ${before} → ${await page.evaluate(() => window.__eco.crowd().balls.length)}`);
    await checkCam(page, 'tank');
  }],
];

await render(SHOTS);
const { out } = await finish(SHOTS, {});
if (warn.length) console.log('WARNINGS:', warn.join('; '));
if (!sized && SHOTS.every(([n]) => existsSync(`${FR}${n}.mp4`))) { // the whole cut is there (a partial re-render of one shot finishes too)
  // Under about 14 MB for X: a two-pass cut to fit, sized from the duration
  const dur = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 ${out}`).toString());
  const final = `${OUT}${NAME}-final.mp4`, vk = Math.floor((13.5 * 8192) / dur) - 192;
  execSync(`ffmpeg -y -loglevel error -i ${out} -c:v libx264 -b:v ${vk}k -pass 1 -an -f mp4 /dev/null && ffmpeg -y -loglevel error -i ${out} -c:v libx264 -b:v ${vk}k -pass 2 -c:a copy -movflags +faststart ${final}`, { cwd: OUT });
  mkdirSync(CLIPS, { recursive: true });
  copyFileSync(final, `${CLIPS}${NAME}.mp4`);
  console.log(`copied to ${CLIPS}${NAME}.mp4 (${(statSync(final).size / 1e6).toFixed(1)} MB, ${dur.toFixed(1)} s)`);
  // Six stills, one per shop at its best moment (the middle of its shot), and a contact strip of eight frames across the clip
  const stills = [['02-check', 0.5], ['03-watch', 0.5], ['04-copilot', 0.5], ['05-tamtam', 0.5], ['06-hizz', 0.5], ['07-crowdtime', 0.45]];
  stills.forEach(([shot, at], i) => {
    const dir = `${FR}${shot}/`, n = parseInt(execSync(`ls ${dir} | wc -l`).toString(), 10), f = Math.min(n - 1, Math.round(n * at));
    copyFileSync(`${dir}f${String(f).padStart(4, '0')}.png`, `${CLIPS}${NAME}-${i + 1}.png`);
  });
  execSync(`ffmpeg -y -loglevel error -i ${final} -vf "fps=8/${dur.toFixed(2)},scale=640:-1,tile=4x2" -frames:v 1 ${CLIPS}${NAME}-strip.png`);
  console.log(`six stills and ${CLIPS}${NAME}-strip.png written`);
}
process.exit(0);
