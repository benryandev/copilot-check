// The sheets as data: node --test qa/stops-unit.mjs
// Pins the district plan of workstream B (docs/superpowers/specs/2026-11-03-ecosystem-content-design.md in the Strike
// repo), the sheet schema openStop() and the stops page rely on, and the words no sheet may carry.
import test from 'node:test'; import assert from 'node:assert/strict';
import { STOPS, DISTRICTS } from '../ecosystem/js/content.js';
import { LABELS } from '../ecosystem/js/data.js';
import { isMonument } from '../ecosystem/js/content.js';
import { MONUMENT_BANNED } from '../ecosystem/js/monument-math.js';

// The places after the merges, moves and six new stops (3 Nov 2026). Order matters where layoutStops lays a row
// (perps, earn): it is the STOPS order. Builders' Row (row: "builders") is checked apart.
const PLAN = {
  hub: ['strike', 'getting-started'],
  perps: ['perpetuals', 'node', 'markets', 'order-types', 'rfq', 'margin', 'liquidations', 'subaccounts', 'pair-trading', 'twap', 'trailing', 'grid', 'scale', 'funding-comparison', 'daily-crates', 'funding-rates'],
  earn: ['monument-earn', 'slp', 'insurance-fund', 'borrow-earn', 'user-vaults', 'protocol-vaults', 'copy-trading', 'points', 'lp-program'],
  collateral: ['monument-collateral', 'usdm', 'usdc', 'ada', 'usdcx-usdm-lp', 'ausdc', 'susdrf', 'enzobtc'],
  partners: ['monument-partners', 'realfi', 'sundaeswap', 'aave-v3', 'unifold', 'dex-aggregators', 'hizz', 'lorenzo'], // lorenzo: Strike's own ecosystem graphic, 2 Nov 2026 (Ben: add now, 3 Nov)
  analytics: ['monument-analytics', 'defillama', 'coingecko', 'bendingai', 'directories'],
  community: ['monument-community', 'arcade-flappy-coin', 'referrals', 'clans', 'leaderboard', 'x', 'discord', 'docs', 'medium'],
  token: ['monument-token', 'strike-token', 'staking', 'revenue-share', 'dao-treasury'],
  chains: ['monument-chains', 'cardano', 'ethereum', 'solana', 'validators', 'lockers'],
  raceway: ['raceway'], enzo: ['circuito-enzo'], yard: ['fillyard', 'degen'], // enzo: hidden with its track (track-math.js shownStops), always in STOPS
};
const REMOVED = ['cardanocube', 'adastack', 'cardano-org-apps', 'dexhunter', 'linktree', 'migration', 'aiken'];
// Case-insensitive for the content rules; the STRIKE price rule is case-sensitive, since "Strike prices it per unit" and a
// collateral token's own price are fine
// APR and the SLP loss cover are allowed when quoting Strike's own words and figures (Ben, 4 Dec 2026)
const BANNED = [/recommend|you should|best setting/i, /STRIKE (token )?price/];
// Ben's copy rule (3 Nov 2026): plain sentences, no colons, semicolons or dashes inside them, no per-fact check dates.
// A clock time (00:05 UTC) keeps its colon and a hyphen inside a word (sub-account) is not a dash. A date that is a fact
// (V1 launched in May 2025) stays; a date that says when a fact was looked at (as seen on 3 November 2026) goes.
const COPY_PUNCT = /[;\u2013\u2014]| - |(?<!\d\d):|:(?!\d\d)/;
const CHECK_DATE = /\b(checked|as (seen|listed|of|at)|seen (in|on)|read (in|on)|(app|feed|page|site) on)\b[^.]*\b20\d\d\b/i;
const keysIn = (d) => STOPS.filter((s) => s.district === d && s.row !== 'builders').map((s) => s.key);

for (const [d, keys] of Object.entries(PLAN)) test(`${d} holds exactly the planned stops, in order`, () => assert.deepEqual(keysIn(d), keys));
test('developers keeps its five docs stops (Builders\' Row, Ben\'s shops included, is row: "builders")', () => {
  assert.deepEqual(keysIn('developers'), ['monument-developers', 'api', 'builder-codes', 'vault-leader-api', 'l3', 'github']);
});
test('removed keys are gone and keys are unique', () => {
  const keys = STOPS.map((s) => s.key);
  for (const k of REMOVED) assert.ok(!keys.includes(k), k);
  assert.equal(new Set(keys).size, keys.length);
});
test('every stop fits the sheet schema', () => {
  for (const s of STOPS) {
    assert.ok(DISTRICTS[s.district], `${s.key}: district`);
    assert.ok(typeof s.summary === 'string' && s.summary.length > 40, `${s.key}: summary`);
    assert.ok(Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 4, `${s.key}: 2 to 4 points`);
    assert.match(s.docs, /^(https?:\/\/|\/)/, `${s.key}: docs`);
    assert.ok(s.docsLabel, `${s.key}: docsLabel`);
    for (const k of s.live || []) assert.ok(LABELS[k] || k.startsWith('lines:') || k.startsWith('yield:'), `${s.key}: live key ${k}`);
  }
});
test('stop names fit the pad label (22 characters; makeLabel draws 88 px type on a 1024 px canvas)', () => {
  for (const s of STOPS) assert.ok(s.name.length <= 22, `${s.key}: "${s.name}" is ${s.name.length} characters`);
});
test('no sheet carries a banned word', () => {
  for (const s of STOPS) for (const t of [s.summary, ...s.points]) for (const re of BANNED) assert.doesNotMatch(t, re, `${s.key}: "${t}"`);
});
test("every sheet obeys Ben's copy rule: plain sentences, no colon, semicolon or dash inside one, no check date", () => {
  const bad = [];
  for (const s of STOPS) for (const t of [s.summary, ...s.points]) {
    if (COPY_PUNCT.test(t)) bad.push(`${s.key} punctuation: "${t}"`);
    if (CHECK_DATE.test(t)) bad.push(`${s.key} check date: "${t}"`);
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});
// The tracks' reader-facing copy under the same rule: each listing line (content.js TRACKS, on the stops page, the guides
// index and llms.txt), the Tracks section's line, and the Map's fixed lines (map-math.js trackMapGroup). The venue
// page's own copy went with the page (tracks-in-world Task 8).
test("the tracks' copy obeys Ben's copy rule: each listing line, the Tracks section's line, the lap record rows", async () => {
  const { readFileSync } = await import('node:fs');
  const { TRACKS } = await import('../ecosystem/js/content.js');
  const stopsPage = readFileSync(new URL('../ecosystem/stops/index.html', import.meta.url), 'utf8');
  const section = /<h2 id="h-tracks">Tracks<\/h2>\s*<p class="district-line">([^<]*)<\/p>/.exec(stopsPage)[1];
  const { trackMapGroup } = await import('../ecosystem/js/map-math.js');
  const fmt = (ms) => `${ms} ms`, rows = ['ok', 'offline', 'loading', 'closed'].flatMap((status) => { const g = trackMapGroup({ name: 'x', board: { status, top: [] }, best: { ms: 1, splits: [1] }, fmt }); return [g.note, g.offer?.text]; }).filter(Boolean);
  const lines = TRACKS.filter((t) => t.line).map((t) => t.line);
  assert.ok(lines.length >= 1, 'the Lagoon has a line');
  const texts = [...lines, section, ...rows];
  const bad = texts.filter((t) => COPY_PUNCT.test(t) || CHECK_DATE.test(t) || BANNED.some((re) => re.test(t)));
  assert.deepEqual(bad, [], bad.join('\n'));
  assert.ok(lines.every((l) => !/own page/.test(l)), 'no line says a track is on its own page');
});
// lagoon-v3 (Task 9): the Lagoon's line names the hill, the lighthouse and the jump, and nothing generated from it (the
// guides index, llms.txt, the stops page) still carries v2's line or speaks of its straights or crest
test("the Lagoon's line names its hill, its lighthouse and its jump; no page keeps v2's words", async () => {
  const { readFileSync } = await import('node:fs');
  const { TRACKS } = await import('../ecosystem/js/content.js');
  const line = TRACKS.find((t) => t.key === 'lagoon').line;
  for (const w of [/\bhill\b/, /\blighthouse\b/, /\bjump\b/]) assert.match(line, w);
  const pages = ['../ecosystem/guides/index.html', '../ecosystem/llms.txt', '../ecosystem/stops/index.html'].map((p) => readFileSync(new URL(p, import.meta.url), 'utf8'));
  for (const page of pages) {
    assert.ok(!page.includes('A timed lap on tarmac and dirt with a jump over the water'), "v2's line is gone");
    const lagoonText = page.split(/\n/).filter((l) => /Lagoon|lagoon/.test(l)).join(' ');
    assert.doesNotMatch(lagoonText, /\b(crest|straights|relay)\b/i);
  }
});
test('merged sheets keep the names they absorbed', () => {
  const text = (k) => { const s = STOPS.find((x) => x.key === k); assert.ok(s, k); return [s.summary, ...s.points].join(' '); };
  for (const w of ['CardanoCube', 'Adastack', 'cardano.org']) assert.match(text('directories'), new RegExp(w));
  assert.match(text('dex-aggregators'), /DexHunter/);
  assert.match(text('github'), /Aiken/);
  assert.match(text('staking'), /single address mode/);
  assert.match(text('medium'), /2026/);
});

test('no model is used twice in Perpetuals (3 Nov 2026: scale, pair trading and funding comparison were swapped)', () => {
  const shapes = STOPS.filter((s) => s.district === 'perps').map((s) => s.shape);
  const dup = shapes.filter((s, i) => shapes.indexOf(s) !== i && s !== 'flag');
  assert.deepEqual(dup, [], `duplicates: ${dup}`);
  assert.equal(STOPS.find((s) => s.key === 'scale').shape, 'pillar');
  assert.equal(STOPS.find((s) => s.key === 'pair-trading').shape, 'bridgegate');
  assert.equal(STOPS.find((s) => s.key === 'funding-comparison').shape, 'observatory');
});

test('monuments: eight, one a plaza, placed by hand, their sheets name every figure and carry no banned word', () => {
  const ms = STOPS.filter(isMonument);
  assert.deepEqual(ms.map((s) => s.key), ['monument-earn', 'monument-collateral', 'monument-partners', 'monument-developers', 'monument-analytics', 'monument-community', 'monument-token', 'monument-chains']);
  for (const s of ms) {
    assert.ok(s.pos && s.face, s.key); assert.ok(s.live === null || s.live.length >= 3, s.key); assert.match(s.docs, /^(https:\/\/(app|docs)\.strikefinance\.org\/|\/(stops|submit)\/|\/ecosystem\/arcade\/)/); // the Orrery has no figures and links to the stops page; // the figures' source pages: the app for Earn and Token, the docs for the rest (app.strikefinance.org/stats is a 404)
    for (const t of [s.summary, ...s.points]) for (const re of MONUMENT_BANNED) assert.doesNotMatch(t, re, `${s.key}: "${t}"`);
    // A monument's figures are live, so its sheet carries no date at all (Ben's copy rule itself is checked for every sheet above)
    for (const t of [s.summary, ...s.points]) assert.doesNotMatch(t, /\b20\d\d\b/, `${s.key} date stamp: "${t}"`);
  }
});
