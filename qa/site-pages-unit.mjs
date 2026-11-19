// The committed site pages must match a fresh render: node --test qa/site-pages-unit.mjs
// Stale? Run: node tools/site-pages.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildAll, readGuides, localToday } from '../tools/site-pages.mjs';
import { WORLD_ORIGIN, CHECK_ORIGIN } from '../tools/lib/routes.mjs';
import { sortedGuides } from '../tools/lib/guide-render.mjs';
import { competitionOpen } from '../tools/lib/competition-open.mjs';

// The rules page, its sitemap line, its state key and its llms.txt heading exist once Circuito Enzo is open (qa/comp-pages-unit.mjs); these tests hold in both states
const OPEN = competitionOpen();
const COMP_PAGE = OPEN ? ['ecosystem/competition/index.html'] : [];

const slugs = Object.keys(readGuides().guides);

test('committed site pages match a fresh render (run: node tools/site-pages.mjs)', () => {
  const files = buildAll();
  assert.deepEqual(files.map((f) => f.path).sort(), ['docs/stops-review.md', 'llms.txt', 'ecosystem/llms.txt', 'ecosystem/sitemap.xml', 'ecosystem/guides/index.html', ...COMP_PAGE, ...slugs.map((s) => `ecosystem/guides/${s}/index.html`), 'ecosystem/guides/stills.css', 'ecosystem/js/guides.js', 'ecosystem/stops/index.html', 'sitemap.xml', 'tools/lib/site-pages-state.json'].sort());
  assert.ok(slugs.length >= 1, 'at least one guide is built');
  for (const { path, content } of files) {
    const onDisk = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.equal(onDisk, content, `${path} is stale: run node tools/site-pages.mjs`);
  }
});

const find = (files, p) => files.find((f) => f.path === p).content;
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

test('the world sitemap lists exactly the strikedrive.xyz pages (four and the guides), no track link, no duplicate-URL file', () => {
  const xml = find(buildAll(), 'ecosystem/sitemap.xml');
  assert.deepEqual(locs(xml), [`${WORLD_ORIGIN}/`, `${WORLD_ORIGIN}/stops/`, `${WORLD_ORIGIN}/submit/`, `${WORLD_ORIGIN}/guides/`, ...slugs.map((s) => `${WORLD_ORIGIN}/guides/${s}/`), ...(OPEN ? [`${WORLD_ORIGIN}/competition/`] : [])]);
  assert.equal(locs(xml).length, 4 + slugs.length + (OPEN ? 1 : 0));
  for (const bad of ['?track=', '/ecosystem', '/test/', '/tools/', '/qa/', '/scripts/', '/paper', '404', 'robots.txt', 'llms.txt', 'sitemap.xml', 'strike.benryan']) assert.ok(!xml.includes(bad), bad);
  assert.ok(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(xml), 'lastmod is a date');
});

test('Check\'s sitemap lists only its own page and no world URL', () => {
  const xml = find(buildAll(), 'sitemap.xml');
  assert.deepEqual(locs(xml), [`${CHECK_ORIGIN}/`]);
  for (const bad of ['/ecosystem', 'strikedrive', '/stops/', '/guides/', '/submit/']) assert.ok(!xml.includes(bad), bad);
});

test('robots.txt: Check\'s points at its sitemap; the world\'s allows everything and ends with the world sitemap', () => {
  const disk = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.ok(disk('robots.txt').trimEnd().endsWith(`Sitemap: ${CHECK_ORIGIN}/sitemap.xml`));
  assert.ok(!disk('robots.txt').includes('strikedrive'));
  const w = disk('ecosystem/robots.txt');
  assert.ok(w.trimEnd().endsWith(`Sitemap: ${WORLD_ORIGIN}/sitemap.xml`));
  assert.ok(!/^Disallow:\s*\S/m.test(w), 'nothing the world serves is disallowed');
  assert.ok(/^User-agent: \*$/m.test(w) && /^Allow: \/$/m.test(w));
});

test('every generated world page\'s canonical, og:url and JSON-LD @id/url are on strikedrive.xyz; the breadcrumb root is the world', () => {
  const pages = buildAll().filter((f) => /^ecosystem\/(stops|guides)\/.*index\.html$/.test(f.path));
  assert.equal(pages.length, 2 + slugs.length);
  for (const { path, content } of pages) {
    assert.match(content, new RegExp(`<link rel="canonical" href="${WORLD_ORIGIN}/`), path);
    assert.match(content, new RegExp(`<meta property="og:url" content="${WORLD_ORIGIN}/`), path);
    const ld = JSON.parse(content.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);
    for (const node of ld['@graph']) {
      for (const k of ['@id', 'url']) if (node[k]) assert.ok(node[k].startsWith(`${WORLD_ORIGIN}/`), `${path} ${node['@type']} ${k} ${node[k]}`);
    }
    const crumb = ld['@graph'].find((n) => n['@type'] === 'BreadcrumbList');
    if (crumb) assert.equal(crumb.itemListElement[0].item, `${WORLD_ORIGIN}/`, path);
    assert.ok(!content.includes('strike.benryan.com.au/ecosystem'), `${path} names no old page URL`);
    assert.ok(!/href="\/ecosystem\/(\?|stops\/["?#]|submit\/["?#]|guides\/["?#]|guides\/[a-z0-9-]+\/")/.test(content), `${path} links no old page path`);
  }
});

test('the world\'s llms.txt lists the world, the stops page, the Lagoon and every guide, one link and one line each', () => {
  const txt = find(buildAll(), 'ecosystem/llms.txt');
  assert.ok(txt.startsWith('# Strike Ecosystem\n\n> '), 'H1 then a blockquote summary (llmstxt.org)');
  assert.ok(txt.includes('Not affiliated with Strike'), 'the disclosure');
  assert.deepEqual(txt.match(/^## .*$/gm), ['## The ecosystem world', '## Tracks', ...(OPEN ? ['## Competition'] : []), '## Guides'], 'the Lagoon is listed');
  const entries = txt.split('\n').filter((l) => l.startsWith('- '));
  for (const l of entries) assert.match(l, /^- \[[^\]]+\]\(https:\/\/[^)\s]+\): \S[^\n]*[^\s.]\.$/, `entry is "- [name](url): one line." ${l}`);
  for (const l of entries) assert.ok(!l.includes('\n') && l.length < 400, 'one line each');
  const urls = entries.map((l) => l.match(/\((https:[^)]+)\)/)[1]);
  const site = WORLD_ORIGIN;
  for (const u of [`${site}/`, `${site}/stops/`, `${site}/?track=lagoon`, `${site}/guides/`, ...slugs.map((s) => `${site}/guides/${s}/`)]) assert.ok(urls.includes(u), u);
  for (const u of urls) assert.ok(u.startsWith(`${site}/`), `only world URLs: ${u}`);
  assert.equal(new Set(urls).size, urls.length, 'no url twice');
  for (const bad of ['/test/', '/tools/', '/qa/', '/scripts/', 'referralCode']) assert.ok(!txt.includes(bad), bad);
  const guideSection = txt.slice(txt.indexOf('## Guides'));
  for (const g of Object.values(readGuides().guides)) assert.ok(guideSection.includes(`[${g.title}](`), `guide title ${g.slug}`);
  const order = sortedGuides(readGuides().guides).map((g) => guideSection.indexOf(`/guides/${g.slug}/`)); // Start here first, then the feature guides
  assert.deepEqual(order, order.slice().sort((a, b) => a - b), 'guides in series order');
  assert.ok(txt.endsWith('\n') && !txt.includes('\n\n\n'), 'tidy');
});

test('Check\'s llms.txt is Check\'s: its tools, and one line pointing to the world\'s llms.txt', () => {
  const txt = find(buildAll(), 'llms.txt');
  assert.ok(txt.startsWith('# Copilot Check\n\n> ') && txt.includes('Not affiliated with Strike'));
  assert.deepEqual(txt.match(/^## .*$/gm), ['## Tools', '## The ecosystem world']);
  const entries = txt.split('\n').filter((l) => l.startsWith('- '));
  for (const l of entries) assert.match(l, /^- \[[^\]]+\]\(https:\/\/[^)\s]+\): \S[^\n]*[^\s.]\.$/, l);
  const urls = entries.map((l) => l.match(/\((https:[^)]+)\)/)[1]);
  for (const u of [`${CHECK_ORIGIN}/`, `${CHECK_ORIGIN}/paper.html`, 'https://t.me/CopilotWatchBot', `${WORLD_ORIGIN}/`]) assert.ok(urls.includes(u), u);
  assert.ok(txt.includes(`${WORLD_ORIGIN}/llms.txt`), 'points to the world\'s llms.txt');
  assert.ok(!txt.includes('/ecosystem') && !txt.includes('/guides/') && !txt.includes('/stops/') && !txt.includes('?track='), 'no world page listed');
  assert.ok(txt.endsWith('\n') && !txt.includes('\n\n\n'), 'tidy');
});

test('a fresh render is stable: running twice gives the same bytes', () => {
  const a = buildAll(), b = buildAll();
  assert.deepEqual(a, b);
});

test('lastmod moves only when a page\'s content changes (state file, not git dates)', () => {
  const today = '2031-01-01';
  const fresh = buildAll({ state: {}, today });
  const sitemap = find(fresh, 'ecosystem/sitemap.xml');
  assert.equal((sitemap.match(/<lastmod>2031-01-01<\/lastmod>/g) || []).length, 4 + slugs.length + (OPEN ? 1 : 0), 'unknown pages (four and the guides) date to today');
  assert.equal((find(fresh, 'sitemap.xml').match(/<lastmod>2031-01-01<\/lastmod>/g) || []).length, 1);
  const state = JSON.parse(find(fresh, 'tools/lib/site-pages-state.json'));
  assert.deepEqual(Object.keys(state).sort(), ['/', 'strikedrive.xyz/', 'strikedrive.xyz/guides/', 'strikedrive.xyz/stops/', 'strikedrive.xyz/submit/', ...(OPEN ? ['strikedrive.xyz/competition/'] : []), ...slugs.map((s) => `strikedrive.xyz/guides/${s}/`)].sort(), 'Check\'s page and the world\'s nine, keyed by host');
  assert.ok(state['strikedrive.xyz/stops/'].hash && state['strikedrive.xyz/stops/'].lastmod === today);
  const again = buildAll({ state, today: '2031-06-30' });
  assert.equal(find(again, 'ecosystem/sitemap.xml'), sitemap, 'same content, same dates on a later day');
  const bumped = { ...state, 'strikedrive.xyz/stops/': { hash: 'stale', lastmod: '2030-01-01' } };
  const changed = find(buildAll({ state: bumped, today: '2031-06-30' }), 'ecosystem/sitemap.xml');
  assert.ok(changed.includes(`<loc>${WORLD_ORIGIN}/stops/</loc>\n    <lastmod>2031-06-30</lastmod>`), 'a changed page dates to today');
  assert.ok(changed.includes(`<loc>${WORLD_ORIGIN}/</loc>\n    <lastmod>2031-01-01</lastmod>`), 'an unchanged page keeps its date');
  const gpath = `strikedrive.xyz/guides/${slugs[0]}/`;
  const gbumped = { ...state, [gpath]: { hash: 'stale', lastmod: '2030-01-01' } };
  const gchanged = find(buildAll({ state: gbumped, today: '2031-06-30' }), 'ecosystem/sitemap.xml');
  assert.ok(gchanged.includes(`<loc>${WORLD_ORIGIN}/guides/${slugs[0]}/</loc>\n    <lastmod>2031-06-30</lastmod>`), 'a changed guide dates to today');
  assert.ok(gchanged.includes(`<loc>${WORLD_ORIGIN}/stops/</loc>\n    <lastmod>2031-01-01</lastmod>`), 'the stops page keeps its date');
  const cbumped = { ...state, '/': { hash: 'stale', lastmod: '2030-01-01' } };
  assert.ok(find(buildAll({ state: cbumped, today: '2031-06-30' }), 'sitemap.xml').includes('<lastmod>2031-06-30</lastmod>'), 'Check\'s page moves on its own');
});

test('localToday is the Brisbane calendar day (UTC+10, no DST), not UTC', () => {
  assert.equal(localToday(Date.UTC(2026, 10, 2, 22, 30)), '2026-11-03', '08:30 Brisbane on 3 Nov is still 2 Nov in UTC');
  assert.equal(localToday(Date.UTC(2026, 10, 3, 13, 59)), '2026-11-03', '23:59 Brisbane');
  assert.equal(localToday(Date.UTC(2026, 10, 3, 14, 0)), '2026-11-04', 'midnight Brisbane');
});

// Tracks (tracks-in-world Task 8): every track is in the one world, so a track is listed by its link into it,
// /?track=<slug> on strikedrive.xyz, which flies in over the track and lands on its grid. There are no track pages any more, so the
// state and the sitemap list none; a fixture list shows the three listings render a track, an empty one nothing.
test('a track renders in the stops page, the guides index and llms.txt by its ?track= link, never in the sitemap', () => {
  const track = { key: 'lagoon', name: 'The Lagoon', url: '/?track=lagoon', line: 'A lap round a tarmac lagoon with a water jump.' };
  const find = (files, p) => files.find((f) => f.path === p).content;
  const none = buildAll({ tracks: [] }), one = buildAll({ tracks: [track] });
  assert.notDeepEqual(none, buildAll(), 'the default lists the Lagoon, not an empty list');
  const stops = find(one, 'ecosystem/stops/index.html');
  assert.ok(stops.includes('id="tracks"') && stops.includes('The Lagoon') && stops.includes('A lap round a tarmac lagoon with a water jump.') && stops.includes('href="/?track=lagoon"'), 'stops page section');
  assert.ok(stops.indexOf('id="tracks"') > stops.indexOf('id="district-yard"'), 'after the districts');
  const idx = find(one, 'ecosystem/guides/index.html');
  assert.ok(idx.includes('<a href="/?track=lagoon">The Lagoon</a>: A lap round a tarmac lagoon'), 'guides index line');
  const txt = find(one, 'ecosystem/llms.txt');
  assert.ok(txt.includes('- [The Lagoon](https://strikedrive.xyz/?track=lagoon): A lap round a tarmac lagoon with a water jump.'), 'llms entry');
  assert.deepEqual(txt.match(/^## .*$/gm), ['## The ecosystem world', '## Tracks', ...(OPEN ? ['## Competition'] : []), '## Guides']);
  for (const l of txt.split('\n').filter((l) => l.startsWith('- '))) assert.match(l, /^- \[[^\]]+\]\(https:\/\/[^)\s]+\): \S[^\n]*[^\s.]\.$/, l);
  for (const files of [none, one]) {
    for (const sm of ['sitemap.xml', 'ecosystem/sitemap.xml']) assert.ok(!find(files, sm).includes('track'), 'the sitemaps list no track link and no track page');
    const state = JSON.parse(find(files, 'tools/lib/site-pages-state.json'));
    assert.deepEqual(Object.keys(state).filter((k) => k.includes('/tracks/') || k.includes('track=')), [], 'the state lists no venue page');
  }
  for (const f of ['ecosystem/stops/index.html', 'ecosystem/guides/index.html', 'ecosystem/llms.txt', 'ecosystem/sitemap.xml', 'sitemap.xml']) {
    assert.ok(!find(none, f).includes('track=lagoon') && !find(none, f).includes('id="tracks"'), `${f} has no track when none is listed`);
  }
});

test('the committed listings carry the Lagoon with its own line and its ?track= link; no file names the old page', async () => {
  const { TRACKS } = await import('../ecosystem/js/content.js');
  const { line } = TRACKS.find((t) => t.key === 'lagoon');
  const disk = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  assert.ok(disk('ecosystem/stops/index.html').includes(esc(line)) && disk('ecosystem/stops/index.html').includes('href="/?track=lagoon"'), 'the stops page');
  assert.ok(disk('ecosystem/guides/index.html').includes('<a href="/?track=lagoon">The Lagoon</a>'), 'the guides index');
  assert.ok(disk('ecosystem/llms.txt').includes(`- [The Lagoon](https://strikedrive.xyz/?track=lagoon): ${line}`), 'ecosystem/llms.txt');
  for (const f of ['ecosystem/stops/index.html', 'ecosystem/guides/index.html', 'llms.txt', 'ecosystem/llms.txt', 'sitemap.xml', 'ecosystem/sitemap.xml', 'tools/lib/site-pages-state.json']) {
    assert.ok(!disk(f).includes('tracks/lagoon'), `${f} names no track page`);
  }
});
