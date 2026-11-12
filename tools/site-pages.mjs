#!/usr/bin/env node
// Writes the committed site pages from the world's data: ecosystem/stops/index.html, the guides, both hosts' sitemap.xml and llms.txt (Check's at the root, the world's under ecosystem/) and
// docs/stops-review.md (the markdown Ben reads before a sheet goes live; copied to the Strike repo's
// docs/ECOSYSTEM-SHEETS.md), plus tools/lib/site-pages-state.json, which remembers each page's content
// hash and the date it last changed, so a sitemap <lastmod> moves only when the page does.
//   node tools/site-pages.mjs          write the files
//   node tools/site-pages.mjs --check  write nothing; exit 1 if any committed file differs
// qa/site-pages-unit.mjs runs the same comparison in the test suite, so a stale page fails the build.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STOPS, DISTRICTS, TRACKS } from '../ecosystem/js/content.js';
import { trackSlug } from '../ecosystem/js/deeplink-math.js';
import { isHidden, shownStops } from '../ecosystem/js/track-math.js';
import { LABELS } from '../ecosystem/js/data.js';
import { WORLD_ORIGIN, CHECK_ORIGIN, WORLD_HOST } from './lib/routes.mjs';
import { ORDER, orderFor, renderLlmsTxt, renderWorldLlmsTxt, renderReview, renderSitemap, renderStopsPage, renderCompetitionPage, COMPETITION_PATH } from './lib/site-render.mjs';
import { competitionOpen } from './lib/competition-open.mjs';
import { guidePath, renderGuidePage, renderGuidesIndex, renderGuidesModule, renderStillsCss } from './lib/guide-render.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STATE_PATH = 'tools/lib/site-pages-state.json';
const GUIDES_PATH = 'tools/lib/guides.json';
const DATE_MARK = '__LASTMOD__';

const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

// Every file under a path (sorted) concatenated, so a page backed by a directory hashes all of it
// Generated files are never hashed as inputs (writing one would move its page's date on the next run)
const GENERATED = new Set(['ecosystem/js/guides.js']);
function hashFiles(paths) {
  const h = createHash('sha256');
  const walk = (p) => {
    if (GENERATED.has(p)) return;
    const abs = join(ROOT, p);
    if (statSync(abs).isDirectory()) { for (const f of readdirSync(abs).sort()) walk(join(p, f)); return; }
    h.update(p).update('\0').update(readFileSync(abs));
  };
  for (const p of paths) walk(p);
  return h.digest('hex').slice(0, 16);
}

// Pages in the sitemap. Static ones hash their backing files; rendered ones (the stops page, the guides) hash their
// own render. The guides come from tools/lib/guides.json (tools/guide-build.mjs), one page each plus the index.
// Two sites, two sitemaps: Copilot Check's one page on strike.benryan.com.au, the world's pages on strikedrive.xyz (paths are
// the public ones; the files sit under ecosystem/). The state keys the world's pages by host + path, since both sites have a '/'.
const CHECK_PAGES = [{ path: '/', files: ['index.html', 'src', 'css'] }];
const WORLD_PAGES = [
  { path: '/', files: ['ecosystem/index.html', 'ecosystem/js', 'ecosystem/ecosystem.css', GUIDES_PATH] }, // the world's sheets link the guides
  { path: '/stops/', render: 'stops' },
  { path: '/submit/', files: ['ecosystem/submit'] },
  { path: '/guides/', render: 'guides-index' },
];
export const stateKey = (host, path) => (host === 'check' ? path : WORLD_HOST + path);

// The tracks past the Raceway (RealFi is the Raceway district's stop), each listed by its link into the world, which lands
// on its grid (deeplink-math.js). They are not pages: the old /ecosystem/tracks/<slug>/ pages redirect there (vercel.json),
// so the sitemap and the state carry none. A hidden track (track-math.js isHidden: Circuito Enzo until it opens) is left out:
// these pages are the public site, never localhost and never ?enzo=1.
// A track that has a shown stop of its own (the Raceway's, Circuito Enzo's) is listed as that district's stop, not here as well.
export const trackListings = (list = TRACKS, stops = []) => list.filter((t) => t.line && !isHidden(t.track, { local: false, search: '' }) && !stops.some((s) => s.track === t.key)).map((t) => ({ key: t.key, name: t.track.name, url: `/?track=${trackSlug(t.track.id)}`, line: t.line }));

export function readState() {
  try { return JSON.parse(readFileSync(join(ROOT, STATE_PATH), 'utf8')); } catch { return {}; }
}
export function readGuides() {
  try { return JSON.parse(readFileSync(join(ROOT, GUIDES_PATH), 'utf8')); } catch { return { generated: '', guides: {} }; }
}
// The calendar day in Brisbane (UTC+10, no DST): a build at 08:30 on 3 Nov must not date pages 2 Nov
export const localToday = (ms = Date.now()) => new Date(ms + 10 * 3600 * 1000).toISOString().slice(0, 10);
const isoToday = localToday;

// `trackList` is content.js TRACKS (a test passes a copy with a hidden track's flag removed); the stops are those of the tracks
// shown on the public site (never localhost, never ?enzo=1), so a hidden track's stop is on no page until `hidden` goes.
export function buildAll({ state = readState(), today = isoToday(), guidesFile = readGuides(), trackList = TRACKS, tracks = trackListings(trackList, shownStops(STOPS, trackList, { local: false, search: '' })) } = {}) {
  const stops = shownStops(STOPS, trackList, { local: false, search: '' });
  const guides = guidesFile.guides || {};
  const competition = competitionOpen(trackList); // the rules page, its sitemap line and the storage wording exist only once the track is open
  const base = { stops, districts: DISTRICTS, order: orderFor(stops), labels: LABELS, guides, tracks, competition };
  const renders = {
    stops: () => renderStopsPage({ ...base, generated: DATE_MARK }),
    'guides-index': () => renderGuidesIndex(guidesFile, base),
  };
  if (competition) renders.competition = () => renderCompetitionPage(base);
  for (const g of Object.values(guides)) renders[g.slug] = () => renderGuidePage(g, base);
  const worldPages = [...WORLD_PAGES, ...Object.values(guides).map((g) => ({ path: guidePath(g.slug), render: g.slug })), ...(competition ? [{ path: COMPETITION_PATH, render: 'competition' }] : [])];
  const next = {};
  const entriesFor = (host, origin, pages) => pages.map((p) => {
    const hash = p.render ? sha(renders[p.render]()) : hashFiles(p.files);
    const key = stateKey(host, p.path);
    const prev = state[key];
    const lastmod = prev && prev.hash === hash ? prev.lastmod : today;
    next[key] = { hash, lastmod };
    return { loc: origin + p.path, lastmod };
  });
  const checkEntries = entriesFor('check', CHECK_ORIGIN, CHECK_PAGES);
  const worldEntries = entriesFor('world', WORLD_ORIGIN, worldPages);
  const generated = next[stateKey('world', '/stops/')].lastmod;
  const ctx = { ...base, generated };
  return [
    { path: 'ecosystem/stops/index.html', content: renderStopsPage(ctx) },
    { path: 'ecosystem/guides/index.html', content: renderGuidesIndex(guidesFile, base) },
    ...Object.values(guides).map((g) => ({ path: `ecosystem/guides/${g.slug}/index.html`, content: renderGuidePage(g, base) })),
    ...(competition ? [{ path: 'ecosystem/competition/index.html', content: renderCompetitionPage(base) }] : []),
    { path: 'ecosystem/guides/stills.css', content: renderStillsCss(guidesFile) },
    { path: 'ecosystem/js/guides.js', content: renderGuidesModule(guidesFile) },
    { path: 'sitemap.xml', content: renderSitemap(checkEntries) },
    { path: 'ecosystem/sitemap.xml', content: renderSitemap(worldEntries) },
    { path: 'llms.txt', content: renderLlmsTxt() },
    { path: 'ecosystem/llms.txt', content: renderWorldLlmsTxt(base) },
    { path: 'docs/stops-review.md', content: renderReview(ctx) },
    { path: STATE_PATH, content: JSON.stringify(next, null, 2) + '\n' },
  ];
}

/** Files the build must not leave behind: the rules page while the track is hidden, so a page left from a rehearsal or a rollback
 *  is never deployed (final site review M5). */
export function absentPaths({ trackList = TRACKS } = {}) {
  return competitionOpen(trackList) ? [] : ['ecosystem/competition/index.html'];
}

/** Write `files` under `root` and remove the `absent` ones; with `check`, change nothing and count what differs. Returns the stale count. */
export function applyPages({ files, absent = [], root = ROOT, check = false, log = console.log }) {
  let stale = 0;
  for (const { path, content } of files) {
    const abs = join(root, path);
    let current = null;
    try { current = readFileSync(abs, 'utf8'); } catch {}
    if (current === content) { log(`${path}: up to date`); continue; }
    if (check) { log(`${path}: STALE`); stale++; continue; }
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    log(`${path}: written`);
  }
  for (const path of absent) {
    const abs = join(root, path);
    if (!existsSync(abs)) continue;
    if (check) { log(`${path}: STALE (must not exist while the track is hidden)`); stale++; continue; }
    unlinkSync(abs);
    log(`${path}: removed`);
  }
  return stale;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  const stale = applyPages({ files: buildAll(), absent: absentPaths(), check });
  if (check && stale) { console.error(`${stale} stale file(s): run node tools/site-pages.mjs`); process.exit(1); }
}
