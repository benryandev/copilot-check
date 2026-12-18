// The Awwwards ribbon (Honorable Mention since 18 Dec 2026; the nominee ribbon before): a link on the world's right edge that follows the HUD's rules.
// The site's CSP is style-src 'self', so Awwwards' stock snippet (inline style, inline SVG) cannot be used as given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync(new URL('../ecosystem/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../ecosystem/ecosystem.css', import.meta.url), 'utf8');
const tag = html.match(/<a[^>]*class="[^"]*\bribbon\b[^"]*"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';

test('the ribbon links to the site\'s Awwwards page in a new tab, with a name', () => {
  assert.match(tag, /href="https:\/\/www\.awwwards\.com\/sites\/strike-drive"/);
  assert.match(tag, /target="_blank"/);
  assert.match(tag, /rel="noopener"/);
  assert.match(tag, /alt="[^"]*Awwwards[^"]*Honorable Mention[^"]*"/);
  assert.doesNotMatch(tag, /nominee/i);
});
test('it is a HUD element with no inline style or inline SVG (CSP)', () => {
  assert.match(tag, /class="hud ribbon"/);
  assert.doesNotMatch(tag, /style=|<svg/);
  assert.match(tag, /src="\/ecosystem\/img\/awwwards-honorable-mention\.svg"/);
  assert.ok(existsSync(new URL('../ecosystem/img/awwwards-honorable-mention.svg', import.meta.url)));
  assert.ok(!existsSync(new URL('../ecosystem/img/awwwards-nominee.svg', import.meta.url)), 'the nominee ribbon is retired');
});
test('it goes while driving and while a sheet is open', () => {
  assert.match(css, /body\.is-driving \.ribbon \{[^}]*opacity: 0[^}]*pointer-events: none/);
  assert.match(css, /body:has\(dialog\[open\]\) :is\([^)]*\.ribbon[^)]*\) \{ visibility: hidden; \}/);
});
test('the ribbon file is the Honorable Mention mark, scalable and self-contained', () => {
  const svg = readFileSync(new URL('../ecosystem/img/awwwards-honorable-mention.svg', import.meta.url), 'utf8');
  assert.match(svg, /viewBox="0 0 53\.08 171\.358"/);
  assert.doesNotMatch(svg, /class=|<script|href=/);
  assert.match(svg, /M20\.047 153\.665v-1\.9h3\.888/); // the H of "Honors", Awwwards' own path
});
