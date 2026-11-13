// One car design per device, shared through the room (no three.js): node --test qa/car-design-unit.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAR_COUNT, CAR_KEY, parseCar, designFor, myCarDesign, peerDesign, designLoader, bodyWithFallback } from '../ecosystem/js/car-design.js';
import { hiMessage } from '../ecosystem/js/peers-math.js';

const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('the key and the count', () => {
  assert.equal(CAR_KEY, 'eco-car'); assert.equal(CAR_COUNT, 5);
});

test('parseCar: integers 0..4 only', () => {
  for (const c of [0, 1, 2, 3, 4]) assert.equal(parseCar(c), c);
  for (const c of [5, -1, 1.5, '2', null, undefined, NaN, true, {}, []]) assert.equal(parseCar(c), null, JSON.stringify(c));
});

test('the saved pick survives a reload: the same value is read back and not rewritten', () => {
  const store = memStore();
  const first = myCarDesign({ getStore: () => store, random: () => 0.6 });
  assert.equal(first, 3); assert.equal(store.m.get(CAR_KEY), '3');
  let writes = 0; const spy = { getItem: k => store.getItem(k), setItem: () => writes++ };
  for (const r of [0, 0.3, 0.99]) assert.equal(myCarDesign({ getStore: () => spy, random: () => r }), 3, 'a reload reads the same design');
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
  assert.equal(myCarDesign({ getStore: blocked, random: () => 0.9 }), 4);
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

test('hiMessage carries car 0..4, and nothing for none or junk', () => {
  assert.deepEqual(hiMessage({ name: 'Nova', zone: 'hub', car: 2 }), { t: 'hi', v: 1, name: 'Nova', zone: 'hub', car: 2, raceTracks: true, near: true, batch: true });
  assert.equal(hiMessage({ name: 'Nova', zone: 'hub', car: 0 }).car, 0);
  for (const car of [undefined, null, 5, '1']) assert.equal('car' in hiMessage({ name: 'Nova', zone: 'hub', car }), false, String(car));
  assert.ok(JSON.stringify(hiMessage({ name: 'Nova', zone: 'hub', car: 3 })).length < 100, 'still tiny (the room takes 256)');
});

test('a peer with car 2 is built with design 2; one without car falls back to designFor(id)', () => {
  assert.equal(peerDesign({ id: 'abc', car: 2 }), 2);
  assert.equal(peerDesign({ id: 'abc', car: 0 }), 0);
  for (const id of ['abc', 'zz9', '7f3e']) {
    assert.equal(peerDesign({ id }), designFor(id), id);
    assert.equal(peerDesign({ id, car: 'x' }), designFor(id), 'junk car is an old client');
  }
  const src = readFileSync(new URL('../ecosystem/js/peers.js', import.meta.url), 'utf8');
  assert.match(src, /const design = peerDesign\(p\)[\s\S]{0,300}\bdesign, samples/, 'peers.js keeps each peer\'s design from peerDesign');
  assert.match(src, /bodyWithFallback\(\(i\) => designBody\(i, [^)]*\)\), p\.design\)/, 'and builds its car with it');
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

// ---- review fixes: a failed model retries; designs load when a player arrives ----
const src = (f) => readFileSync(new URL(`../ecosystem/js/${f}`, import.meta.url), 'utf8');
const fnBody = (text, head) => { const i = text.indexOf(head); assert.ok(i >= 0, head); return text.slice(i, text.indexOf('\n}\n', i)); };

test('designLoader: one fetch per design while it loads or after it loaded; a failed load is dropped so the next asks again', async () => {
  const calls = []; let fail = true;
  const load = designLoader((f) => { calls.push(f); return fail ? Promise.reject(new Error('offline')) : Promise.resolve({ f }); });
  const a = load(3), b = load(3);
  assert.equal(a, b, 'concurrent callers share one load'); assert.equal(calls.length, 1);
  await assert.rejects(a);
  await Promise.resolve();
  fail = false;
  assert.deepEqual(await load(3), { f: 'car-c.glb' }, 'the retry fetches again and succeeds');
  assert.equal(calls.length, 2);
  await load(3); assert.equal(calls.length, 2, 'a loaded design is not fetched again');
  assert.equal((await load(9)).f, 'car.glb', 'junk index loads the original'); 
});

test('bodyWithFallback: a design that fails falls back to the original car; the original failing rejects (the caller retries later)', async () => {
  const seen = [];
  const build = (i) => { seen.push(i); return i === 2 ? Promise.reject(new Error('net')) : Promise.resolve('body' + i); };
  assert.equal(await bodyWithFallback(build, 2), 'body0'); assert.deepEqual(seen, [2, 0]);
  assert.equal(await bodyWithFallback(build, 1), 'body1');
  await assert.rejects(bodyWithFallback(() => Promise.reject(new Error('net')), 0));
  await assert.rejects(bodyWithFallback(() => Promise.reject(new Error('net')), 3), 'both fail: rejects');
});

test('car.js caches through designLoader; createCar defaults to design 0 and records what it really loads', () => {
  const car = src('car.js');
  assert.match(car, /designLoader\(/);
  assert.match(car, /export function createCar\(colour, design = 0\)/);
  assert.match(car, /out\.design = parseCar\(design\) \?\? 0/);
});

test('peers.js: a failed build falls back, never leaves a rejected job; designs start loading on add; each car compiles before it joins the scene', () => {
  const peers = src('peers.js');
  const build = fnBody(peers, 'function buildCar(p)');
  assert.match(build, /bodyWithFallback\(/, 'falls back to the original car');
  assert.match(build, /catch[\s\S]*p\.building = null/, 'a failure clears the job so a later tick retries');
  const c = build.indexOf('compileAsync('), a = build.indexOf('hooks.scene?.add(group)');
  assert.ok(c > 0 && a > c, 'compileAsync before the car is added');
  assert.match(fnBody(peers, 'function add(p)'), /preloadDesign\(/, 'the design starts loading when the room names the player');
  const runner = src('runner.js');
  assert.match(runner, /initPeers\(\{[^\n]*renderer[^\n]*camera|initPeers\(\{[^\n]*camera[^\n]*renderer/, 'runner hands peers the renderer and camera');
  assert.doesNotMatch(runner, /preloadDesign/, 'no preloading every design for every visitor');
});

test('the ghost retries after a failed load (building cleared; the loader drops the failure)', () => {
  const ghost = fnBody(src('race.js'), 'function buildGhost()');
  assert.match(ghost, /catch[^\n]*building = null/);
});

test('peers.js: after a failed build the next try waits a few seconds (no fetch every frame while offline)', () => {
  const build = fnBody(src('peers.js'), 'function buildCar(p)');
  assert.match(build, /p\.retryAt = performance\.now\(\) \+ CAR_RETRY_MS/);
  assert.match(build, /performance\.now\(\) < p\.retryAt\) return/);
});

test('race.js: a ghost whose model failed is tried again from the tick, a few seconds apart', () => {
  const race = src('race.js');
  assert.match(fnBody(race, 'function buildGhost()'), /ghostRetryAt = performance\.now\(\) \+ GHOST_RETRY_MS/);
  assert.match(fnBody(race, 'function ghostTick('), /if \(!ghost && ghostData && !building && performance\.now\(\) >= ghostRetryAt\) buildGhost\(\)/);
});

test('?car=N with the owner link saves the pin', () => {
  const store = memStore({ [CAR_KEY]: '1' });
  assert.equal(myCarDesign({ getStore: () => store, pinned: '2', save: true, random: () => 0 }), 2);
  assert.equal(store.m.get(CAR_KEY), '2', 'the pin replaces the saved pick');
  assert.equal(myCarDesign({ getStore: () => store, random: () => 0 }), 2, 'the next visit keeps it');
  assert.equal(myCarDesign({ getStore: () => store, pinned: '9', save: true, random: () => 0 }), 2, 'a junk pin saves nothing');
  assert.equal(store.m.get(CAR_KEY), '2');
  const blocked = () => { throw new Error('blocked'); };
  assert.equal(myCarDesign({ getStore: blocked, pinned: '3', save: true, random: () => 0 }), 3, 'blocked storage still drives the pin');
});

// Every design drives and races the ghost alike, so the wheels sit in one place on all of them (Ben, 9 Nov 2026).
// Nothing in the code reads the layout: it lives only in the files, so this test holds it.
test('every car file has the shared wheel layout: centres at x ±1.12, y 0.48, z ±1.30 (1 cm), 0.935 m tyres (1 cm)', async () => {
  const { CAR_FILES } = await import('../ecosystem/js/car-design.js');
  const WANT = { wheel_FL: [-1.12, 0.48, -1.3], wheel_FR: [1.12, 0.48, -1.3], wheel_RL: [-1.12, 0.48, 1.3], wheel_RR: [1.12, 0.48, 1.3] };
  for (const f of CAR_FILES) {
    const b = readFileSync(new URL(`../ecosystem/models/${f}`, import.meta.url));
    const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
    const seen = new Set();
    for (const n of j.nodes) {
      if (!WANT[n.name]) continue; seen.add(n.name);
      n.translation.forEach((v, i) => assert.ok(Math.abs(v - WANT[n.name][i]) < 0.01, `${f} ${n.name} centre ${n.translation}`));
      const s = n.scale?.[0] ?? 1; let lo = Infinity, hi = -Infinity;
      for (const p of j.meshes[n.mesh].primitives) {
        const a = j.accessors[p.attributes.POSITION];
        const k = a.normalized ? ({ 5122: 32767, 5120: 127 })[a.componentType] : 1;
        lo = Math.min(lo, a.min[1] / k); hi = Math.max(hi, a.max[1] / k);
      }
      assert.ok(Math.abs((hi - lo) * s - 0.935) < 0.01, `${f} ${n.name} diameter ${((hi - lo) * s).toFixed(3)}`);
    }
    assert.equal(seen.size, 4, `${f} has all four wheels`);
  }
});
