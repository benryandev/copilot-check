// The lap sheet's line beside the entry button (Task 9, blind read 2): node qa/comp-lap-note-smoke.mjs [base]
// Needs `PORT=8766 node qa/serve.mjs`. comp.js adds the line itself (lapNote), so nothing always loaded names it. Three visitors:
// the organiser with no entry (posting does not enter), the organiser with an entry (this lap counts), and a plain visitor on
// 127.0.0.1 holding the key, with the Map's Tracks tab open (no line, no entry button, comp.js never fetched: with comp.js
// never loaded no lap sheet can carry the line). Offline: the worker is stubbed whole,
// every other host aborted, every WebSocket closed (qa/offline-guard.mjs offlinePage).
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { offlinePage } from './offline-guard.mjs';
import { lapNote } from '../ecosystem/js/comp-math.js';

const base = (process.argv[2] || 'http://localhost:8766').replace(/\/$/, '');
const plainBase = base.replace('localhost', '127.0.0.1');
const KEY = '0123456789abcdef';
const BEST = { ms: 45210, splits: [4000, 8000, 12000, 16000, 20000, 24000, 28000, 32000, 36000, 40000], trace: null, posted: false, len: 1181, open: true };
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = false;

async function lapSheet({ url, entered = false, track = 'enzo-v1', storeKey = true }) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(({ BEST, entered, track, storeKey, KEY }) => {
    localStorage.setItem('eco-tracks-tip', '1');
    if (track) localStorage.setItem(`eco-race-best:${track}`, JSON.stringify(BEST));
    if (entered) localStorage.setItem('eco-comp:enzo-2026', '1');
    if (storeKey) sessionStorage.setItem('eco-key', KEY);
  }, { BEST, entered, track, storeKey, KEY });
  const p = await ctx.newPage();
  await offlinePage(p);
  const files = [];
  p.on('request', (r) => { if (/comp(-math)?\.js/.test(r.url())) files.push(new URL(r.url()).pathname); });
  const json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  await p.route('https://copilot-watch.benryan.workers.dev/**', (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    if (u.includes('/comp/entered')) return json(r, entered ? { entered: true, name: 'Aveli', wallet: 'addr1qqa0ksa…hvyyxj' } : { entered: false });
    if (u.includes('/race/top')) return json(r, { top: [] });
    if (u.includes('/race/ghost')) return json(r, { ghost: null });
    return json(r, { ok: true });
  });
  await p.goto(url);
  await p.waitForFunction(() => window.__eco, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  await p.evaluate(() => document.getElementById('open-map').click());
  await p.click('#map-tab-tracks');
  if (track) { // the saved lap's lap sheet, from the Map's Post my best
    await p.waitForSelector(`.map-track[data-track="${track}"] .map-best button`);
    await p.click(`.map-track[data-track="${track}"] .map-best button`);
    await p.waitForFunction(() => document.getElementById('race').open);
  }
  await p.waitForTimeout(300);
  const got = await p.evaluate(() => ({
    notes: [...document.querySelectorAll('.entry-lap-note')].map((n) => ({ text: n.textContent, inRace: !!n.closest('#race'), afterButton: n.previousElementSibling?.classList.contains('entry-open') ?? false })),
    button: !!document.querySelector('#race .entry-open'), comp: !!document.getElementById('comp'),
  }));
  await ctx.close();
  return { ...got, files };
}

try {
  const fresh = await lapSheet({ url: `${base}/?track=enzo` });
  assert.deepEqual(fresh.notes, [{ text: lapNote('form'), inRace: true, afterButton: true }], 'no entry: posting does not enter');
  const mine = await lapSheet({ url: `${base}/?track=enzo`, entered: true });
  assert.deepEqual(mine.notes, [{ text: lapNote('entered'), inRace: true, afterButton: true }], 'entered: this lap counts');
  const plain = await lapSheet({ url: `${plainBase}/?track=enzo&enter=1#key=${KEY}`, track: null, storeKey: true }); // the Map's Tracks tab open
  assert.deepEqual(plain.notes, [], 'a plain visitor sees no line');
  assert.equal(plain.button, false, 'and no entry button');
  assert.deepEqual(plain.files, [], 'and never fetches comp.js or comp-math.js');
  console.log('ok: the lap sheet says posting does not enter (no entry), this lap counts (entered), and nothing for a plain visitor');
} catch (e) { failed = true; console.error('FAIL', e.message); }
await browser.close();
process.exit(failed ? 1 : 0);
