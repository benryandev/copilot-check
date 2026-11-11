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
  // Every file that draws or words something on the track (not stops.js: its Lorenzo stop says "partner" of Strike itself).
  // Module paths are not reader-facing ("./sponsor-math.js").
  const files = ['ecosystem/tracks/enzo.js', 'ecosystem/js/sponsor-math.js', 'ecosystem/js/raceway.js', 'ecosystem/js/track-math.js', 'ecosystem/js/overpass.js', 'ecosystem/js/enzo-dress.js', 'ecosystem/js/enzo-dress-math.js'].filter((f) => existsSync(f));
  assert.ok(files.length >= 5);
  for (const f of files) {
    for (const s of strings(f)) if (!/\.m?js["'`]$/.test(s)) assert.doesNotMatch(s, bad, `${f}: ${s}`);
  }
  assert.doesNotMatch(enzo.name + enzo.sponsor.name + boardHeader(enzo) , bad);
});

// The track's own stop (Task 14) is read field by field, since the rest of stops.js legitimately says "partner" of Strike.
test('the track\'s stop (stops.js circuito-enzo) carries no sponsor, official or partner wording in any reader-facing field', async () => {
  const { STOPS } = await import('../ecosystem/js/content.js');
  const s = STOPS.find((x) => x.key === 'circuito-enzo');
  assert.ok(s, 'the stop exists');
  const bad = /ferrari|scuderia|sponsor(ed)?|official|partner|endors/i;
  for (const t of [s.name, s.summary, ...s.points, s.docsLabel, s.siteLabel].filter(Boolean)) assert.doesNotMatch(t, bad, t);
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
