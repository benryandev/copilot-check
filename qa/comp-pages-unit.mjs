// The competition's rules page, its route and the storage wording, from opening day (Task 7): node --test qa/comp-pages-unit.mjs
// While the track carries `hidden: true` every public output is byte-identical to the committed one and no competition path exists;
// with the flag off in a copy the page, its route, its sitemap line and the changed storage wording appear. Each test holds in both
// states of the flag: the hidden and open builds are made from copies of TRACKS, and the committed files equal whichever the flag says.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRACKS, ENZO } from '../ecosystem/js/content.js';
import { COMP, RULES, KEPT_NOTE, KEPT_NOTE_PAGE } from '../ecosystem/js/comp-math.js';
import { PAGE, STORED_APART } from '../tools/lib/comp-page.mjs';
import { renderGuidePage, renderGuidesIndex } from '../tools/lib/guide-render.mjs';
import { COMPETITION_SLUG } from '../tools/lib/routes.mjs';
import { buildAll } from '../tools/site-pages.mjs';
import { vercelRoutes, resolve, WORLD_ORIGIN } from '../tools/lib/routes.mjs';
import { competitionOpen } from '../tools/lib/competition-open.mjs';

const HIDDEN = ENZO.hidden === true;
const flagged = (hidden) => TRACKS.map((t) => (t.key === 'enzo' ? { ...t, track: { ...t.track, hidden } } : t));
const openTracks = flagged(false), closedTracks = flagged(true);
const find = (files, path) => files.find((f) => f.path === path)?.content;
const disk = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const hiddenBuild = buildAll({ trackList: closedTracks }), openBuild = buildAll({ trackList: openTracks });
const PAGE_PATH = 'ecosystem/competition/index.html';
const COPY_PUNCT = /[;–—]| - |(?<!\d\d):|:(?!\d\d)/;
const FORBIDDEN = /sponsor|partner|official|Lorenzo|Strike runs|endorse/i;
const bne = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' }).format(ms);
const text = (html) => html.replace(/<script[^]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');

test('hidden build: no competition page, no sitemap line, no competition word in any public output', () => {
  assert.equal(find(hiddenBuild, PAGE_PATH), undefined);
  for (const f of hiddenBuild) {
    assert.doesNotMatch(f.path, /competition/);
    if (f.path === 'tools/lib/site-pages-state.json') assert.doesNotMatch(f.content, /competition/);
    else if (/\.(html|xml|txt|md)$/.test(f.path)) assert.doesNotMatch(f.content, /\/competition\/|competition entries|Circuito Enzo competition|Competition rules|fastest-lap competition|enter=1/i, f.path);
  }
});

test('hidden build is byte-identical to the committed files when the flag is on (and the open build is when it is off)', () => {
  const committed = HIDDEN ? hiddenBuild : openBuild;
  for (const { path, content } of committed) assert.equal(disk(path), content, `${path} differs from the committed file`);
  assert.equal(find(buildAll(), PAGE_PATH) !== undefined, !HIDDEN);
});

test('hidden build: the storage wording is today\'s, in both llms.txt files', () => {
  for (const p of ['llms.txt', 'ecosystem/llms.txt']) assert.match(find(hiddenBuild, p), /store[s]? nothing about a visitor[.;] /);
  assert.match(find(hiddenBuild, 'ecosystem/llms.txt'), /stores nothing about a visitor\. Made by/);
  assert.match(find(hiddenBuild, 'llms.txt'), /store nothing about a visitor; a paper copy keeps only the wallet and its settings, for 30 days\./);
});

test('open build: the page exists with the guide shell, the rules in order, the kept note and the facts', () => {
  const page = find(openBuild, PAGE_PATH);
  assert.ok(page, 'ecosystem/competition/index.html is generated');
  assert.match(page, /<title>Circuito Enzo competition<\/title>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/strikedrive\.xyz\/competition\/">/);
  assert.match(page, /<meta property="og:url" content="https:\/\/strikedrive\.xyz\/competition\/">/);
  assert.match(page, /<meta property="og:image" content="https:\/\/strikedrive\.xyz\/ecosystem\/img\/og-enzo\.png">/);
  assert.match(page, /<meta name="description" content="[^"]+">/);
  assert.equal((page.match(/<h1[ >]/g) || []).length, 1, 'one h1');
  assert.match(page, /<body class="guide-page"/);
  const items = [...page.matchAll(/<li>([^]*?)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(items, RULES.map((r) => r.replace(/&/g, '&amp;')), 'the twelve rules, verbatim, in order');
  assert.match(page, /<ol class="rules-list">/);
  assert.ok(page.includes(KEPT_NOTE_PAGE) && !page.includes(KEPT_NOTE), 'the page variant, which names no device or browser of the reader (M10)');
  assert.match(KEPT_NOTE_PAGE, /tied to the device it was made on/);
  for (const line of [PAGE.lead, PAGE.independence, PAGE.organiser]) assert.ok(page.includes(line), line);
  assert.equal(PAGE.independence, 'A fan-made track. Not affiliated with Strike or Lorenzo.');
  assert.equal(PAGE.organiser, 'Organised by Ben Ryan.');
  assert.match(page, /href="\/\?track=enzo&amp;enter=1"/, 'the link into the world, root-relative');
  assert.ok(page.includes(PAGE.link));
  assert.equal(text(page).match(/\d+ STRIKE/g).every((m) => m === COMP.prize), true, 'the prize is only ever "500 STRIKE"');
  assert.doesNotMatch(page, /sponsor|partner|official|endorse/i);
  assert.doesNotMatch(page, /<svg[^>]*>(?![^]*theme-toggle)/, 'no inline SVG beyond the shared theme toggle');
  assert.doesNotMatch(page, /<script src="(?!\/src\/theme(-toggle)?\.js)/, 'no client script beyond the theme');
});

test('open build: the page JSON-LD parses and every id and url is on the world', () => {
  const page = find(openBuild, PAGE_PATH);
  const ld = JSON.parse(page.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);
  const web = ld['@graph'].find((n) => n['@type'] === 'WebPage');
  assert.equal(web.url, `${WORLD_ORIGIN}/competition/`);
  assert.equal(web.name, PAGE.title);
  const crumb = ld['@graph'].find((n) => n['@type'] === 'BreadcrumbList');
  assert.equal(crumb.itemListElement[0].item, `${WORLD_ORIGIN}/`);
  assert.equal(crumb.itemListElement.at(-1).item, `${WORLD_ORIGIN}/competition/`);
});

test('open build: the reader-facing text obeys the copy rule and uses no "he" or "she"', () => {
  const body = text(find(openBuild, PAGE_PATH).match(/<main[^]*?<\/main>/)[0]);
  for (const s of [...RULES, KEPT_NOTE, KEPT_NOTE_PAGE, ...Object.values(PAGE).filter((v) => typeof v === 'string' && v !== PAGE.description), PAGE.description]) assert.doesNotMatch(s, COPY_PUNCT, s);
  assert.doesNotMatch(body, /\b(he|she|him|her)\b/i);
});

test('open build: the sitemap gains exactly the competition page and the state file one key', () => {
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const before = locs(find(hiddenBuild, 'ecosystem/sitemap.xml')), after = locs(find(openBuild, 'ecosystem/sitemap.xml'));
  assert.deepEqual(after.filter((l) => !before.includes(l)), [`${WORLD_ORIGIN}/competition/`]);
  assert.deepEqual(before.filter((l) => !after.includes(l)), []);
  assert.deepEqual(locs(find(openBuild, 'sitemap.xml')), locs(find(hiddenBuild, 'sitemap.xml')), 'Check\'s sitemap is untouched');
  const keys = (b) => Object.keys(JSON.parse(find(b, 'tools/lib/site-pages-state.json')));
  assert.deepEqual(keys(openBuild).filter((k) => !keys(hiddenBuild).includes(k)), ['strikedrive.xyz/competition/']);
});

test("open build: the world's storage line changes (Check's does not), and llms.txt gains one competition line", () => {
  assert.equal(STORED_APART, `apart from competition entries (a board name, an X handle and a wallet address, deleted on ${bne(COMP.expiresAt)})`);
  assert.ok(STORED_APART.endsWith('deleted on 31 January 2027)'), 'pins the actual date');
  const w = find(openBuild, 'ecosystem/llms.txt'), w0 = find(hiddenBuild, 'ecosystem/llms.txt');
  assert.match(w, /stores nothing about a visitor, apart from competition entries \(a board name, an X handle and a wallet address, deleted on 31 January 2027\)\. Made by/);
  const c = find(openBuild, 'llms.txt'), c0 = find(hiddenBuild, 'llms.txt');
  assert.equal(c, c0, 'Copilot Check\'s root llms.txt is identical in both builds: the competition lives only on the world');
  assert.doesNotMatch(c, /competition/i);
  assert.equal(w.replace(`, ${STORED_APART}`, '').replace(/## Competition\n\n.*\n\n/, ''), w0, 'the world\'s llms.txt differs only by the storage clause and the one competition entry');
  assert.ok(w.includes(`[${PAGE.llmsName}](${WORLD_ORIGIN}/competition/): ${PAGE.llms}`));
  assert.equal((w.match(/competition\//g) || []).length, 1, 'one line');
  assert.ok(w.length > w0.length);
  for (const p of ['ecosystem/stops/index.html', 'docs/stops-review.md', 'ecosystem/guides/index.html']) assert.doesNotMatch(find(openBuild, p), /\/competition\/|competition entries|Circuito Enzo competition/i, `${p} does not link the page`);
});

test('routes: /competition/ is routed only once the track is open', () => {
  const shut = JSON.stringify(vercelRoutes()), open = JSON.stringify(vercelRoutes({ competition: true }));
  assert.doesNotMatch(shut, /competition/);
  assert.match(open, /competition/);
  const exists = (rel) => rel === 'ecosystem/competition/index.html';
  const world = (path, o) => resolve({ host: 'strikedrive.xyz', path }, { exists, ...o });
  assert.equal(world('/competition/').status, 404, 'closed: no route');
  assert.equal(world('/competition/', { competition: true }).file, 'ecosystem/competition/index.html');
  assert.equal(world('/competition', { competition: true }).file, 'ecosystem/competition/index.html');
  assert.equal(world('/competition/index.html', { competition: true }).location, '/competition/');
  assert.equal(world('/ecosystem/competition/', { competition: true }).location, '/competition/');
  assert.equal(world('/competition/', { competition: true }).status, 200);
  assert.equal(world('/competition/x/y', { competition: true }).status, 404, 'a subpage that does not exist stays a 404');
  // the open routes differ from the closed ones only in the section list
  assert.equal(open.replace(/\|competition/g, ''), shut);
});

test('competitionOpen follows the flag, and vercel.json is the routes for the committed flag', () => {
  assert.equal(competitionOpen(closedTracks), false);
  assert.equal(competitionOpen(openTracks), true);
  assert.equal(competitionOpen(), !HIDDEN);
  assert.deepEqual(JSON.parse(disk('vercel.json')), { routes: vercelRoutes({ competition: competitionOpen() }) });
});

test('the page\'s own lines obey the copy rule and name no one as running it, but for the one independence line', () => {
  const { independence, ...rest } = PAGE;
  assert.equal(independence, 'A fan-made track. Not affiliated with Strike or Lorenzo.');
  assert.doesNotMatch(independence, COPY_PUNCT);
  assert.doesNotMatch(independence, /sponsor|partner|official|Strike runs|endorse/i);
  for (const l of [...Object.values(rest), STORED_APART]) { assert.equal(typeof l, 'string'); assert.doesNotMatch(l, COPY_PUNCT, l); assert.doesNotMatch(l, FORBIDDEN, l); assert.doesNotMatch(l, /\b(he|she|him|her|his|hers)\b/i, l); }
  assert.equal(PAGE.organiser, 'Organised by Ben Ryan.');
  assert.equal(PAGE.title, 'Circuito Enzo competition');
});

test('the page has its own skip link and chip; the guide pages keep theirs, byte for byte', () => {
  const page = find(openBuild, PAGE_PATH);
  assert.match(page, /<a class="skip" href="#main">Skip to the rules<\/a>/);
  assert.match(page, /<a class="chip" href="\/">Back to the map<\/a>/);
  assert.doesNotMatch(page, /Skip to the guide|All guides/);
  for (const f of openBuild.filter((x) => /^ecosystem\/guides\/.+index\.html$/.test(x.path))) {
    assert.equal(f.content, disk(f.path), `${f.path} is the committed guide page`);
    assert.match(f.content, /<a class="skip" href="#main">Skip to the guide<\/a>/);
    assert.match(f.content, /<a class="chip" href="\/guides\/">All guides<\/a>/);
  }
});

test('the slug is owned by routes.mjs', () => {
  assert.equal(COMPETITION_SLUG, 'competition');
  assert.match(PAGE_PATH, new RegExp(`/${COMPETITION_SLUG}/index\\.html$`));
});

test('while hidden the generator removes a leftover rules page, and --check fails on one (M5)', async () => {
  const { absentPaths, applyPages } = await import('../tools/site-pages.mjs');
  const { mkdtempSync, mkdirSync: mk, writeFileSync: wf, existsSync: ex, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  assert.deepEqual(absentPaths({ trackList: closedTracks }), [PAGE_PATH]);
  assert.deepEqual(absentPaths({ trackList: openTracks }), []);
  const dir = mkdtempSync(join(tmpdir(), 'pages-'));
  try {
    mk(join(dir, 'ecosystem/competition'), { recursive: true }); wf(join(dir, PAGE_PATH), 'left over');
    const log = [];
    assert.equal(applyPages({ files: [], absent: absentPaths({ trackList: closedTracks }), root: dir, check: true, log: (l) => log.push(l) }), 1, 'check counts it stale');
    assert.ok(ex(join(dir, PAGE_PATH)), 'check removes nothing');
    assert.match(log.join('\n'), /ecosystem\/competition\/index\.html: STALE/);
    assert.equal(applyPages({ files: [], absent: absentPaths({ trackList: closedTracks }), root: dir, check: false, log: () => {} }), 0);
    assert.ok(!ex(join(dir, PAGE_PATH)), 'the generator removed it');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
