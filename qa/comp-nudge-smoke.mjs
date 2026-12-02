// The reminder after a lap (Ben, 2 Dec 2026): node qa/comp-nudge-smoke.mjs [base]. Needs `PORT=8766 node qa/serve.mjs`.
// A device with no entry: the lap sheet's entry button turns primary once the lap is posted; closing the sheet brings the
// card (comp.js nudge) after NUDGE.afterMs; Not now ends it for the page load; Enter opens the entry sheet. An entered device
// never sees it. Offline: the worker is stubbed whole (qa/offline-guard.mjs offlinePage).
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { offlinePage } from './offline-guard.mjs';
import { NUDGE } from '../ecosystem/js/comp-math.js';

const base = (process.argv[2] || 'http://localhost:8766').replace(/\/$/, '');
const shots = process.argv[3] || null;
const KEY = '0123456789abcdef';
const BEST = { ms: 45210, splits: [4000, 8000, 12000, 16000, 20000, 24000, 28000, 32000, 36000, 40000], trace: null, posted: false, len: 1181, open: true };
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = false;

async function visit({ entered = false, width = 375, height = 812 }) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await ctx.addInitScript(({ BEST, entered, KEY }) => {
    localStorage.setItem('eco-tracks-tip', '1');
    localStorage.setItem('eco-race-best:enzo-v1', JSON.stringify(BEST));
    localStorage.setItem('eco-race-name', JSON.stringify('Tester'));
    if (entered) localStorage.setItem('eco-comp:enzo-2026', '1');
    sessionStorage.setItem('eco-key', KEY);
  }, { BEST, entered, KEY });
  const p = await ctx.newPage();
  await offlinePage(p);
  const json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  await p.route('https://copilot-watch.benryan.workers.dev/**', (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    if (u.includes('/comp/entered')) return json(r, entered ? { entered: true, name: 'Tester', wallet: 'addr1qqa0ksa…hvyyxj' } : { entered: false });
    if (u.includes('/race/top')) return json(r, { top: [] });
    if (u.includes('/race/ghost')) return json(r, { ghost: null });
    if (u.includes('/race/time')) return json(r, { ok: true, rank: 5, best: true, top: [] });
    return json(r, { ok: true });
  });
  await p.goto(`${base}/?track=enzo`);
  await p.waitForFunction(() => window.__eco, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  const lapSheet = async () => {
    await p.evaluate(() => document.getElementById('open-map').click());
    await p.click('#map-tab-tracks');
    await p.waitForSelector('.map-track[data-track="enzo-v1"] .map-best button');
    await p.click('.map-track[data-track="enzo-v1"] .map-best button');
    await p.waitForFunction(() => document.getElementById('race').open);
    await p.waitForTimeout(300);
  };
  const nudgeShown = () => p.evaluate(() => { const n = document.getElementById('comp-nudge'); return !!n && !n.hidden; });
  return { p, ctx, lapSheet, nudgeShown };
}
const closeSheet = (p) => p.click('#race [data-close]');

try {
  // No entry: promote after posting, the card after the sheet closes, Not now ends it
  const a = await visit({});
  await a.lapSheet();
  const before = await a.p.evaluate(() => { const b = document.querySelector('#race .entry-open'); return { promote: b?.dataset.promote, secondary: b?.classList.contains('br-button--secondary') }; });
  assert.deepEqual(before, { promote: '1', secondary: true }, 'grey until the lap is posted');
  await closeSheet(a.p);
  assert.equal(await a.nudgeShown(), false, 'not at once');
  await a.p.waitForTimeout(NUDGE.afterMs + 600);
  assert.equal(await a.nudgeShown(), true, 'the card after the sheet closes');
  assert.match(await a.p.evaluate(() => document.getElementById('comp-nudge').textContent), new RegExp(NUDGE.text));
  if (shots) await a.p.screenshot({ path: `${shots}/nudge-card-375.png` });
  await a.p.click('#comp-nudge .chip:not(.chip--fill)');
  assert.equal(await a.nudgeShown(), false, 'Not now hides it');
  await a.lapSheet(); // the next lap sheet: post it
  await a.p.click('#race-form button[type=submit]');
  await a.p.waitForFunction(() => document.getElementById('race-form').hidden, null, { timeout: 10000 });
  assert.equal(await a.p.evaluate(() => document.querySelector('#race .entry-open').classList.contains('br-button--secondary')), false, 'primary once posted');
  await a.p.waitForTimeout(600); // the board redraw a posted lap brings (the Map card's button is made again)
  assert.equal(await a.p.evaluate(() => document.querySelectorAll('#race .entry-lap-note').length), 1, 'the prize line stays on the open sheet after posting');
  if (shots) await a.p.screenshot({ path: `${shots}/nudge-sheet-375.png` });
  await closeSheet(a.p); await a.p.waitForTimeout(NUDGE.afterMs + 600);
  assert.equal(await a.nudgeShown(), false, 'and it stays away for this page load');
  await a.ctx.close();
  // Enter opens the entry sheet
  const b = await visit({ width: 1280, height: 800 });
  await b.lapSheet(); await closeSheet(b.p); await b.p.waitForTimeout(NUDGE.afterMs + 600);
  assert.equal(await b.nudgeShown(), true);
  if (shots) await b.p.screenshot({ path: `${shots}/nudge-card-1280.png` });
  await b.p.click('#comp-nudge .chip--fill');
  await b.p.waitForFunction(() => document.getElementById('comp')?.open, null, { timeout: 5000 });
  assert.equal(await b.nudgeShown(), false);
  await b.ctx.close();
  // Entered: never
  const c = await visit({ entered: true });
  await c.lapSheet();
  assert.equal(await c.p.evaluate(() => document.querySelector('#race .entry-open')?.dataset.promote ?? null), null, 'an entered device keeps its grey Your entry');
  await closeSheet(c.p); await c.p.waitForTimeout(NUDGE.afterMs + 600);
  assert.equal(await c.nudgeShown(), false, 'no card for an entered device');
  await c.ctx.close();
  console.log('ok: promote after posting, the card after the sheet closes, Not now ends it, Enter opens the sheet, nothing once entered');
} catch (e) { failed = true; console.error('FAIL', e.message); }
await browser.close();
process.exit(failed ? 1 : 0);
