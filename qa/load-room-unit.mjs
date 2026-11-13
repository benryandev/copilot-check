// The load room's mark on the page (13 Nov 2026): node --test qa/load-room-unit.mjs
// A visitor's page never carries the words "load test": they live only in ecosystem/js/load-room.js, which peers.js loads with
// a dynamic import when the address asks for the load room and a key is held. Walks the same static graph as comp-graph-unit.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = /^\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm;
function staticGraph(entry) {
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

test('nothing every visitor loads says "load test"; the line is in load-room.js, loaded only by a dynamic import', () => {
  const g = staticGraph('ecosystem/js/main.js');
  assert.ok(g.includes('ecosystem/js/peers.js'));
  assert.ok(!g.includes('ecosystem/js/load-room.js'), 'load-room.js is in the static graph');
  for (const f of [...g, 'ecosystem/index.html', 'ecosystem/ecosystem.css', 'index.html'])
    readFileSync(resolve(root, f), 'utf8').split('\n').forEach((line, i) => assert.doesNotMatch(line, /load[ -]?test/i, `${f}:${i + 1}`));
  assert.match(readFileSync(resolve(root, 'ecosystem/js/load-room.js'), 'utf8'), /mark\("Load test room"\)/);
  const peers = readFileSync(resolve(root, 'ecosystem/js/peers.js'), 'utf8');
  // the line only once the load room's ok has come (review M2), the refusal only after two failed opens
  assert.match(peers, /if \(loadRoom\) \{ loadOk = true;[^\n]*import\("\.\/load-room\.js"\)\.then\(\(x\) => x\.showLoadRoom\(\)\)/);
  assert.match(peers, /if \(lr\.refused\) \{[\s\S]*?import\("\.\/load-room\.js"\)\.then\(\(x\) => x\.showLoadRefused\(\)\)/);
  assert.equal((peers.match(/import\("\.\/load-room\.js"\)/g) || []).length, 2, 'nowhere else');
});
