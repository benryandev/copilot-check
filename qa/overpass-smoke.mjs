// The cameras and a car set down at a bridge deck, in the browser (dev only; Circuito Enzo Task 6):
//   PORT=8766 node qa/serve.mjs & node qa/overpass-smoke.mjs [baseUrl]
// Loads the hub with the figure 8 test track (?fixture=figure8, localhost only: entries.js fixtureWanted) made active
// (?track=figure8-test) on a phone in portrait (390 by 844), then:
//   - drives the under arm beneath the deck with the up key held, brakes, stops and reverses there: while the car is on the deck's
//     footprint on level 0 the chase camera stays at least 0.9 m under the deck's top, it never passes through the deck and
//     never stands inside a pier
//   - drives the over arm across the deck: on level 1 the camera stays over the deck
//   - Go to start (__eco.toStart) mid-crossing on the deck leaves the car on the grid on level 0, on the ground there;
//     placeCar on the deck's centre with no lap distance puts it beneath (level 0), with the over arm's lap distance on top (1);
//     a teleport from the deck lands on level 0
// then drives under the deck once more in landscape (1280 by 800), and stands in a visitor (peers.js) that is parked out of range
// on one level and comes back on the other: back beneath the deck with no l it is drawn under it, back on it with l: 1 on it. There is no bridge model yet: it asserts numbers (the
// camera's height against the deck's top, the car's level and height), not pixels. Exits 1 on any failure.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import * as T from '../ecosystem/js/terrain.js';
import { deckBoxes } from '../ecosystem/js/overpass-math.js';
import { figure8World } from './fixtures/figure8-world.mjs';
import { noLiveRoom } from './offline-guard.mjs';
let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const g = execSync('npm root -g').toString().trim();
  ({ chromium } = createRequire(`${g}/`)('playwright'));
}
const base = (process.argv[2] || 'http://localhost:8766').replace(/\/$/, '');
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures.push(msg); };

// The same world in node, to place the car and read the footprint (the page's deck is checked against it)
const { track, deck } = await figure8World();
const piers = deckBoxes(deck).filter((b) => b.level === 0);
const inPier = (x, y, z) => y < deck.deckY && piers.some((b) => {
  const dx = x - b.cx, dz = z - b.cz, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return Math.abs(dx * c - dz * s) <= b.hx + 0.3 && Math.abs(dx * s + dz * c) <= b.hz + 0.3; // 0.3 m: the near plane's reach
});
const wrap = (s) => ((s % track.len) + track.len) % track.len;
const pose = (s) => { const p = track.at(wrap(s)); return { x: p.x, z: p.z, heading: Math.atan2(-p.fx, -p.fz), s: wrap(s) }; };

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
async function open(viewport, phone) {
  const ctx = await browser.newContext({ viewport, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await noLiveRoom(ctx); // no live room, no writes to a live host (qa/offline-guard.mjs)
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'light'); localStorage.setItem('eco-tier', 'low'); } catch {} });
  await ctx.route(/\/race\/(event|time)$/, (r) => r.fulfill({ status: 204, body: '' })); // no funnel counts or posts
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.goto(`${base}/?mp=0&arrive=0&fixture=figure8&track=figure8-test`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__eco && !document.getElementById('loader'), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(800);
  return { ctx, page, errs };
}

// Put the car down at `from` already rolling at `speed` and drive, one phase after another, every frame's car and camera logged
// in the page. A phase holds its keys until its condition holds (frames, not seconds: headless frames are slow and the frame
// loop caps its step at 1/30 s): "past" until the car is `past` m beyond the deck's centre along its heading at the start,
// "reversing" until it has rolled backwards at 2 m/s or more for 20 frames. 600 frames at most each.
const drive = (page, from, speed, phases, past = 2) => page.evaluate(({ from, speed, phases, past, centre }) => new Promise((done) => {
  const e = window.__eco, log = [], fx = -Math.sin(from.heading), fz = -Math.cos(from.heading);
  e.placeCar(from.x, from.z, from.heading, from.s);
  e.car.s.speed = speed;
  let i = 0, n = 0, back = 0;
  const set = (k) => { e.keys.up = !!k.up; e.keys.down = !!k.down; };
  set(phases[0].keys);
  const tick = () => {
    const c = e.car.s, p = e.camera.position;
    log.push({ x: c.x, y: c.y, z: c.z, level: c.level, speed: c.speed, cx: p.x, cy: p.y, cz: p.z, phase: i });
    back = c.speed <= -2 ? back + 1 : 0;
    const until = phases[i].until, along = (c.x - centre.x) * fx + (c.z - centre.z) * fz;
    if (++n >= 600 || (until === 'past' && along >= past) || (until === 'reversing' && back >= 20)) {
      if (++i >= phases.length) { set({}); return done(log); }
      n = 0; set(phases[i].keys);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), { from, speed, phases, past, centre: { x: deck.x, z: deck.z } });

function underChecks(log, label) {
  const under = log.filter((f) => T.deckAt(f.x, f.z) === deck && !f.level);
  check(under.length >= 5, `${label}: the car was under the deck on level 0 for ${under.length} frames`);
  const high = under.filter((f) => f.cy > deck.deckY - 0.9 + 0.05);
  check(!high.length, `${label}: the camera stayed 0.9 m under the deck's top while the car was beneath (highest ${Math.max(...under.map((f) => f.cy)).toFixed(2)} m, top ${deck.deckY.toFixed(2)})`);
  const through = log.filter((f) => T.deckAt(f.cx, f.cz) === deck && f.cy > deck.deckY - 0.6 && f.cy < deck.deckY + 0.6);
  check(!through.length, `${label}: the camera never inside the deck${through.length ? ` (${through.length} frames, first y ${through[0].cy.toFixed(2)})` : ''}`);
  const pier = log.filter((f) => inPier(f.cx, f.cy, f.cz));
  check(!pier.length, `${label}: the camera never inside a pier${pier.length ? ` (${pier.length} frames)` : ''}`);
  return under;
}

// Portrait, a phone
{
  const { ctx, page, errs } = await open({ width: 390, height: 844 }, true);
  const st = await page.evaluate(() => ({ active: window.__eco.activeTrack(), decks: window.__eco.decks.map((d) => ({ x: d.x, z: d.z, deckY: d.deckY, track: d.track })) }));
  check(st.active === 'figure8-test', `?fixture=figure8&track=figure8-test: the fixture track is active (${st.active})`);
  const pd = st.decks[0];
  check(st.decks.length === 1 && pd.track === track.id && Math.abs(pd.x - deck.x) < 1e-6 && Math.abs(pd.z - deck.z) < 1e-6 && Math.abs(pd.deckY - deck.deckY) < 1e-6,
    `the page has the node fixture world's one deck (${JSON.stringify(pd)})`);

  // Stopped beneath the deck with a pier straight behind, 11 m back (where the stopped chase camera stands): the camera comes in
  // on the car's side of the pier, still under the deck, rather than standing inside the pier
  {
    const p = piers[0], ix = deck.x - p.cx, iz = deck.z - p.cz, il = Math.hypot(ix, iz), ux = ix / il, uz = iz / il;
    const at = { x: p.cx + ux * 11, z: p.cz + uz * 11, heading: Math.atan2(-ux, -uz) }; // facing away from the pier
    const cam = await page.evaluate(({ at }) => new Promise((done) => {
      const e = window.__eco;
      e.placeCar(at.x, at.z, at.heading);
      let n = 0;
      const tick = () => { if (++n < 4) return requestAnimationFrame(tick); const c = e.car.s, q = e.camera.position; done({ x: q.x, y: q.y, z: q.z, level: c.level, cx: c.x, cz: c.z }); };
      requestAnimationFrame(tick);
    }), { at });
    const toCar = Math.hypot(cam.x - cam.cx, cam.z - cam.cz), pierToCar = Math.hypot(p.cx - cam.cx, p.cz - cam.cz);
    check(cam.level === 0 && T.deckAt(cam.cx, cam.cz) === deck, `pier behind: the car stopped beneath the deck (level ${cam.level})`);
    check(!inPier(cam.x, cam.y, cam.z) && toCar < pierToCar - p.hx, `pier behind: the camera ${toCar.toFixed(1)} m back, short of the pier ${pierToCar.toFixed(1)} m back`);
    check(cam.y <= deck.deckY - 0.9 + 1e-6, `pier behind: the camera under the deck (y ${cam.y.toFixed(2)})`);
  }

  // Under the deck: up the under arm from 25 m short, then brake, stop and reverse beneath it
  const log = await drive(page, pose(deck.sUnder - 25), 8, [{ keys: { up: true }, until: 'past' }, { keys: { down: true }, until: 'reversing' }], -5); // braking 5 m short of the centre: it stops beneath
  const under = underChecks(log, 'portrait, under arm');
  check(under.some((f) => f.phase === 1 && f.speed <= 0.05), 'portrait: the car stopped or reversed while under the deck');
  check(under.some((f) => f.phase === 0 && f.speed > 3), 'portrait: and drove under it first');

  // Over the deck: up the over arm from 40 m short
  const over = await drive(page, pose(deck.sOver - 30), 14, [{ keys: { up: true }, until: 'past' }], deck.halfLen + 3);
  const on = over.filter((f) => T.deckAt(f.x, f.z) === deck && f.level === 1);
  check(on.length >= 3, `portrait, over arm: the car crossed on the deck (level 1) for ${on.length} frames`);
  check(on.every((f) => f.cy > deck.deckY + 1 && Math.abs(f.y - deck.deckY) < 0.3), `portrait, over arm: the camera over the deck while the car was on it (lowest ${Math.min(...on.map((f) => f.cy)).toFixed(2)})`);
  check(!over.some((f) => inPier(f.cx, f.cy, f.cz)), 'portrait, over arm: the camera never inside a pier');

  // Set-downs: from the deck (level 1) to the grid, to beneath the deck, onto it, and to a stop
  const midway = pose(deck.sOver);
  const sd = await page.evaluate(({ midway, deck }) => {
    const e = window.__eco, c = e.car.s, out = {};
    const snap = () => ({ x: c.x, z: c.z, y: c.y, level: c.level });
    e.placeCar(midway.x, midway.z, midway.heading, midway.s); out.onDeck = snap();
    e.toStart(); out.grid = snap(); out.gridGround = e.groundHeight(c.x, c.z, 0);
    e.placeCar(deck.x, deck.z, midway.heading); out.beneath = snap();
    e.placeCar(midway.x, midway.z, midway.heading, midway.s);
    e.teleport('slp'); out.stop = snap();
    return out;
  }, { midway, deck: { x: deck.x, z: deck.z } });
  const grid = track.at(track.len - 14);
  check(sd.onDeck.level === 1 && Math.abs(sd.onDeck.y - deck.deckY) < 0.05, `placeCar with the over arm's lap distance: on the deck (level ${sd.onDeck.level}, y ${sd.onDeck.y.toFixed(2)})`);
  check(sd.grid.level === 0 && Math.hypot(sd.grid.x - grid.x, sd.grid.z - grid.z) < 0.5 && Math.abs(sd.grid.y - sd.gridGround) < 0.05,
    `toStart mid-crossing: on the grid on level 0 (level ${sd.grid.level}, ${Math.hypot(sd.grid.x - grid.x, sd.grid.z - grid.z).toFixed(2)} m from it, y ${sd.grid.y.toFixed(2)} vs ground ${sd.gridGround.toFixed(2)})`);
  check(sd.beneath.level === 0 && sd.beneath.y < deck.deckY - 3, `placeCar on the deck's centre with no lap distance: beneath it (level ${sd.beneath.level}, y ${sd.beneath.y.toFixed(2)})`);
  check(sd.stop.level === 0, `a teleport from the deck lands on level 0 (${sd.stop.level})`);
  check(errs.length === 0, `portrait: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}

// A stood-in visitor (peers.js) drawn at the deck: it drives onto the footprint along `first` and waits there, drawn; the player
// drives off out of range so its car is parked while it moves to the footprint on the `back` arm (its poses carrying l: 1 when
// `backL`); the player comes back and every frame the visitor is drawn on the footprint is logged ({ x, y, z })
const VISITOR_FAR = 300; // m: past peers-math.js DRAW_RANGE (250) from the camera
const visitorRun = (page, id, first, back, backL) => page.evaluate(({ id, first, back, backL, near, far }) => new Promise((done) => {
  const e = window.__eco, out = { first: [], back: [] };
  e.keys.up = e.keys.down = false;
  e.placeCar(near.x, near.z, near.heading);
  e.peersInject([{ id, name: id, colour: '#facc15', ...first[0] }]);
  let phase = 'first', i = 0, n = 0;
  const g = () => e.peerGroup(id);
  const tick = () => {
    n++;
    const grp = g();
    if (phase === 'first') {
      if (n % 2 === 0 && i < first.length - 1) { i++; e.peersMove(id, first[i].x, first[i].z, first[i].h); }
      if (i === first.length - 1 && n % 3 === 0) e.peersMove(id, first[i].x, first[i].z, first[i].h); // waiting on the footprint
      if (grp?.visible) out.first.push({ x: grp.position.x, y: grp.position.y, z: grp.position.z });
      if (i === first.length - 1 && out.first.length > 20) { phase = 'away'; n = 0; e.placeCar(far.x, far.z, near.heading); }
    } else if (phase === 'away') {
      if (n % 3 === 0) e.peersMove(id, back.x, back.z, back.h, backL ? 1 : undefined); // unseen, it drives round to the other arm
      if (n > 30 && !grp?.visible) { phase = 'back'; n = 0; e.placeCar(near.x, near.z, near.heading); }
      if (n > 600) return done({ ...out, stuck: true });
    } else {
      if (n % 3 === 0) e.peersMove(id, back.x, back.z, back.h, backL ? 1 : undefined);
      if (grp?.visible) out.back.push({ x: grp.position.x, y: grp.position.y, z: grp.position.z });
      if (out.back.length > 30 || n > 600) { e.peersInject(null); return done(out); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), { id, first, back, backL, near: pose(deck.sOver - 40), far: { x: deck.x + VISITOR_FAR, z: deck.z } });
const armPath = (s0) => Array.from({ length: 21 }, (_, i) => { const p = pose(s0 - 20 + i); return { x: p.x, z: p.z, h: p.heading }; });
const centreOf = (s0) => { const p = pose(s0); return { x: p.x, z: p.z, h: p.heading }; };
const onDeckRows = (rows) => rows.filter((r) => T.deckAt(r.x, r.z) === deck);

// Landscape: under the deck once more, then a visitor parked on one level and back on the other
{
  const { ctx, page, errs } = await open({ width: 1280, height: 800 }, false);
  const log = await drive(page, pose(deck.sUnder - 25), 8, [{ keys: { up: true }, until: 'past' }, { keys: { down: true }, until: 'reversing' }], -5); // braking 5 m short of the centre: it stops beneath
  underChecks(log, 'landscape, under arm');
  // Drawn on the deck (no l: it climbed the embankment), parked, back beneath it with no l: level 0 on every frame
  const a = await visitorRun(page, 'A', armPath(deck.sOver), centreOf(deck.sUnder), false);
  const aOn = onDeckRows(a.first), aBack = onDeckRows(a.back);
  check(!a.stuck && aOn.length > 0 && aOn.every((r) => Math.abs(r.y - deck.deckY) < 0.15), `visitor A drawn on the deck before it was parked (${aOn.length} frames)`);
  check(aBack.length > 0 && aBack.every((r) => r.y < deck.deckY - 3), `visitor A back from parked beneath the deck with no l: drawn under it on every frame (${aBack.length} frames, highest ${Math.max(...aBack.map((r) => r.y)).toFixed(2)})`);
  // Drawn beneath it, parked, back on the deck with l: 1: level 1 on every frame
  const b = await visitorRun(page, 'B', armPath(deck.sUnder), centreOf(deck.sOver), true);
  const bOn = onDeckRows(b.first), bBack = onDeckRows(b.back);
  check(!b.stuck && bOn.length > 0 && bOn.every((r) => r.y < deck.deckY - 3), `visitor B drawn beneath the deck before it was parked (${bOn.length} frames)`);
  check(bBack.length > 0 && bBack.every((r) => Math.abs(r.y - deck.deckY) < 0.15), `visitor B back from parked on the deck with l: 1: drawn on it on every frame (${bBack.length} frames, lowest ${Math.min(...bBack.map((r) => r.y)).toFixed(2)})`);
  check(errs.length === 0, `landscape: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await ctx.close();
}

await browser.close();
if (failures.length) { console.log(`\n${failures.length} failure(s)`); process.exit(1); }
console.log('\nall overpass checks passed');
