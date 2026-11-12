import { execSync } from 'node:child_process'; import { createRequire } from 'node:module';
import { noLiveRoom } from './offline-guard.mjs';
let chromium; try { ({ chromium } = await import('playwright')); } catch { const g = execSync('npm root -g').toString().trim(); ({ chromium } = createRequire(`${g}/`)('playwright')); }
// Shoots every car design from 16 angles plus four close-ups in qa/car-view.html (the game's camera near/far, so
// depth fighting shows as it would in play). Usage: node qa/shoot-cars.mjs [baseUrl] [outDir]
// (serve the repo first: PORT=8080 node qa/serve.mjs). Frames: <outDir>/<design>_<elevation>_<azimuth>.png, <design>_close_<view>.png
const base = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
const out = process.argv[3] || 'qa/shots/cars';
await (await import('node:fs/promises')).mkdir(out, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 640, height: 480 } }); await noLiveRoom(p); // qa/offline-guard.mjs
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
for (const f of ['car.glb', 'car-a.glb', 'car-b.glb', 'car-c.glb', 'car-d.glb']) {
  await p.goto(`${base}/qa/car-view.html?f=${f}`); await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
  for (const el of [12, 45]) for (let az = 0; az < 360; az += 45) {
    await p.evaluate(([a, e]) => window.shoot(a, e), [az, el]);
    await p.screenshot({ path: `${out}/${f.replace('.glb', '')}_${el}_${az}.png` });
  }
  // close-ups of the glass from behind and the side, the chase camera's height
  for (const [az, el, d, n] of [[180, 20, 4.2, 'rear'], [90, 18, 4.2, 'side'], [0, 22, 4.2, 'front'], [200, 35, 5, 'chase']]) {
    await p.evaluate(([a, e, dd]) => window.shoot(a, e, dd), [az, el, d]);
    await p.screenshot({ path: `${out}/${f.replace('.glb', '')}_close_${n}.png` });
  }
}
console.log('errors', errs.length, errs.slice(0, 3)); await b.close();
