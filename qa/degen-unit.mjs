import test from 'node:test'; import assert from 'node:assert/strict';
import { classify, pillText, headline, money, signed, createPacer, trimTicks, sampleAt, easeRange, boardPoses, STOP_POSE, redrawEvery, volumeText } from '../ecosystem/js/degen-math.js';
const ev = (o) => ({ e: 'degenActivity', E: 1000, s: 'BTC-USD', id: 'dg1', lev: 1001, ...o });

test('classify: open, win, max, liq, quiet; rejected and malformed are null', () => {
  assert.equal(classify(ev({ k: 'open', side: 'long', margin: '50' })).kind, 'open');
  assert.equal(classify(ev({ k: 'close', side: 'long', margin: '50', pnl: '7.5', reason: 'user' })).kind, 'win');
  assert.equal(classify(ev({ k: 'close', side: 'long', margin: '10', pnl: '50', reason: 'profit_cap' })).kind, 'max');
  assert.equal(classify(ev({ k: 'close', side: 'short', margin: '47', pnl: '-46.14', reason: 'liquidation' })).kind, 'liq');
  assert.equal(classify(ev({ k: 'close', side: 'short', margin: '5', pnl: '-1.2', reason: 'user' })).kind, 'quiet');
  for (const bad of [ev({ k: 'close', side: 'long', margin: '5', pnl: '0', reason: 'rejected_expired' }), ev({ k: 'open', side: 'long', margin: 'abc' }), { ...ev({ k: 'open', side: 'long', margin: '5' }), lev: undefined }, ev({ k: 'open', side: 'long', margin: '5', s: 'XRP-USD' }), ev({ k: 'open', side: 'up', margin: '5' }), null, 'x'])
    assert.equal(classify(bad), null);
  assert.equal(classify(ev({ k: 'open', side: 'long', margin: '50' })).size, 50050);
});
test("pillText reads as Strike's app does", () => {
  assert.equal(pillText(classify(ev({ k: 'open', side: 'long', margin: '50' }))), 'Long $50,050 · 1001x');
  assert.equal(pillText(classify(ev({ s: 'ETH-USD', k: 'close', side: 'long', margin: '50', pnl: '7.5', reason: 'user' }))), 'Closed $50,050 Long · 1001x · +$7.50');
  assert.equal(pillText(classify(ev({ k: 'close', side: 'short', margin: '47', pnl: '-46.14', reason: 'liquidation' }))), 'Liquidated $47,047 Short · 1001x · −$46.14');
});
test('headline: big and small lines, tone, duration; quiet has none', () => {
  assert.deepEqual(headline(classify(ev({ k: 'close', side: 'short', margin: '47', pnl: '-46.14', reason: 'liquidation' }))), { big: '−$46.14', small: 'Liquidated', tone: 'red', ms: 2400, scale: 1 });
  const win = headline(classify(ev({ k: 'close', side: 'long', margin: '50', pnl: '7.5', reason: 'user' })));
  assert.deepEqual([win.big, win.small, win.tone, win.ms], ['+$7.50', 'Closed', 'green', 2200]);
  assert.deepEqual([headline(classify(ev({ k: 'close', side: 'long', margin: '10', pnl: '50', reason: 'profit_cap' }))).small, headline(classify(ev({ k: 'close', side: 'long', margin: '10', pnl: '50', reason: 'profit_cap' }))).ms], ['Max profit', 3200]);
  const open = headline(classify(ev({ k: 'open', side: 'long', margin: '1' })));
  assert.deepEqual([open.big, open.small, open.ms], ['$1,001', '1001x Long', 1200]);
  assert.ok(open.scale >= 0.7 && open.scale <= 1.3);
  assert.equal(headline(classify(ev({ k: 'close', side: 'short', margin: '5', pnl: '-1.2', reason: 'user' }))), null);
  assert.equal(money(50050), '$50,050'); assert.equal(signed(7.5), '+$7.50'); assert.equal(signed(-46.14), '−$46.14');
});
test('pacer: one at a time, cap 4, opens dropped before wins and liquidations, stale moments skipped', () => {
  const p = createPacer();
  const liq = classify(ev({ k: 'close', side: 'short', margin: '47', pnl: '-46.14', reason: 'liquidation' }));
  for (let i = 0; i < 50; i++) p.push(classify(ev({ k: 'open', side: 'long', margin: '5', E: i })), 0);
  p.push(liq, 0);
  assert.ok(p.size() <= 4);
  const seen = []; for (let t = 0; t < 20000; t += 100) { const c = p.current(t); if (c && seen.at(-1) !== c.e) seen.push(c.e); }
  assert.ok(seen.includes(liq), 'the liquidation survives the burst');
  const q = createPacer(); q.push(liq, 0); assert.equal(q.current(60000), null, 'a moment queued over 10 s ago is dropped, not replayed');
});
test('curve: trim to the window, restart after a gap longer than the window, sample between ticks, eased range with a minimum span', () => {
  const ticks = [{ t: 0, p: 100 }, { t: 100, p: 102 }, { t: 40000, p: 101 }];
  assert.deepEqual(trimTicks(ticks, 40000).map((k) => k.t), [40000], 'old ticks and the gap before the newest are dropped');
  assert.equal(sampleAt([{ t: 0, p: 100 }, { t: 100, p: 102 }], 50), 101);
  assert.equal(sampleAt([], 50), null);
  const r = easeRange(null, [{ t: 0, p: 50000 }, { t: 100, p: 50000 }], 100, 1 / 60);
  assert.ok(r.hi - r.lo >= 50000 * 0.0002 - 1e-9);
});
test('the arc: four boards on the far rim, facing the centre, clear of the shed, pile, river and gate', () => {
  const poses = boardPoses();
  assert.deepEqual(poses.map((p) => p.sym), ['BTC', 'ETH', 'SOL', 'ADA']);
  for (const p of poses) {
    assert.ok(Math.abs(Math.hypot(p.x + 40, p.z + 98) - 20.5) < 1e-6);
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), tx = -40 - p.x, tz = -98 - p.z, l = Math.hypot(tx, tz);
    assert.ok((fx * tx + fz * tz) / l > 0.999, `${p.sym} faces the centre`);
    assert.ok(Math.hypot(p.x + 30, p.z + 84) > 20 && Math.hypot(p.x + 50, p.z + 84) > 14 && Math.hypot(p.x + 21, p.z + 99.8) > 22);
  }
  assert.deepEqual(STOP_POSE, { pos: [-50.25, -115.75], face: [-40, -98] });
});
test('redraw rate by tier and distance; the 24 h volume line', () => {
  assert.equal(redrawEvery('high', 30), 1); assert.equal(redrawEvery('medium', 30), 1); assert.equal(redrawEvery('phone', 30), 2); assert.equal(redrawEvery('low', 30), 4);
  assert.equal(redrawEvery('high', 100), -0.5); assert.equal(redrawEvery('phone', 200), Infinity);
  assert.equal(volumeText({ BTC: 55683801.43, ETH: 1e6 }), '$56.7M'); assert.equal(volumeText({}), null);
});
test('flow.js subscribes the three degen channels in onopen (so a reconnect resubscribes) and routes them to onDegen', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../ecosystem/js/flow.js', import.meta.url), 'utf8');
  const onopen = /ws\.onopen = \(\) => \{([\s\S]*?)\n  \};/.exec(src)[1];
  for (const c of ['degenindex', 'degenactivity', 'degenticker']) assert.match(onopen, new RegExp(c));
  assert.match(onopen, /DEGEN_SYMBOLS/);
  assert.match(src, /export const onDegen = /); assert.match(src, /export function injectDegen\(/);
  assert.match(src, /degenVolume/);
});
test('the 1001x stop: in the Fill Yard at the arc, Strike figures only, docs and a try-it link', async () => {
  const { STOPS } = await import('../ecosystem/js/content.js');
  const s = STOPS.find((x) => x.key === 'degen');
  assert.ok(s); assert.equal(s.district, 'yard'); assert.equal(s.name, '1001x'); assert.equal(s.shape, 'degenwall');
  assert.deepEqual(s.pos, [-50.25, -115.75]); assert.deepEqual(s.face, [-40, -98]);
  assert.deepEqual(s.live, ['degenVolume']);
  assert.match(s.docs, /\/perpetuals\/1001x$/);
  assert.match(s.site, /^https:\/\/app\.strikefinance\.org\/.*referralCode=BenRyan$/); assert.equal(s.siteLabel, 'Try 1001x on Strike');
  const text = [s.summary, ...s.points].join(' ');
  for (const f of ['1001x', '500x', '$1 to $50', 'five times', '0.1%', '5%']) assert.ok(text.includes(f), f);
});
test('sound.js has the two degen cues', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../ecosystem/js/sound.js', import.meta.url), 'utf8');
  assert.match(src, /degenWin\(/); assert.match(src, /degenLiq\(/);
});
test('the degenwall shape builds something: an empty group has an infinite bounding box, which put the pad at infinity and hung ?stop=degen', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../ecosystem/js/build.js', import.meta.url), 'utf8');
  const i = src.indexOf('  degenwall(');
  assert.ok(i > 0, 'SHAPES.degenwall exists');
  const line = src.slice(i, src.indexOf('\n', i));
  const body = line.trim().endsWith('},') ? line : src.slice(i, src.indexOf('\n  },', i)); // one-line or block method, nothing after it
  assert.match(body, /g\.add\(/);
});
test('confetti looks up the ground once per piece at launch, never per piece per frame (up to 300 a frame on a phone)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../ecosystem/js/degen.js', import.meta.url), 'utf8');
  const step = src.slice(src.indexOf('function stepEffects('), src.indexOf('\n}\n', src.indexOf('function stepEffects(')));
  assert.doesNotMatch(step, /groundHeight\(/);
});
test("a quiet market keeps its line: ADA's price arrives only when it changes, up to 8.5 s apart (4 Dec 2026), so only a gap longer than the window restarts it", async () => {
  const { trimTicks } = await import('../ecosystem/js/degen-math.js');
  const ada = [0, 8500, 12000, 20500, 29000].map((t, i) => ({ t: 1000 + t, p: 0.1416 + i * 0.0001 }));
  assert.equal(trimTicks(ada, 30500).length, 5, 'gaps of 8.5 s keep the line');
  assert.deepEqual(trimTicks([{ t: 0, p: 1 }, { t: 31000, p: 2 }], 31000).map((k) => k.t), [31000], 'a gap longer than the window still restarts it');
});
test('withHolds: the price holds flat until just before the next change, as Strike draws steps', async () => {
  const { withHolds } = await import('../ecosystem/js/degen-math.js');
  assert.deepEqual(withHolds([{ t: 0, p: 1 }, { t: 8000, p: 2 }]), [{ t: 0, p: 1 }, { t: 7700, p: 1 }, { t: 8000, p: 2 }]);
  assert.deepEqual(withHolds([{ t: 0, p: 1 }, { t: 100, p: 2 }]), [{ t: 0, p: 1 }, { t: 100, p: 2 }], 'dense ticks untouched');
});
test('the 1001x pad has no lamp of its own: beside the pad it stood in front of the ETH screen (Ben, 4 Dec 2026)', async () => {
  const { STOPS } = await import('../ecosystem/js/content.js');
  assert.equal(STOPS.find((s) => s.key === 'degen').noLamp, true);
  const src = (await import('node:fs')).readFileSync(new URL('../ecosystem/js/furniture.js', import.meta.url), 'utf8');
  assert.match(src, /stop\.noLamp/);
});
