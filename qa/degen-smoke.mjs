// The 1001x boards in the Fill Yard (degen.js): node qa/degen-smoke.mjs [base]. Needs `PORT=8766 node qa/serve.mjs`.
// Offline (qa/offline-guard.mjs offlinePage); Strike's degen REST answered from fixtures, the stream replaced by scripted
// messages through window.__eco.degenInject (flow.js injectDegen), the same path a live message takes. Checks the four
// boards and their labels, Strike's wording on the pills and headlines, the pacing under a burst, the boards still built
// when Strike's REST fails, and (Task 5) the effects that leave the boards.
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { offlinePage } from './offline-guard.mjs';

const base = (process.argv[2] || 'http://localhost:8766').replace(/\/$/, '');
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = Date.now();
const MARKETS = { markets: [['BTC-USD', [500, 600, 700, 800, 900, 1001]], ['ETH-USD', [500, 1001]], ['SOL-USD', [500, 1001]], ['ADA-USD', [200, 300, 400, 500]]].map(([symbol, leverages]) => ({ symbol, enabled: true, halted: false, leverages })) };
const START = { 'BTC-USD': 52900, 'ETH-USD': 3300, 'SOL-USD': 69.2, 'ADA-USD': 0.1418 };
const history = (s) => ({ points: Array.from({ length: 40 }, (_, i) => ({ E: now - (40 - i) * 1000, p: String(START[s] * (1 + Math.sin(i / 4) * 0.0004)) })) });
const ACT = (o) => ({ e: 'degenActivity', E: Date.now(), id: `dg${Math.random()}`, lev: 1001, ...o });
let errors = 0;

async function visit({ restFails = false, reduce = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => localStorage.setItem('eco-tracks-tip', '1'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { errors++; console.log('PAGE ERROR', e.message); });
  await offlinePage(p);
  const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  await p.route('https://api.strikefinance.org/v2/degen/**', (r) => {
    const u = new URL(r.request().url());
    if (restFails) return json(r, { error: 'down' }, 500);
    if (u.pathname.endsWith('/markets')) return json(r, MARKETS);
    if (u.pathname.endsWith('/index/history')) return json(r, history(u.searchParams.get('symbol')));
    return json(r, {}, 404);
  });
  await p.goto(`${base}/?stop=degen&mp=0`);
  await p.waitForFunction(() => window.__eco?.degen && window.__eco.degen().boards.length === 4, null, { timeout: 90000 });
  const dbg = () => p.evaluate(() => window.__eco.degen());
  const inject = (list) => p.evaluate((l) => window.__eco.degenInject(l), list);
  return { p, ctx, dbg, inject };
}

try {
  // Four boards from the fixtures, each with a price
  const a = await visit();
  await a.p.waitForFunction(() => window.__eco.degen().boards.every((b) => b.price), null, { timeout: 20000 });
  let d = await a.dbg();
  assert.deepEqual(d.boards.map((b) => b.label), ['BTC 1001x', 'ETH 1001x', 'SOL 1001x', 'ADA 500x']);
  // The three trades from Ben's recordings, worded as Strike's app words them
  await a.inject([
    ACT({ s: 'ETH-USD', k: 'close', side: 'long', margin: '50', pnl: '7.5', payout: '57.13', reason: 'user' }),
    ACT({ s: 'BTC-USD', k: 'close', side: 'short', margin: '47', pnl: '-46.14', payout: '0', reason: 'liquidation' }),
    ACT({ s: 'BTC-USD', k: 'open', side: 'long', margin: '50' }),
  ]);
  await sleep(300);
  d = await a.dbg();
  const eth = d.boards.find((b) => b.sym === 'ETH'), btc = d.boards.find((b) => b.sym === 'BTC');
  assert.deepEqual([eth.headline?.big, eth.headline?.small], ['+$7.50', 'Closed']);
  assert.deepEqual([btc.headline?.big, btc.headline?.small], ['−$46.14', 'Liquidated']);
  assert.deepEqual(btc.pills, ['Long $50,050 · 1001x', 'Liquidated $47,047 Short · 1001x · −$46.14']);
  // Task 5: the win throws confetti into the yard, the liquidation flashes the cobbles red, the open ripples the frame
  assert.ok(d.effects.confetti > 0, `confetti ${d.effects.confetti}`);
  assert.ok(d.effects.flash > 0.3, `flash ${d.effects.flash}`);
  assert.ok(d.effects.ripple >= 1, `ripple ${d.effects.ripple}`);
  await sleep(1200);
  assert.equal((await a.dbg()).effects.flash, 0, 'the cobble flash is gone by 1.5 s');
  await sleep(2500);
  assert.equal((await a.dbg()).effects.confetti, 0, 'the confetti is gone by 4 s');
  // A competition-sized burst on one market never changes BTC's headline faster than once a second
  await a.inject(Array.from({ length: 50 }, () => ACT({ s: 'BTC-USD', k: 'open', side: 'long', margin: '5' })));
  const starts = new Set();
  for (let i = 0; i < 60; i++) { const h = (await a.dbg()).boards.find((b) => b.sym === 'BTC').headline; if (h) starts.add(h.start); await sleep(100); }
  const sorted = [...starts].sort((x, y) => x - y);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 1000, `headlines ${sorted[i] - sorted[i - 1]} ms apart`);
  await a.ctx.close();

  // Strike's REST down at load: four boards still built and not live; index messages still bring them to life
  const b = await visit({ restFails: true, reduce: true });
  d = await b.dbg();
  assert.equal(d.boards.length, 4);
  assert.ok(d.boards.every((x) => x.status !== 'live'), 'not live with no stream');
  await b.inject(['BTC-USD', 'ETH-USD', 'SOL-USD', 'ADA-USD'].map((s) => ({ e: 'degenIndex', E: Date.now(), s, p: String(START[s]), n: 5 })));
  await sleep(200);
  assert.ok((await b.dbg()).boards.every((x) => x.price), 'each board has a price from the stream');
  await b.inject([ACT({ s: 'ETH-USD', k: 'close', side: 'long', margin: '50', pnl: '7.5', reason: 'user' })]);
  await sleep(300);
  assert.equal((await b.dbg()).effects.confetti, 0, 'no confetti under reduced motion');
  await b.ctx.close();

  assert.equal(errors, 0, 'no page errors');
  console.log('degen: ok');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
