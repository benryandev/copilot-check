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

const WORDS = /competition|prize|500 STRIKE|preview/i;
const BEFORE = /previewMs|ghostPreview|clan[ -]competitions|shared prize pool|\$3,000 in prizes/gi; // in the graph before this work
const MARKERS = /enzo-2026|eco-comp|x-race-preview|Enter the competition|\/comp\/|eco-preview/i;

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
      const rest = line.replace(BEFORE, '');
      assert.doesNotMatch(rest, WORDS, `${f}:${i + 1} ${line.trim().slice(0, 140)}`);
      assert.doesNotMatch(line, MARKERS, `${f}:${i + 1} ${line.trim().slice(0, 140)}`);
    });
  }
});

test('the runner loads the sheet only through a dynamic import behind the gate', () => {
  const r = readFileSync(resolve(root, 'ecosystem/js/runner.js'), 'utf8');
  assert.match(r, /gateOpen\(extraTrack\(\), visitorFlags\(\), held\) \? import\("\.\/comp\.js"\)/);
});
