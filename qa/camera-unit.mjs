// The chase camera's framing maths (no three.js): node --test qa/camera-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { chaseFrame, behindLine, underDeckCamera, UNDER_DECK, GRID_BACK } from '../ecosystem/js/camera-math.js';
import * as T from '../ecosystem/js/terrain.js';
import { figure8World, restoreHub } from './fixtures/figure8-world.mjs';

const today = (aspect, speed) => ({ back: 11 + Math.max(0, speed) * 0.12, ahead: aspect < 1 ? 1 : 4, lift: aspect < 1 ? 0.6 : 2.2 });

test('chaseFrame is today\'s framing whenever the car is not on the grid', () => {
  for (const aspect of [0.46, 0.56, 1.0, 1.6]) for (const speed of [0, 10, 30]) {
    assert.deepEqual(chaseFrame({ aspect, speed, grid: false }), today(aspect, speed), `aspect ${aspect}, ${speed} m/s`);
  }
});

test('on the grid landscape keeps today\'s framing', () => {
  assert.deepEqual(chaseFrame({ aspect: 1.6, speed: 0, grid: true }), today(1.6, 0));
});

test('on the grid portrait pulls back and looks higher', () => {
  const f = chaseFrame({ aspect: 0.56, speed: 0, grid: true });
  assert.ok(f.back > 11 && f.lift >= 0.6, JSON.stringify(f));
  assert.equal(f.ahead, 1);
});

// A line at the origin, the track running along -z (heading 0), right of travel = (-fz, fx) = (1, 0)
const line = { x: 0, z: 0, fx: 0, fz: -1 };
test('behindLine is true up to 24 m short of the line on the centreline', () => {
  assert.equal(behindLine({ x: 0, z: 14 }, line), true);
  assert.equal(behindLine({ x: 0, z: 23 }, line), true);
  assert.equal(behindLine({ x: 0, z: 26 }, line), false);
});
test('behindLine is false past the line or far off the centreline', () => {
  assert.equal(behindLine({ x: 0, z: -2 }, line), false);
  assert.equal(behindLine({ x: 9, z: 14 }, line), false);
  assert.equal(behindLine({ x: -5, z: 14 }, line), true);
});

// Under a bridge deck (Circuito Enzo Task 6). A deck 12 m wide whose top is 4.6 m over flat ground (the figure 8 fixture's)
const deck = { halfW: 6, deckY: 4.6 };
const under = (o) => underDeckCamera({ wantY: 6.5, carY: 0, level: 0, deck, dist: 0, portrait: false, ...o });
test('underDeckCamera: on the deck (level 1) the chase camera is left where it was', () => {
  for (const dist of [0, 10, 22]) assert.equal(under({ level: 1, carY: 4.6, wantY: 11.1, dist }), 11.1, `dist ${dist}`);
});
test('underDeckCamera: more than halfW + 16 m from the deck it is left where it was; up to it, it comes down', () => {
  assert.equal(UNDER_DECK.reach, 16);
  assert.equal(under({ dist: 22.01 }), 6.5);
  assert.equal(under({ dist: 40, wantY: 9 }), 9);
  assert.equal(under({ dist: 22 }), 2.7);
});
test('underDeckCamera: beneath, 2.7 m over the car, or lower when it already was', () => {
  assert.equal(UNDER_DECK.above, 2.7);
  assert.equal(under({ dist: 3 }), 2.7);
  assert.equal(under({ dist: 3, carY: 0.4, wantY: 6.9 }), 3.1);
  assert.equal(under({ dist: 3, wantY: 2.1 }), 2.1, 'already lower: kept');
  assert.equal(under({ level: undefined }), 2.7, 'no level is level 0');
});
test('underDeckCamera: never above the deck\'s top less 0.9 m', () => {
  assert.equal(UNDER_DECK.clear, 0.9);
  assert.equal(under({ carY: 2, wantY: 8.5 }), 4.6 - 0.9);
  assert.equal(under({ carY: 3.9, wantY: 10.4, dist: 15 }), 4.6 - 0.9);
  assert.ok(under({ carY: 1.5, wantY: 8 }) <= deck.deckY - 0.9);
});
test('underDeckCamera in portrait (390 by 844): stopped, driving or reversing under the deck the camera stays beneath it', () => {
  const aspect = 390 / 844;
  for (const speed of [0, 12, -6]) for (const dist of [0, 4, 9, 21]) for (const carY of [0, 0.5, 1.8]) {
    const { back } = chaseFrame({ aspect, speed, grid: false });
    assert.ok(back >= 11 && back <= 14, 'the portrait frame stands 11 to 14 m back here');
    const y = underDeckCamera({ wantY: carY + 6.5, carY, level: 0, deck, dist, portrait: true });
    assert.equal(y, Math.min(carY + 2.7, deck.deckY - 0.9), `speed ${speed}, dist ${dist}, carY ${carY}`);
    assert.equal(y, underDeckCamera({ wantY: carY + 6.5, carY, level: 0, deck, dist, portrait: false }), 'the same height as landscape');
  }
});

// Where the other cameras could meet a deck: the opening flight lands on a grid (and ends on the chase camera there), the board
// zoom frames a track's board, and the stunt camera follows a flight off a stunt ramp. On every deck in the world each of those
// stands clear of the deck's reach plus the camera's farthest stand back (GRID_BACK), so none of them meets a deck; and the
// embankment within the chase camera's reach of a deck is its upper half (bankLevel 1), where the car's level is taken as 1.
async function checkDecks() {
  assert.ok(T.decks.length > 0);
  for (const dk of T.decks) {
    const t = T.tracks().find((x) => x.id === dk.track), clear = dk.reach + GRID_BACK;
    const grid = t.at(t.len - 14);
    assert.ok(Math.hypot(grid.x - dk.x, grid.z - dk.z) > clear, `${t.id}: grid ${Math.hypot(grid.x - dk.x, grid.z - dk.z).toFixed(0)} m from its deck`);
    const [bx, bz] = t.toWorld(...t.board.at); // every track in the world has a board (raceway.js buildBoard)
    assert.ok(Math.hypot(bx - dk.x, bz - dk.z) > clear, `${t.id}: its board ${Math.hypot(bx - dk.x, bz - dk.z).toFixed(0)} m from its deck`);
    for (const j of T.jumps) if (j.stunt) assert.ok(Math.hypot(j.ox - dk.x, j.oz - dk.z) > clear, `stunt ramp ${j.ox}, ${j.oz} near a deck`);
    assert.ok(Math.hypot(dk.halfLen, dk.halfW) < dk.halfW + UNDER_DECK.reach, `${t.id}: the footprint is inside the chase camera's reach`);
    const fx = Math.sin(dk.yaw), fz = Math.cos(dk.yaw);
    for (let u = dk.halfLen + 0.5; u <= dk.halfW + UNDER_DECK.reach; u += 0.5) for (const k of [-1, 1]) {
      assert.equal(T.bankLevel(dk.x + fx * u * k, dk.z + fz * u * k), 1, `${t.id}: embankment ${u} m out is its upper half`);
    }
  }
}
test('no flight landing, board zoom or stunt camera meets a deck (the figure 8 fixture in the hub)', async () => {
  try { await figure8World(); await checkDecks(); } finally { restoreHub(); }
});
test('no flight landing, board zoom or stunt camera meets a deck (the hub as it is, with Circuito Enzo)', async () => {
  assert.equal(T.terrainConfig(), T.hubConfig());
  assert.ok(T.decks.some((d) => d.track === 'enzo-v1'), 'the hub has Circuito Enzo\'s deck');
  await checkDecks();
});
