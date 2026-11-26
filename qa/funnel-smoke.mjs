// The page's funnel counts (27 Nov 2026): node qa/funnel-smoke.mjs, with `PORT=8766 node qa/serve.mjs` running.
// A plain visit sends "open" and then "loaded" once the loader is done, and nothing more until the visitor drives; the first
// throttle press sends "drive", once per page load however often it is pressed. The worker is stubbed whole (every other
// host aborted, every WebSocket closed: qa/offline-guard.mjs) and each /race/event body recorded.
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { offlinePage } from './offline-guard.mjs';

const PORT = process.env.PORT || 8766;
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { localStorage.setItem('eco-tracks-tip', '1'); });
  const p = await ctx.newPage();
  await offlinePage(p);
  const events = [];
  const json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  await p.route('https://copilot-watch.benryan.workers.dev/**', (r) => {
    const req = r.request(), u = req.url();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST' } });
    if (u.includes('/race/event')) { try { events.push(JSON.parse(req.postData() || '{}')); } catch { events.push({ bad: true }); } return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
    if (u.includes('/race/top')) return json(r, { top: [] });
    if (u.includes('/race/ghost')) return json(r, { ghost: null });
    return json(r, { ok: true });
  });
  const kinds = () => events.map((e) => e.kind);
  await p.goto(`http://localhost:${PORT}/`);
  await p.waitForFunction(() => window.__eco && document.getElementById('intro').open, null, { timeout: 60000 });
  await p.waitForTimeout(600);
  assert.deepEqual(kinds(), ['open', 'loaded'], 'a loaded page that has not driven');
  assert.ok(events.every((e) => e.track === 'realfi-v1'), JSON.stringify(events));
  await p.click('#start');
  await p.waitForTimeout(300);
  assert.deepEqual(kinds(), ['open', 'loaded'], 'closing the intro is not driving');
  await p.keyboard.down('ArrowUp'); await p.waitForTimeout(400); await p.keyboard.up('ArrowUp');
  await p.keyboard.down('KeyW'); await p.waitForTimeout(300); await p.keyboard.up('KeyW');
  await p.waitForTimeout(400);
  assert.deepEqual(kinds(), ['open', 'loaded', 'drive'], 'the first throttle, once');
  console.log('funnel smoke: open, loaded, drive in order, drive once');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
