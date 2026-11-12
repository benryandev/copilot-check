// What every visitor downloads (Task 6 fix round, review I1): node --test qa/comp-graph-unit.mjs
// The page's static module graph, walked from ecosystem/js/main.js through `import … from` and `export … from` lines (a dynamic
// import() is not followed: that is how the entry sheet loads, behind a gate a plain visitor never passes), plus the page and
// its stylesheet. None of it may carry the entry sheet's modules or words. A few words were already in it before (Strike's Clan
// Competitions stop, the Hackathon's prizes, the ghost's test hook ghostPreview); those exact phrases are allowed, nothing else.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = /^\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm;

export function staticGraph(entry) {
  const seen = new Set(), todo = [resolve(root, entry)];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, 'utf8').matchAll(STATIC)) {
      const spec = m[1] || m[2];
      if (!spec.startsWith('.')) continue;
      const p = resolve(dirname(f), spec);
      assert.ok(existsSync(p), `${relative(root, f)} imports a missing ${spec}`);
      todo.push(p);
    }
  }
  return [...seen].map((f) => relative(root, f)).sort();
}

const WORDS = /competition|prize|preview/i;
// The only lines that matched WORDS in the graph at a4075a2, before this work, pinned by content (trimmed): the ghost's test
// hook, and Strike's Clan Competitions stop and Hackathon line. Any other line that matches fails, here or in a new file.
const BEFORE = {
  'ecosystem/js/race.js': [
    'let previewMs = null; // test hook: hold the ghost at this point of its lap',
    'const e = previewMs ?? (lap.running ? (clock - lap.start) * 1000 : null);',
    'export function ghostPreview(sec, stub) {',
    'previewMs = sec == null ? null : sec * 1000;',
    'if (previewMs != null) buildGhost().then(ghostTick);',
  ],
  'ecosystem/js/runner.js': [
    'import { initRace, raceTick, raceHud, raceCancel, raceRefresh, fetchTop, raceBoard, onBoard, toStart, lapRunning, ghostPreview, refreshGhost, deviceBest, ghostShown, setGhostPref, openBest, onTrackChange } from "./race.js";',
    "info: () => renderer.info.render, arrival: () => arrival, post, raceGates, toStart, inRaceway, activeTrack: () => trackDef()?.id ?? null, renderer, scene, camera, yardInject: injectFills, ghostPreview, peersInject: injectPeers, peersMove: movePeer, peersState, peersClose: closePeers, peersConnects,",
  ],
  'ecosystem/js/stops.js': [
    'name: "Clan Competitions",',
    'summary: "Clan competitions are timed team events. Join or create a clan, trade during the event, and clans compete for a shared prize pool ranked by combined trading volume.",',
    'docs: "https://docs.strikefinance.org/perpetuals/clan-competitions",',
    'docsLabel: "Clan Competitions",',
    '"Clan competitions also have their own leaderboard, ranked by combined clan volume.",',
    '"The latest, from 18 October 2026, announces the Strike Hackathon with $3,000 in prizes. Before it, on 15 July 2026, Strike announced a $1,000,000 liquidity deployment to unlock the next phase of growth.",',
  ],
};
const MARKERS = /500 STRIKE|enzo-2026|eco-comp|x-race-preview|Enter the competition|\/comp\/|eco-preview/i;

test('the static graph reaches neither comp.js nor comp-math.js', () => {
  const g = staticGraph('ecosystem/js/main.js');
  assert.ok(g.length > 50, 'the walk found the world');
  assert.ok(g.includes('ecosystem/js/race.js') && g.includes('ecosystem/js/runner.js'));
  for (const f of ['ecosystem/js/comp.js', 'ecosystem/js/comp-math.js', 'ecosystem/js/preview.js']) assert.ok(!g.includes(f), `${f} is loaded by every visitor`);
});

test('nothing every visitor loads names the entry sheet, its prize or its key', () => {
  const files = [...staticGraph('ecosystem/js/main.js'), 'ecosystem/index.html', 'ecosystem/ecosystem.css'];
  for (const f of files) {
    readFileSync(resolve(root, f), 'utf8').split('\n').forEach((line, i) => {
      if (WORDS.test(line)) assert.ok((BEFORE[f] ?? []).includes(line.trim()), `${f}:${i + 1} ${line.trim().slice(0, 140)}`);
      assert.doesNotMatch(line, MARKERS, `${f}:${i + 1} ${line.trim().slice(0, 140)}`);
    });
  }
});

// The style sheets every visitor loads (ecosystem/index.html's links) say nothing of who runs the sheet or what its address is
// for, in a rule or a comment (final site review M4)
const CSS_WORDS = /wallet|organis|entry form|competition|prize|preview/i;
test('the style sheets every visitor loads name no wallet, organiser, entry form or prize', () => {
  const html = readFileSync(resolve(root, 'ecosystem/index.html'), 'utf8');
  const sheets = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"?]+\.css)/g)].map((m) => m[1]);
  assert.ok(sheets.includes('ecosystem/ecosystem.css') && sheets.includes('css/br.css'), sheets.join());
  for (const f of sheets) readFileSync(resolve(root, f), 'utf8').split('\n').forEach((line, i) => assert.doesNotMatch(line, CSS_WORDS, `${f}:${i + 1} ${line.trim().slice(0, 140)}`));
});

test('the runner loads the sheet only through a dynamic import behind the gate', () => {
  const r = readFileSync(resolve(root, 'ecosystem/js/runner.js'), 'utf8');
  assert.match(r, /gateOpen\(extraTrack\(\), visitorFlags\(\), held\) \? import\("\.\/comp\.js"\)/);
});
