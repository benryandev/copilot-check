// The ghost's label and setting, and the checkpoint flags' layout: node --test qa/ghost-flags-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GHOST_KEY, ghostLabel, ghostOn, ghostVisible } from '../ecosystem/js/ghost-math.js';
import { checkpointFlags, FLAG_W, FLAG_H, FLAG_TOE, FLAG_BASE } from '../ecosystem/js/flags-math.js';

test('the ghost label is the name alone, the time stays on the board', () => {
  assert.equal(ghostLabel({ name: 'SellOuT', ms: 30663 }), 'SellOuT');
  assert.equal(ghostLabel(null), '');
  assert.doesNotMatch(readFileSync('ecosystem/js/race.js', 'utf8'), /nameTag\(\(\) => \(ghostData \? `\$\{ghostData\.name\}\s+\$\{formatTime/);
});

test('the ghost setting: on unless saved off', () => {
  assert.equal(GHOST_KEY, 'eco-ghost');
  assert.equal(ghostOn(null), true);
  assert.equal(ghostOn('on'), true);
  assert.equal(ghostOn('off'), false);
  assert.equal(ghostOn('junk'), true);
});

test('the ghost shows only with the setting on, outside a live race, during the lap and two seconds past its time', () => {
  const base = { pref: true, liveHidden: false, elapsed: 1000, ms: 30000 };
  assert.equal(ghostVisible(base), true);
  assert.equal(ghostVisible({ ...base, pref: false }), false);
  assert.equal(ghostVisible({ ...base, liveHidden: true }), false);
  assert.equal(ghostVisible({ ...base, elapsed: null }), false);
  assert.equal(ghostVisible({ ...base, elapsed: 32000 }), true);
  assert.equal(ghostVisible({ ...base, elapsed: 32001 }), false);
});

test('the Ghost car switch sits in the Settings tab of Map view, after Music', () => {
  for (const f of ['ecosystem/index.html']) { // the one world page (the venue page went in tracks-in-world Task 8)
    const html = readFileSync(f, 'utf8');
    assert.match(html, /<p class="setting-label" id="set-ghost">Ghost car<\/p>[^]*?<button type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="set-ghost" data-ghost>/, f);
    assert.ok(html.indexOf('id="set-ghost"') > html.indexOf('id="set-music"'), f);
    assert.ok(html.indexOf('id="set-ghost"') > html.indexOf('id="map-panel-settings"'), f);
  }
});

test('checkpoint flags: one each side, wholly outside the gate, nothing over the road, turned in towards the driver', () => {
  for (const half of [6, 7.5]) {
    const flags = checkpointFlags(half);
    assert.equal(flags.length, 2);
    const [a, b] = flags; // side -1 and +1 (the gate's -x and +x)
    assert.equal(a.side, -1); assert.equal(b.side, 1);
    for (const f of flags) {
      assert.ok(Math.abs(f.x) - FLAG_W / 2 >= half + 0.5, `inner edge clear of the road at half ${half}`);
      assert.equal(f.yaw, f.side * FLAG_TOE);
      assert.equal(f.y, FLAG_BASE + FLAG_H / 2);
      assert.ok(f.y - FLAG_H / 2 >= 1.15, 'the flag clears a tyre wall (stacks 1.08 m tall) where a gate sits at a wall');
    }
    assert.equal(a.x, -b.x);
  }
  assert.ok(FLAG_TOE > 0 && FLAG_TOE <= 0.35, 'a slight turn, not side-on');
});

test('raceway.js builds checkpoints from the flag layout and no longer hangs a banner over the road', () => {
  const src = readFileSync('ecosystem/js/raceway.js', 'utf8');
  assert.match(src, /checkpointFlags\(/);
  assert.doesNotMatch(src, /CHECKPOINT \$\{gate\.i\} OF/);
});
