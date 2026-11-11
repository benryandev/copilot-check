// qa/enzo-dressing-unit.mjs: Circuito Enzo wears enzoBTC's colours and Lorenzo's mark (Task 12; design sections 4 and 7).
// The words the dressing must never carry in reader-facing strings (the field name `sponsor` in code is fine).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import enzo from '../ecosystem/tracks/enzo.js';
import lagoon from '../ecosystem/tracks/lagoon.js';
import { trackDef } from '../ecosystem/js/terrain.js';
import { boardHeader, brandFor, racewayProps } from '../ecosystem/js/sponsor-math.js';

test('enzo carries enzoBTC with the Lorenzo mark and brand-kit primary colour', () => {
  assert.deepEqual(enzo.sponsor, { name: 'enzoBTC', logo: 'lorenzo', colour: 0x0095ab });
});

test('brandFor: Lorenzo palette and mark for enzoBTC, RealFi unchanged, anything else plain', () => {
  assert.deepEqual(brandFor(enzo.sponsor), { band: '#005e72', accent: '#0095ab', paper: '#e9f9fa', logo: 'lorenzo' });
  assert.equal(brandFor(trackDef().sponsor).logo, true, 'RealFi keeps its existing shape');
  assert.equal(brandFor(null).logo, false);
});

test('boardHeader: by track', () => {
  assert.equal(boardHeader({ id: 'realfi-v1' }), 'RACEWAY TOP 10');
  assert.equal(boardHeader({ id: 'enzo-v1' }), 'CIRCUITO ENZO TOP 10');
  assert.equal(boardHeader({ id: 'lagoon-v2' }), 'TOP 10');
  assert.equal(boardHeader(null), 'TOP 10');
});

test('crates, cones and bales are the Raceway\'s alone', () => {
  assert.deepEqual(racewayProps(enzo), []);
  assert.deepEqual(racewayProps(lagoon), []);
  assert.equal(racewayProps(trackDef()).length, 27, 'the Raceway keeps its 15 crates, 6 cones and 6 bales');
});

const strings = (file) => (readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1').match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) ?? []);
test('no reader-facing string names Ferrari, a sponsorship or an endorsement', () => {
  const bad = /ferrari|scuderia|sponsor(ed)?|official|partner/i;
  for (const f of ['ecosystem/tracks/enzo.js', 'ecosystem/js/sponsor-math.js']) {
    for (const s of strings(f)) assert.doesNotMatch(s, bad, `${f}: ${s}`);
  }
  assert.doesNotMatch(enzo.name + enzo.sponsor.name + boardHeader(enzo) , bad);
});

test('lorenzo-logo.svg is Lorenzo\'s own mark as plain shapes: no script, no references, no raster', () => {
  const f = 'ecosystem/img/lorenzo-logo.svg';
  assert.ok(existsSync(f));
  const svg = readFileSync(f, 'utf8');
  assert.match(svg, /^<svg\b/);
  assert.doesNotMatch(svg, /<script|<image|<foreignObject|<use\b|href=|xlink|data:|url\(|on\w+=|<style|@import/i);
});

test('raceway.js draws the Lorenzo mark when the brand names it', () => {
  const src = readFileSync('ecosystem/js/raceway.js', 'utf8');
  assert.match(src, /lorenzo-logo\.svg/);
  assert.match(src, /boardHeader\(L\.track\)/);
});
