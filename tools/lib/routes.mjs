// Host routing for the one Vercel project that serves two sites: Copilot Check on strike.benryan.com.au and the Strike
// ecosystem world on strikedrive.xyz (its files stay under ecosystem/ in the repo). This module is the URL map as data:
// vercelRoutes() is what tools/vercel-config.mjs writes into vercel.json, and resolve() runs the same routes the way Vercel
// does for this subset, so qa/serve.mjs and the unit tests exercise the production routing.
import { statSync } from 'node:fs';
import { join } from 'node:path';

export const WORLD_HOST = 'strikedrive.xyz';
export const CHECK_HOST = 'strike.benryan.com.au';
export const WORLD_ORIGIN = `https://${WORLD_HOST}`;
export const CHECK_ORIGIN = `https://${CHECK_HOST}`;
// World pages that live under a section directory (tracks are not pages: they are /?track=<slug>, see the track redirects)
export const PAGE_SECTIONS = ['stops', 'submit', 'guides'];
// A track slug; no dot, so /ecosystem/tracks/lagoon.js and tracks.json stay assets
export const TRACK_SLUG = '[a-z0-9-]+';
// World-host paths that reach the filesystem as they are; a '/' ending is a prefix, anything else an exact path
export const WORLD_ALLOW = ['/ecosystem/', '/css/', '/fonts/', '/src/', '/img/', '/favicon.ico', '/apple-touch-icon.png'];

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000',
};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://api.hyperliquid.xyz https://api.strikefinance.org wss://api.strikefinance.org https://copilot-watch.benryan.workers.dev wss://copilot-world.benryan.workers.dev https://copilot-world.benryan.workers.dev; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const ARCADE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://copilot-watch.benryan.workers.dev; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const onWorld = [{ type: 'host', value: WORLD_HOST }];
const onCheck = [{ type: 'host', value: CHECK_HOST }];
// Redirects in the shape Vercel compiles its own `redirects` into (getTransformedRoutes, @vercel/routing-utils 6.6.1):
// the Location header and the status, no continue. That shape keeps the request's query in production today.
const moved = (src, has, Location, headers = {}) => ({ src, has, headers: { Location, ...headers }, status: 301 });
// Old-host 301s are cached by browsers indefinitely, so for the first week after the move they also say max-age=3600:
// a mistake can then be rolled back within an hour. Added 2026-11-07; remove once the week is over.
const FIRST_WEEK = { 'Cache-Control': 'public, max-age=3600' };

// /competition/ is a page section only once Circuito Enzo is open (tools/lib/competition-open.mjs); until then no route names it
export const COMPETITION_SLUG = 'competition';
const sectionsFor = (competition) => `(${(competition ? [...PAGE_SECTIONS, COMPETITION_SLUG] : PAGE_SECTIONS).join('|')})`;
const SEGMENTS = '((?:/[^/.]+)*)'; // the rest of a page path: segments without a dot
const ENDS_DIR = '/(?:index\\.html)?'; // a trailing '/' or '/index.html'
const TRACK = `/tracks/(${TRACK_SLUG})(?:/|/index\\.html)?`;
const allowed = WORLD_ALLOW.map((p) => (p.endsWith('/') ? esc(p) : `${esc(p)}$`)).join('|');

export function vercelRoutes({ competition = false } = {}) {
  const SECTIONS = sectionsFor(competition);
  return [
    // (1) Today's headers, first and with continue (where Vercel compiles `headers`); sources and values unchanged
    { src: '^(?:/((?!ecosystem/arcade/).*))$', headers: { 'Content-Security-Policy': CSP, ...SECURITY }, continue: true },
    { src: '^(?:/(test|tools|qa|scripts))(?:/(.*))$', headers: { 'X-Robots-Tag': 'noindex' }, continue: true },
    { src: '^/ecosystem/arcade(?:/(.*))$', headers: { 'Content-Security-Policy': ARCADE_CSP, ...SECURITY }, continue: true },
    // (2) Old host: the world's pages move to strikedrive.xyz; its assets stay here
    moved(`^/ecosystem${TRACK}$`, onCheck, `${WORLD_ORIGIN}/?track=$1`, FIRST_WEEK),
    moved('^/ecosystem(?:/|/index\\.html)?$', onCheck, `${WORLD_ORIGIN}/`, FIRST_WEEK),
    moved(`^/ecosystem/${SECTIONS}${SEGMENTS}${ENDS_DIR}$`, onCheck, `${WORLD_ORIGIN}/$1$2/`, FIRST_WEEK),
    moved(`^/ecosystem/${SECTIONS}${SEGMENTS}$`, onCheck, `${WORLD_ORIGIN}/$1$2`, FIRST_WEEK),
    // (3) World host: one URL per page
    moved(`^(?:/ecosystem)?${TRACK}$`, onWorld, '/?track=$1'),
    moved('^(?:/ecosystem(?:/|/index\\.html)?|/index\\.html)$', onWorld, '/'),
    moved(`^/ecosystem/${SECTIONS}${SEGMENTS}${ENDS_DIR}$`, onWorld, '/$1$2/'),
    moved(`^/ecosystem/${SECTIONS}${SEGMENTS}$`, onWorld, '/$1$2'),
    moved(`^/${SECTIONS}${SEGMENTS}/index\\.html$`, onWorld, '/$1$2/'),
    // (4) World host: the pages and the crawler files are served from ecosystem/
    { src: '^/$', has: onWorld, dest: '/ecosystem/index.html' },
    { src: `^/${SECTIONS}${SEGMENTS}/?$`, has: onWorld, dest: '/ecosystem/$1$2/index.html' },
    { src: '^/(robots\\.txt|sitemap\\.xml|llms\\.txt)$', has: onWorld, dest: '/ecosystem/$1' },
    // (5) World host: nothing else of Check's reaches the filesystem
    { src: `^(?!${allowed}).*$`, has: onWorld, status: 404, dest: '/ecosystem/404.html' },
    // (6)
    { handle: 'filesystem' },
    // (7) Check's paper copy pages (ids are 22 of [A-Za-z0-9_-]; src/paper-page.js reads the path, then ?id=)
    { src: '^/paper/([A-Za-z0-9_-]+)$', dest: '/paper.html?id=$1', check: true },
    // (8) A missing file on the world host gets the world's 404 page (Check's falls through to the root 404.html)
    { handle: 'error' },
    { src: '^/.*$', has: onWorld, status: 404, dest: '/ecosystem/404.html' },
  ];
}

const root = new URL('../..', import.meta.url).pathname;
// A repo-relative path that is a file (not a directory)
export const repoExists = (rel) => { try { return statSync(join(root, rel)).isFile(); } catch { return false; } };

const fill = (s, m) => s.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? '');
// Vercel keeps the request's query on a redirect, ahead of the destination's own (production, 7 Nov 2026:
// /ecosystem/tracks/lagoon/?start=1&x=2 -> /ecosystem/?start=1&x=2&track=lagoon)
function withQuery(location, query) {
  const q = (query || '').replace(/^\?/, '');
  if (!q) return location;
  const i = location.indexOf('?');
  return i < 0 ? `${location}?${q}` : `${location.slice(0, i)}?${q}${location.length > i + 1 ? `&${location.slice(i + 1)}` : ''}`;
}
// The file a path serves from: the path itself, its index.html when it ends in '/', or a directory's index.html
function fileFor(path, exists) {
  const rel = path.replace(/^\/+/, '').replace(/\?.*$/, '');
  if (rel === '' || rel.endsWith('/')) return exists(`${rel}index.html`) ? `${rel}index.html` : null;
  if (exists(rel)) return rel;
  return exists(`${rel}/index.html`) ? `${rel}/index.html` : null;
}

export function resolve({ host, path, query = '' }, { exists = repoExists, competition = false } = {}) {
  let decoded;
  try { decoded = decodeURIComponent(path); } catch { return { status: 400, headers: {} }; }
  if (decoded.split('/').includes('..')) return { status: 400, headers: {} };
  const routes = vercelRoutes({ competition });
  const hostOk = (r) => !r.has || r.has.every((h) => h.type === 'host' && h.value === host);
  const headers = {};
  let p = path;
  let i = 0;
  // Phase one: everything before the filesystem
  for (; i < routes.length && !routes[i].handle; i++) {
    const r = routes[i];
    if (!hostOk(r)) continue;
    const m = new RegExp(r.src).exec(p);
    if (!m) continue;
    for (const [k, v] of Object.entries(r.headers || {})) headers[k] = fill(v, m);
    if (r.headers?.Location) return { status: r.status, location: withQuery(headers.Location, query), headers };
    if (r.dest) p = fill(r.dest, m);
    if (r.continue) continue;
    if (r.status) return { status: r.status, file: fileFor(p, exists), headers };
    // a rewrite ends the routing; the destination is served or is a miss
    const file = fileFor(p, exists);
    return file ? { status: 200, file, headers } : miss(routes, p, hostOk, headers);
  }
  // The filesystem, then the routes after it (each a rewrite that checks the filesystem)
  const file = fileFor(p, exists);
  if (file) return { status: 200, file, headers };
  for (i++; i < routes.length && !routes[i].handle; i++) {
    const r = routes[i];
    if (!hostOk(r)) continue;
    const m = new RegExp(r.src).exec(p);
    if (!m) continue;
    const f = fileFor(fill(r.dest, m), exists);
    if (f) return { status: 200, file: f, headers };
  }
  return miss(routes, p, hostOk, headers);
}

// The error phase: a route under { handle: 'error' } for this host, else Vercel's default 404 (the root 404.html)
function miss(routes, p, hostOk, headers) {
  const at = routes.findIndex((r) => r.handle === 'error');
  for (const r of routes.slice(at + 1)) {
    if (hostOk(r) && new RegExp(r.src).test(p)) return { status: r.status, file: r.dest.replace(/^\//, ''), headers };
  }
  return { status: 404, file: '404.html', headers };
}
