// Design-QA screenshots for the competition's entry sheet (comp.js), every state and way in (dev only).
// Usage: node qa/shoot-comp.mjs [baseUrl] [--states=empty,errors] [--widths=375,1280] [--themes=dark] [--out=dir]
// Needs `PORT=8766 node qa/serve.mjs`. The page holds the organiser's key (sessionStorage, as #key= leaves it), so the hidden
// track's sheet shows on localhost. The race worker is stubbed whole (`/comp/*` and `/race/*` answered here, per state), and
// qa/offline-guard.mjs noLiveRoom keeps the page out of the live room and off every write; public GETs elsewhere go out.
// Frames go to <out>/<state>-<width>-<theme>.png (default qa/shots/comp/). 375 and 768 run as touch devices, the rest as a
// desktop; each state loads once per theme and device class, then the viewport steps through the widths. Each frame is audited:
//   - the page or the sheet scrolling sideways, the sheet past the viewport;
//   - the sheet's body running under its action row;
//   - tap targets under 44 px in the sheet (a tick box counts by its label, which is the target);
//   - WCAG AA contrast on the sheet's text, over its own opaque backing;
//   - page errors.
import { mkdir } from 'node:fs/promises';
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import { noLiveRoom } from './offline-guard.mjs';

const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith('--')) || 'http://localhost:8766').replace(/\/$/, '');
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1]?.split(',');
const WIDTHS = (opt('widths') || ['360', '375', '768', '1001', '1024', '1279', '1280', '1440', '1920']).map(Number);
const THEMES = opt('themes') || ['light', 'dark'];
const HEIGHT = { 375: 812, 768: 1024, 1001: 800, 1024: 768, 1279: 800, 1280: 800, 1440: 900, 1920: 1080 };
// Short phones as well (final site review I1: at 360 by 740 the lap sheet's post button sat under its action row): each width
// is shot at every height listed for it
const HEIGHTS = { 360: [640, 740], 375: [667, 812] };
const sizesOf = (w) => HEIGHTS[w] ?? [HEIGHT[w] || 800];
const TOUCH = new Set([360, 375, 768]);
const out = opt('out')?.[0] || new URL('./shots/comp/', import.meta.url).pathname;
await mkdir(out, { recursive: true });

const KEY = '0123456789abcdef';
const API = 'https://copilot-watch.benryan.workers.dev';
const CLOSES = Date.parse('2026-12-24T00:00:00Z'), PAY = Date.parse('2026-12-25T00:00:00Z');
const ADDR = 'addr1qqa0ksatzfjgs7z06vn3vtt0jceaet3qtwspez7juzrh4d5r4jpugg0efeg6xuj5hl9gx8k3j65auq3zplphzp5aa9k3hvyyxj'; // a made-up address with a valid checksum
const BOARDS = {
  'enzo-v1': [{ name: 'Aveli', ms: 45210, at: 1 }, { name: 'Kestrel', ms: 47880, at: 2 }],
  'lagoon-v2': [{ name: 'Marlow', ms: 31840, at: 1 }, { name: 'Tove', ms: 33105, at: 2 }],
  'realfi-v1': [{ name: 'Okafor', ms: 23310, at: 1 }],
};
const BEST = { ms: 45210, splits: [4000, 8000, 12000, 16000, 20000, 24000, 28000, 32000, 36000, 40000], trace: null, posted: false, len: 1181, open: true };

// Each state: how it is reached and what the worker answers. `enter` is POST /comp/enter's reply (or 'hang' for saving).
const fill = async (p, wallet) => {
  await p.fill('#comp-name', 'Aveli');
  await p.fill('#comp-x', '@aveli_drives');
  await p.fill('#comp-wallet', wallet);
  await p.check('#comp-follows');
  await p.check('#comp-adult');
};
const save = (p) => p.click('#comp .sheet-actions button[type=submit]');
const bottom = (p) => p.evaluate(() => { const b = document.querySelector('#comp .entry-body'); b.scrollTop = b.scrollHeight; });
const STATES = {
  empty: { sheet: true },
  'empty-bottom': { sheet: true, after: bottom },
  errors: { sheet: true, act: save },
  'errors-bottom': { sheet: true, act: save, after: bottom },
  confirm: { sheet: true, enter: { status: 200, body: { ok: false, confirm: { handle: 'aveli', address: ADDR } } }, act: async (p) => { await fill(p, '$aveli'); await save(p); await p.waitForSelector('#comp-question:not([hidden])'); } },
  'confirm-bottom': { sheet: true, enter: { status: 200, body: { ok: false, confirm: { handle: 'aveli', address: ADDR } } }, act: async (p) => { await fill(p, '$aveli'); await save(p); await p.waitForSelector('#comp-question:not([hidden])'); }, after: bottom },
  saving: { sheet: true, enter: 'hang', act: async (p) => { await fill(p, ADDR); await save(p); await p.waitForFunction(() => document.querySelector('#comp .sheet-actions button[type=submit]').disabled); } },
  entered: { sheet: true, enter: { status: 200, body: { ok: true, entered: true } }, act: async (p) => { await fill(p, ADDR); await save(p); await p.waitForFunction(() => /Your entry/.test(document.getElementById('comp-title').textContent)); } },
  'entered-reload': { sheet: true, entered: true },
  corrections: { sheet: true, entered: true, shift: CLOSES + 3_600_000 },
  closed: { sheet: true, shift: CLOSES + 3_600_000 },
  'closed-after-pay': { sheet: true, entered: true, shift: PAY + 3_600_000 },
  'closed-after-pay-noentry': { sheet: true, shift: PAY + 3_600_000 },
  nostore: { sheet: true, noStorage: true },
  'worker-field-error': { sheet: true, enter: { status: 400, body: { ok: false, error: 'handle_unknown' } }, act: async (p) => { await fill(p, '$avelli'); await save(p); await p.waitForSelector('#comp-wallet-error:not([hidden])'); } },
  'worker-general-error': { sheet: true, enter: { status: 429, body: { ok: false, error: 'rate' } }, act: async (p) => { await fill(p, ADDR); await save(p); await p.waitForSelector('#comp-general:not([hidden])'); } },
  'rude-name': { sheet: true, enter: { status: 400, body: { ok: false, error: 'rude_name' } }, act: async (p) => { await fill(p, ADDR); await save(p); await p.waitForSelector('#comp-name-error:not([hidden])'); } },
  'entry-stop': { point: 'stop' },
  'entry-lap': { point: 'lap' },
  'entry-lap-entered': { point: 'lap', entered: true },
  'entry-map': { point: 'map' },
  // the lap sheet with no competition showing: the Raceway's, no key (its frames must match main's)
  'lap-plain': { point: 'lap', plain: true, track: 'realfi-v1' },
};
const pick = opt('states') || Object.keys(STATES);

// Runs in the page: the sheet's problems (empty when clean). `sel` is the open sheet to check.
function audit(sel) {
  const issues = [];
  const W = Math.min(innerWidth, screen.width), H = innerHeight;
  if (document.documentElement.scrollWidth > W + 1) issues.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${W}`);
  const d = document.querySelector(sel);
  if (!d?.open) return [`${sel} is not open`];
  const r = d.getBoundingClientRect();
  if (r.left < 0 || r.right > W + 0.5 || r.top < 0 || r.bottom > H + 0.5) issues.push(`${sel} past the viewport`);
  if (d.scrollWidth > d.clientWidth + 1) issues.push(`${sel} scrolls sideways (${d.scrollWidth} > ${d.clientWidth})`);
  const body = d.querySelector('.entry-body'), row = d.querySelector('.sheet-actions');
  // Every control outside the action row can be scrolled to and is then not covered by it (any sheet; the scroll is put back)
  if (row) {
    const top = d.scrollTop;
    for (const el of d.querySelectorAll('button, a, input, summary')) {
      if (row.contains(el)) continue;
      const q0 = el.getBoundingClientRect(), s0 = getComputedStyle(el);
      if (!(q0.width > 0 && q0.height > 0) || s0.visibility === 'hidden' || el.closest('[hidden]')) continue;
      el.scrollIntoView({ block: 'center' }); // the row is sticky at the foot: centred, a control the sheet can scroll to is clear of it
      const q = (el.type === 'checkbox' ? el.closest('label') ?? el : el).getBoundingClientRect(), a = row.getBoundingClientRect();
      if (q.bottom > a.top + 0.5 && q.top < a.bottom) issues.push(`control under the action row: ${(el.id || el.textContent.trim() || el.className).slice(0, 30)}`);
    }
    d.scrollTop = top;
  }
  if (body && row) {
    const b = body.getBoundingClientRect(), a = row.getBoundingClientRect();
    if (b.bottom > a.top + 0.5) issues.push(`body runs ${Math.round(b.bottom - a.top)} px under the action row`);
    if (body.scrollWidth > body.clientWidth + 1) issues.push(`body scrolls sideways (${body.scrollWidth} > ${body.clientWidth})`);
  }
  const vis = (el) => { const q = el.getBoundingClientRect(), s = getComputedStyle(el); return q.width > 0 && q.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden]'); };
  for (const el of d.querySelectorAll('button, a, input, summary')) {
    if (!vis(el)) continue;
    const target = el.type === 'checkbox' ? el.closest('label') : el;
    const q = target.getBoundingClientRect();
    if (q.height < 44 - 0.5 || q.width < 44 - 0.5) issues.push(`tap target ${Math.round(q.width)}×${Math.round(q.height)}: ${(el.id || el.textContent.trim() || el.className).slice(0, 30)}`);
  }
  const parse = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; const n = m.map(Number); return c.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : n; };
  const lum = ([R, G, B]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(R) + 0.7152 * f(G) + 0.0722 * f(B); };
  const blend = (top, under) => { const a = top[3] ?? 1; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); };
  const backing = (el) => {
    const layers = [];
    for (let e = el; e && e.tagName !== 'HTML'; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && (c[3] ?? 1) > 0) { layers.push(c); if ((c[3] ?? 1) >= 0.99) break; } }
    return layers.length && (layers.at(-1)[3] ?? 1) >= 0.99 ? layers.reduceRight((c, l) => blend(l, c), [0, 0, 0]) : null;
  };
  for (const el of d.querySelectorAll('*')) {
    if (!vis(el)) continue;
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (!text) continue;
    const s = getComputedStyle(el), fg = parse(s.color), bg = backing(el);
    if (!fg || !bg) continue;
    const A = lum(blend(fg, bg)), B = lum(bg), ratio = (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05);
    const px = parseFloat(s.fontSize), need = px >= 24 || (+s.fontWeight >= 700 && px >= 18.66) ? 3 : 4.5;
    if (ratio < need) issues.push(`contrast ${ratio.toFixed(2)} < ${need}: "${text.slice(0, 40)}"`);
  }
  return issues;
}

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let problems = 0;
for (const name of pick) {
  const S = STATES[name];
  if (!S) { console.log(`unknown state ${name}`); continue; }
  for (const theme of THEMES) for (const group of [WIDTHS.filter((w) => TOUCH.has(w)), WIDTHS.filter((w) => !TOUCH.has(w))]) {
    if (!group.length) continue;
    const touch = TOUCH.has(group[0]);
    const ctx = await browser.newContext({ viewport: { width: group[0], height: sizesOf(group[0])[0] }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce' });
    await ctx.addInitScript(({ KEY, theme, S, BEST }) => {
      try {
        if (!S.plain) sessionStorage.setItem('eco-key', KEY);
        localStorage.setItem('theme', theme);
        localStorage.setItem('eco-tracks-tip', '1');
        localStorage.setItem('eco-race-best:' + (S.track || 'enzo-v1'), JSON.stringify(S.track ? { ms: 23500, splits: [5000, 10000, 15000, 20000], trace: null, posted: false } : BEST)); // the Raceway's as a record from before marks
        if (S.entered) localStorage.setItem('eco-comp:enzo-2026', '1');
      } catch {}
      if (S.shift) { const now = Date.now, off = S.shift - now(); Date.now = () => now() + off; }
      if (S.noStorage) Storage.prototype.setItem = function () { throw new DOMException('blocked', 'SecurityError'); };
    }, { KEY, theme, S, BEST });
    const page = await ctx.newPage();
    await noLiveRoom(page);
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).split('\n')[0]));
    const json = (r, status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
    await page.route(`${API}/**`, async (r) => {
      const u = r.request().url();
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
      if (/\/comp\/enter(\?|$)/.test(u)) {
        if (S.enter === 'hang') { await new Promise((res) => setTimeout(res, 120_000)); return r.abort().catch(() => {}); }
        return json(r, S.enter?.status ?? 200, S.enter?.body ?? { ok: true, entered: true });
      }
      if (u.includes('/comp/entered')) return json(r, 200, S.entered ? { entered: true, name: 'Aveli', wallet: ADDR.slice(0, 12) + '…' + ADDR.slice(-6) } : { entered: false });
      if (u.includes('/race/top')) { // each track its own rows (one answer for every track made the Map show Enzo's times on the Lagoon too)
        const track = new URL(u).searchParams.get('track');
        return json(r, 200, { track, top: BOARDS[track] ?? [] });
      }
      if (u.includes('/race/ghost')) return json(r, 200, { ghost: null });
      return json(r, 200, { ok: true });
    });
    const url = S.point ? `${base}/?track=enzo&arrive=0&mp=0#${theme}` : `${base}/?track=enzo&enter=1&arrive=0&mp=0#${theme}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__eco && !document.getElementById('loader'), null, { timeout: 120_000 });
    let sel = '#comp';
    try {
      if (S.sheet) {
        await page.waitForFunction(() => document.getElementById('comp')?.open, null, { timeout: 30_000 });
        await page.waitForTimeout(400);
        if (S.act) await S.act(page);
      } else if (S.point === 'stop') {
        sel = '#stop';
        await page.evaluate(() => window.__eco.teleport('circuito-enzo'));
        await page.waitForTimeout(500);
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.getElementById('stop').open);
        await page.waitForSelector('#stop .entry-open');
      } else if (S.point === 'map') {
        sel = '#map';
        await page.evaluate(() => document.getElementById('open-map').click());
        await page.click('#map-tab-tracks');
        await page.waitForSelector('.map-track[data-track="enzo-v1"] .entry-open');
        await page.evaluate(() => document.querySelector('.map-track[data-track="enzo-v1"] .entry-open').scrollIntoView({ block: 'center' }));
      } else if (S.point === 'lap') {
        sel = '#race';
        await page.evaluate(() => document.getElementById('open-map').click());
        await page.click('#map-tab-tracks');
        await page.click(`.map-track[data-track="${S.track || 'enzo-v1'}"] .map-best button`);
        await page.waitForFunction(() => document.getElementById('race').open);
        if (!S.plain) await page.waitForSelector('#race .entry-open');
      }
    } catch (e) { errs.push(`could not reach ${name}: ${e.message.split('\n')[0]}`); }
    for (const [w, h] of group.flatMap((w) => sizesOf(w).map((h) => [w, h]))) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(250);
      if (S.after) await S.after(page);
      await page.waitForTimeout(100);
      const file = `${out}/${name}-${w}x${h}-${theme}.png`;
      await page.screenshot({ path: file });
      const issues = await page.evaluate(audit, sel); // every sheet, the action row included (final site review I1)
      const all = [...issues, ...errs.splice(0)];
      problems += all.length;
      console.log(`${all.length ? 'FAIL' : 'ok  '} ${name}-${w}x${h}-${theme}${all.length ? ': ' + all.join('; ') : ''}`);
    }
    await ctx.close();
  }
}
await browser.close();
console.log(problems ? `${problems} problem(s)` : 'clean');
process.exit(problems ? 1 : 0);
