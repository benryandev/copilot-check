// CrowdTime's tank is wired in once, to the one shop, from the Fill Yard's own stream: node --test qa/crowd-wiring-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STOPS } from '../ecosystem/js/content.js';

const src = (p) => readFileSync(p, 'utf8');
const crowd = src('ecosystem/js/crowd.js'), runner = src('ecosystem/js/runner.js'), flow = src('ecosystem/js/flow.js');

test('the hook is keyed on the CrowdTime stop, whose shape has the glb', () => {
  const s = STOPS.find((x) => x.key === 'project-crowdtime');
  assert.ok(s && s.shape === 'shopcrowdtime' && s.row === 'builders');
  assert.match(crowd, /const STOP = "project-crowdtime"/); assert.match(crowd, /modelHooks\.set\(STOP, attach\)/);
});
test('one socket: the feed is the yard\'s onTrade and onBackfill, and crowd.js opens none', () => {
  assert.match(crowd, /import \{ onTrade, onBackfill \} from "\.\/flow\.js"/);
  assert.doesNotMatch(crowd, /new WebSocket|fetch\(/);
  assert.match(flow, /export const onBackfill/); assert.match(flow, /export const onTrade/);
  assert.match(crowd, /!ev\.backfill/, 'backfilled trades seed the pile, they do not fall');
});
test('only worlds with the row start it, and the loop ticks it beside the yard', () => {
  assert.match(runner, /if \(entry\.builders\.stops\) \{ initCrowd\(/);
  assert.match(runner, /flowTick\(dt\);\s*crowdTick\(dt, camera\);/);
});
test('the instanced mesh stays out of the merge and the culling, and the shop\'s collider is not touched', () => {
  assert.match(crowd, /markKeep\(mesh\)/); assert.match(crowd, /frustumCulled = false/);
  assert.doesNotMatch(crowd, /colliders|collidersChanged|obbOf/);
});
test('reduced motion places a ball settled, and the phone tier has fewer, rounder-cheaper balls', () => {
  assert.match(crowd, /reduceMotion\) \{ crowd\.tank\.addSettled/);
  assert.match(crowd, /coarse \? 100 : 170/); assert.match(crowd, /coarse \? 14 : 24/);
});
test('the glb\'s Long and Short colours are the balls\' (shop-crowdtime.glb baseColorFactor)', () => {
  const b = readFileSync('ecosystem/models/shop-crowdtime.glb');
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  const f = (n) => j.materials.find((m) => m.name === n).pbrMetallicRoughness.baseColorFactor.slice(0, 3).map((v) => +v.toFixed(2));
  assert.deepEqual(f('Long'), [0.1, 0.72, 0.3]); assert.deepEqual(f('Short'), [0.88, 0.2, 0.18]);
  assert.match(crowd, /setRGB\(0\.1, 0\.72, 0\.3\)/); assert.match(crowd, /setRGB\(0\.88, 0\.2, 0\.18\)/);
});

test('the tank panes are a transparent, depth-write-free material that the merge leaves alone, and the tank tops up its seed from the backfill', () => {
  const build = readFileSync('ecosystem/js/build.js', 'utf8');
  assert.match(build, /o\.name === "tank_glass"/); assert.match(build, /transparent: true, opacity: 0\.18, depthWrite: false, side: THREE\.DoubleSide/);
  assert.match(crowd, /topUp\(list, crowd\.tank\.cap\)/);
  const b = readFileSync('ecosystem/models/shop-crowdtime.glb'), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  assert.ok(j.nodes.some((n) => n.name === 'tank_glass'), 'the glb has the panes');
});

test('the seed is sliced: the tick runs it about 3 ms a frame, nothing is drawn until it is done, and trades arriving meanwhile wait', () => {
  assert.match(crowd, /const SEED_MS = 3;/); assert.match(crowd, /tank\.seedWork\(crowd\.job, SEED_MS\)/);
  assert.match(crowd, /mesh\.count = 0/); assert.match(crowd, /crowd\.job\) \{ crowd\.tank\.queue\.push\(t\)/);
  assert.doesNotMatch(crowd, /tank\.seed\(/, 'no all-at-once seed on the main thread');
});
