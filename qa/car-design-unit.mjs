// One car design per device, shared through the room (no three.js): node --test qa/car-design-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAR_COUNT, CAR_KEY, parseCar, designFor, myCarDesign, peerDesign } from '../ecosystem/js/car-design.js';
import { hiMessage } from '../ecosystem/js/peers-math.js';

const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('the key and the count', () => {
  assert.equal(CAR_KEY, 'eco-car'); assert.equal(CAR_COUNT, 4);
});

test('parseCar: integers 0..3 only', () => {
  for (const c of [0, 1, 2, 3]) assert.equal(parseCar(c), c);
  for (const c of [4, -1, 1.5, '2', null, undefined, NaN, true, {}, []]) assert.equal(parseCar(c), null, JSON.stringify(c));
});

test('the saved pick survives a reload: the same value is read back and not rewritten', () => {
  const store = memStore();
  const first = myCarDesign({ getStore: () => store, random: () => 0.6 });
  assert.equal(first, 2); assert.equal(store.m.get(CAR_KEY), '2');
  let writes = 0; const spy = { getItem: k => store.getItem(k), setItem: () => writes++ };
  for (const r of [0, 0.3, 0.99]) assert.equal(myCarDesign({ getStore: () => spy, random: () => r }), 2, 'a reload reads the same design');
  assert.equal(writes, 0);
});

test('a junk or absent saved value gives a valid new pick, and it is saved', () => {
  for (const junk of [undefined, '', '7', '-1', '1.5', 'car-b', '{}', 'null', ' 2x']) {
    const store = memStore(junk === undefined ? {} : { [CAR_KEY]: junk });
    const d = myCarDesign({ getStore: () => store, random: () => 0.3 });
    assert.equal(d, 1, JSON.stringify(junk)); assert.equal(store.m.get(CAR_KEY), '1');
  }
});

test('blocked storage does not throw: a design for this session', () => {
  const blocked = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
  assert.equal(myCarDesign({ getStore: blocked, random: () => 0.9 }), 3);
  const readOnly = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  assert.equal(myCarDesign({ getStore: () => readOnly, random: () => 0 }), 0);
  const badRead = { getItem: () => { throw new Error('no'); }, setItem: () => {} };
  assert.equal(myCarDesign({ getStore: () => badRead, random: () => 0.5 }), 2);
});

test('?car=N pins the design without overwriting the saved pick', () => {
  const store = memStore({ [CAR_KEY]: '1' });
  assert.equal(myCarDesign({ getStore: () => store, pinned: '2', random: () => 0 }), 2);
  assert.equal(store.m.get(CAR_KEY), '1', 'the saved pick is untouched');
  const empty = memStore();
  assert.equal(myCarDesign({ getStore: () => empty, pinned: '3', random: () => 0 }), 3);
  assert.equal(empty.m.has(CAR_KEY), false, 'a pin never saves');
  assert.equal(myCarDesign({ getStore: () => store, pinned: '9', random: () => 0 }), 1, 'a junk pin is ignored');
});

test('hiMessage carries car 0..3, and nothing for none or junk', () => {
  assert.deepEqual(hiMessage({ name: 'Nova', zone: 'hub', car: 2 }), { t: 'hi', v: 1, name: 'Nova', zone: 'hub', car: 2 });
  assert.equal(hiMessage({ name: 'Nova', zone: 'hub', car: 0 }).car, 0);
  for (const car of [undefined, null, 4, '1']) assert.equal('car' in hiMessage({ name: 'Nova', zone: 'hub', car }), false, String(car));
  assert.ok(JSON.stringify(hiMessage({ name: 'Nova', zone: 'hub', car: 3 })).length < 60, 'still tiny');
});

test('a peer with car 2 is built with design 2; one without car falls back to designFor(id)', () => {
  assert.equal(peerDesign({ id: 'abc', car: 2 }), 2);
  assert.equal(peerDesign({ id: 'abc', car: 0 }), 0);
  for (const id of ['abc', 'zz9', '7f3e']) {
    assert.equal(peerDesign({ id }), designFor(id), id);
    assert.equal(peerDesign({ id, car: 'x' }), designFor(id), 'junk car is an old client');
  }
  const src = readFileSync(new URL('../ecosystem/js/peers.js', import.meta.url), 'utf8');
  assert.match(src, /design: peerDesign\(p\)/, 'peers.js keeps each peer\'s design from peerDesign');
  assert.match(src, /designBody\(p\.design,/, 'and builds its car with it');
  assert.match(src, /car: hooks\.car\?\.design/, 'peers.js sends the design we drive in the hi');
});

test('the ghost is always the original car (design 0), never a clone of ours', () => {
  const src = readFileSync(new URL('../ecosystem/js/race.js', import.meta.url), 'utf8');
  const ghost = src.slice(src.indexOf('function buildGhost'), src.indexOf('function buildGhost') + 1500);
  assert.match(ghost, /designBody\(0\b/, 'built from design 0');
  assert.doesNotMatch(ghost, /hooks\.car\.tilt\.clone/, 'not a clone of our car');
});

test('our car is built with the saved design from the start, with no switch on ok', () => {
  const runner = readFileSync(new URL('../ecosystem/js/runner.js', import.meta.url), 'utf8');
  assert.match(runner, /createCar\(entry\.carColour, myCar\b/);
  assert.doesNotMatch(runner, /setCarDesign|onMe/);
  const peers = readFileSync(new URL('../ecosystem/js/peers.js', import.meta.url), 'utf8');
  assert.doesNotMatch(peers, /onMe|designSet/);
});
