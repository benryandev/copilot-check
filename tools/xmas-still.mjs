// The Christmas share card's background: the lit tree on the HQ plaza at night, our car beside it (festive-math.js).
//   node tools/xmas-still.mjs [out.png]   → tools/og-xmas-world.png; then `node tools/og-eco.mjs xmas` renders the card
// Serve the site first (PORT=8766 node qa/serve.mjs). Offline: nothing outside this machine is asked for anything.
import { chromium } from '/opt/homebrew/lib/node_modules/playwright/index.mjs';
import { offlinePage } from '../qa/offline-guard.mjs';
// From the north rim, looking over the plaza: the moon upper left, the dark cobbles below it for the card's words, the tree on
// the right with the car in front of it (Strike HQ and the Chains signpost stand just out of frame on the right)
const v = { cam: [-9.2, 3, -30.2], look: [-1.1, 4.95, -14.7], fov: 46, car: { x: -6.4, z: -20.6, heading: -0.75 } };
const out = process.argv[2] ?? new URL('./og-xmas-world.png', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 } });
await ctx.addInitScript(() => { localStorage.setItem('theme', 'dark'); localStorage.setItem('eco-tracks-tip', '1'); });
const p = await ctx.newPage();
await offlinePage(p);
await p.goto('http://localhost:8766/?mp=0&arrive=0&xmas=1&car=2');
await p.waitForFunction(() => window.__eco, null, { timeout: 60000 });
await p.evaluate((v) => {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  // The page's CSP refuses an injected style sheet, so the HUD is hidden element by element
  const w = document.getElementById('world');
  document.querySelectorAll('body *').forEach((el) => { if (el !== w && !el.contains(w)) el.style.setProperty('visibility', 'hidden', 'important'); });
  const e = window.__eco;
  // For the still only: no floating labels behind the words, and more fill light on the tree's moonless side
  e.scene.traverse((o) => { if (o.isHemisphereLight) o.intensity *= 2; });
  e.blimp.setAngle(0); // north, behind the camera: from here it hangs behind the headline
  e.pads.forEach((q) => { q.ring.visible = false; }); // the stops' rings, brighter than the tree in a still
  e.cine(() => { e.scene.traverse((o) => { if (o.isSprite) o.visible = false; }); Object.assign(e.car.s, v.car, { speed: 0, steer: 0 }); e.camera.fov = v.fov; e.camera.updateProjectionMatrix(); e.camera.position.set(...v.cam); e.camera.lookAt(...v.look); });
}, v);
await p.waitForTimeout(1500);
await p.screenshot({ path: out });
await browser.close();
console.log(`${out} written`);
