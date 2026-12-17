// qa/camera-hill-unit.mjs: the chase camera stays above a hillside (Lagoon v3 Task 3). The runner aims the camera 6.5 m above
// the car and at least 2 m above the ground under that aim, then eases toward it; the eased position must also clear the
// ground under it, on the way down a hill and reversing up one. A profiled copy of today's Lagoon stands in for v3: a 7.5 m
// hill climbed and descended at about 20%.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../ecosystem/js/terrain.js';
import { placeTrack } from '../ecosystem/js/track-math.js';
import { chaseFrame, followCamera } from '../ecosystem/js/camera-math.js';
import { TRACKS, LAGOON_PLACE } from '../ecosystem/js/content.js';
import lagoonDef from '../ecosystem/tracks/lagoon.js';

const hub = T.terrainConfig();
const LAGOON = TRACKS.find((t) => t.key === 'lagoon').track;
const hilly = placeTrack({ ...lagoonDef, lifts: [], profile: [[0, 0], [300, 0], [360, 7.5], [420, 7.5], [480, 0]] }, LAGOON_PLACE);

/** Drive the centreline from s0 to s1 at v (negative: reversing, facing along the lap), the chase camera following. */
function drive(s0, s1, v, aspect) {
  const dt = 1 / 60, ground = (x, z) => T.groundHeight(x, z);
  let cam = null, worst = Infinity, at = null;
  for (let s = s0; v > 0 ? s < s1 : s > s1; s += v * dt) {
    const p = hilly.at(s), y = ground(p.x, p.z);
    const { back } = chaseFrame({ aspect, speed: v, grid: false });
    const want = { x: p.x - p.fx * back, y: y + 6.5, z: p.z - p.fz * back };
    want.y = Math.max(want.y, ground(want.x, want.z) + 2);
    cam = cam ? followCamera(cam, want, 1 - Math.exp(-dt * 5), ground) : { ...want };
    const clear = cam.y - ground(cam.x, cam.z);
    if (clear < worst) { worst = clear; at = s; }
  }
  return { worst, at };
}

test('followCamera eases toward the aim and never sits under the ground', () => {
  const flat = () => 0, bump = () => 10;
  const c = followCamera({ x: 0, y: 5, z: 0 }, { x: 10, y: 5, z: 0 }, 0.5, flat);
  assert.deepEqual(c, { x: 5, y: 5, z: 0 });
  assert.equal(followCamera({ x: 0, y: 5, z: 0 }, { x: 10, y: 5, z: 0 }, 0.5, bump).y, 11, 'lifted to the ground + 1');
  assert.equal(followCamera({ x: 0, y: 5, z: 0 }, { x: 10, y: 5, z: 0 }, 0.5, bump, 3).y, 13, 'a clearance of its own');
});

test('the chase camera clears the hill by 1 m driving the lap, landscape and portrait', () => {
  T.configureTerrain({ ...hub, tracks: hub.tracks.map((x) => (x.id === LAGOON.id ? hilly : x)) });
  for (const aspect of [16 / 9, 9 / 19.5]) {
    const { worst, at } = drive(250, 560, 25, aspect);
    assert.ok(worst >= 1 - 1e-9, `aspect ${aspect.toFixed(2)}: ${worst.toFixed(2)} m at s ${at.toFixed(0)}`);
  }
  T.configureTerrain(hub);
});

test('reversing up the hill at 6 m/s the camera (now downhill of the car) still clears it', () => {
  T.configureTerrain({ ...hub, tracks: hub.tracks.map((x) => (x.id === LAGOON.id ? hilly : x)) });
  for (const aspect of [16 / 9, 9 / 19.5]) {
    const { worst, at } = drive(520, 280, -6, aspect);
    assert.ok(worst >= 1 - 1e-9, `aspect ${aspect.toFixed(2)}: ${worst.toFixed(2)} m at s ${at.toFixed(0)}`);
  }
  T.configureTerrain(hub);
});
