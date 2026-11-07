// The world's pages live at the root of strikedrive.xyz; its assets keep their /ecosystem/ paths. This scans the shipped files
// for the old page spellings and checks the two helpers that build or recognise a world page path.
// node --test qa/world-paths-unit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { stopUrl } from '../ecosystem/js/deeplink-math.js';
import { isInWorldPath } from '../ecosystem/js/guide-sheet.js';
import { WORLD_ORIGIN } from '../tools/lib/routes.mjs';

test('stopUrl puts the stop on the world root', () => {
  assert.equal(stopUrl(WORLD_ORIGIN, 'getting-started'), 'https://strikedrive.xyz/?stop=getting-started');
});

test('isInWorldPath: the root-level guides and stops pages are in the world, the old and asset paths are not', () => {
  assert.ok(isInWorldPath('/guides/what-is-strike/'));
  assert.ok(isInWorldPath('/guides/'));
  assert.ok(isInWorldPath('/stops/'));
  assert.ok(!isInWorldPath('/ecosystem/guides/what-is-strike/'));
  assert.ok(!isInWorldPath('/guides/img/x.png'));
});

const root = new URL('..', import.meta.url).pathname;
const EXT = /\.(js|mjs|html|css|txt|xml)$/;
function walk(dir, out = []) {
  for (const n of readdirSync(join(root, dir))) {
    const rel = `${dir}/${n}`;
    const s = statSync(join(root, rel));
    if (s.isDirectory()) walk(rel, out); else if (EXT.test(n)) out.push(rel);
  }
  return out;
}
const files = [
  ...walk('ecosystem'), ...walk('tools/lib'),
  ...['404.html', 'index.html', 'paper.html', 'llms.txt', 'sitemap.xml', 'robots.txt'].filter((f) => existsSync(join(root, f))),
// routes.mjs is the URL map itself and has to spell the old paths
].filter((f) => f !== 'tools/lib/routes.mjs');

const RULES = [
  ['old host world URL', /strike\.benryan\.com\.au\/ecosystem/],
  ['old page path', /(?<![.\w])\/ecosystem\/?["'`?#]/],
  ['old section page path', /(?<![.\w])\/ecosystem\/(stops|submit|guides)\/(?!img\/)(?![\w.-]+\.(css|js)\b)/],
  ['old track page path', /(?<![.\w])\/ecosystem\/tracks\/[a-z0-9-]+\//],
  ['www host', /www\.strikedrive\.xyz/],
];

test('no old page path, old-host world URL or www host in the shipped files', () => {
  const hits = [];
  for (const f of files) {
    readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
      for (const [why, re] of RULES) if (re.test(line)) hits.push(`${f}:${i + 1} (${why}) ${line.trim().slice(0, 110)}`);
    });
  }
  assert.equal(hits.length, 0, `${hits.length} hits\n${hits.join('\n')}`);
});

test('ecosystem/js/site.js is the browser copy of the routing module\'s origins', async () => {
  const site = await import('../ecosystem/js/site.js');
  const routes = await import('../tools/lib/routes.mjs');
  assert.equal(site.WORLD_ORIGIN, routes.WORLD_ORIGIN);
  assert.equal(site.CHECK_ORIGIN, routes.CHECK_ORIGIN);
});

// The world's 404 is served on strikedrive.xyz, where "/" is the world: every link to Copilot Check must be its absolute origin.
test('ecosystem/404.html links Copilot Check by its own address, never by "/"', () => {
  const html = readFileSync(new URL('../ecosystem/404.html', import.meta.url), 'utf8');
  const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)];
  const check = links.filter((l) => /Copilot Check/.test(l[2]));
  assert.ok(check.length >= 2, 'the topbar and the list both name Copilot Check');
  for (const [, href, text] of check) assert.equal(href, 'https://strike.benryan.com.au/', text);
  assert.ok(!links.some((l) => /Copilot Check/.test(l[2]) && l[1] === '/'));
  assert.ok(!/<meta name="description" content="[^"]*Copilot Check/.test(html), 'the description is the world\'s');
  assert.match(html, /<title>[^<]*Strike Ecosystem<\/title>/);
  assert.ok(!/<title>[^<]*Copilot Check/.test(html), 'the title names the world, not Check');
  assert.ok(!/Copilot Check:/.test(html), 'no colon inside the sentence');
});
