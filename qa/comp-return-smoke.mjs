// The entry sheet gives back the sheet it was opened from (Task 6 fix round, review M5): node qa/comp-return-smoke.mjs
// Needs `PORT=8766 node qa/serve.mjs`. A saved, unposted Circuito Enzo lap is opened on the lap sheet (Map, Post my best),
// the entry is opened from there and closed, and the lap sheet must be back with its Post button working. The page reaches no
// outside host (qa/offline-guard.mjs): the worker is stubbed whole, every other host aborted, every WebSocket closed.
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { offlinePage } from './offline-guard.mjs';

const KEY = '0123456789abcdef';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => {
    localStorage.setItem('eco-tracks-tip', '1');
    localStorage.setItem('eco-race-best:enzo-v1', JSON.stringify({ ms: 45210, splits: [4000, 8000, 12000, 16000, 20000, 24000, 28000, 32000, 36000, 40000], trace: null, posted: false, len: 1181, open: true }));
  });
  const p = await ctx.newPage();
  await offlinePage(p);
  const posts = [];
  const json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  await p.route('https://copilot-watch.benryan.workers.dev/**', (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
    if (u.includes('/race/time')) { posts.push(r.request().headers()['x-race-preview'] || null); return json(r, { ok: true, rank: 3, best: true, top: [{ name: 'Aveli', ms: 39120 }] }); }
    if (u.includes('/race/top')) return json(r, { top: [] });
    if (u.includes('/race/ghost')) return json(r, { ghost: null });
    if (u.includes('/comp/entered')) return json(r, { entered: false });
    return json(r, { ok: true }); // race/event, arcade/top and anything else the world asks
  });
  await p.goto(`http://localhost:8766/?track=enzo#key=${KEY}`);
  await p.waitForFunction(() => window.__eco, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  await p.evaluate(() => document.getElementById('open-map').click());
  await p.click('#map-tab-tracks');
  await p.waitForSelector('.map-track[data-track="enzo-v1"] .map-best button');
  await p.click('.map-track[data-track="enzo-v1"] .map-best button');
  await p.waitForFunction(() => document.getElementById('race').open);
  await p.waitForSelector('#race .entry-open');
  await p.click('#race .entry-open');
  await p.waitForFunction(() => document.getElementById('comp')?.open);
  await p.click('#comp [data-close]');
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => document.getElementById('comp').open), false, 'the entry closed');
  assert.equal(await p.evaluate(() => document.getElementById('race').open), true, 'the lap sheet is back');
  assert.equal(await p.isVisible('#race-form button[type=submit]'), true, 'its Post button is there');
  await p.fill('#race-name', 'Aveli');
  await p.click('#race-form button[type=submit]');
  await p.waitForFunction(() => /Posted/.test(document.getElementById('race-status').textContent));
  assert.deepEqual(posts, [KEY], 'one post, carrying the key');
  // Escape on the entry returns to the stop sheet too
  await p.evaluate(() => document.getElementById('race').close());
  await p.evaluate(() => window.__eco.teleport('circuito-enzo'));
  await p.waitForTimeout(400);
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.getElementById('stop').open);
  await p.click('#stop .entry-open');
  await p.waitForFunction(() => document.getElementById('comp')?.open);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => document.getElementById('stop').open), true, 'the stop sheet is back after Escape');
  console.log('ok: the entry gives back the lap sheet (lap posted) and the stop sheet');
} catch (e) { failed = true; console.error('FAIL', e.message); }
await browser.close();
process.exit(failed ? 1 : 0);
