// Deep links end to end (dev only): node qa/serve.mjs & node qa/deeplink-smoke.mjs [baseUrl]
//   ?stop=slp       no intro, the stop sheet open on "SLP Vault", the car within 6 m of the SLP pad
//   ?stop=raceway   race HUD visible, no sheet open
//   ?stop=getting-started  the hub's hand-placed pad, sheet open, no intro
//   ?stop=nope      a normal visit: the intro sheet, no stop sheet
//   ?track=lagoon   the car stopped on the Lagoon's grid with the Lagoon active, its board and ghost fetched, no intro, the
//                   car drives; with the opening flight (?arrive=1) the flight ends there too
//   /tracks/lagoon/, /ecosystem/tracks/lagoon, /lagoon/, /lagoon/index.html and /lagoon/?start=1: 301 to ?track=lagoon and land on its grid
//   ?track=nope     a normal visit: the intro sheet
//   ?district=lagoon  the Lagoon's grid with it active; every other ?district=<key> clears the loader with no page errors
//   the Map's RealFi Race control card with the Lagoon active: RealFi active, the car on its grid
//   Copy link       with clipboard-write granted the chip says "Link copied"; without it the chip shows the URL
// The old host (PORT=8080, started here): /ecosystem/?stop=getting-started and /ecosystem/tracks/lagoon/ end on the world's
// root in one 301 hop with the sheet open / the Lagoon active.
// Also loads /stops/ and asserts no page errors there. Exits 1 on any failure.
// Runs against http://localhost:8766 by default (PORT=8766 node qa/serve.mjs): that is the local origin the race and
// arcade API allow, so their replies are not CORS errors here. The room is off (?mp=0) so no socket is opened.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { noLiveRoom } from './offline-guard.mjs';
let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const g = execSync('npm root -g').toString().trim();
  ({ chromium } = createRequire(`${g}/`)('playwright'));
}
const base = (process.argv[2] || 'http://localhost:8766').replace(/\/$/, '');
const world = (q) => `/?mp=0&${q}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures.push(msg); };

async function open(path, { clipboard = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: clipboard ? ['clipboard-write', 'clipboard-read'] : [] });
  await noLiveRoom(ctx); // no live room, no writes to a live host (qa/offline-guard.mjs)
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'light'); localStorage.setItem('eco-tier', 'low'); } catch {} });
  const page = await ctx.newPage();
  const errs = [], asked = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('request', (r) => { if (/\/race\/(top|ghost)\?/.test(r.url())) asked.push(r.url()); }); // the leaderboard and ghost asks
  const res = await page.goto(base + path, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__eco && !document.getElementById('loader'), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(800);
  return { ctx, page, errs, asked, res };
}

// ?stop=slp
{
  const { ctx, page, errs } = await open(world('stop=slp'));
  const st = await page.evaluate(() => {
    const pad = window.__eco.pads.find((p) => p.stop.key === 'slp');
    const c = window.__eco.car.s;
    return { intro: document.getElementById('intro').open, stop: document.getElementById('stop').open, title: document.getElementById('stop-title').textContent,
      dist: Math.hypot(c.x - pad.pos.x, c.z - pad.pos.z), url: document.getElementById('stop-link').dataset.url };
  });
  check(!st.intro, 'stop=slp: no intro sheet');
  check(st.stop && st.title === 'SLP Vault', `stop=slp: sheet open on "${st.title}"`);
  check(st.dist < 6, `stop=slp: car ${st.dist.toFixed(1)} m from the pad`);
  check(st.url === `${base}/?stop=slp`, `stop=slp: link chip url ${st.url}`);
  check(errs.length === 0, `stop=slp: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  // Copy link without clipboard permission: a read-only field holding the URL, selected, so it can be copied by hand
  await page.click('#stop-link');
  await page.waitForTimeout(200);
  const fb = await page.evaluate(() => {
    const i = document.getElementById('stop-link-url');
    return { shown: !!i && !i.hidden && i.offsetParent !== null, value: i ? i.value : '', selected: !!i && document.activeElement === i && i.selectionStart === 0 && i.selectionEnd === i.value.length, btnHidden: document.getElementById('stop-link').hidden };
  });
  check(fb.shown && fb.value.endsWith('?stop=slp') && fb.selected && fb.btnHidden, `copy link, no clipboard: url field shown and selected (${fb.value}), chip hidden`);
  await ctx.close();
}
// Copy link with the clipboard
{
  const { ctx, page } = await open(world('stop=slp'), { clipboard: true });
  await page.click('#stop-link');
  await page.waitForTimeout(200);
  const t = await page.evaluate(() => document.querySelector('#stop-link .br-button-label').textContent);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check(t === 'Link copied', `copy link, clipboard granted: chip says "${t}"`);
  check(clip.endsWith('/?stop=slp'), `copy link: clipboard holds ${clip}`);
  await ctx.close();
}
// Can the car drive after a deep link that opens no sheet? (the world starts paused and only a closing sheet unpauses it)
// Returns metres moved under 2 s of throttle, or -1 when the world is still paused. The software renderer runs a
// few frames a second, so the distance is small but non-zero once the car is live.
async function drives(page) {
  if (await page.evaluate(() => window.__eco.paused())) return -1;
  const before = await page.evaluate(() => ({ x: window.__eco.car.s.x, z: window.__eco.car.s.z }));
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(2000); await page.keyboard.up('ArrowUp');
  const after = await page.evaluate(() => ({ x: window.__eco.car.s.x, z: window.__eco.car.s.z }));
  return Math.hypot(after.x - before.x, after.z - before.z);
}
// ?stop=raceway
{
  const { ctx, page, errs } = await open(world('stop=raceway'));
  await page.waitForFunction(() => !document.getElementById('race-hud').hidden, null, { timeout: 15_000 }).catch(() => {}); // the HUD follows the frame loop
  const st = await page.evaluate(() => ({ hud: !document.getElementById('race-hud').hidden, intro: document.getElementById('intro').open, stop: document.getElementById('stop').open }));
  check(st.hud && !st.intro && !st.stop, `stop=raceway: race HUD ${st.hud}, intro ${st.intro}, sheet ${st.stop}`);
  const moved = await drives(page);
  check(moved > 0.1, `stop=raceway: not paused, the car drives (${moved.toFixed(1)} m in 2 s of throttle)`);
  check(errs.length === 0, `stop=raceway: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// ?district=perps
{
  const { ctx, page, errs } = await open(world('district=perps'));
  const st = await page.evaluate(() => ({ intro: document.getElementById('intro').open, where: document.getElementById('where').textContent }));
  check(!st.intro, `district=perps: no intro sheet (HUD says "${st.where}")`);
  const moved = await drives(page);
  check(moved > 0.1, `district=perps: not paused, the car drives (${moved.toFixed(1)} m)`);
  check(errs.length === 0, `district=perps: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// ?district=hub: Strike HQ has no spoke road, so this must land at the spawn, not crash
{
  const { ctx, page, errs } = await open(world('district=hub'));
  const st = await page.evaluate(() => (window.__eco ? { ok: true, intro: document.getElementById('intro').open, x: window.__eco.car.s.x, z: window.__eco.car.s.z } : { ok: false }));
  check(st.ok && !st.intro && Math.hypot(st.x, st.z) < 30, `district=hub: lands by HQ, no intro (${st.ok ? `${st.x.toFixed(0)}, ${st.z.toFixed(0)}` : 'world never loaded'})`);
  check(errs.length === 0, `district=hub: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// Without JavaScript: the noscript box must be what the visitor sees, not the loader
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: false });
  await noLiveRoom(ctx); // no live room, no writes to a live host (qa/offline-guard.mjs)
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'load' });
  const st = await page.evaluate(() => {
    const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return { top: el ? (el.closest('.noscript') ? 'noscript' : el.id || el.className || el.tagName) : 'none', hasLink: !!document.querySelector('.noscript a[href="/stops/"]') };
  });
  check(st.top === 'noscript' && st.hasLink, `no JS: the noscript box is on top (topmost at centre: ${st.top})`);
  await ctx.close();
}
// ?stop=getting-started: a hand-placed hub pad, the first from the arrival
{
  const { ctx, page, errs } = await open(world('stop=getting-started'));
  const st = await page.evaluate(() => {
    const pad = window.__eco.pads.find((p) => p.stop.key === 'getting-started');
    const c = window.__eco.car.s;
    return { intro: document.getElementById('intro').open, stop: document.getElementById('stop').open, title: document.getElementById('stop-title').textContent,
      dist: pad ? Math.hypot(c.x - pad.pos.x, c.z - pad.pos.z) : Infinity };
  });
  check(!st.intro && st.stop && st.title === 'Getting started', `stop=getting-started: sheet open on "${st.title}", no intro`);
  check(st.dist < 6, `stop=getting-started: car ${st.dist.toFixed(1)} m from the pad`);
  check(errs.length === 0, `stop=getting-started: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// ?stop=nope
{
  const { ctx, page, errs } = await open(world('stop=nope&arrive=0'));
  const st = await page.evaluate(() => ({ intro: document.getElementById('intro').open, stop: document.getElementById('stop').open, prompt: !document.getElementById('prompt').hidden, kind: window.__eco.deepLink.kind }));
  check(st.intro && st.kind === null, `stop=nope: intro shown, link ignored (kind ${st.kind})`);
  check(!st.stop && !st.prompt, 'stop=nope: no stop sheet and no pad prompt at landing (the Getting started pad is outside the trigger)');
  check(errs.length === 0, `stop=nope: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// ?track=lagoon (tracks-in-world Task 8): the car on the Lagoon's grid, the Lagoon the active track, its board and ghost asked
// for, no intro, and the car drives. `where` reads the page's own terrain module (same URL, same instance).
async function onTrackGrid(page) {
  return page.evaluate(async () => {
    const T = await import('/ecosystem/js/terrain.js'), e = window.__eco, c = e.car.s, g = T.trackAt(T.trackLen - 14);
    return { active: e.activeTrack(), kind: e.deepLink.kind, key: e.deepLink.key, intro: document.getElementById('intro').open, paused: e.paused(),
      grid: Math.hypot(c.x - g.x, c.z - g.z), speed: c.speed, url: location.pathname + location.search };
  });
}
async function trackLink(path, label, { flight = false } = {}) {
  const { ctx, page, errs, asked, res } = await open(path);
  if (flight) await page.waitForFunction(() => window.__eco.arrival() && !window.__eco.arrival().active, null, { timeout: 120_000 }).catch(() => {});
  const st = await onTrackGrid(page);
  check(st.kind === 'track' && st.key === 'lagoon-v3' && st.active === 'lagoon-v3', `${label}: the Lagoon is active (link ${st.kind} ${st.key}, active ${st.active})`);
  check(st.grid < 1 && st.speed === 0, `${label}: the car stopped on the Lagoon grid (${st.grid.toFixed(2)} m from it, ${st.speed} m/s)`);
  check(!st.intro && !st.paused, `${label}: no intro, the world running (intro ${st.intro}, paused ${st.paused})`);
  check(asked.some((u) => u.includes('/race/top?track=lagoon-v3')) && asked.some((u) => u.includes('/race/ghost?track=lagoon-v3')), `${label}: the Lagoon's board and ghost asked for (${asked.length} asks)`);
  if (path.includes('/tracks/')) { // one hop to the root with track=lagoon; the request's own params come first, then track (Vercel's order)
    const from = res?.request().redirectedFrom(), u = new URL(page.url());
    check(!!from && !from.redirectedFrom() && new URL(from.url()).pathname === path.split('?')[0] && u.pathname === '/' && u.searchParams.get('track') === 'lagoon' && (!path.includes('start=1') || u.searchParams.get('start') === '1'), `${label}: one redirect to ${st.url}`);
  }
  if (!flight) { const moved = await drives(page); check(moved > 0.1, `${label}: the car drives (${moved.toFixed(1)} m in 2 s of throttle)`); }
  check(errs.length === 0, `${label}: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
await trackLink(world('track=lagoon&arrive=0'), 'track=lagoon');
await trackLink(world('track=lagoon&arrive=1'), 'track=lagoon with the flight', { flight: true });
for (const p of ['/tracks/lagoon/', '/ecosystem/tracks/lagoon', '/ecosystem/tracks/lagoon/', '/ecosystem/tracks/lagoon/index.html', '/ecosystem/tracks/lagoon/?start=1']) await trackLink(`${p}${p.includes('?') ? '&' : '?'}mp=0&arrive=0`, p);
// The flight over the Lagoon: it starts high over the track, not over HQ
{
  const { ctx, page, errs } = await open(world('track=lagoon&arrive=1'));
  const st = await page.evaluate(async () => {
    const C = await import('/ecosystem/js/content.js'), [ax, az] = C.LAGOON_PLACE.at, cam = window.__eco.camera.position, a = window.__eco.arrival();
    return { active: !!a?.active, progress: a?.progress?.() ?? null, fromLagoon: Math.hypot(cam.x - ax, cam.z - az), fromHq: Math.hypot(cam.x, cam.z), y: cam.y };
  });
  check(st.active && st.fromLagoon < st.fromHq && st.fromLagoon < 200 && st.y > 60, `track=lagoon flight: over the Lagoon (camera ${st.fromLagoon.toFixed(0)} m from it, ${st.fromHq.toFixed(0)} m from HQ, ${st.y.toFixed(0)} m up, progress ${st.progress?.toFixed(2)})`);
  check(errs.length === 0, `track=lagoon flight: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// ?district=lagoon (final review I3): a track's district lands on that track's grid with it active, never the loader for
// ever; every other district key lands too (the loader gone, no page errors)
{
  const { ctx, page, errs } = await open(world('district=lagoon&arrive=0'));
  const st = await page.evaluate(() => !document.getElementById('loader'));
  check(st, 'district=lagoon: the loader cleared');
  if (st) {
    const g = await onTrackGrid(page);
    check(g.active === 'lagoon-v3' && g.grid < 1 && g.speed === 0 && !g.paused, `district=lagoon: on the Lagoon's grid with it active (active ${g.active}, ${g.grid.toFixed(2)} m, paused ${g.paused})`);
  }
  check(errs.length === 0, `district=lagoon: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
{
  const { ctx, page } = await open(world('arrive=0'));
  const keys = await page.evaluate(async () => Object.keys((await import('/ecosystem/js/terrain.js')).districts()));
  await ctx.close();
  for (const k of keys) {
    if (k === 'lagoon') continue; // above
    const { ctx: c, page: p, errs } = await open(world(`district=${k}&arrive=0`));
    const done = await p.evaluate(() => !document.getElementById('loader'));
    check(done && errs.length === 0, `district=${k}: the loader cleared, no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
    await c.close();
  }
}
// The Map's RealFi Race control card with the Lagoon active (final review I2): RealFi becomes active and the car lands on
// RealFi's grid, not the Lagoon's
{
  const { ctx, page, errs } = await open(world('track=lagoon&arrive=0'));
  await page.click('#open-map');
  await page.waitForTimeout(300);
  await page.click('#map-tab-tracks'); // the tracks have their own tab in Map view (10 Nov 2026)
  await page.click('#map-tracks .map-go[aria-label="Go to RealFi Raceway"]');
  await page.waitForTimeout(300);
  const g = await onTrackGrid(page);
  check(g.active === 'realfi-v1' && g.grid < 1 && g.speed === 0, `Map Race control card from the Lagoon: on RealFi's grid with it active (active ${g.active}, ${g.grid.toFixed(2)} m)`);
  check(errs.length === 0, `Map Race control card: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// ?track=nope: a normal visit
{
  const { ctx, page, errs } = await open(world('track=nope&arrive=0'));
  const st = await page.evaluate(() => ({ intro: document.getElementById('intro').open, kind: window.__eco.deepLink.kind, active: window.__eco.activeTrack() }));
  check(st.intro && st.kind === null && st.active === 'realfi-v1', `track=nope: intro shown, link ignored (kind ${st.kind}, active ${st.active})`);
  check(errs.length === 0, `track=nope: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// The old host: strike.benryan.com.au's /ecosystem/ links 301 to the world at the root, in one hop, query kept (qa/serve.mjs on
// 8080 acts as the old host and sends its redirects to localhost:8766)
{
  const OLD = 'http://localhost:8080';
  const up = async () => { try { await fetch(OLD + '/', { redirect: 'manual' }); return true; } catch { return false; } };
  let srv = null;
  if (!(await up())) {
    const { spawn } = await import('node:child_process');
    srv = spawn(process.execPath, [new URL('./serve.mjs', import.meta.url).pathname], { env: { ...process.env, PORT: '8080' }, stdio: 'ignore' });
    for (let i = 0; i < 40 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));
  }
  try {
    for (const [from, want, label] of [['/ecosystem/?stop=getting-started', '/?stop=getting-started', 'old-host stop link'], ['/ecosystem/tracks/lagoon/', '/?track=lagoon', 'old-host track link']]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await noLiveRoom(ctx); // no live room, no writes to a live host (qa/offline-guard.mjs)
      await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'light'); localStorage.setItem('eco-tier', 'low'); } catch {} });
      const page = await ctx.newPage();
      const res = await page.goto(OLD + from, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__eco && !document.getElementById('loader'), null, { timeout: 120_000 }).catch(() => {});
      await page.waitForTimeout(800);
      let hops = 0; for (let r = res?.request().redirectedFrom(); r; r = r.redirectedFrom()) hops++;
      const u = new URL(page.url());
      check(`${u.origin}${u.pathname}${u.search}` === `http://localhost:8766${want}` && hops === 1, `${label}: ${OLD}${from} ends on ${u.origin}${u.pathname}${u.search} in ${hops} hop(s)`);
      const st = await page.evaluate(() => ({ stop: document.getElementById('stop')?.open, title: document.getElementById('stop-title')?.textContent, intro: document.getElementById('intro')?.open}));
      if (want.includes('stop=')) check(st.stop && !st.intro && st.title === 'Getting started', `${label}: the sheet is open on "${st.title}"`);
      else { const g = await onTrackGrid(page); check(g.kind === 'track' && g.key === 'lagoon-v3' && g.active === 'lagoon-v3' && !g.intro, `${label}: the Lagoon is active (link ${g.kind} ${g.key}, active ${g.active})`); }
      await ctx.close();
    }
  } finally { if (srv) srv.kill(); }
}
// The stops page
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await noLiveRoom(ctx); // no live room, no writes to a live host (qa/offline-guard.mjs)
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(base + '/stops/', { waitUntil: 'load' });
  const n = await page.evaluate(() => document.querySelectorAll('article.stop a[href^="/?stop="]').length);
  check(n > 50, `stops page: ${n} Drive there links`);
  check(errs.length === 0, `stops page: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
// A guide page (static, dressed as the world) loads clean and points back at its pad
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await noLiveRoom(ctx); // no live room, no writes to a live host (qa/offline-guard.mjs)
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = await page.goto(base + '/guides/', { waitUntil: 'load' });
  const first = await page.evaluate(() => document.querySelector('a.guide-card')?.getAttribute('href'));
  check(res.ok() && !!first, `guides index: loads with a first guide (${first})`);
  await page.goto(base + first, { waitUntil: 'load' });
  const st = await page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, drive: document.querySelector('a.guide-drive')?.getAttribute('href'), ld: !!document.querySelector('script[type="application/ld+json"]') }));
  check(!!st.h1 && /^\/\?stop=/.test(st.drive || '') && st.ld, `guide page: "${st.h1}", Drive there → ${st.drive}, JSON-LD present`);
  check(errs.length === 0, `guide pages: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}
await browser.close();
if (failures.length) { console.log(`deeplink smoke: ${failures.length} failure(s)`); process.exit(1); }
console.log('deeplink smoke: ok');
