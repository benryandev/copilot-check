// The stops page, sitemap and review markdown renderers (no DOM): node --test qa/site-render-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { STOPS as ALL_STOPS, TRACKS, DISTRICTS, RING_KEYS } from '../ecosystem/js/content.js';
import { shownStops } from '../ecosystem/js/track-math.js';
import { LABELS } from '../ecosystem/js/data.js';
import { renderStopsPage, renderSitemap, renderReview, publicStops, stopHref, ORDER, orderFor } from '../tools/lib/site-render.mjs';

// The stops the public site lists: a hidden track's stop (Circuito Enzo's) is left out until the track opens (tools/site-pages.mjs)
const STOPS = shownStops(ALL_STOPS, TRACKS, { local: false, search: '' });
const guides = { 'what-is-strike': { slug: 'what-is-strike', title: 'What is Strike? A plain-English guide', stop: 'strike', series: 'start-here', order: 0 } };
// The order as tools/site-pages.mjs builds it (orderFor): a hidden track's district in it only while its stop is shown, so this
// holds whether Circuito Enzo is hidden or open (final review I5: ORDER alone left its district out once open)
const ctx = { stops: STOPS, districts: DISTRICTS, order: orderFor(STOPS), labels: LABELS, generated: '2026-11-03', guides };

test('ORDER is the hub, the ring, then the raceway and the yard', () => {
  assert.deepEqual(ORDER, ['hub', ...RING_KEYS, 'raceway', 'yard']);
});

test('publicStops drops placeholder plots and arcade cabinets, keeps projects', () => {
  const keys = publicStops(STOPS).map(s => s.key);
  assert.ok(!keys.includes('arcade-flappy-coin'), 'arcade cabinet is not a place to read about');
  assert.ok(STOPS.some(s => s.name === 'Your project here'), 'fixture: the placeholder plots exist');
  assert.ok(!publicStops(STOPS).some(s => s.name === 'Your project here'), 'placeholder plots dropped');
  assert.ok(keys.includes('project-tamtam'), 'a listed project stays');
  assert.ok(keys.includes('slp') && keys.includes('raceway') && keys.includes('fillyard'));
});

test('stops page: every public stop by name, a Drive there link per stop, district sections in ORDER, no banned words', () => {
  const html = renderStopsPage(ctx);
  for (const s of publicStops(STOPS)) {
    assert.ok(html.includes(`>${esc(s.name)}<`), s.name);
    assert.ok(html.includes(`href="${stopHref(s.key)}"`), s.key);
  }
  const idx = ctx.order.map(k => html.indexOf(`id="district-${k}"`));
  assert.ok(idx.every((v, i) => v > -1 && (i === 0 || v > idx[i - 1])), 'district sections in page order');
  assert.ok(html.includes('<p class="stop-live">Live on the pad: Markets trading'), 'live labels named, not valued, as sentence-case text (not a tracked mono eyebrow)');
  assert.ok(!/lines:[A-Z_]/.test(html), 'per-collateral line keys read as "Open credit lines", never as raw keys');
  assert.ok(html.includes('Live on the pad: Open credit lines'), 'collateral cards name their live figure');
  assert.ok(/<article class="[^"]*\bdistrict-perps\b/.test(html), 'articles carry their district class');
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<link rel="canonical" href="https://strikedrive.xyz/stops/">'));
  for (const w of ['recommend', 'you should', 'best setting', ' score']) assert.ok(!html.toLowerCase().includes(w), `banned: ${w}`);
  assert.ok(!/<script/.test(html.replace(/<script src="\/src\/[a-z-]+\.js"><\/script>/g, '').replace(/<script type="application\/ld\+json">[^]*?<\/script>/, '')), 'no inline script (a JSON-LD data block is allowed)');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);
  assert.equal(ld['@graph'][0]['@type'], 'WebPage');
  assert.equal(ld['@graph'][1]['@type'], 'ItemList');
  assert.equal(ld['@graph'][1].numberOfItems, publicStops(STOPS).length, 'the ItemList has every public stop');
  assert.ok(ld['@graph'][1].itemListElement.every((it) => it.url.startsWith('https://strikedrive.xyz/?stop=')));
  assert.ok(html.includes('<meta name="twitter:title"') && html.includes('<meta name="twitter:image"'), 'twitter tags');
  assert.ok(html.includes('id="theme-toggle"') && html.includes('/src/theme-toggle.js'), 'the site theme toggle is on the page');
  assert.ok(!/ style="/.test(html), 'no inline style');
  assert.ok(/id="stop-strike"[^]*?Read the guide: <a href="\/guides\/what-is-strike\/">What is Strike\? A plain-English guide<\/a>[^]*?id="stop-getting-started"/.test(html), 'the HQ card links its guide');
  assert.equal((html.match(/Read the guide:/g) || []).length, 1, 'only the stop with a guide shows the line');
});

test('sitemap: only the given entries, xml shape', () => {
  const xml = renderSitemap([
    { loc: 'https://strikedrive.xyz/', lastmod: '2026-11-03' },
    { loc: 'https://strikedrive.xyz/stops/', lastmod: '2026-11-03' },
  ]);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.equal((xml.match(/<url>/g) || []).length, 2);
  assert.ok(xml.includes('<loc>https://strikedrive.xyz/stops/</loc>'));
  assert.ok(xml.includes('<lastmod>2026-11-03</lastmod>'));
});

test('review markdown: one ### per public stop, grouped by district', () => {
  const md = renderReview(ctx);
  assert.equal((md.match(/^### /gm) || []).length, publicStops(STOPS).length);
  assert.ok(md.startsWith('# Ecosystem world: every sheet for review (generated 2026-11-03)'));
  assert.ok(md.includes('## Strike HQ'));
  assert.ok(md.includes('Guide: What is Strike? A plain-English guide (/guides/what-is-strike/)'));
});

function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
