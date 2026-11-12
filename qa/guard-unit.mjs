// Every browser test stays out of the live room and off every live write (Task 9, 12 Nov 2026: the shared scripts had been
// joining the live multiplayer room at copilot-world, since the page connects to it by default and page.route does not catch
// WebSockets). Each qa/*.mjs that launches a browser must import qa/offline-guard.mjs and call one of its two guards
// (offlinePage, noLiveRoom) at least once per context or page it makes from the browser, or be on the allow-list below with
// the reason it cannot run guarded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// A script that truly needs the live room or a live write. Each entry: file name and why. None today: the room scripts
// (peers-smoke, race-live-smoke, emote-smoke) use a local room at ws://localhost:8787, which the guard lets through.
const ALLOW = new Map([]);

const dir = new URL('./', import.meta.url);
const LAUNCH = /\b(chromium|webkit|firefox)\.launch(PersistentContext)?\(/;
const scripts = readdirSync(dir).filter((f) => f.endsWith('.mjs') && LAUNCH.test(readFileSync(new URL(f, dir), 'utf8')));

test('the browser scripts are found', () => {
  for (const f of ['shoot-eco.mjs', 'scene-walk-smoke.mjs', 'deeplink-smoke.mjs', 'peers-smoke.mjs', 'shoot-comp.mjs']) assert.ok(scripts.includes(f), f);
});

for (const f of scripts) {
  test(`${f} applies a guard to every context or page it makes, or is allowed`, () => {
    if (ALLOW.has(f)) return assert.ok(ALLOW.get(f).length > 20, `${f} is allowed with a reason`);
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.match(src, /import \{[^}]*\b(offlinePage|noLiveRoom)\b[^}]*\} from '\.\/offline-guard\.mjs'/, `${f} imports a guard`);
    const made = (src.match(/\b(browser|b)\.(newContext|newPage)\(/g) || []).length;
    const guarded = (src.match(/\b(?:await\s+)(offlinePage|noLiveRoom)\(/g) || []).length;
    assert.ok(made > 0, `${f} makes a context or page`);
    assert.ok(guarded >= made, `${f}: ${made} contexts or pages made from the browser, ${guarded} guard calls`);
  });
}

test('noLiveRoom closes outside sockets, holds outside writes with a local 204 and lets reads and local traffic through', async () => {
  const { noLiveRoom } = await import('./offline-guard.mjs');
  const routes = [], sockets = [];
  const fake = { route: async (glob, fn) => routes.push(fn), routeWebSocket: async (pred, fn) => sockets.push({ pred, fn }) };
  await noLiveRoom(fake);
  const ws = sockets[0];
  assert.equal(ws.pred(new URL('wss://copilot-world.benryan.workers.dev/ws')), true, 'the live room is caught');
  assert.equal(ws.pred(new URL('wss://api.strikefinance.org/ws/price')), true, 'any outside socket is caught');
  assert.equal(ws.pred(new URL('ws://localhost:8787/ws')), false, 'a local room is not');
  let closed = false;
  ws.fn({ url: () => 'wss://x', close: () => { closed = true; } });
  assert.ok(closed, 'a caught socket is closed');
  const run = (method, url) => { let did = null; routes[0]({ request: () => ({ method: () => method, url: () => url }), fallback: () => { did = 'through'; }, abort: () => { did = 'aborted'; }, fulfill: (r) => { did = r.status === 204 ? 'held' : 'other'; } }); return did; };
  assert.equal(run('GET', 'https://copilot-watch.benryan.workers.dev/race/top?track=realfi-v1'), 'through');
  assert.equal(run('POST', 'https://copilot-watch.benryan.workers.dev/race/event'), 'held');
  assert.equal(run('POST', 'https://copilot-watch.benryan.workers.dev/comp/enter'), 'held');
  assert.equal(run('DELETE', 'https://copilot-watch.benryan.workers.dev/race/time'), 'held');
  assert.equal(run('PUT', 'https://example.com/x'), 'held');
  assert.equal(run('POST', 'https://api.hyperliquid.xyz/info'), 'through', 'the one read sent as a POST');
  assert.equal(run('POST', 'http://localhost:8787/kick'), 'through', 'local writes are the script\'s own');
  assert.equal(run('POST', 'http://127.0.0.1:8766/x'), 'through');
});
