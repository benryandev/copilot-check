// The host routing (tools/lib/routes.mjs): one test per row of the plan's URL map, the path spellings of Review Focus 4,
// header parity with the vercel.json of 7 Nov 2026 (qa/fixtures/vercel-2026-11-07.json), and vercel.json generated from it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { competitionOpen } from '../tools/lib/competition-open.mjs';
import { WORLD_HOST, CHECK_HOST, WORLD_ORIGIN, CHECK_ORIGIN, PAGE_SECTIONS, TRACK_SLUG, WORLD_ALLOW, vercelRoutes, resolve, repoExists } from '../tools/lib/routes.mjs';

const pick = (r) => (r.location === undefined ? { status: r.status, file: r.file } : { status: r.status, location: r.location });
const old = (path, query = '') => resolve({ host: CHECK_HOST, path, query });
const world = (path, query = '') => resolve({ host: WORLD_HOST, path, query });

test('constants', () => {
  assert.equal(WORLD_HOST, 'strikedrive.xyz');
  assert.equal(CHECK_HOST, 'strike.benryan.com.au');
  assert.equal(WORLD_ORIGIN, 'https://strikedrive.xyz');
  assert.equal(CHECK_ORIGIN, 'https://strike.benryan.com.au');
  assert.deepEqual(PAGE_SECTIONS, ['stops', 'submit', 'guides']);
  assert.equal(TRACK_SLUG, '[a-z0-9-]+');
  assert.deepEqual(WORLD_ALLOW, ['/ecosystem/', '/css/', '/fonts/', '/src/', '/img/', '/favicon.ico', '/apple-touch-icon.png']);
});

test('old host: /ecosystem, /ecosystem/, /ecosystem/index.html 301 to https://strikedrive.xyz/ with the query kept', () => {
  for (const p of ['/ecosystem', '/ecosystem/', '/ecosystem/index.html']) {
    assert.deepEqual(pick(old(p)), { status: 301, location: 'https://strikedrive.xyz/' }, p);
  }
  assert.deepEqual(pick(old('/ecosystem/', '?stop=getting-started')), { status: 301, location: 'https://strikedrive.xyz/?stop=getting-started' });
  assert.deepEqual(pick(old('/ecosystem', '?district=perps&mp=1')), { status: 301, location: 'https://strikedrive.xyz/?district=perps&mp=1' });
});

test('old host: every track shape 301s in one hop to https://strikedrive.xyz/?track=<slug>, request query first', () => {
  for (const p of ['/ecosystem/tracks/lagoon', '/ecosystem/tracks/lagoon/', '/ecosystem/tracks/lagoon/index.html']) {
    assert.deepEqual(pick(old(p)), { status: 301, location: 'https://strikedrive.xyz/?track=lagoon' }, p);
  }
  // Vercel puts the request's query before the destination's own (production, 7 Nov: ?start=1&x=2&track=lagoon)
  assert.deepEqual(pick(old('/ecosystem/tracks/lagoon/', '?start=1')), { status: 301, location: 'https://strikedrive.xyz/?start=1&track=lagoon' });
  assert.deepEqual(pick(old('/ecosystem/tracks/realfi/')), { status: 301, location: 'https://strikedrive.xyz/?track=realfi' });
});

test('old host: section page paths 301 to the same page on strikedrive.xyz', () => {
  const rows = [
    ['/ecosystem/stops/', 'https://strikedrive.xyz/stops/'],
    ['/ecosystem/stops', 'https://strikedrive.xyz/stops'],
    ['/ecosystem/stops/index.html', 'https://strikedrive.xyz/stops/'],
    ['/ecosystem/submit/', 'https://strikedrive.xyz/submit/'],
    ['/ecosystem/guides/', 'https://strikedrive.xyz/guides/'],
    ['/ecosystem/guides/what-is-strike/', 'https://strikedrive.xyz/guides/what-is-strike/'],
    ['/ecosystem/guides/what-is-strike', 'https://strikedrive.xyz/guides/what-is-strike'],
    ['/ecosystem/guides/what-is-strike/index.html', 'https://strikedrive.xyz/guides/what-is-strike/'],
  ];
  for (const [p, to] of rows) assert.deepEqual(pick(old(p)), { status: 301, location: to }, p);
  assert.deepEqual(pick(old('/ecosystem/stops/', '?stop=slp')), { status: 301, location: 'https://strikedrive.xyz/stops/?stop=slp' });
});

test('old host: /ecosystem/ assets stay 200 (og image, section assets, track data, arcade)', () => {
  for (const p of ['/ecosystem/img/og.png', '/ecosystem/stops/stops.css', '/ecosystem/tracks/tracks.json', '/ecosystem/tracks/lagoon.js',
    '/ecosystem/submit/submit.js', '/ecosystem/guides/guides.css', '/ecosystem/ecosystem.css', '/ecosystem/arcade/flappy-coin/']) {
    const r = old(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.location, undefined, p);
  }
  assert.equal(old('/ecosystem/img/og.png').file, 'ecosystem/img/og.png');
  assert.equal(old('/ecosystem/arcade/flappy-coin/').file, 'ecosystem/arcade/flappy-coin/index.html');
});

test('old host: everything else is Check, unchanged', () => {
  assert.deepEqual(pick(old('/')), { status: 200, file: 'index.html' });
  assert.deepEqual(pick(old('/index.html')), { status: 200, file: 'index.html' });
  assert.deepEqual(pick(old('/paper/abcdefghijklmnopqrstuv')), { status: 200, file: 'paper.html' });
  assert.deepEqual(pick(old('/paper.html')), { status: 200, file: 'paper.html' });
  assert.deepEqual(pick(old('/robots.txt')), { status: 200, file: 'robots.txt' });
  assert.deepEqual(pick(old('/sitemap.xml')), { status: 200, file: 'sitemap.xml' });
  assert.deepEqual(pick(old('/nope')), { status: 404, file: '404.html' });
});

test('world host: track shapes 301 to /?track=<slug>', () => {
  for (const p of ['/tracks/lagoon', '/tracks/lagoon/', '/tracks/lagoon/index.html', '/ecosystem/tracks/lagoon', '/ecosystem/tracks/lagoon/', '/ecosystem/tracks/lagoon/index.html']) {
    assert.deepEqual(pick(world(p)), { status: 301, location: '/?track=lagoon' }, p);
  }
  assert.deepEqual(pick(world('/tracks/lagoon/', '?start=1')), { status: 301, location: '/?start=1&track=lagoon' });
  // track data is not a track page
  assert.equal(world('/ecosystem/tracks/tracks.json').status, 200);
  assert.equal(world('/ecosystem/tracks/lagoon.js').status, 200);
});

test('world host: /ecosystem/ page paths and /index.html 301 to the clean path', () => {
  const rows = [
    ['/ecosystem', '/'], ['/ecosystem/', '/'], ['/ecosystem/index.html', '/'], ['/index.html', '/'],
    ['/ecosystem/stops/', '/stops/'], ['/ecosystem/stops', '/stops'], ['/ecosystem/submit/index.html', '/submit/'],
    ['/ecosystem/guides/what-is-strike/', '/guides/what-is-strike/'], ['/stops/index.html', '/stops/'],
    ['/guides/what-is-strike/index.html', '/guides/what-is-strike/'],
  ];
  for (const [p, to] of rows) assert.deepEqual(pick(world(p)), { status: 301, location: to }, p);
  assert.deepEqual(pick(world('/ecosystem/', '?stop=x')), { status: 301, location: '/?stop=x' });
});

test('world host: /ecosystem/ assets and the shared root assets are 200', () => {
  for (const p of ['/ecosystem/img/og.png', '/ecosystem/stops/stops.css', '/ecosystem/ecosystem.css', '/ecosystem/arcade/flappy-coin/',
    '/favicon.ico', '/apple-touch-icon.png']) {
    assert.equal(world(p).status, 200, p);
  }
  for (const p of ['/css/br.css', '/fonts/InterVariable.woff2', '/src/theme.js']) {
    assert.deepEqual(pick(world(p)), { status: 200, file: p.slice(1) }, p);
  }
  // root img/ is empty in the repo today; the allow-list still lets a file there through
  assert.deepEqual(pick(resolve({ host: WORLD_HOST, path: '/img/x.png', query: '' }, { exists: (p) => p === 'img/x.png' })), { status: 200, file: 'img/x.png' });
});

test('world host: /robots.txt, /sitemap.xml, /llms.txt are served from ecosystem/', () => {
  for (const f of ['robots.txt', 'sitemap.xml', 'llms.txt']) {
    assert.deepEqual(pick(resolve({ host: WORLD_HOST, path: `/${f}`, query: '' }, { exists: repoExists })), { status: 200, file: `ecosystem/${f}` }, f);
  }
  // never Check's own copies
  for (const f of ['robots.txt', 'sitemap.xml', 'llms.txt']) assert.notEqual(world(`/${f}`).file, f);
});

test('world host: the pages are served from ecosystem/<path>, no-slash spellings too', () => {
  const rows = [
    ['/', 'ecosystem/index.html'], ['/stops/', 'ecosystem/stops/index.html'], ['/stops', 'ecosystem/stops/index.html'],
    ['/submit/', 'ecosystem/submit/index.html'], ['/submit', 'ecosystem/submit/index.html'],
    ['/guides/', 'ecosystem/guides/index.html'], ['/guides', 'ecosystem/guides/index.html'],
    ['/guides/what-is-strike/', 'ecosystem/guides/what-is-strike/index.html'], ['/guides/what-is-strike', 'ecosystem/guides/what-is-strike/index.html'],
  ];
  for (const [p, file] of rows) assert.deepEqual(pick(world(p)), { status: 200, file }, p);
  assert.deepEqual(pick(world('/', '?stop=getting-started')), { status: 200, file: 'ecosystem/index.html' });
});

test('world host: anything else is a 404 with ecosystem/404.html, before the filesystem', () => {
  for (const p of ['/paper.html', '/paper/abc', '/paper/abcdefghijklmnopqrstuv', '/test/', '/test/x', '/js/main.js', '/arcade/flappy-coin/',
    '/core/index.js', '/qa/serve.mjs', '/404.html', '/guides/nope/', '/ecosystem/nope.png']) {
    assert.deepEqual(pick(world(p)), { status: 404, file: 'ecosystem/404.html' }, p);
  }
  assert.equal(world('/paper/abc').file, 'ecosystem/404.html');
  assert.equal(world('/paper.html').status, 404);
});

test('Review Focus 4: every spelling resolves, the track ones in one hop to https://strikedrive.xyz/?track=lagoon', () => {
  assert.equal(old('/ecosystem').location, 'https://strikedrive.xyz/');
  assert.equal(old('/ecosystem/index.html').location, 'https://strikedrive.xyz/');
  assert.equal(world('/guides/what-is-strike').status, 200);
  for (const p of ['/ecosystem/tracks/lagoon', '/ecosystem/tracks/lagoon/', '/ecosystem/tracks/lagoon/index.html']) {
    const r = old(p);
    assert.equal(r.location, 'https://strikedrive.xyz/?track=lagoon', p);
    // one hop: the target itself is a 200 page
    assert.deepEqual(pick(world('/', '?track=lagoon')), { status: 200, file: 'ecosystem/index.html' });
  }
  for (const p of ['/tracks/lagoon/', '/ecosystem/tracks/lagoon/']) {
    const r = world(p);
    assert.equal(r.status, 301, p);
    assert.equal(new URL(r.location, WORLD_ORIGIN).href, 'https://strikedrive.xyz/?track=lagoon', p);
  }
  for (const p of ['/ecosystem/tracks/', '/ecosystem/tracks/Lagoon/', '/ecosystem/tracks/lagoon/og.png']) assert.equal(old(p).location, undefined, p);
});

// Today's headers: every rule of the 7 Nov vercel.json whose source matches the path, later rules overriding the same key
const baseline = JSON.parse(readFileSync(new URL('./fixtures/vercel-2026-11-07.json', import.meta.url), 'utf8'));
const todayHeaders = (path) => {
  const out = {};
  for (const r of baseline.headers) if (new RegExp(`^${r.source}$`).test(path)) for (const h of r.headers) out[h.key] = h.value;
  return out;
};
const minusLocation = ({ Location, 'Cache-Control': _c, ...rest }) => rest;

test('header parity: Check paths get the headers they get today, a redirect too', () => {
  for (const p of ['/', '/paper/x', '/ecosystem/', '/ecosystem/arcade/flappy-coin/', '/test/x', '/ecosystem/tracks/lagoon/']) {
    assert.deepEqual(minusLocation(old(p).headers), todayHeaders(p), p);
  }
  assert.ok(todayHeaders('/ecosystem/arcade/flappy-coin/')['Content-Security-Policy'].includes("frame-ancestors 'self'"));
});

test('header parity: world pages get the headers of their old-host twins', () => {
  for (const [p, twin] of [['/', '/ecosystem/'], ['/stops/', '/ecosystem/stops/'], ['/ecosystem/arcade/flappy-coin/', '/ecosystem/arcade/flappy-coin/']]) {
    assert.deepEqual(minusLocation(world(p).headers), todayHeaders(twin), p);
  }
});

test('vercel.json has exactly one key, routes, and is generated from vercelRoutes()', () => {
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(v), ['routes']);
  assert.deepEqual(v, { routes: vercelRoutes({ competition: competitionOpen() }) }, 'the routes for the committed flag (the closed track has no /competition/ route)');
});

test('every route is a shape Vercel accepts: handle, or anchored src with headers/dest/status', () => {
  for (const r of vercelRoutes()) {
    if (r.handle) { assert.deepEqual(Object.keys(r), ['handle']); continue; }
    assert.match(r.src, /^\^.*\$$/, r.src);
    for (const k of Object.keys(r)) assert.ok(['src', 'has', 'headers', 'dest', 'status', 'continue', 'check'].includes(k), k);
    if (r.status === 301) assert.match(r.headers.Location, /^(https:\/\/strikedrive\.xyz)?\//, r.src);
    for (const h of r.has || []) assert.ok(h.type === 'host' && [WORLD_HOST, CHECK_HOST].includes(h.value));
  }
});

test('resolve refuses a path that climbs out of the repo', () => {
  assert.equal(old('/../package.json').status, 400);
  assert.equal(old('/ecosystem/%2e%2e/package.json').status, 400);
});

// First week after the move (added 2026-11-07, remove with FIRST_WEEK in routes.mjs): old-host 301s cache for an hour only
test('old-host redirects carry Cache-Control max-age=3600; world-host redirects do not', () => {
  const r = old('/ecosystem/', '?stop=getting-started');
  assert.equal(r.status, 301);
  assert.equal(r.headers['Cache-Control'], 'public, max-age=3600');
  for (const p of ['/ecosystem/', '/ecosystem/stops/', '/ecosystem/tracks/lagoon/', '/ecosystem/guides/x']) assert.equal(old(p).headers['Cache-Control'], 'public, max-age=3600', p);
  for (const p of ['/ecosystem/', '/ecosystem/stops/', '/index.html']) {
    const w = world(p);
    assert.equal(w.status, 301, p);
    assert.equal(w.headers['Cache-Control'], undefined, p);
  }
});
