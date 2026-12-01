// Render tools/og-eco.html to ecosystem/img/og.png (1200x630 share image). Its background, og-eco-world.png, comes
// from `node tools/clip-eco.mjs --still`. `node tools/og-eco.mjs enzo` renders tools/og-enzo.html to ecosystem/img/og-enzo.png
// (the Circuito Enzo competition's card, background og-enzo-world.png). Uses Playwright, local or global as qa/shoot.mjs does.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const g = execSync('npm root -g').toString().trim();
  ({ chromium } = createRequire(`${g}/`)('playwright'));
}
const ENZO = process.argv[2] === 'enzo';
const SRC = ENZO ? './og-enzo.html' : './og-eco.html', OUT = ENZO ? '../ecosystem/img/og-enzo.png' : '../ecosystem/img/og.png';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(new URL(SRC, import.meta.url).href);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: new URL(OUT, import.meta.url).pathname });
await browser.close();
console.log(`${OUT.slice(3)} written`);
