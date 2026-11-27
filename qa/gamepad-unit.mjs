// The game controller's maths (no DOM): node --test qa/gamepad-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { PAD, axisSteer, readPad, applyPad } from '../ecosystem/js/gamepad-math.js';
import { steerInput } from '../ecosystem/js/stick-math.js';

// A standard-mapping pad (Xbox layout): axes[0] left stick x, buttons 0 A, 6 LT, 7 RT, 12 to 15 the D-pad.
const pad = ({ x = 0, a = false, lt = 0, rt = 0, up = false, down = false, left = false, right = false } = {}) => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const b = (i, v) => { buttons[i] = { pressed: v > PAD.trigger, value: v }; };
  b(0, a ? 1 : 0); b(6, lt); b(7, rt); b(12, up ? 1 : 0); b(13, down ? 1 : 0); b(14, left ? 1 : 0); b(15, right ? 1 : 0);
  return { connected: true, mapping: 'standard', axes: [x, 0, 0, 0], buttons };
};

test('axisSteer: true analogue, a dead zone in the middle, left is positive like the touch stick', () => {
  assert.equal(PAD.dead, 0.12);
  assert.equal(axisSteer(0), null); assert.equal(axisSteer(0.1), null); assert.equal(axisSteer(-0.12), null, 'a resting stick drifts; inside the dead zone it is centred');
  assert.equal(axisSteer(-1), 1, 'stick full left: full left'); assert.equal(axisSteer(1), -1, 'stick full right: full right');
  const half = axisSteer(-(PAD.dead + (1 - PAD.dead) / 2));
  assert.ok(Math.abs(half - 0.5) < 1e-9, 'half way past the dead zone is half lock, not a step');
  assert.ok(axisSteer(-0.3) > 0 && axisSteer(-0.3) < axisSteer(-0.6), 'more tilt, more steer');
  assert.equal(axisSteer(-1.4), 1, 'clamped');
});

test('readPad: triggers or D-pad drive, the stick steers, A is its own button', () => {
  assert.deepEqual(readPad(pad()), { up: false, down: false, left: false, right: false, steer: null, a: false });
  assert.equal(readPad(pad({ rt: 0.9 })).up, true); assert.equal(readPad(pad({ rt: 0.3 })).up, false, 'a trigger counts past half way: the throttle is on or off');
  assert.equal(readPad(pad({ lt: 1 })).down, true); assert.equal(readPad(pad({ up: true })).up, true); assert.equal(readPad(pad({ down: true })).down, true);
  assert.equal(readPad(pad({ left: true })).left, true); assert.equal(readPad(pad({ right: true })).right, true);
  assert.equal(readPad(pad({ x: -0.5 })).steer, axisSteer(-0.5));
  assert.equal(readPad(pad({ a: true })).a, true); assert.equal(readPad(pad({ a: true })).up, false, 'A does not accelerate');
});

test('readPad: no pad, a disconnected one or a non-standard one reads as nothing', () => {
  const none = { up: false, down: false, left: false, right: false, steer: null, a: false };
  assert.deepEqual(readPad(null), none); assert.deepEqual(readPad({ ...pad({ rt: 1 }), connected: false }), none);
  assert.deepEqual(readPad({ connected: true, mapping: '', axes: [], buttons: [] }), none, 'an unknown layout with no buttons is ignored, not a crash');
});

test('applyPad writes only what the pad changed, so the keyboard and touch stick keep working', () => {
  const keys = { up: false, down: false, left: false, right: false, steer: null };
  let prev = applyPad(keys, readPad(pad({ rt: 1, x: -1 })), null);
  assert.equal(keys.up, true); assert.equal(keys.steer, 1); assert.equal(steerInput(keys), 1);
  keys.down = true; // the keyboard holds brake meanwhile
  prev = applyPad(keys, readPad(pad({ rt: 1, x: -1 })), prev);
  assert.equal(keys.down, true, 'an unchanged pad leaves the keyboard alone');
  prev = applyPad(keys, readPad(pad()), prev);
  assert.equal(keys.up, false, 'letting go of the trigger lifts the throttle'); assert.equal(keys.steer, null, 'the stick back in the middle hands steering back');
  assert.equal(keys.down, true, 'and still leaves the keyboard brake held');
  keys.steer = 0.4; // the touch stick is held
  prev = applyPad(keys, readPad(pad()), prev);
  assert.equal(keys.steer, 0.4, 'a centred pad never clears a held touch stick');
});

test('applyPad releases everything the pad held when the pad goes away', () => {
  const keys = { up: false, down: false, left: false, right: false, steer: null };
  const prev = applyPad(keys, readPad(pad({ rt: 1, left: true, x: 0.8 })), null);
  applyPad(keys, readPad(null), prev);
  assert.deepEqual(keys, { up: false, down: false, left: false, right: false, steer: null });
});
