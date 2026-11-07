// src/theme.js, the classic pre-paint script, run in a vm with fake globals: node --test qa/theme-unit.mjs
// The theme class only: the portal hold (is-portal) went with the venue page (tracks-in-world Task 8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const src = readFileSync(new URL('../src/theme.js', import.meta.url), 'utf8');

function run({ record, path = '/ecosystem/', now = 100_000, storageThrows = false }) {
  const classes = new Set();
  const store = { 'eco-portal': record === undefined ? null : typeof record === 'string' ? record : JSON.stringify(record) };
  vm.runInNewContext(src, {
    localStorage: { getItem: () => 'light' },
    sessionStorage: { getItem: (k) => { if (storageThrows) throw new Error('blocked'); return store[k] ?? null; } },
    location: { hash: '', pathname: path },
    matchMedia: () => ({ matches: false }),
    document: { documentElement: { classList: { add: (c) => classes.add(c) } } },
    Date: { now: () => now },
  });
  return classes;
}

test('theme.js: the saved theme, and no portal class even with an old hand-off record waiting', () => {
  const fresh = { to: '/ecosystem/', at: 90_000 };
  const c = run({ record: fresh, path: '/ecosystem/' });
  assert.ok(c.has('light') && !c.has('is-portal'));
  const blocked = run({ record: fresh, storageThrows: true });
  assert.ok(blocked.has('light') && !blocked.has('is-portal')); // storage blocked: the theme still applies
  assert.doesNotMatch(src, /portal/, 'theme.js has no portal code');
});
