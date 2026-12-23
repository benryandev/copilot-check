// The Christmas dressing in the browser: node qa/festive-smoke.mjs [base]. Needs `PORT=8766 node qa/serve.mjs`. Offline
// (qa/offline-guard.mjs offlinePage). Checks the dates and the ?xmas switch as a visitor meets them (the page's clock is set), no
// falling snow under reduced motion, fewer flakes on a phone, a car driven at the tree stops at it, white dust off the grass,
// and no page errors. The visits share nothing, so they run side by side.
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { offlinePage } from './offline-guard.mjs';

const base = (process.argv[2] || 'http://localhost:8766').replace(/\/$/, '');
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
async function visit(name, { query = '', at = null, phone = false, reduce = false } = {}, check) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 375, height: 812 } : { width: 1024, height: 700 }, hasTouch: phone, isMobile: phone, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await ctx.addInitScript((ms) => { localStorage.setItem('eco-tracks-tip', '1'); if (ms) { const d = ms - Date.now(), now = Date.now.bind(Date); Date.now = () => now() + d; } }, at && Date.parse(at));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await offlinePage(p);
  await p.goto(`${base}/?mp=0&arrive=0${query}`);
  await p.waitForFunction(() => window.__eco?.festive, null, { timeout: 60000 });
  await check(p, await p.evaluate(() => window.__eco.festive()));
  console.log('ok', name);
  await ctx.close();
}
const dressed = (_, f) => assert.ok(f.on && f.flakes > 0 && f.lights > 100, JSON.stringify(f));
const plain = async (p, f) => { assert.deepEqual(f, { on: false, flakes: 0, lights: 0 }); assert.equal(await p.evaluate(() => !!window.__eco.scene.getObjectByName('festive-tree')), false); };
const VISITS = [
  ['before the day: as it always was', { at: '2026-12-23T12:00:00Z' }, plain],
  ['Christmas Day: dressed with no link needed', { at: '2026-12-25T02:00:00Z' }, dressed],
  ['Christmas Day with ?xmas=0: plain', { at: '2026-12-25T02:00:00Z', query: '&xmas=0' }, plain],
  ['2 January: down by itself', { at: '2027-01-02T00:00:05Z' }, plain],
  ['reduced motion: the tree and no falling snow', { query: '&xmas=1', reduce: true }, (_, f) => assert.ok(f.on && f.flakes === 0 && f.lights > 100, JSON.stringify(f))],
  ['a phone: fewer flakes', { query: '&xmas=1', phone: true }, (_, f) => assert.equal(f.flakes, 1100)],
  ['driving', { query: '&xmas=1' }, async (p) => {
    await p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); const e = window.__eco; Object.assign(e.car.s, { x: -6, z: -3, heading: 0, speed: 14 }); e.keys.up = true; });
    let near = Infinity;
    for (let i = 0; i < 20; i++) { near = Math.min(near, await p.evaluate(() => Math.hypot(window.__eco.car.s.x + 6, window.__eco.car.s.z + 14))); await p.waitForTimeout(100); }
    assert.ok(near < 5 && near > 2.4, `the car came within ${near.toFixed(2)} m of the trunk`);
    // Off on the grass: puffs in the air, in the snow's colour
    const dust = await p.evaluate(async () => {
      const e = window.__eco; Object.assign(e.car.s, { x: 40, z: -40, heading: -0.6, speed: 18 });
      await new Promise((r) => setTimeout(r, 900)); e.keys.up = false;
      let live = 0, white = false; e.scene.traverse((o) => { const u = o.material?.uniforms; if (o.isPoints && o.geometry.attributes.aAlpha && u?.uColour && u.uColour.value.r > 0.85 && u.uColour.value.b > 0.9) { white = true; live += [...o.geometry.attributes.aAlpha.array].filter((a) => a > 0).length; } });
      return { live, white };
    });
    assert.ok(dust.white && dust.live > 10, JSON.stringify(dust));
  }],
];
let failed = 0;
try {
  for (let i = 0; i < VISITS.length; i += 3) { // three at a time: each visit is a whole world on one GPU
    const done = await Promise.allSettled(VISITS.slice(i, i + 3).map(([n, o, c]) => visit(n, o, c)));
    done.forEach((r, k) => { if (r.status === 'rejected') { failed++; console.log('FAIL', VISITS[i + k][0], r.reason.message.split('\n')[0]); } });
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
if (failed) process.exit(1);
console.log('festive smoke: all passed');
